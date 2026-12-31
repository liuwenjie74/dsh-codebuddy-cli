// 国际版诊断枚举与数值上限单一事实源，供 cli-response / cli-process / diagnostics 共享，避免白名单漂移。

export const boundedInteger = (value, maximum) => (
  Number.isSafeInteger(value) && value >= 0 && value <= maximum ? value : undefined
)

export const PROCESS_NUMBER_LIMITS = {
  timeoutMs: 2_147_483_647,
  elapsedMs: 7_200_000,
  firstByteMs: 7_200_000,
  stdoutBytes: 64 * 1024 * 1024,
  stderrBytes: 1024 * 1024 * 1024,
  frameIndex: 1_000_000,
  frameBytes: 20 * 1024 * 1024,
  frameCount: 1_000_000,
  initCount: 1_000_000,
  resultCount: 1_000_000
}

export const safeEnums = {
  channel: new Set(['text-json', 'image-jsonl']),
  streamReason: new Set([
    'none', 'json-parse', 'frame-shape', 'duplicate-init', 'post-result-sequence',
    'result-before-init', 'multiple-results', 'error-frame', 'permission-frame',
    'missing-init', 'missing-result', 'nonzero-exit', 'deadline', 'first-byte-timeout',
    'cancelled', 'output-too-large', 'spawn-error'
  ]),
  streamPhase: new Set(['await-init', 'after-init', 'after-result', 'draining', 'closed']),
  parseStage: new Set(['none', 'line', 'tail']),
  lastFrameClass: new Set(['none', 'system-init', 'system', 'assistant', 'result', 'error', 'control-request', 'other', 'malformed']),
  terminationInitiator: new Set([
    'none', 'adapter-error', 'adapter-drain', 'deadline', 'external-cancel',
    'child-error', 'natural-close', 'spawn-error', 'caller', 'process', 'spawn', 'parser'
  ]),
  exitSignal: new Set(['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV', 'other']),
  structuredOutputType: new Set(['missing', 'null', 'object', 'array', 'string', 'number', 'boolean', 'undefined']),
  finalSubtypeClass: new Set(['missing', 'success', 'error', 'other']),
  noticeClass: new Set(['none', 'unclassified', 'tool-protocol', 'context-limit', 'insufficient-balance', 'authentication', 'access-denied', 'rate-limit', 'local-permission', 'network']),
  noticeSource: new Set(['none', 'stderr', 'stdout', 'assistant-text', 'error-frame', 'result-frame', 'mixed']),
  requestLimitStage: new Set(['envelope', 'cli-input'])
}

export function boundedNumbers(value, limits = PROCESS_NUMBER_LIMITS) {
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(Object.entries(limits).flatMap(([key, maximum]) => {
    const safe = boundedInteger(value[key], maximum)
    return safe === undefined ? [] : [[key, safe]]
  }))
}

export function fixedEnums(value, keys) {
  return Object.fromEntries(keys.filter((key) => safeEnums[key]?.has(value?.[key])).map((key) => [key, value[key]]))
}

export function processFacts(value) {
  if (!value || typeof value !== 'object') return undefined
  return {
    ...boundedNumbers(value, PROCESS_NUMBER_LIMITS),
    ...(Number.isSafeInteger(value.exitCode) && value.exitCode >= -2147483648 && value.exitCode <= 4294967295 ? { exitCode: value.exitCode } : {}),
    ...fixedEnums(value, ['channel', 'streamReason', 'streamPhase', 'parseStage', 'lastFrameClass', 'terminationInitiator', 'exitSignal']),
    ...Object.fromEntries(['firstFinalSeen', 'closeObserved', 'deadlineReached'].filter((key) => typeof value[key] === 'boolean').map((key) => [key, value[key]]))
  }
}
