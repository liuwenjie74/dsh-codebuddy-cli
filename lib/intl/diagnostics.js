import { randomUUID } from 'node:crypto'
import { createDiagnosticsModule, diagLabel, diagNumeric, sanitizeRequestDiagnostics, sanitizeResponseSummary, sanitizeRewriteFacts, UUID_V4_RE } from '../shared/diagnostics.js'

export { sanitizeRequestDiagnostics }

const boundedInteger = (value, maximum) => Number.isSafeInteger(value) && value >= 0 && value <= maximum ? value : undefined
const PROCESS_NUMBER_LIMITS = {
  timeoutMs: 2_147_483_647, elapsedMs: 7_200_000, stdoutBytes: 64 * 1024 * 1024, stderrBytes: 1024 * 1024 * 1024,
  frameIndex: 1_000_000, frameBytes: 20 * 1024 * 1024, frameCount: 1_000_000, initCount: 1_000_000, resultCount: 1_000_000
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
function processSummary(value) {
  if (!value || typeof value !== 'object') return undefined
  return {
    ...boundedNumbers(value, PROCESS_NUMBER_LIMITS),
    ...(Number.isSafeInteger(value.exitCode) && value.exitCode >= -2147483648 && value.exitCode <= 4294967295 ? { exitCode: value.exitCode } : {}),
    ...fixedEnums(value, ['channel', 'streamReason', 'streamPhase', 'parseStage', 'lastFrameClass', 'terminationInitiator', 'exitSignal']),
    ...Object.fromEntries(['firstFinalSeen', 'closeObserved', 'deadlineReached'].filter(key => typeof value[key] === 'boolean').map(key => [key, value[key]]))
  }
}
function summary(call) {
  const rewrite = sanitizeRewriteFacts(call.diagnostics?.rewrite)
  return {
    id: typeof call.id === 'string' && /^[a-f0-9-]{36}$/u.test(call.id) ? call.id : randomUUID(),
    ...diagNumeric(call, ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls']),
    ...(typeof call.accountId === 'string' && UUID_V4_RE.test(call.accountId) ? { accountId: call.accountId } : {}),
    state: call.state === 'success' ? 'success' : 'error', model: diagLabel(call.model), effort: diagLabel(call.effort),
    errorCode: diagLabel(call.errorCode), cliVersion: diagLabel(call.cliVersion), pluginVersion: diagLabel(call.pluginVersion),
    ...(call.captureAttempted === true ? { captureAttempted: true } : {}),
    ...(call.imageRequest === true ? { imageRequest: true } : {}),
    ...(call.errorCode === 'ABORTED' ? { controlClass: 'cancelled' } : call.errorCode === 'IMAGE_OFFLOAD_REQUIRED' ? {
      controlClass: 'image-offload', ...(Number.isSafeInteger(call.offloadImages) && call.offloadImages > 0 && call.offloadImages <= 2147483647 ? { offloadImages: call.offloadImages } : {})
    } : {}),
    ...(call.cancelled === true ? { cancelled: true } : {}),
    ...(boundedInteger(call.offloadImagesRequested, 1_000_000) > 0 ? { offloadImagesRequested: call.offloadImagesRequested } : {}),
    ...(boundedInteger(call.historyOffloadedImages, 1_000_000) > 0 ? { historyOffloadedImages: call.historyOffloadedImages } : {}),
    diagnostics: { ...sanitizeRequestDiagnostics(call.diagnostics), ...(rewrite ? { rewrite } : {}) },
    processDiagnostics: processSummary(call.processDiagnostics),
    responseDiagnostics: sanitizeResponseSummary(call.responseDiagnostics, {
      extraFacts: (value) => fixedEnums(value, ['structuredOutputType', 'finalSubtypeClass', 'noticeClass', 'noticeSource']),
      extraFlags: ['hasStructuredOutput', 'resultTypeValid']
    })
  }
}

export const { diagnosticsDirectory, createDiagnosticsStore } = createDiagnosticsModule({
  region: 'intl',
  provider: 'codebuddy-cli-intl',
  dirName: 'dsh-codebuddy-cli-intl',
  buildSummary: summary
})
