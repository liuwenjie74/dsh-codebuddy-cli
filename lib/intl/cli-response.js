import { CodeBuddyCliError, isRecord, unknownFailureMessage, failureNotice, finalResult, buildNoticePatterns } from '../shared/cli-response.js'

export { CodeBuddyCliError }

function withDiagnostics(error, diagnostics) {
  if (diagnostics) {
    const limits = {
      timeoutMs: 2_147_483_647, elapsedMs: 7_200_000, stdoutBytes: 64 * 1024 * 1024, stderrBytes: 1024 * 1024 * 1024,
      frameIndex: 1_000_000, frameBytes: 20 * 1024 * 1024, frameCount: 1_000_000, initCount: 1_000_000, resultCount: 1_000_000
    }
    const processDiagnostics = Object.fromEntries(Object.entries(limits).flatMap(([key, maximum]) => {
      const value = diagnostics[key]
      return Number.isSafeInteger(value) && value >= 0 && value <= maximum ? [[key, value]] : []
    }))
    if (Number.isSafeInteger(diagnostics.exitCode) && diagnostics.exitCode >= -2147483648 && diagnostics.exitCode <= 4294967295) {
      processDiagnostics.exitCode = diagnostics.exitCode
    }
    const enums = {
      channel: ['text-json', 'image-jsonl'],
      streamReason: ['none', 'json-parse', 'frame-shape', 'duplicate-init', 'post-result-sequence', 'result-before-init', 'multiple-results', 'error-frame', 'permission-frame', 'missing-init', 'missing-result', 'nonzero-exit', 'deadline', 'first-byte-timeout', 'cancelled', 'output-too-large', 'spawn-error'],
      streamPhase: ['await-init', 'after-init', 'after-result', 'draining', 'closed'],
      parseStage: ['none', 'line', 'tail'],
      lastFrameClass: ['none', 'system-init', 'system', 'assistant', 'result', 'error', 'control-request', 'other', 'malformed'],
      terminationInitiator: ['none', 'adapter-error', 'adapter-drain', 'deadline', 'external-cancel', 'child-error', 'natural-close', 'spawn-error', 'caller', 'parser', 'spawn', 'process'],
      exitSignal: ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV', 'other']
    }
    for (const [key, allowed] of Object.entries(enums)) if (allowed.includes(diagnostics[key])) processDiagnostics[key] = diagnostics[key]
    for (const key of ['firstFinalSeen', 'closeObserved', 'deadlineReached']) if (typeof diagnostics[key] === 'boolean') processDiagnostics[key] = diagnostics[key]
    error.processDiagnostics = processDiagnostics
  }
  return error
}

const NOTICE_SOURCE = new Set(['none', 'stderr', 'stdout', 'assistant-text', 'error-frame', 'result-frame', 'mixed'])

function structuredOutputFacts(document) {
  const hasStructuredOutput = Object.hasOwn(document, 'structured_output')
  const value = document.structured_output
  const structuredOutputType = !hasStructuredOutput ? 'missing'
    : value === null ? 'null'
      : Array.isArray(value) ? 'array'
        : typeof value === 'object' ? 'object' : typeof value
  const subtype = typeof document.subtype === 'string' ? document.subtype : undefined
  const finalSubtypeClass = subtype === undefined ? 'missing'
    : subtype === 'success' ? 'success'
      : subtype === 'error' || subtype.startsWith('error_') ? 'error' : 'other'
  return {
    hasStructuredOutput,
    structuredOutputType,
    resultTypeValid: document.type === undefined || document.type === 'result',
    finalSubtypeClass
  }
}

const CLASSES = {
  CLI_TOOL_PROTOCOL_ERROR: 'tool-protocol',
  CLI_INSUFFICIENT_BALANCE: 'insufficient-balance',
  CLI_CONTEXT_TOO_LARGE: 'context-limit',
  CLI_AUTH_REQUIRED: 'authentication',
  CLI_ACCESS_DENIED: 'access-denied',
  CLI_RATE_LIMITED: 'rate-limit',
  CLI_LOCAL_PERMISSION_DENIED: 'local-permission',
  CLI_NETWORK_ERROR: 'network'
}

const PATTERNS = buildNoticePatterns({
  authMessage: 'CodeBuddy CLI 登录鉴权失败（401）。请在官方 CLI 中执行 /login，选择 International Site 并完成登录，再刷新模型。程序版本检查通过不代表登录有效。',
  networkMessage: 'CodeBuddy CLI 网络连接失败（连接中断或 TLS 建立失败）。请检查到官方国际服务的网络或代理后重试；插件不会自动重试。',
  classes: CLASSES
})

