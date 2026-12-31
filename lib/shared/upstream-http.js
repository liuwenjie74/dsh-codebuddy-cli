// 上游官方 HTTP 接口共享原语：统一 UA、头净化、带超时信号合成、2 MiB 响应限流解析与计费通用头构造。
// 供 quota-client.js 与 checkin-client.js 共同复用，避免两份模块重复维护产生漂移。

import { redactCommonSecrets } from './redact.js'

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
 * 构造统一格式的可降级失败结果对象：先对原始上游错误摘要执行通用凭据脱敏再截断，避免暴露令牌或 Cookie。
 */
export function upstreamFailure(code, message, extra = {}) {
  const raw = String(message ?? '').slice(0, 4096)
  const sanitized = raw ? redactCommonSecrets(raw, { mode: 'sample' }) : ''
  return { ok: false, code, message: sanitized.slice(0, 300), ...extra }
}

/**
 * 创建带超时及显式清理回调的 AbortSignal 句柄，防止绑定长寿命 signal 时泄漏定时器与监听。
 */
export function timedSignalHandle(signal, timeoutMs = REQUEST_TIMEOUT_MS) {
  const hasTimeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
  if (signal && hasTimeout && typeof AbortSignal.any === 'function') {
    return { signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]), cleanup: () => {} }
  }
  if (signal && typeof AbortController === 'function') {
    const controller = new AbortController()
    const onAbort = () => controller.abort(signal.reason)
    let timer = null
    const cleanup = () => {
      if (timer) { clearTimeout(timer); timer = null }
      signal.removeEventListener('abort', onAbort)
    }
    if (signal.aborted) {
      controller.abort(signal.reason)
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
      timer = setTimeout(() => {
        timer = null
        signal.removeEventListener('abort', onAbort)
        const err = new Error('request timeout')
        err.name = 'TimeoutError'
        controller.abort(err)
      }, timeoutMs)
      timer.unref?.()
      controller.signal.addEventListener('abort', cleanup, { once: true })
    }
    return { signal: controller.signal, cleanup }
  }
  return {
    signal: signal ?? (hasTimeout ? AbortSignal.timeout(timeoutMs) : undefined),
    cleanup: () => {}
  }
}

export function timedSignal(signal, timeoutMs = REQUEST_TIMEOUT_MS) {
  const handle = timedSignalHandle(signal, timeoutMs)
  return handle.signal ? { signal: handle.signal } : {}
}

/**
 * 封装带超时清理的 fetch 请求：无论请求成功或失败均在 finally 释放计时器与信号监听。
 */
export async function timedFetch(fetchImpl, url, init = {}, { signal, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const handle = timedSignalHandle(signal ?? init.signal, timeoutMs)
  try {
    return await fetchImpl(url, { ...init, ...(handle.signal ? { signal: handle.signal } : {}) })
  } finally {
    handle.cleanup()
  }
}

/**
 * 限制上游直连响应的最大读取字节（默认 2 MiB）并附加读体超时与 AbortSignal 取消保护，防止异常超大或挂起响应耗尽内存/连接。
 */
export async function readBoundedJson(response, maxBytes = MAX_UPSTREAM_JSON_BYTES, { timeoutMs = REQUEST_TIMEOUT_MS, signal } = {}) {
  const makeAbortError = () => {
    const err = new Error('aborted')
    err.name = 'AbortError'
    return err
  }
  if (signal?.aborted) {
    if (typeof response?.body?.cancel === 'function') {
      void Promise.resolve(response.body.cancel()).catch(() => {})
    }
    throw makeAbortError()
  }
  let text = ''
  let readError = ''
  let timer = null
  const deadlineAt = timeoutMs > 0 ? Date.now() + timeoutMs : 0
  const withBodyGuards = (promise, onAbortAction) => {
    if (signal?.aborted) {
      try { onAbortAction?.() } catch {}
      return Promise.reject(makeAbortError())
    }
    const racers = [promise]
    let onAbort = null
    if (signal && typeof signal.addEventListener === 'function') {
      racers.push(new Promise((_, reject) => {
        onAbort = () => {
          try { onAbortAction?.() } catch {}
          reject(makeAbortError())
        }
        signal.addEventListener('abort', onAbort, { once: true })
      }))
    }
    if (timeoutMs > 0) {
      const remainingMs = deadlineAt - Date.now()
      if (remainingMs <= 0) {
        if (onAbort) signal?.removeEventListener?.('abort', onAbort)
        const err = new Error('response body timeout')
        err.name = 'TimeoutError'
        return Promise.reject(err)
      }
      racers.push(new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error('response body timeout')
          err.name = 'TimeoutError'
          reject(err)
        }, remainingMs)
        timer.unref?.()
      }))
    }
    return Promise.race(racers).finally(() => {
      if (timer) { clearTimeout(timer); timer = null }
      if (onAbort) signal?.removeEventListener?.('abort', onAbort)
    })
  }
  try {
    if (response?.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      const chunks = []
      let total = 0
      const cancelReader = async () => {
        let cancelTimer = null
        try {
          await Promise.race([
            Promise.resolve().then(() => reader.cancel()).catch(() => {}),
            new Promise((resolve) => {
              cancelTimer = setTimeout(resolve, 1000)
              cancelTimer.unref?.()
            })
          ])
        } finally {
          if (cancelTimer) clearTimeout(cancelTimer)
        }
      }
      const triggerCancel = () => { void Promise.resolve().then(() => reader.cancel()).catch(() => {}) }
      try {
        while (true) {
          if (signal?.aborted) {
            await cancelReader()
            throw makeAbortError()
          }
          const { value, done } = await withBodyGuards(reader.read(), triggerCancel)
          if (signal?.aborted) {
            await cancelReader()
            throw makeAbortError()
          }
          if (done) break
          // 统一转为独立 Buffer 拷贝并校验字节长度，避免非 TypedArray 导致 NaN 或共享大 ArrayBuffer 阻碍回收
          const buf = Buffer.isBuffer(value)
            ? Buffer.from(value)
            : ArrayBuffer.isView(value)
              ? Buffer.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
              : Buffer.from(String(value ?? ''), 'utf8')
          total += buf.length
          if (total > maxBytes) {
            await cancelReader()
            return { status: Number(response?.status) || 0, body: null, text: 'response-too-large', readError: 'response-too-large' }
          }
          chunks.push(buf)
        }
        text = Buffer.concat(chunks, total).toString('utf8')
      } catch (streamErr) {
        await cancelReader()
        throw streamErr
      } finally {
        if (timer) { clearTimeout(timer); timer = null }
        try { reader.releaseLock() } catch {}
      }
    } else if (typeof response?.text === 'function') {
      text = await withBodyGuards(response.text())
      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        return { status: Number(response?.status) || 0, body: null, text: 'response-too-large', readError: 'response-too-large' }
      }
    }
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw err
    readError = String(err?.message || 'response read failed').slice(0, 200)
    text = ''
  } finally {
    if (timer) { clearTimeout(timer); timer = null }
  }
  let body = null
  try { body = JSON.parse(text) } catch { body = null }
  return { status: Number(response?.status) || 0, body, text, ...(readError ? { readError } : {}) }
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
