export class CodeBuddyCliError extends Error {
  constructor(code, message, { requestId, offloadImages } = {}) {
    const id = typeof requestId === 'string' && /^[a-f0-9-]{36}$/u.test(requestId) ? requestId : undefined
    super(id ? `${message} [diagnostic-id:${id}]` : message)
    this.name = 'CodeBuddyCliError'
    this.code = code
    const status = {
      CLI_CONTEXT_TOO_LARGE: 400,
      CLI_AUTH_REQUIRED: 401,
      CLI_INSUFFICIENT_BALANCE: 402,
      CLI_ACCESS_DENIED: 403,
      CLI_RATE_LIMITED: 429
    }[code]
    const count = code === 'IMAGE_OFFLOAD_REQUIRED' && Number.isSafeInteger(offloadImages) && offloadImages > 0
      ? offloadImages
      : undefined
    this.failure = Object.freeze({
      code,
      message: this.message,
      ...(id ? { requestId: id } : {}),
      ...(status ? { status } : {}),
      ...(count ? { offloadImages: count } : {})
    })
  }
}

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 清除终端输出中的 ANSI 转义控制序列，供双区错误分类器复用。
 */
export function stripAnsi(value) {
  return `${value ?? ''}`.replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, '')
}

/**
 * 从 JSONL 流式 error 帧中提取统一格式的状态码与错误文本，供 CN/INTL 双区复用。
 */
export function extractFrameErrorNotice(frame) {
  const detail = typeof frame?.error === 'string'
    ? frame.error
    : typeof frame?.error?.message === 'string'
      ? frame.error.message
      : ''
  const status = [frame?.status, frame?.error?.status]
    .map((value) => String(value ?? ''))
    .find((value) => ['400', '401', '402', '403', '429', '502'].includes(value))
  return `${status ? `HTTP ${status} ` : ''}${detail}`
}

/**
 * 仅在原始文本非空时以不可枚举属性挂载 rawResult，供开启 armCapture 的详细诊断采集，
 * 避免原始内容泄露至 error.message、Object.keys(error)、JSON.stringify(error) 或普通日志。
 */
export function attachRawResult(error, rawText) {
  if (error && typeof rawText === 'string' && rawText.length > 0) {
    Object.defineProperty(error, 'rawResult', { value: rawText })
  }
  return error
}

export function isErrorResultFrame(document) {
  const subtype = typeof document?.subtype === 'string' ? document.subtype : ''
  return document?.is_error === true || document?.type === 'error' || subtype === 'error' || subtype.startsWith('error_')
}

/**
 * 双区共享的 CLI 错误帧分类流程：执行主文案分类、stderr 二次分类回落、
 * usage/modelUsage 透传以及区域诊断字段合并。
 */
export function buildCliFrameError(document, {
  stderr = '',
  classifyNotice,
  isKnownNotice,
  classifyPrimary = (notice) => classifyNotice('', notice),
  buildDiagnostics
}) {
  const subtype = typeof document?.subtype === 'string' ? document.subtype : ''
  const notice = failureNotice(document)
  let classified = classifyPrimary(notice)
  let knownFailure = Boolean(isKnownNotice(classified))
  let source = knownFailure ? 'final-result' : 'none'
  if (!knownFailure && typeof stderr === 'string' && stderr.trim()) {
    const stderrClassified = classifyNotice('', stderr)
    if (isKnownNotice(stderrClassified)) {
      classified = stderrClassified
      knownFailure = true
      source = 'stderr'
    }
  }
  const error = new CodeBuddyCliError(
    knownFailure ? classified.code : 'CLI_REQUEST_FAILED',
    knownFailure ? classified.message : unknownFailureMessage(document, subtype)
  )
  if (document?.usage && typeof document.usage === 'object') error.usage = document.usage
  if (document?.modelUsage && typeof document.modelUsage === 'object') error.modelUsage = document.modelUsage
  error.responseDiagnostics = buildDiagnostics({ classified, knownFailure, source, document, subtype })
  return error
}