export function cliOutputError(stdout = '', stderr = '', diagnostics, fallbackCode = 'CLI_OUTPUT_INVALID', fallbackMessage, sourceHint = 'stdout') {
  const clean = value => `${value ?? ''}`.replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, '')
  const cleanStderr = clean(stderr)
  const cleanStdout = clean(stdout)
  const notices = `${cleanStderr}\n${cleanStdout}`
  const match = PATTERNS.find(([pattern]) => pattern.test(notices))
  const code = match?.[1] ?? fallbackCode
  const message = match?.[2] ?? fallbackMessage ?? (cleanStdout.trim()
    ? 'CodeBuddy CLI 返回了非 JSON 输出。请查看诊断日志中的错误分类和输出字节数。'
    : 'CodeBuddy CLI 标准输出为空，未返回 JSON 结果。请查看诊断日志；版本检查通过不代表登录或模型调用成功。')
  const safeSourceHint = NOTICE_SOURCE.has(sourceHint) && sourceHint !== 'none' ? sourceHint : 'stdout'
  const noticeSource = !match ? cleanStderr.trim() ? 'stderr' : cleanStdout.trim() ? safeSourceHint : 'none'
    : match[0].test(cleanStderr) ? 'stderr'
      : match[0].test(cleanStdout) ? safeSourceHint : 'mixed'
  const error = new CodeBuddyCliError(code, message)
  error.responseDiagnostics = {
    outputMode: 'native-json-schema',
    reason: match ? 'cli-notice' : fallbackCode === 'CLI_TIMEOUT' ? 'deadline' : 'cli-output-invalid',
    noticeClass: match?.[3] ?? (cleanStderr.trim() || cleanStdout.trim() ? 'unclassified' : 'none'),
    noticeSource
  }
  return withDiagnostics(error, diagnostics)
}

function readResult(stdout, { stderr = '', processDiagnostics, native = false } = {}) {
  let document
  try { document = JSON.parse(stdout.trim()) } catch {
    throw cliOutputError(stdout, stderr, processDiagnostics)
  }
  const finalResultCount = native
    ? Array.isArray(document) ? document.filter(item => isRecord(item) && item.type === 'result').length
      : isRecord(document) && (document.type === undefined || document.type === 'result') ? 1 : 0
    : undefined
  document = finalResult(document, native, 'CodeBuddy CLI 未返回唯一的最终结果记录；未选择任何结果或交付工具。 [STRUCTURED_OUTPUT_INVALID:native-final-results]')
  if (!isRecord(document)) {
    const kind = document === null ? 'null' : Array.isArray(document) ? '数组' : typeof document
    const error = new CodeBuddyCliError('CLI_OUTPUT_INVALID', `CodeBuddy CLI 返回了 JSON ${kind}，插件无法识别其响应格式。`)
    if (native) error.responseDiagnostics = { outputMode: 'native-json-schema', finalResultCount }
    throw error
  }
  const subtype = typeof document.subtype === 'string' ? document.subtype : ''
  if (document.is_error === true || subtype === 'error' || subtype.startsWith('error_')) {
    const classified = cliOutputError(failureNotice(document), '', undefined, 'CLI_REQUEST_FAILED', undefined, 'result-frame')
    const knownFailure = classified.responseDiagnostics?.noticeClass && !['none', 'unknown', 'unclassified'].includes(classified.responseDiagnostics.noticeClass)
    const error = new CodeBuddyCliError(knownFailure ? classified.code : 'CLI_REQUEST_FAILED', knownFailure
      ? classified.message : unknownFailureMessage(document, subtype))
    if (document.usage && typeof document.usage === 'object') error.usage = document.usage
    if (document.modelUsage && typeof document.modelUsage === 'object') error.modelUsage = document.modelUsage
    error.responseDiagnostics = native
      ? {
          outputMode: 'native-json-schema', finalResultCount,
          ...structuredOutputFacts(document), ...classified.responseDiagnostics,
          reason: knownFailure ? 'cli-notice' : 'cli-request-failed'
        }
      : {
          ...classified.responseDiagnostics,
          reason: knownFailure ? 'cli-notice' : 'cli-request-failed'
        }
    throw error
  }
  const nativeFacts = native ? structuredOutputFacts(document) : undefined
  if (native && (!Object.hasOwn(document, 'structured_output') || document.structured_output === null
    || document.structured_output === undefined || (document.type !== undefined && document.type !== 'result'))) {
    const error = new CodeBuddyCliError('CLI_STRUCTURED_OUTPUT_MISSING', '官方国际版 CLI 未返回原生 structured_output 结果；未使用普通文本替代或交付工具。请检查 CLI 与模型支持情况，并查看插件故障指南。')
    error.usage = document.usage ?? {}
    if (document.modelUsage) error.modelUsage = document.modelUsage
    error.responseDiagnostics = { outputMode: 'native-json-schema', reason: 'native-structured-output-missing', finalResultCount, ...nativeFacts }
    Object.defineProperty(error, 'rawResult', { value: document.result })
    throw error
  }
  const result = document.structured_output ?? document.result
  if (result === undefined) throw new CodeBuddyCliError('CLI_RESULT_MISSING', 'CodeBuddy CLI 未返回最终模型结果。')
  return { result, usage: document.usage ?? {}, ...(document.modelUsage ? { modelUsage: document.modelUsage } : {}),
    ...(native ? { finalResultCount, responseDiagnostics: { outputMode: 'native-json-schema', reason: 'native-result', ...nativeFacts } } : {}) }
}

export function collectResult(stdout, options = {}) {
  try { return readResult(stdout, options) }
  catch (error) {
    if (error instanceof CodeBuddyCliError) withDiagnostics(error, options.processDiagnostics)
    throw error
  }
}

export function collectStructuredResult(stdout, options = {}) {
  return collectResult(stdout, { ...options, native: true })
}
