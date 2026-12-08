import { IncomingMessage } from 'node:http'

const HOST_SHAPE = /^(?:localhost|\[::1\]|127(?:\.\d{1,3}){3})(?::\d{1,5})?$/iu

function isLoopbackRemoteAddress(addr) {
  if (typeof addr !== 'string' || !addr) return false
  const clean = addr.trim().toLowerCase()
  return clean === '127.0.0.1' || clean === '::1' || clean === '::ffff:127.0.0.1' || /^127(?:\.\d{1,3}){3}$/u.test(clean) || /^::ffff:127(?:\.\d{1,3}){3}$/u.test(clean)
}

function normalizeHostPort(hostHeader, protocol = 'http:') {
  try {
    return new URL(`${protocol}//${hostHeader}`).host.toLowerCase()
  } catch {
    return String(hostHeader ?? '').toLowerCase()
  }
}

export function isLoopbackHost(hostHeader) {
  if (typeof hostHeader !== 'string' || hostHeader.length > 260 || !HOST_SHAPE.test(hostHeader)) return false
  try {
    const hostname = new URL(`http://${hostHeader}`).hostname.toLowerCase().replace(/^\[|\]$/gu, '')
    return hostname === 'localhost' || hostname === '::1' || /^127(?:\.\d{1,3}){3}$/u.test(hostname)
  } catch { return false }
}

export function trustedLocalRequest(req, mutation = false, options = {}) {
  // 当为真实 HTTP IncomingMessage、req 携带 socket 属性或启用严格校验时，强制核验本机回环网卡，防止反代或空地址绕过
  const hasSocketField = req !== null && typeof req === 'object' && 'socket' in req
  const isHttpMessage = req instanceof IncomingMessage
  const remoteAddr = req?.socket?.remoteAddress
  if (options.requireRemoteAddress === true || isHttpMessage || hasSocketField) {
    if (!isLoopbackRemoteAddress(remoteAddr)) return false
  }
  if (!isLoopbackHost(req?.headers?.host)) return false
  if (mutation && (req.headers['x-dsh-codebuddy-action'] !== '1'
    || req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')) return false
  const fetchSite = typeof req.headers?.['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'].trim().toLowerCase() : ''
  // GET 与写请求均拦截显式 cross-site 请求，写请求进一步限定仅允许 same-origin 或 none
  if (fetchSite === 'cross-site') return false
  if (mutation && fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false
  const origin = req.headers?.origin
  if (origin === undefined) return true
  try {
    const parsed = new URL(origin)
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !isLoopbackHost(parsed.host)) return false
    const serverProtocol = options.protocol || (req?.socket?.encrypted ? 'https:' : 'http:')
    const expectedHost = normalizeHostPort(req.headers.host, serverProtocol)
    return !mutation || (parsed.protocol === serverProtocol && parsed.host.toLowerCase() === expectedHost)
  } catch { return false }
}

export async function readLocalJson(req, maxBytes = 262144, invalidError = 'invalid-body', timeoutMs = 10000) {
  const chunks = []
  let total = 0
  let timedOut = false
  let timer = null
  const iterator = req[Symbol.asyncIterator]()
  const deadline = timeoutMs > 0
    ? new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        try { void iterator.return?.() } catch {}
        try { req.destroy?.() } catch {}
        reject(new Error('request-timeout'))
      }, timeoutMs)
      timer.unref?.()
    })
    : null
  try {
    while (true) {
      const next = deadline ? await Promise.race([iterator.next(), deadline]) : await iterator.next()
      if (next.done) break
      const chunk = next.value
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : ArrayBuffer.isView(chunk)
          ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
          : Buffer.from(String(chunk), 'utf8')
      total += buf.length
      if (total > maxBytes) {
        // 超限时立即停止迭代并销毁底层流，防止恶意大请求持续占用连接通道
        try { await iterator.return?.() } catch {}
        try { req.destroy?.() } catch {}
        throw new Error('request-too-large')
      }
      chunks.push(buf)
    }
  } catch (err) {
    if (timedOut) throw new Error('request-timeout')
    throw err
  } finally {
    if (timer) clearTimeout(timer)
  }
  let value
  try {
    value = JSON.parse(Buffer.concat(chunks, total).toString('utf8'))
  } catch {
    throw new Error(invalidError)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(invalidError)
  return value
}

export async function readAction(req, allowed = ['setup', 'refreshModels'], invalidError = 'invalid-body') {
  const action = (await readLocalJson(req, 2048, invalidError)).action
  if (!allowed.includes(action)) throw new Error('unknown-action')
  return action
}