export function unknownFailureMessage(document, subtype) {
  const facts = []
  if (/^[A-Za-z0-9_.-]{1,40}$/u.test(subtype)) facts.push(`subtype=${subtype}`)
  const code = [document.error_code, document.error?.code, document.code]
    .find(value => (typeof value === 'string' && /^[A-Za-z0-9_.-]{1,32}$/u.test(value))
      || (typeof value === 'number' && Number.isFinite(value)))
  if (code !== undefined) facts.push(`error_code=${code}`)
  const detail = facts.length ? `（${facts.join('，')}）` : ''
  return `CodeBuddy CLI 请求失败${detail}；CLI 没有给出可读原因，常见原因是本次对话超过模型输入上下文上限，也可能是登录状态或模型权限异常。请新建对话或压缩历史后重试，必要时查看官方 CLI 日志。`
}

export function failureNotice(document) {
  const parts = []
  const collect = (value, depth = 0) => {
    if (typeof value === 'string') {
      if (value) parts.push(value.slice(0, 4096))
      return
    }
    if (Array.isArray(value)) {
      if (depth >= 2) return
      for (const item of value.slice(0, 8)) collect(item, depth + 1)
      return
    }
    if (!isRecord(value) || depth >= 2) return
    for (const key of ['message', 'error', 'detail', 'details', 'description', 'code']) collect(value[key], depth + 1)
  }
  collect(document.error)
  collect(document.message)
  collect(document.result)
  collect(document.errors)
  collect(document.errors_info)
  const infoStatuses = Array.isArray(document.errors_info)
    ? document.errors_info.slice(0, 8).map(item => isRecord(item) ? item.status : undefined)
    : []
  const status = [document.status, document.error?.status, document.result?.status, ...infoStatuses]
    .map(value => String(value ?? ''))
    .find(value => value === '400' || value === '401' || value === '402' || value === '403' || value === '429' || value === '502')
  const lines = []
  const seen = new Set()
  const addLine = (line) => {
    const text = String(line ?? '').trim()
    if (!text || seen.has(text)) return
    seen.add(text)
    lines.push(text)
  }
  for (const part of parts) {
    for (const sub of String(part).split(/\r?\n/u)) {
      const trimmed = sub.trim()
      if (!trimmed) continue
      if (status) addLine(`HTTP ${status} ${trimmed}`)
      addLine(trimmed)
    }
  }
  if (status && lines.length === 0) addLine(`HTTP ${status}`)
  return lines.join('\n')
}

export function finalResult(document, native = false, nonUniqueMessage = 'CLI 未返回唯一的最终结果记录；未选择最后一份或交付工具。 [STRUCTURED_OUTPUT_INVALID:native-final-results]', rawSource = '') {
  if (!Array.isArray(document)) return document
  if (native) {
    const finals = document.filter(item => isRecord(item) && item.type === 'result')
    if (finals.length !== 1) {
      if (finals.length === 0) {
        const errors = document.filter(item => isRecord(item) && (item.type === 'error' || item.is_error === true))
        if (errors.length > 0) return errors[errors.length - 1]
      }
      const error = new CodeBuddyCliError('STRUCTURED_OUTPUT_INVALID', nonUniqueMessage)
      error.responseDiagnostics = { outputMode: 'native-json-schema', reason: 'native-final-results', finalResultCount: finals.length }
      Object.defineProperty(error, 'rawResult', { value: finals.map(item => item.structured_output ?? item.result) })
      throw error
    }
    return finals[0]
  }
  let fallbackError = null
  for (let index = document.length - 1; index >= 0; index -= 1) {
    const item = document[index]
    if (!isRecord(item)) continue
    if (item.type === 'result' || item.structured_output !== undefined || item.result !== undefined) {
      return item
    }
    if (!fallbackError && (item.type === 'error' || item.is_error === true)) {
      fallbackError = item
    }
  }
  if (fallbackError) return fallbackError
  let serialized = ''
  if (typeof rawSource === 'string' && rawSource.length > 0) serialized = rawSource
  else { try { serialized = JSON.stringify(document) } catch {} }
  throw attachRawResult(new CodeBuddyCliError('CLI_OUTPUT_INVALID', 'CodeBuddy CLI 返回了 JSON 数组，但其中没有最终结果记录。'), serialized)
}

