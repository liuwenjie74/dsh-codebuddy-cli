import { lstat, mkdir, readdir, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { PLUGIN_VERSION } from './version.js'
import { readFileWithRetry, renameWithRetry } from './atomic-fs.js'
import { redactPemPrivateKeys, redactCommonSecrets } from './redact.js'

export { redactPemPrivateKeys }

const MAX_ENTRIES = 100
const MAX_BYTES = 2 * 1024 * 1024
const SAMPLE_BYTES = 256 * 1024
const MAX_REQUEST_SAMPLES = 20

export const diagNumber = (value) => Number.isFinite(value) && value >= 0 ? value : undefined
export const diagLabel = (value) => typeof value === 'string' ? value.replace(/[^a-zA-Z0-9_.:/ -]/gu, '_').slice(0, 128) : undefined
export const diagNumeric = (value, keys) => Object.fromEntries(keys.filter(key => diagNumber(value?.[key]) !== undefined).map(key => [key, value[key]]))

/**
 * 构造可复用的区域诊断存储工厂，统一脱敏、超大文件归档、请求样本落盘与并发队列。
 */
export function createDiagnosticsModule({
  region,
  provider,
  dirName,
  buildSummary,
  extraReportPrivacy = () => ({})
}) {
  const MAX_FULL_MASK_BYTES = 2 * 1024 * 1024
  const MASK_MARGIN_BYTES = 8 * 1024

  function maskSampleSecrets(text) {
    return redactCommonSecrets(text, { mode: 'sample' })
  }

  function sliceUtf8Head(buffer, limit) {
    let end = Math.min(limit, buffer.length)
    while (end > 0 && (buffer[end] & 0xc0) === 0x80) end--
    return buffer.subarray(0, end).toString('utf8')
  }

  function sliceUtf8Tail(buffer, limit) {
    let start = Math.max(0, buffer.length - limit)
    while (start < buffer.length && (buffer[start] & 0xc0) === 0x80) start++
    return buffer.subarray(start).toString('utf8')
  }

  function sample(value) {
    if (value === undefined) return undefined
    let text
    try { text = typeof value === 'string' ? value : JSON.stringify(value) } catch { return undefined }
    if (typeof text !== 'string') return undefined
    const rawBuffer = Buffer.from(text)
    const originalBytes = rawBuffer.length
    const half = SAMPLE_BYTES / 2
    // 先脱敏后截断，避免凭证跨 128 KiB 切点被劈开后绕过正则明文落盘
    if (originalBytes <= MAX_FULL_MASK_BYTES) {
      const maskedBuf = Buffer.from(maskSampleSecrets(text))
      const truncated = maskedBuf.length > SAMPLE_BYTES
      return {
        originalBytes,
        truncated,
        head: truncated ? sliceUtf8Head(maskedBuf, half) : maskedBuf.toString('utf8'),
        ...(truncated ? { tail: sliceUtf8Tail(maskedBuf, half) } : {})
      }
    }
    // 超大文本保留重叠安全边际脱敏后再截断，并对尾部段首可能因跨切点丢失前缀的连续长凭据（含 . 分段令牌）或 RFC 2045 折行 Base64 片段做兜底遮盖
    const headMasked = Buffer.from(maskSampleSecrets(sliceUtf8Head(rawBuffer, half + MASK_MARGIN_BYTES)))
    const tailMasked = Buffer.from(maskSampleSecrets(sliceUtf8Tail(rawBuffer, half + MASK_MARGIN_BYTES)))
    const tailSliced = sliceUtf8Tail(tailMasked, half).replace(/^(?:[A-Za-z0-9+/=_.-]{64,}|[A-Za-z0-9+/=]{1,}(?:\r?\n[A-Za-z0-9+/=]{16,})+)/u, (matched) => matched.replace(/[\r\n]/gu, '').length >= 64 ? '[REDACTED_TAIL_SECRET]' : matched)
    return {
      originalBytes,
      truncated: true,
      head: sliceUtf8Head(headMasked, half),
      tail: tailSliced
    }
  }

  function diagnosticsDirectory() {
    const base = process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local')
      : process.platform === 'darwin' ? path.join(homedir(), 'Library', 'Application Support')
        : process.env.XDG_STATE_HOME || path.join(homedir(), '.local', 'state')
    return path.join(base, dirName, 'logs')
  }

  function createDiagnosticsStore({ directory = diagnosticsDirectory(), pluginVersion = PLUGIN_VERSION, flushDelayMs = 0 } = {}) {
    const file = path.join(directory, 'diagnostics.json')
    const requestsDir = path.join(directory, 'requests')
    const debounceMs = Number.isFinite(flushDelayMs) && flushDelayMs > 0 ? Math.floor(flushDelayMs) : 0
    let entries = [], armed = false, storageError = null, sampleStorageError = null, pendingOversizedArchive = false, pendingCorruptArchive = false, readBlocked = false, queue = Promise.resolve()
    let requestSamples = 0
    let dirty = false
    let dirtyVersion = 0
    let flushTimer = null
    let pendingMicroFlush = null
    const assertNoSymlink = async (target, expectDir = false) => {
      try {
        const st = await lstat(target)
        if (st.isSymbolicLink()) {
          const err = new Error('LOG_UNSAFE_PATH')
          err.code = 'LOG_UNSAFE_PATH'
          throw err
        }
        if ((expectDir && !st.isDirectory()) || (!expectDir && !st.isFile())) {
          const err = new Error('LOG_INVALID_TYPE')
          err.code = 'LOG_INVALID_TYPE'
          throw err
        }
        return st
      } catch (err) {
        if (err.code === 'ENOENT') return null
        throw err
      }
    }
    const parseDiagnosticsEntries = (raw) => {
      const data = JSON.parse(raw)
      if (!Array.isArray(data?.entries)) {
        const err = new Error('shape')
        err.code = 'LOG_INVALID_SHAPE'
        throw err
      }
      return data.entries.slice(-MAX_ENTRIES).map(entry => ({
        ...buildSummary(entry),
        ...(entry.imageRequest !== true && entry.state === 'error' && entry.sample && typeof entry.sample.head === 'string' ? {
          sample: {
            originalBytes: diagNumber(entry.sample.originalBytes),
            truncated: entry.sample.truncated === true,
            head: maskSampleSecrets(entry.sample.head.slice(0, SAMPLE_BYTES)),
            ...(typeof entry.sample.tail === 'string' ? { tail: maskSampleSecrets(entry.sample.tail.slice(0, SAMPLE_BYTES / 2)) } : {})
          }
        } : {})
      }))
    }
    const ready = (async () => {
      try {
        await assertNoSymlink(directory, true)
        const st = await assertNoSymlink(file, false)
        if (st) {
          if (st.size > MAX_BYTES) {
            storageError = 'LOG_FILE_TOO_LARGE'
            pendingOversizedArchive = true
          } else {
            entries = parseDiagnosticsEntries(await readFileWithRetry(file, 'utf8'))
          }
        }
      } catch (error) {
        if (error?.code === 'LOG_UNSAFE_PATH') {
          // 符号链接路径必须保持拒写状态，严禁误判为损坏文件执行归档覆盖
          storageError = 'LOG_UNSAFE_PATH'
        } else if (error?.code === 'LOG_INVALID_TYPE') {
          // 非符号链接但目录/文件类型不匹配（如路径被普通文件占用）时不得归档
          storageError = 'LOG_READ_FAILED'
        } else if (error instanceof SyntaxError || error?.code === 'LOG_INVALID_SHAPE') {
          // 仅内容格式损坏允许后续归档旧文件
          storageError = 'LOG_READ_FAILED'
          pendingCorruptArchive = true
        } else if (error?.code !== 'ENOENT') {
          // EBUSY/EPERM/EACCES/EMFILE 等底层 IO 错误严禁归档覆盖原历史文件
          storageError = 'LOG_READ_FAILED'
          readBlocked = true
        }
      }
      try {
        const reqSt = await assertNoSymlink(requestsDir, true)
        if (reqSt) requestSamples = (await readdir(requestsDir)).filter((entry) => entry.endsWith('.json')).length
      } catch (err) {
        if (err?.code === 'LOG_UNSAFE_PATH') sampleStorageError = 'LOG_UNSAFE_PATH'
      }
    })()
    const enqueue = (work) => {
      queue = queue.then(() => ready).then(work).catch((err) => {
        storageError = err?.code === 'LOG_UNSAFE_PATH'
          ? 'LOG_UNSAFE_PATH'
          : (readBlocked ? 'LOG_READ_FAILED' : 'LOG_WRITE_FAILED')
      })
      return queue
    }
    const persist = async () => {
      // 归档旧文件前必须先核验目录与目标文件均非符号链接，防止绕过符号链接保护移走或破坏外部文件
      await assertNoSymlink(directory, true)
      await assertNoSymlink(file, false)
      if (storageError === 'LOG_UNSAFE_PATH') {
        const err = new Error('LOG_UNSAFE_PATH')
        err.code = 'LOG_UNSAFE_PATH'
        throw err
      }
      if (readBlocked) {
        // 启动期遇瞬态 IO 读锁未读入历史时，首次写盘前重试合并；仍失败则禁止覆写主文件
        try {
          const st = await assertNoSymlink(file, false)
          if (!st) {
            readBlocked = false
          } else if (st.size > MAX_BYTES) {
            storageError = 'LOG_FILE_TOO_LARGE'
            pendingOversizedArchive = true
            readBlocked = false
          } else {
            const loaded = parseDiagnosticsEntries(await readFileWithRetry(file, 'utf8'))
            entries = loaded.concat(entries).slice(-MAX_ENTRIES)
            readBlocked = false
          }
        } catch (err) {
          if (err?.code === 'LOG_UNSAFE_PATH') {
            storageError = 'LOG_UNSAFE_PATH'
            throw err
          }
          if (err instanceof SyntaxError || err?.code === 'LOG_INVALID_SHAPE') {
            storageError = 'LOG_READ_FAILED'
            pendingCorruptArchive = true
            readBlocked = false
          } else {
            storageError = 'LOG_READ_FAILED'
            throw err
          }
        }
      }
      if (pendingOversizedArchive || pendingCorruptArchive) {
        const tag = pendingOversizedArchive ? 'oversized' : 'corrupt'
        const archive = `${file}.${tag}-${Date.now()}.bak`
        try { await renameWithRetry(file, archive) } catch (err) { if (err?.code !== 'ENOENT') throw err }
        pendingOversizedArchive = false
        pendingCorruptArchive = false
        if (storageError === 'LOG_FILE_TOO_LARGE' || storageError === 'LOG_READ_FAILED') storageError = null
      }
      let body = JSON.stringify({ schemaVersion: 1, entries })
      while (entries.length && Buffer.byteLength(body) > MAX_BYTES) {
        const bytes = Buffer.byteLength(body)
        const drop = entries.length > 2 ? Math.max(1, Math.floor((entries.length * (bytes - MAX_BYTES)) / bytes)) : 1
        entries.splice(0, drop)
        body = JSON.stringify({ schemaVersion: 1, entries })
      }
      await mkdir(directory, { recursive: true, mode: 0o700 })
      await assertNoSymlink(directory, true)
      await assertNoSymlink(file, false)
      const temporary = `${file}.${randomUUID().slice(0, 8)}.tmp`
      try {
        await writeFile(temporary, body, { mode: 0o600, flag: 'wx' })
        await renameWithRetry(temporary, file)
      } finally {
        await unlink(temporary).catch(() => {})
      }
      storageError = null
    }
    const persistIfDirty = async () => {
      if (!dirty) return
      const snapshotVersion = dirtyVersion
      await persist()
      if (dirtyVersion === snapshotVersion) dirty = false
    }
    const flush = () => {
      if (flushTimer) {
        clearTimeout(flushTimer)
        flushTimer = null
      }
      if (pendingMicroFlush) return pendingMicroFlush
      return enqueue(persistIfDirty)
    }
    const schedulePersist = () => {
      if (debounceMs > 0) {
        if (!flushTimer) {
          flushTimer = setTimeout(() => {
            flushTimer = null
            void enqueue(persistIfDirty)
          }, debounceMs)
          flushTimer.unref?.()
        }
        return queue
      }
      // 默认模式下按微任务合并同一事件循环内的并发 record()，降低全量 JSON 写盘放大，同时保持 await record() 强落盘语义
      if (!pendingMicroFlush) {
        pendingMicroFlush = Promise.resolve().then(() => {
          pendingMicroFlush = null
          return enqueue(persistIfDirty)
        })
      }
      return pendingMicroFlush
    }
    const report = (detailed) => ({
      schemaVersion: 1,
      region,
      provider,
      exportedAt: Date.now(),
      pluginVersion,
      environment: { platform: process.platform, arch: process.arch, nodeVersion: process.versions.node },
      privacy: {
        includesRawReplies: detailed && entries.some(entry => entry.sample),
        includesRequests: false,
        requestSamplesOnDisk: requestSamples,
        automaticUpload: false,
        ...extraReportPrivacy()
      },
      storageError,
      ...(sampleStorageError ? { sampleStorageError } : {}),
      entries: entries.map(entry => detailed ? { ...entry } : { ...buildSummary(entry), sampleAvailable: !!entry.sample })
    })
    const recordRequestSample = (sampleData) => {
      queue = queue.then(() => ready).then(async () => {
        if (!sampleData || typeof sampleData !== 'object') return
        if (storageError === 'LOG_UNSAFE_PATH') {
          const err = new Error('LOG_UNSAFE_PATH')
          err.code = 'LOG_UNSAFE_PATH'
          throw err
        }
        await assertNoSymlink(directory, true)
        await assertNoSymlink(requestsDir, true)
        await mkdir(requestsDir, { recursive: true, mode: 0o700 })
        await assertNoSymlink(directory, true)
        await assertNoSymlink(requestsDir, true)
        const safeSample = { ...sampleData }
        if (typeof safeSample.text === 'string') {
          // 按 UTF-8 字节安全截断（64 KiB），避免中文多字节字符撑破 128 KiB 门限或切出孤立 UTF-16 代理对
          const maskedBuf = Buffer.from(maskSampleSecrets(safeSample.text))
          safeSample.text = maskedBuf.length > 65536 ? sliceUtf8Head(maskedBuf, 65536) : maskedBuf.toString('utf8')
          safeSample.bytes = Buffer.byteLength(safeSample.text)
        }
        const serialized = JSON.stringify(safeSample)
        if (Buffer.byteLength(serialized) > 128 * 1024) {
          throw new Error('request sample too large')
        }
        const name = `${Date.now()}-${randomUUID().slice(0, 8)}.json`
        await writeFile(path.join(requestsDir, name), serialized, { mode: 0o600, flag: 'wx' })
        let names = []
        try { names = (await readdir(requestsDir)).filter((entry) => entry.endsWith('.json')).sort() } catch { names = [] }
        while (names.length > MAX_REQUEST_SAMPLES) {
          const oldest = names.shift()
          try { await unlink(path.join(requestsDir, oldest)) } catch { /* already gone */ }
        }
        requestSamples = names.length
        // 样本存储状态与主日志存储错误独立维护，避免样本写入成功掩盖主日志写错
        sampleStorageError = null
      }).catch((err) => { sampleStorageError = err?.code === 'LOG_UNSAFE_PATH' ? 'LOG_UNSAFE_PATH' : 'SAMPLE_WRITE_FAILED' })
      return queue
    }
    return {
      ready,
      status: () => ({
        entries: entries.length,
        failures: entries.filter(entry => entry.state === 'error' && !entry.controlClass).length,
        cancellations: entries.filter(entry => entry.controlClass === 'cancelled').length,
        offloads: entries.filter(entry => entry.controlClass === 'image-offload').length,
        samples: entries.filter(entry => entry.sample).length,
        captureArmed: armed,
        requestSamples,
        storageError,
        ...(sampleStorageError ? { sampleStorageError } : {}),
        maxEntries: MAX_ENTRIES,
        maxBytes: MAX_BYTES,
        sampleBytes: SAMPLE_BYTES
      }),
      recordRequestSample,
      arm() { armed = true },
      disarm() { armed = false },
      record(call, rawResult) {
        const capture = call.state === 'error' && !['ABORTED', 'IMAGE_OFFLOAD_REQUIRED'].includes(call.errorCode)
          && !String(call.errorCode || '').startsWith('QUOTA_') && armed
        if (capture) armed = false
        const entry = buildSummary({ ...call, pluginVersion })
        if (capture) { entry.captureAttempted = true; if (call.imageRequest !== true) entry.sample = sample(rawResult) }
        enqueue(async () => {
          entries.push(entry)
          entries = entries.slice(-MAX_ENTRIES)
          dirty = true
          dirtyVersion += 1
        })
        return schedulePersist()
      },
      flush,
      clear() {
        armed = false
        if (flushTimer) {
          clearTimeout(flushTimer)
          flushTimer = null
        }
        return enqueue(async () => {
          entries = []
          dirty = false
          dirtyVersion += 1
          await persist()
          try {
            const st = await assertNoSymlink(requestsDir, true)
            if (st) {
              const files = (await readdir(requestsDir)).filter((entry) => entry.endsWith('.json'))
              for (const name of files) {
                await unlink(path.join(requestsDir, name)).catch(() => {})
              }
            }
            requestSamples = 0
            sampleStorageError = null
          } catch (err) {
            sampleStorageError = err?.code === 'LOG_UNSAFE_PATH' ? 'LOG_UNSAFE_PATH' : 'SAMPLE_WRITE_FAILED'
          }
        })
      },
      async export(detailed = false) { await ready; await flush(); return structuredClone(report(detailed)) }
    }
  }

  return { diagnosticsDirectory, createDiagnosticsStore }
}

const REQUEST_DIAGNOSTIC_LIMITS = {
  messageCount: 1_000_000,
  toolCount: 100_000,
  promptBytes: 2_147_483_647,
  systemBytes: 2_147_483_647,
  messagesBytes: 2_147_483_647,
  toolsBytes: 2_147_483_647,
  schemaBytes: 2_147_483_647,
  envelopeOverheadBytes: 2_147_483_647,
  imageCount: 1_000_000,
  offloadedImageCount: 1_000_000,
  imageBytes: 2_147_483_647,
  imageBase64Bytes: 2_147_483_647,
  streamInputBytes: 2_147_483_647,
  cliInputBytes: 2_147_483_647,
  requestBytes: 2_147_483_647,
  requestLimitBytes: 2_147_483_647,
  inlineImageDataUriCount: 1_000_000,
  inlineImageDataUriChars: 2_147_483_647,
  trimmedToolMessages: 1_000_000,
  trimmedChars: 2_147_483_647
}

export const UUID_V4_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u

/**
 * 清洗异常或日志中附带的请求体积诊断，仅保留有限枚举及数值范围字段。
 */
export function sanitizeRequestDiagnostics(value) {
  if (!value || typeof value !== 'object') return {}
  const out = {}
  for (const [key, max] of Object.entries(REQUEST_DIAGNOSTIC_LIMITS)) {
    const n = value[key]
    if (Number.isSafeInteger(n) && n >= 0 && n <= max) out[key] = n
  }
  if (value.requestLimitStage === 'envelope' || value.requestLimitStage === 'cli-input') {
    out.requestLimitStage = value.requestLimitStage
  }
  return out
}

/**
 * 清洗系统提示改写审计计数，统一供双区诊断存储复用。
 */
export function sanitizeRewriteFacts(value) {
  if (!value || typeof value !== 'object') return undefined
  const result = {}
  if (typeof value.enabled === 'boolean') result.enabled = value.enabled
  for (const key of ['hits', 'residual']) {
    if (Number.isSafeInteger(value[key]) && value[key] >= 0) result[key] = value[key]
  }
  return Object.keys(result).length > 0 ? result : undefined
}

/**
 * 清洗模型响应诊断摘要（安全过滤 containerSummaries 中的 null/非对象损坏项，防止启动读盘崩溃）。
 */
export function sanitizeResponseSummary(value, { extraFacts = () => ({}), extraFlags = [] } = {}) {
  if (!value || typeof value !== 'object') return undefined
  const result = {
    ...extraFacts(value),
    ...diagNumeric(value, ['characters', 'bytes', 'completeContainers', 'toolCount', 'validProtocolCandidates', 'ignoredContainers', 'duplicateProtocolCandidates', 'openContainerDepth', 'finalResultCount'])
  }
  for (const key of ['inputType', 'valueType', 'textType', 'toolCallsType', 'reason']) {
    if (typeof value[key] === 'string') result[key] = diagLabel(value[key])
  }
  if (value.outputMode === 'native-json-schema') result.outputMode = 'native-json-schema'
  for (const key of ['hasText', 'hasToolCalls', ...extraFlags, 'containerSummariesTruncated', 'scanIncomplete', 'scanBroken', 'insideString', 'incompleteTailIgnored']) {
    if (typeof value[key] === 'boolean') result[key] = value[key]
  }
  result.normalizations = Array.isArray(value.normalizations) ? value.normalizations.slice(0, 16).map(diagLabel).filter(Boolean) : []
  if (Array.isArray(value.containerSummaries)) {
    result.containerSummaries = value.containerSummaries
      .slice(0, 12)
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        ...diagNumeric(item, ['characters', 'bytes', 'toolCount']),
        ...Object.fromEntries(['jsonValid', 'hasText', 'hasToolCalls'].filter((key) => typeof item[key] === 'boolean').map((key) => [key, item[key]])),
        ...Object.fromEntries(['valueType', 'textType', 'toolCallsType'].filter((key) => typeof item[key] === 'string').map((key) => [key, diagLabel(item[key])]))
      }))
  }
  return result
}
