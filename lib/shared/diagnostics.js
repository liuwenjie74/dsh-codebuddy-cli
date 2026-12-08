import { lstat, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { PLUGIN_VERSION } from './version.js'
import { renameWithRetry } from './atomic-fs.js'

const MAX_ENTRIES = 100
const MAX_BYTES = 2 * 1024 * 1024
const SAMPLE_BYTES = 256 * 1024
const MAX_REQUEST_SAMPLES = 20

export const diagNumber = (value) => Number.isFinite(value) && value >= 0 ? value : undefined
export const diagLabel = (value) => typeof value === 'string' ? value.replace(/[^a-zA-Z0-9_.:/ -]/gu, '_').slice(0, 128) : undefined
export const diagNumeric = (value, keys) => Object.fromEntries(keys.filter(key => diagNumber(value?.[key]) !== undefined).map(key => [key, value[key]]))

const PEM_BEGIN_RE = /^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/u
const PEM_END_RE = /^-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----/u

/**
 * 严格 O(N) 单趟扫描脱敏 PEM 私钥块（含可选未闭合头/尾），彻底消除重复 BEGIN 导致的 O(N^2) 回溯。
 */
export function redactPemPrivateKeys(text, { allowUnclosed = true } = {}) {
  if (typeof text !== 'string' || !text.includes('PRIVATE KEY')) return text
  const parts = []
  let cursor = 0
  let firstBeginHandled = false
  // 若文本开头存在无对应 BEGIN 的残余 END 尾块，先脱敏至该 END 结束
  if (allowUnclosed) {
    const firstBegin = text.indexOf('-----BEGIN ')
    const firstEnd = text.indexOf('-----END ')
    if (firstEnd !== -1 && (firstBegin === -1 || firstEnd < firstBegin)) {
      const mEnd = PEM_END_RE.exec(text.slice(firstEnd, firstEnd + 70))
      if (mEnd) {
        parts.push('[REDACTED_PRIVATE_KEY]')
        cursor = firstEnd + mEnd[0].length
      }
    }
  }
  while (cursor < text.length) {
    const beginIdx = text.indexOf('-----BEGIN ', cursor)
    if (beginIdx === -1) {
      parts.push(text.slice(cursor))
      break
    }
    const mBegin = PEM_BEGIN_RE.exec(text.slice(beginIdx, beginIdx + 72))
    if (!mBegin) {
      parts.push(text.slice(cursor, beginIdx + 11))
      cursor = beginIdx + 11
      continue
    }
    parts.push(text.slice(cursor, beginIdx))
    let searchFrom = beginIdx + mBegin[0].length
    let matchedEndAfter = -1
    while (searchFrom < text.length) {
      const endIdx = text.indexOf('-----END ', searchFrom)
      if (endIdx === -1) break
      const mEnd = PEM_END_RE.exec(text.slice(endIdx, endIdx + 70))
      if (mEnd) {
        matchedEndAfter = endIdx + mEnd[0].length
        break
      }
      searchFrom = endIdx + 9
    }
    if (matchedEndAfter !== -1) {
      parts.push('[REDACTED_PRIVATE_KEY]')
      cursor = matchedEndAfter
      firstBeginHandled = true
    } else if (allowUnclosed) {
      parts.push('[REDACTED_PRIVATE_KEY]')
      cursor = text.length
      firstBeginHandled = true
    } else {
      // 不脱敏未闭合块时后续已不存在任何合法 END，直接拼接余下原文并在 O(N) 内结束
      parts.push(text.slice(beginIdx))
      cursor = text.length
      break
    }
  }
  return firstBeginHandled || parts.length > 1 ? parts.join('') : text
}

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
    if (typeof text !== 'string' || !text) return text
    let output = text
    // 先用 O(N) 线性扫描处理 PEM 私钥块，所有正则均限制为线性无回溯模式，杜绝大样本 ReDoS
    if (output.includes('PRIVATE KEY')) {
      output = redactPemPrivateKeys(output, { allowUnclosed: true })
    }
    output = output
      .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/giu, '$1[REDACTED]')
      .replace(/\b(Basic\s+)[A-Za-z0-9+/]+=*/giu, '$1[REDACTED]')
    if (output.includes('eyJ')) {
      output = output.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu, '[REDACTED_JWT]')
    }
    output = output
      .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}/gu, '[REDACTED_KEY]')
      .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/gu, '[REDACTED_KEY]')
    if (output.includes('://')) {
      output = output.replace(/\b((?:https?|socks5h?|socks4a?|ftp|wss?):\/\/)([^/\s:@"'<>]{1,128}(?::[^/\s@"'<>]{1,256})?)@/giu, '$1[REDACTED]@')
    }
    if (output.includes('=') && (output.includes('?') || output.includes('&'))) {
      output = output.replace(/([?&](?:access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|token|secret|password|passwd|auth|signature|sig)=)[^&\s"'<>]+/giu, '$1[REDACTED]')
    }
    if (output.includes(';base64,')) {
      output = output.replace(/data:[a-z0-9.+-]{1,32}\/[a-z0-9.+-]{1,64};base64,[A-Za-z0-9+/=]+/giu, '[REDACTED_DATA_URI]')
    }
    // 兼容普通 JSON 与转义 JSON（\"access_token\":\"...\"），并覆盖协议请求头、密钥键名与单引号转义；跳过已脱敏占位符
    return output
      .replace(/((?:\\?["']?(?:access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|x-refresh-token|x-access-token|x-api-key|authorization|client[_-]?secret|private[_-]?key|session[_-]?token|id[_-]?token|password|secret)\\?["']?)\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|\[REDACTED)(?:\\"(?:[^"\\\r\n]|\\(?!").)*\\"|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|[^\s,;"'}\]]+)/giu, '$1"[REDACTED]"')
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
    // 超大文本保留重叠安全边际脱敏后再截断，兼顾防跨界泄露与 CPU 上限
    const headMasked = Buffer.from(maskSampleSecrets(sliceUtf8Head(rawBuffer, half + MASK_MARGIN_BYTES)))
    const tailMasked = Buffer.from(maskSampleSecrets(sliceUtf8Tail(rawBuffer, half + MASK_MARGIN_BYTES)))
    return {
      originalBytes,
      truncated: true,
      head: sliceUtf8Head(headMasked, half),
      tail: sliceUtf8Tail(tailMasked, half)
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
    let entries = [], armed = false, storageError = null, sampleStorageError = null, pendingOversizedArchive = false, pendingCorruptArchive = false, queue = Promise.resolve()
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
    const ready = (async () => {
      try {
        await assertNoSymlink(directory, true)
        const st = await assertNoSymlink(file, false)
        if (!st) return
        if (st.size > MAX_BYTES) { storageError = 'LOG_FILE_TOO_LARGE'; pendingOversizedArchive = true; return }
        const data = JSON.parse(await readFile(file, 'utf8'))
        if (!Array.isArray(data.entries)) throw Error('shape')
        entries = data.entries.slice(-MAX_ENTRIES).map(entry => ({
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
      } catch (error) {
        if (error?.code === 'LOG_UNSAFE_PATH') {
          // 符号链接路径必须保持拒写状态，严禁误判为损坏文件执行归档覆盖
          storageError = 'LOG_UNSAFE_PATH'
        } else if (error?.code === 'LOG_INVALID_TYPE') {
          // 非符号链接但目录/文件类型不匹配（如路径被普通文件占用）时不得归档
          storageError = 'LOG_READ_FAILED'
        } else if (error?.code !== 'ENOENT') {
          storageError = 'LOG_READ_FAILED'
          pendingCorruptArchive = true
        }
      }
      try { requestSamples = (await readdir(requestsDir)).filter((entry) => entry.endsWith('.json')).length } catch { /* no request samples yet */ }
    })()
    const enqueue = (work) => {
      queue = queue.then(() => ready).then(work).catch((err) => {
        storageError = err?.code === 'LOG_UNSAFE_PATH' ? 'LOG_UNSAFE_PATH' : 'LOG_WRITE_FAILED'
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
      }).catch(() => { sampleStorageError = 'SAMPLE_WRITE_FAILED' })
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
          } catch {
            sampleStorageError = 'SAMPLE_WRITE_FAILED'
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
  inlineImageDataUriChars: 2_147_483_647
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