export function buildNoticePatterns({ authMessage, networkMessage, classes }) {
  return [
    [/^\s*(?:Error:\s*)?Tool [A-Za-z0-9_.:-]+ not found in agent cli\.?\s*$/imu,
      'CLI_TOOL_PROTOCOL_ERROR', '模型把 DSH 工具误当成 CLI 原生工具调用，未交付本次工具请求。请保留诊断 ID 并重试；若重复出现，请反馈插件日志。', classes.CLI_TOOL_PROTOCOL_ERROR],
    [/^\s*(?:(?:API\s+)?Error:\s*)?(?:HTTP\s+)?402\b[^\r\n]*(?:insufficient[ _-]balance|balance[ _-]insufficient)/imu,
      'CLI_INSUFFICIENT_BALANCE', 'CodeBuddy 官方服务返回余额不足（402）。请在官方账户套餐与用量页面核对额度和模型权限；插件不会切换账号或模型。', classes.CLI_INSUFFICIENT_BALANCE],
    [/^\s*(?:(?:API\s+)?Error:\s*)?(?:HTTP\s+)?400\b[^\r\n]*(?:prompt\s+(?:is\s+)?too\s+long|context\s+(?:length|window)\s+(?:is\s+)?too\s+long|tokens?\s*>\s*[\d,]+\s+maximum)/imu,
      'CLI_CONTEXT_TOO_LARGE', '本次对话超过模型输入上下文上限（400）。请缩短历史、改用 DSH 图片附件，或新建对话并附上必要摘要；不要连续重试同一份过长请求。', classes.CLI_CONTEXT_TOO_LARGE],
    [/prompt\s+is\s+too\s+long\b[^\r\n]*\btokens?\s*>\s*[\d,]+\s+maximum/iu,
      'CLI_CONTEXT_TOO_LARGE', '本次对话超过模型输入上下文上限（CLI 报告 prompt is too long）。请新建对话或压缩历史后重试；不要连续重试同一份过长请求。', classes.CLI_CONTEXT_TOO_LARGE],
    [/^\s*(?:(?:API\s+)?Error:\s*)?(?:HTTP\s+)?401\b[^\r\n]*(?:authentication required|unauthorized|sign in|login)/imu,
      'CLI_AUTH_REQUIRED', authMessage, classes.CLI_AUTH_REQUIRED],
    [/^\s*(?:(?:API\s+)?Error:\s*)?(?:HTTP\s+)?403\b[^\r\n]*(?:forbidden|access denied|permission)/imu,
      'CLI_ACCESS_DENIED', 'CodeBuddy CLI 服务拒绝访问（403）。请检查账号及模型权限。', classes.CLI_ACCESS_DENIED],
    [/^\s*(?:(?:API\s+)?Error:\s*)?(?:HTTP\s+)?429\b[^\r\n]*(?:rate|limit|too many)/imu,
      'CLI_RATE_LIMITED', 'CodeBuddy CLI 请求受到频率限制（429）。请稍后重试；插件不会自动重试。', classes.CLI_RATE_LIMITED],
    [/^\s*(?:Error:\s*)?(?:EPERM|EACCES):\s*(?:operation not permitted|permission denied)/imu,
      'CLI_LOCAL_PERMISSION_DENIED', 'CodeBuddy CLI 无法访问本机文件或目录（权限不足）。请检查当前用户对 CLI 配置和缓存目录的访问权限。', classes.CLI_LOCAL_PERMISSION_DENIED],
    [/^\s*(?:(?:API\s+)?Error:\s*)?(?:(?:HTTP\s+)?502\b[^\r\n]*(?:Socket is closed|安全连接建立失败|Client network socket disconnected before secure TLS connection was established)|(?:(?:read|write|connect)\s+)?(?:ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND)\b|Socket is closed\b|Client network socket disconnected before secure TLS connection was established\b)/imu,
      'CLI_NETWORK_ERROR', networkMessage, classes.CLI_NETWORK_ERROR]
  ]
}
