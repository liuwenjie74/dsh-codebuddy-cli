import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { PLUGIN_VERSION } from '../shared/version.js'

const MAX_ENTRIES = 100
const MAX_BYTES = 2 * 1024 * 1024
const SAMPLE_BYTES = 256 * 1024
// Request samples are opt-in and system-scope only; keep the newest few and drop
// the rest so a long session can never grow them without bound.
const MAX_REQUEST_SAMPLES = 20
const MAX_DIAGNOSTIC_BYTES = 2_147_483_647
const number = (value) => Number.isFinite(value) && value >= 0 ? value : undefined
const label = (value) => typeof value === 'string' ? value.replace(/[^a-zA-Z0-9_.:/ -]/gu, '_').slice(0, 128) : undefined
const numeric = (value, keys) => Object.fromEntries(keys.filter(key => number(value?.[key]) !== undefined).map(key => [key, value[key]]))
const boundedInteger = (value, maximum) => Number.isSafeInteger(value) && value >= 0 && value <= maximum ? value : undefined
const PROCESS_NUMBER_LIMITS = {
  timeoutMs: 600_000, elapsedMs: 7_200_000, stdoutBytes: 64 * 1024 * 1024, stderrBytes: 1024 * 1024 * 1024,
  frameIndex: 1_000_000, frameBytes: 20 * 1024 * 1024, frameCount: 1_000_000, initCount: 1_000_000, resultCount: 1_000_000
}
const REQUEST_NUMBER_LIMITS = {
  messageCount: 1_000_000, toolCount: 100_000,
  promptBytes: MAX_DIAGNOSTIC_BYTES, systemBytes: MAX_DIAGNOSTIC_BYTES, messagesBytes: MAX_DIAGNOSTIC_BYTES,
  toolsBytes: MAX_DIAGNOSTIC_BYTES, schemaBytes: MAX_DIAGNOSTIC_BYTES, envelopeOverheadBytes: MAX_DIAGNOSTIC_BYTES,
  imageCount: 1_000_000, offloadedImageCount: 1_000_000,
  imageBytes: MAX_DIAGNOSTIC_BYTES, imageBase64Bytes: MAX_DIAGNOSTIC_BYTES,
  streamInputBytes: MAX_DIAGNOSTIC_BYTES, cliInputBytes: MAX_DIAGNOSTIC_BYTES,
  requestBytes: MAX_DIAGNOSTIC_BYTES, requestLimitBytes: MAX_DIAGNOSTIC_BYTES,
  inlineImageDataUriCount: 1_000_000, inlineImageDataUriChars: MAX_DIAGNOSTIC_BYTES
}
function boundedNumbers(value, limits) {
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(Object.entries(limits).flatMap(([key, maximum]) => {
    const safe = boundedInteger(value[key], maximum)
    return safe === undefined ? [] : [[key, safe]]
  }))
}
const safeEnums = {
  channel: new Set(['text-json', 'image-jsonl']),
  streamReason: new Set(['none', 'json-parse', 'frame-shape', 'duplicate-init', 'post-result-sequence', 'result-before-init', 'multiple-results', 'error-frame', 'permission-frame', 'missing-init', 'missing-result', 'nonzero-exit', 'deadline', 'first-byte-timeout', 'cancelled', 'output-too-large', 'spawn-error']),
  streamPhase: new Set(['await-init', 'after-init', 'after-result', 'draining', 'closed']),
  parseStage: new Set(['none', 'line', 'tail']),
  lastFrameClass: new Set(['none', 'system-init', 'system', 'assistant', 'result', 'error', 'control-request', 'other', 'malformed']),
  terminationInitiator: new Set(['none', 'adapter-error', 'adapter-drain', 'deadline', 'external-cancel', 'child-error', 'natural-close', 'spawn-error', 'caller', 'process', 'spawn', 'parser']),
  exitSignal: new Set(['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV', 'other']),
  structuredOutputType: new Set(['missing', 'null', 'object', 'array', 'string', 'number', 'boolean', 'undefined']),
  finalSubtypeClass: new Set(['missing', 'success', 'error', 'other']),
  noticeClass: new Set(['none', 'unclassified', 'tool-protocol', 'context-limit', 'insufficient-balance', 'authentication', 'access-denied', 'rate-limit', 'local-permission', 'network']),
  noticeSource: new Set(['none', 'stderr', 'stdout', 'assistant-text', 'error-frame', 'result-frame', 'mixed']),
  requestLimitStage: new Set(['envelope', 'cli-input'])
}
function fixedEnums(value, keys) {
  return Object.fromEntries(keys.filter(key => safeEnums[key]?.has(value?.[key])).map(key => [key, value[key]]))
}
export function sanitizeRequestDiagnostics(value) {
  if (!value || typeof value !== 'object') return {}
  return {
    ...boundedNumbers(value, REQUEST_NUMBER_LIMITS),
    ...fixedEnums(value, ['requestLimitStage'])
  }
}
function processSummary(value) {
  if (!value || typeof value !== 'object') return undefined
  return {
    ...boundedNumbers(value, PROCESS_NUMBER_LIMITS),
    ...(Number.isSafeInteger(value.exitCode) && value.exitCode >= -2147483648 && value.exitCode <= 4294967295 ? { exitCode: value.exitCode } : {}),
    ...fixedEnums(value, ['channel', 'streamReason', 'streamPhase', 'parseStage', 'lastFrameClass', 'terminationInitiator', 'exitSignal']),
    ...Object.fromEntries(['firstFinalSeen', 'closeObserved', 'deadlineReached'].filter(key => typeof value[key] === 'boolean').map(key => [key, value[key]]))
  }
}
function responseSummary(value) {
  if (!value || typeof value !== 'object') return undefined
  const result = numeric(value, ['characters', 'bytes', 'completeContainers', 'toolCount', 'validProtocolCandidates', 'ignoredContainers', 'duplicateProtocolCandidates', 'openContainerDepth', 'finalResultCount'])
  for (const key of ['inputType', 'valueType', 'textType', 'toolCallsType', 'reason']) if (typeof value[key] === 'string') result[key] = label(value[key])
  Object.assign(result, fixedEnums(value, ['structuredOutputType', 'finalSubtypeClass', 'noticeClass', 'noticeSource']))
  if (value.outputMode === 'native-json-schema') result.outputMode = 'native-json-schema'
  for (const key of ['hasText', 'hasToolCalls', 'hasStructuredOutput', 'resultTypeValid', 'containerSummariesTruncated', 'scanIncomplete', 'scanBroken', 'insideString', 'incompleteTailIgnored']) {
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
// sanitizeRequestDiagnostics() only carries whitelisted keys, so the per-call
// `rewrite: { enabled, hits, residual }` audit needs an explicit passthrough or
// the settings page could never show it on the International side.
function rewriteFacts(value) {
  if (!value || typeof value !== 'object') return undefined
  const result = {}
  if (typeof value.enabled === 'boolean') result.enabled = value.enabled
  for (const key of ['hits', 'residual']) {
    if (Number.isSafeInteger(value[key]) && value[key] >= 0) result[key] = value[key]
  }
  return Object.keys(result).length > 0 ? result : undefined
}
function summary(call) {
  return {
    id: typeof call.id === 'string' && /^[a-f0-9-]{36}$/u.test(call.id) ? call.id : randomUUID(),
    ...numeric(call, ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls']),
    ...(typeof call.accountId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(call.accountId) ? { accountId: call.accountId } : {}),
    state: call.state === 'success' ? 'success' : 'error', model: label(call.model), effort: label(call.effort),
    errorCode: label(call.errorCode), cliVersion: label(call.cliVersion), pluginVersion: label(call.pluginVersion),
    ...(call.captureAttempted === true ? { captureAttempted: true } : {}),
    ...(call.imageRequest === true ? { imageRequest: true } : {}),
    ...(call.errorCode === 'ABORTED' ? { controlClass: 'cancelled' } : call.errorCode === 'IMAGE_OFFLOAD_REQUIRED' ? { controlClass: 'image-offload' } : {}),
    ...(call.cancelled === true ? { cancelled: true } : {}),
    ...(boundedInteger(call.offloadImagesRequested, 1_000_000) > 0 ? { offloadImagesRequested: call.offloadImagesRequested } : {}),
    ...(boundedInteger(call.historyOffloadedImages, 1_000_000) > 0 ? { historyOffloadedImages: call.historyOffloadedImages } : {}),
    diagnostics: { ...sanitizeRequestDiagnostics(call.diagnostics), ...(rewriteFacts(call.diagnostics?.rewrite) ? { rewrite: rewriteFacts(call.diagnostics.rewrite) } : {}) },
    processDiagnostics: processSummary(call.processDiagnostics),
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
  return path.join(base, 'dsh-codebuddy-cli-intl', 'logs')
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
        ...(entry.state === 'error' && entry.imageRequest !== true && entry.sample && typeof entry.sample.head === 'string' ? { sample: {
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
    schemaVersion: 1, region: 'intl', provider: 'codebuddy-cli-intl', exportedAt: Date.now(), pluginVersion,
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
      if (capture) {
        entry.captureAttempted = true
        if (call.imageRequest !== true) entry.sample = sample(rawResult)
      }
      return enqueue(async () => { entries.push(entry); entries = entries.slice(-MAX_ENTRIES); await persist() })
    },
    clear() { armed = false; return enqueue(async () => { entries = []; await persist() }) },
    async export(detailed = false) { await ready; await queue; return structuredClone(report(detailed)) }
  }
}
