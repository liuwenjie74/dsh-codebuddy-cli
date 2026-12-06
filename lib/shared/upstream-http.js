// 上游官方 HTTP 接口共享原语：统一 UA、头净化、带超时信号合成、2 MiB 响应限流解析与计费通用头构造。
// 供 quota-client.js 与 checkin-client.js 共同复用，避免两份模块重复维护产生漂移。

export const LOGIN_UA = 'CLI/2.63.2 CodeBuddy/2.63.2'
export const BILLING_UA = 'WorkBuddy/2.63.2'
export const REQUEST_TIMEOUT_MS = 20000
export const MAX_UPSTREAM_JSON_BYTES = 2 * 1024 * 1024

/**
 * 清理 HTTP 请求头值中的控制字符，防止头注入。
 */
export function cleanHeaderValue(value) {
  return String(value ?? '').replace(/[\x00-\x1f\x7f]/gu, '').trim()
}

/**
 * 构造统一格式的可降级失败结果对象。
 */
export function upstreamFailure(code, message, extra = {}) {
  return { ok: false, code, message: String(message ?? '').slice(0, 300), ...extra }
}

/**
 * 构造带超时的 fetch AbortSignal 参数对象；兼容不支持 AbortSignal.any 的 Node 环境。
 */
export function timedSignal(signal, timeoutMs = REQUEST_TIMEOUT_MS) {
  const hasTimeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
  if (signal && hasTimeout && typeof AbortSignal.any === 'function') {
    return { signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) }
  }
  if (signal && typeof AbortController === 'function') {
    const controller = new AbortController()
    const onAbort = () => controller.abort(signal.reason)
    if (signal.aborted) {
      controller.abort(signal.reason)
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort)
        const err = new Error('request timeout')
        err.name = 'TimeoutError'
        controller.abort(err)
      }, timeoutMs)
      timer.unref?.()
      controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    }
    return { signal: controller.signal }
  }
  return signal ? { signal } : hasTimeout ? { signal: AbortSignal.timeout(timeoutMs) } : {}
}

/**
 * 限制上游直连响应的最大读取字节（默认 2 MiB），防止异常超大响应耗尽内存。
 */
export async function readBoundedJson(response, maxBytes = MAX_UPSTREAM_JSON_BYTES) {
  let text = ''
  try {
    if (response?.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      const chunks = []
      let total = 0
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          return { status: Number(response?.status) || 0, body: null, text: 'response-too-large' }
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
      }
      text = Buffer.concat(chunks, total).toString('utf8')
    } else if (typeof response?.text === 'function') {
      text = await response.text()
      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        return { status: Number(response?.status) || 0, body: null, text: 'response-too-large' }
      }
    }
  } catch { text = '' }
  let body = null
  try { body = JSON.parse(text) } catch { body = null }
  return { status: Number(response?.status) || 0, body, text }
}

/**
 * 构造官方计费与签到共用的请求头。
 */
export function buildBillingHeaders(endpoints, accessToken, account = {}, { includeUserId = false } = {}) {
  const headers = {
    Authorization: 'Bearer ' + cleanHeaderValue(accessToken),
    'Content-Type': 'application/json',
    Accept: 'application/json, text/plain, */*',
    'X-Requested-With': 'XMLHttpRequest',
    'X-CodeBuddy-Request': '1',
    'X-Domain': cleanHeaderValue(account.domain) || endpoints.chatBase.replace(/^https:\/\//u, ''),
    'X-Product': 'SaaS',
    'X-Product-Code': endpoints.productCode,
    'User-Agent': BILLING_UA
  }
  if (includeUserId) {
    const uid = cleanHeaderValue(account.uid)
    if (uid) headers['X-User-Id'] = uid
  }
  const enterpriseId = cleanHeaderValue(account.enterpriseId)
  if (enterpriseId) {
    headers['X-Enterprise-Id'] = enterpriseId
    headers['X-Tenant-Id'] = enterpriseId
  } else {
    headers['X-No-Enterprise-Id'] = '1'
  }
  return headers
}
