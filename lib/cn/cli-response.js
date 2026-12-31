import { processFacts, nativeResultFacts } from './diagnostic-facts.js'
import { CodeBuddyCliError, attachRawResult, isRecord, isErrorResultFrame, buildCliFrameError, finalResult, buildNoticePatterns, stripAnsi } from '../shared/cli-response.js'

export { CodeBuddyCliError }

function withDiagnostics(error, diagnostics) {
  if (diagnostics) error.processDiagnostics = processFacts(diagnostics)
  return error
}

const CLASSES = {
  CLI_TOOL_PROTOCOL_ERROR: 'tool-protocol',
  CLI_INSUFFICIENT_BALANCE: 'balance',
  CLI_CONTEXT_TOO_LARGE: 'context',
  CLI_AUTH_REQUIRED: 'auth',
  CLI_ACCESS_DENIED: 'access',
  CLI_RATE_LIMITED: 'rate-limit',
  CLI_LOCAL_PERMISSION_DENIED: 'local-permission',
  CLI_NETWORK_ERROR: 'network'
}

const PATTERNS = buildNoticePatterns({
  authMessage: 'CodeBuddy CLI 登录鉴权失败（401）。请在官方 CLI 中执行 /login 重新登录，再刷新模型。程序版本检查通过不代表登录有效。',
  networkMessage: 'CodeBuddy CLI 网络连接失败（连接中断或 TLS 建立失败）。请检查到官方服务的网络或代理后重试；插件不会自动重试。',
  classes: CLASSES
})

export function cliOutputError(stdout = '', stderr = '', diagnostics, fallbackCode = 'CLI_OUTPUT_INVALID', fallbackMessage, sourceHint = 'stdout') {
  const cleanStderr = stripAnsi(stderr), cleanStdout = stripAnsi(stdout), notices = `${cleanStderr}\n${cleanStdout}`
  const match = PATTERNS.find(([pattern]) => pattern.test(notices))
  const code = match?.[1] ?? fallbackCode
  const message = match?.[2] ?? fallbackMessage ?? (cleanStdout.trim()
    ? 'CodeBuddy CLI 返回了非 JSON 输出。请查看诊断日志中的错误分类和输出字节数。'
    : 'CodeBuddy CLI 标准输出为空，未返回 JSON 结果。请查看诊断日志；版本检查通过不代表登录或模型调用成功。')
  const error = withDiagnostics(new CodeBuddyCliError(code, message), diagnostics)
  const safeSource = ['stdout', 'stderr', 'mixed', 'error-frame', 'assistant-notice', 'final-result'].includes(sourceHint) ? sourceHint : 'stdout'
  const noticeSource = !match ? 'none' : match[0].test(cleanStderr) ? 'stderr' : match[0].test(cleanStdout) ? safeSource : 'mixed'
  error.responseDiagnostics = { noticeClass: match ? CLASSES[code] : 'unknown', noticeSource }
  if (code === 'CLI_OUTPUT_INVALID') attachRawResult(error, stdout)
  return error
}

function readResult(stdout, { stderr = '', processDiagnostics, native = false } = {}) {
  let document
  try { document = JSON.parse(stdout.trim()) } catch {
    throw cliOutputError(stdout, stderr, processDiagnostics)
  }
  document = finalResult(document, native, undefined, stdout)
  if (!isRecord(document)) {
    const kind = document === null ? 'null' : Array.isArray(document) ? '数组' : typeof document
    const error = attachRawResult(new CodeBuddyCliError('CLI_OUTPUT_INVALID', `CodeBuddy CLI 返回了 JSON ${kind}，插件无法识别其响应格式。`), stdout)
    if (native) error.responseDiagnostics = { outputMode: 'native-json-schema', reason: 'cli-output-invalid' }
    throw error
  }
  const facts = native ? nativeResultFacts(document) : undefined
  if (isErrorResultFrame(document)) {
    throw buildCliFrameError(document, {
      stderr,
      classifyPrimary: (notice) => cliOutputError(notice, '', undefined, 'CLI_REQUEST_FAILED', undefined, 'final-result'),
      classifyNotice: (out, err) => cliOutputError(out, err, undefined, 'CLI_REQUEST_FAILED'),
      isKnownNotice: (err) => err.responseDiagnostics.noticeClass !== 'unknown',
      buildDiagnostics: ({ classified, source }) => ({ ...facts, ...classified.responseDiagnostics, noticeSource: source })
    })
  }
  if (native && (!Object.hasOwn(document, 'structured_output') || document.structured_output === null
    || document.structured_output === undefined || (document.type !== undefined && document.type !== 'result'))) {
    const error = new CodeBuddyCliError('CLI_STRUCTURED_OUTPUT_MISSING', '官方 CLI 未返回原生 structured_output 结果；未使用普通文本替代或交付工具。请确认 CLI、模型支持和 StructuredOutput 配置，查看插件故障指南。')
    error.usage = document.usage ?? {}
    if (document.modelUsage) error.modelUsage = document.modelUsage
    error.responseDiagnostics = { ...facts, outputMode: 'native-json-schema', reason: 'native-structured-output-missing' }
    Object.defineProperty(error, 'rawResult', { value: document.result })
    throw error
  }
  const result = document.structured_output ?? document.result
  if (result === undefined) throw new CodeBuddyCliError('CLI_RESULT_MISSING', 'CodeBuddy CLI 未返回最终模型结果。')
  return { result, usage: document.usage ?? {}, ...(facts ? { responseDiagnostics: facts } : {}), ...(document.modelUsage ? { modelUsage: document.modelUsage } : {}) }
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
