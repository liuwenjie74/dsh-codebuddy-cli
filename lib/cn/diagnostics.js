import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { processFacts, nativeFactSummary, requestBudgetFacts } from './diagnostic-facts.js'
import { PLUGIN_VERSION } from '../shared/version.js'

const MAX_ENTRIES = 100
const MAX_BYTES = 2 * 1024 * 1024
const SAMPLE_BYTES = 256 * 1024
// Request samples are opt-in and system-scope only; keep the newest few and drop
// the rest so a long session can never grow them without bound.
const MAX_REQUEST_SAMPLES = 20
const number = (value) => Number.isFinite(value) && value >= 0 ? value : undefined
const label = (value) => typeof value === 'string' ? value.replace(/[^a-zA-Z0-9_.:/ -]/gu, '_').slice(0, 128) : undefined
const numeric = (value, keys) => Object.fromEntries(keys.filter(key => number(value?.[key]) !== undefined).map(key => [key, value[key]]))
function responseSummary(value) {
  if (!value || typeof value !== 'object') return undefined
  const result = { ...nativeFactSummary(value), ...numeric(value, ['characters', 'bytes', 'completeContainers', 'toolCount', 'validProtocolCandidates', 'ignoredContainers', 'duplicateProtocolCandidates', 'openContainerDepth', 'finalResultCount']) }
  for (const key of ['inputType', 'valueType', 'textType', 'toolCallsType', 'reason']) if (typeof value[key] === 'string') result[key] = label(value[key])
  if (value.outputMode === 'native-json-schema') result.outputMode = 'native-json-schema'
  for (const key of ['hasText', 'hasToolCalls', 'containerSummariesTruncated', 'scanIncomplete', 'scanBroken', 'insideString', 'incompleteTailIgnored']) {
    if (typeof value[key] === 'boolean') result[key] = value[key]
  }
  result.normalizations = Array.isArray(value.normalizations) ? value.normalizations.slice(0, 16).map(label).filter(Boolean) : []
  if (Array.isArray(value.containerSummaries)) result.containerSummaries = value.containerSummaries.slice(0, 12).map(item => ({
    ...numeric(item, ['characters', 'bytes', 'toolCount']),
    ...Object.fromEntries(['jsonValid', 'hasText', 'hasToolCalls'].filter(key => typeof item[key] === 'boolean').map(key => [key, item[key]])),
    ...Object.fromEntries(['valueType', 'textType', 'toolCallsType'].filter(key => typeof item[key] === 'string').map(key => [key, label(item[key])]))
  }))
  return result
}
// summary() only carries whitelisted diagnostics keys, so without this the
// per-call `rewrite: { enabled, hits, residual }` audit would be dropped before
// the settings page could ever show it.
function rewriteFacts(value) {
  if (!value || typeof value !== 'object') return undefined
  const result = {}
  if (typeof value.enabled === 'boolean') result.enabled = value.enabled
  if (number(value.hits) !== undefined) result.hits = value.hits
  if (number(value.residual) !== undefined) result.residual = value.residual
  return Object.keys(result).length > 0 ? result : undefined
}
function summary(call) {
  return {
    id: typeof call.id === 'string' && /^[a-f0-9-]{36}$/u.test(call.id) ? call.id : randomUUID(),
    ...numeric(call, ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls']),
    state: call.state === 'success' ? 'success' : 'error', model: label(call.model), effort: label(call.effort),
    errorCode: label(call.errorCode), cliVersion: label(call.cliVersion), pluginVersion: label(call.pluginVersion),
    ...(typeof call.accountId === 'string' && /^[a-f0-9-]{36}$/u.test(call.accountId) ? { accountId: call.accountId } : {}),
    ...(call.captureAttempted === true ? { captureAttempted: true } : {}),
    ...(call.imageRequest === true ? { imageRequest: true } : {}),
    diagnostics: { ...numeric(call.diagnostics, ['messageCount', 'toolCount', 'promptBytes', 'systemBytes', 'messagesBytes', 'toolsBytes', 'imageCount', 'offloadedImageCount', 'imageBytes', 'imageBase64Bytes', 'inlineImageDataUriCount', 'inlineImageDataUriChars']), ...requestBudgetFacts(call.diagnostics), ...(rewriteFacts(call.diagnostics?.rewrite) ? { rewrite: rewriteFacts(call.diagnostics?.rewrite) } : {}) },
    processDiagnostics: processFacts(call.processDiagnostics),
    ...(call.errorCode === 'ABORTED' ? { controlClass: 'cancelled' } : call.errorCode === 'IMAGE_OFFLOAD_REQUIRED' ? {
      controlClass: 'image-offload', ...(Number.isSafeInteger(call.offloadImages) && call.offloadImages > 0 && call.offloadImages <= 2147483647 ? { offloadImages: call.offloadImages } : {}) } : {}),
    responseDiagnostics: responseSummary(call.responseDiagnostics)
  }
}
function maskSampleSecrets(text) {
  if (typeof text !== 'string' || !text) return text
  return text
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/giu, '$1[REDACTED]')
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}/gu, '[REDACTED_KEY]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,})\b/gu, '[REDACTED_KEY]')
    .replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/giu, '[REDACTED_DATA_URI]')
    .replace(/((?:["']?(?:access[_-]?token|refresh[_-]?token|api[_-]?key|password|secret)["']?)\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*')/giu, '$1"[REDACTED]"')
}
function sample(value) {
  if (value === undefined) return undefined
  let text
  try { text = typeof value === 'string' ? value : JSON.stringify(value) } catch { return undefined }
  if (typeof text !== 'string') return undefined
  const buffer = Buffer.from(text)
  // Preserve both ends for debugging missing endings and wrapper syntax.
  const truncated = buffer.length > SAMPLE_BYTES
  let headEnd = truncated ? SAMPLE_BYTES / 2 : buffer.length
  let tailStart = buffer.length - SAMPLE_BYTES / 2
  if (truncated) {
    while ((buffer[headEnd] & 0xc0) === 0x80) headEnd--
    while ((buffer[tailStart] & 0xc0) === 0x80) tailStart++
  }
  return { originalBytes: buffer.length, truncated,
    head: maskSampleSecrets(buffer.subarray(0, headEnd).toString('utf8')),
    ...(truncated ? { tail: maskSampleSecrets(buffer.subarray(tailStart).toString('utf8')) } : {}) }
}
export function diagnosticsDirectory() {
  const base = process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local')
    : process.platform === 'darwin' ? path.join(homedir(), 'Library', 'Application Support')
      : process.env.XDG_STATE_HOME || path.join(homedir(), '.local', 'state')
  return path.join(base, 'dsh-codebuddy-cli-cn', 'logs')
}

export function createDiagnosticsStore({ directory = diagnosticsDirectory(), pluginVersion = PLUGIN_VERSION } = {}) {
  const file = path.join(directory, 'diagnostics.json')
  const requestsDir = path.join(directory, 'requests')
  let entries = [], armed = false, storageError = null, pendingOversizedArchive = false, queue = Promise.resolve()
  let requestSamples = 0
  const assertNoSymlink = async (target, expectDir = false) => {
    try {
      const st = await lstat(target)
      if (st.isSymbolicLink() || (expectDir && !st.isDirectory()) || (!expectDir && !st.isFile())) {
        const err = new Error('LOG_UNSAFE_PATH')
        err.code = 'LOG_UNSAFE_PATH'
        throw err
      }
      return st
    } catch (err) {
      if (err?.code === 'ENOENT') return null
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
      entries = data.entries.slice(-MAX_ENTRIES).map(entry => ({ ...summary(entry),
        ...(entry.imageRequest !== true && entry.state === 'error' && entry.sample && typeof entry.sample.head === 'string' ? { sample: {
          originalBytes: number(entry.sample.originalBytes), truncated: entry.sample.truncated === true,
          head: maskSampleSecrets(entry.sample.head.slice(0, SAMPLE_BYTES)), ...(typeof entry.sample.tail === 'string' ? { tail: maskSampleSecrets(entry.sample.tail.slice(0, SAMPLE_BYTES / 2)) } : {})
        } } : {}) }))
    } catch (error) { if (error.code !== 'ENOENT') storageError = 'LOG_READ_FAILED' }
    try { requestSamples = (await readdir(requestsDir)).filter((entry) => entry.endsWith('.json')).length } catch { /* no request samples yet */ }
  })()
  const enqueue = (work) => {
    queue = queue.then(() => ready).then(work).catch(() => { storageError = 'LOG_WRITE_FAILED' })
    return queue
  }
  const persist = async () => {
    if (pendingOversizedArchive) {
      const archive = `${file}.oversized-${Date.now()}.bak`
      try { await rename(file, archive) } catch (err) { if (err?.code !== 'ENOENT') throw err }
      pendingOversizedArchive = false
      if (storageError === 'LOG_FILE_TOO_LARGE') storageError = null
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
      await rename(temporary, file)
    } finally {
      await unlink(temporary).catch(() => {})
    }
    storageError = null
  }
  const report = (detailed) => ({
    schemaVersion: 1, region: 'cn', provider: 'codebuddy-cli-cn', exportedAt: Date.now(), pluginVersion,
    environment: { platform: process.platform, arch: process.arch, nodeVersion: process.versions.node },
    privacy: { includesRawReplies: detailed && entries.some(entry => entry.sample), includesRequests: false, requestSamplesOnDisk: requestSamples, automaticUpload: false },
    storageError, entries: entries.map(entry => detailed ? { ...entry } : { ...summary(entry), sampleAvailable: !!entry.sample })
  })
  // Separate files, never merged into diagnostics.json: a sample holds the system
  // scope only (already redacted and size-capped by request-audit.js), so it must
  // stay separable and deletable. Atomic write, 0o600, newest MAX_REQUEST_SAMPLES.
  const recordRequestSample = (sample) => enqueue(async () => {
    if (!sample || typeof sample !== 'object') return
    await mkdir(requestsDir, { recursive: true, mode: 0o700 })
    await assertNoSymlink(requestsDir, true)
    const name = `${Date.now()}-${randomUUID().slice(0, 8)}.json`
    await writeFile(path.join(requestsDir, name), JSON.stringify(sample), { mode: 0o600, flag: 'wx' })
    let names = []
    try { names = (await readdir(requestsDir)).filter((entry) => entry.endsWith('.json')).sort() } catch { names = [] }
    while (names.length > MAX_REQUEST_SAMPLES) {
      const oldest = names.shift()
      try { await unlink(path.join(requestsDir, oldest)) } catch { /* already gone */ }
    }
    requestSamples = names.length
    storageError = null
  })
  return {
    ready,
    status: () => ({ entries: entries.length, failures: entries.filter(entry => entry.state === 'error' && !entry.controlClass).length,
      cancellations: entries.filter(entry => entry.controlClass === 'cancelled').length,
      offloads: entries.filter(entry => entry.controlClass === 'image-offload').length,
      samples: entries.filter(entry => entry.sample).length, captureArmed: armed, requestSamples, storageError, maxEntries: MAX_ENTRIES, maxBytes: MAX_BYTES, sampleBytes: SAMPLE_BYTES }),
    recordRequestSample,
    arm() { armed = true },
    disarm() { armed = false },
    record(call, rawResult) {
      // A quota failure carries no model payload, so it must not consume the single
      // armed request sample -- that one is reserved for a real reply.
      const capture = call.state === 'error' && !['ABORTED', 'IMAGE_OFFLOAD_REQUIRED'].includes(call.errorCode)
        && !String(call.errorCode || '').startsWith('QUOTA_') && armed
      if (capture) armed = false
      const entry = summary({ ...call, pluginVersion })
      if (capture) { entry.captureAttempted = true; if (call.imageRequest !== true) entry.sample = sample(rawResult) }
      return enqueue(async () => { entries.push(entry); entries = entries.slice(-MAX_ENTRIES); await persist() })
    },
    clear() { armed = false; return enqueue(async () => { entries = []; await persist() }) },
    async export(detailed = false) { await ready; await queue; return structuredClone(report(detailed)) }
  }
}
