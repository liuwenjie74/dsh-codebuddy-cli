import { randomUUID } from 'node:crypto'
import { createDiagnosticsModule, diagLabel, diagNumeric } from '../shared/diagnostics.js'

const MAX_DIAGNOSTIC_BYTES = 2_147_483_647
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
  const result = diagNumeric(value, ['characters', 'bytes', 'completeContainers', 'toolCount', 'validProtocolCandidates', 'ignoredContainers', 'duplicateProtocolCandidates', 'openContainerDepth', 'finalResultCount'])
  for (const key of ['inputType', 'valueType', 'textType', 'toolCallsType', 'reason']) if (typeof value[key] === 'string') result[key] = diagLabel(value[key])
  Object.assign(result, fixedEnums(value, ['structuredOutputType', 'finalSubtypeClass', 'noticeClass', 'noticeSource']))
  if (value.outputMode === 'native-json-schema') result.outputMode = 'native-json-schema'
  for (const key of ['hasText', 'hasToolCalls', 'hasStructuredOutput', 'resultTypeValid', 'containerSummariesTruncated', 'scanIncomplete', 'scanBroken', 'insideString', 'incompleteTailIgnored']) {
    if (typeof value[key] === 'boolean') result[key] = value[key]
  }
  result.normalizations = Array.isArray(value.normalizations) ? value.normalizations.slice(0, 16).map(diagLabel).filter(Boolean) : []
  if (Array.isArray(value.containerSummaries)) result.containerSummaries = value.containerSummaries.slice(0, 12).map(item => ({
    ...diagNumeric(item, ['characters', 'bytes', 'toolCount']),
    ...Object.fromEntries(['jsonValid', 'hasText', 'hasToolCalls'].filter(key => typeof item[key] === 'boolean').map(key => [key, item[key]])),
    ...Object.fromEntries(['valueType', 'textType', 'toolCallsType'].filter(key => typeof item[key] === 'string').map(key => [key, diagLabel(item[key])]))
  }))
  return result
}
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
    ...diagNumeric(call, ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls']),
    ...(typeof call.accountId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(call.accountId) ? { accountId: call.accountId } : {}),
    state: call.state === 'success' ? 'success' : 'error', model: diagLabel(call.model), effort: diagLabel(call.effort),
    errorCode: diagLabel(call.errorCode), cliVersion: diagLabel(call.cliVersion), pluginVersion: diagLabel(call.pluginVersion),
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

export const { diagnosticsDirectory, createDiagnosticsStore } = createDiagnosticsModule({
  region: 'intl',
  provider: 'codebuddy-cli-intl',
  dirName: 'dsh-codebuddy-cli-intl',
  buildSummary: summary
})
