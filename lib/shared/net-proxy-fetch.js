import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import { SENSITIVE_REDIRECT_HEADER, isPrivateOrLoopbackHost, isPrivateOrDnsReboundHost, redactProxyUrl, validProxyUrl } from './net-ssrf.js'
import { attachTunnelConsumer, openProxyTunnel } from './net-tunnel.js'

// Network capability facts: what proxy and custom CA the running process actually
// has, so "why does the outbound request fail" becomes diagnosable instead of a
// guess. This module performs NO network I/O on startup and stores nothing.
const PROXY_KEYS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5
const MAX_PROBE_HEADER_BYTES = 16 * 1024
const MAX_PROXY_RESPONSE_BYTES = 8 * 1024 * 1024
const DEFAULT_PROXY_FETCH_TIMEOUT_MS = 30000
const PROBE_TARGETS = {
  cn: 'https://www.codebuddy.cn',
  intl: 'https://www.codebuddy.ai'
}
const endpointOf = redactProxyUrl

export function networkFacts(env = process.env) {
  const key = PROXY_KEYS.find(name => typeof env?.[name] === 'string' && env[name].trim())
  const caFile = typeof env?.NODE_EXTRA_CA_CERTS === 'string' ? env.NODE_EXTRA_CA_CERTS.trim() : ''
  const [majorRaw = '0', minorRaw = '0'] = String(process.versions.node ?? '').split('.')
  return {
    // Empty string means "no proxy configured", never "unknown".
    proxy: key ? endpointOf(env[key]) : '',
    proxyFrom: key || '',
    caFile,
    // Node >= 24 (and backported Node 22.18+) needs this flag before built-in fetch honours the proxy vars.
    envProxyEnabled: String(env?.NODE_USE_ENV_PROXY ?? '') === '1',
    nodeMajor: Number(majorRaw) || 0,
    nodeMinor: Number(minorRaw) || 0
  }
}

// A short honest verdict: configured, configured-but-inert, or absent.
export function networkVerdict(facts, { explicitProxy = false } = {}) {
  if (!facts || typeof facts !== 'object') return 'unknown'
  // 插件显式配置代理时走自研代理隧道（不依赖 NODE_USE_ENV_PROXY）
  if (explicitProxy) return 'proxy-active'
  if (facts.proxy) {
    const supportsEnvProxy = facts.nodeMajor >= 24 || (facts.nodeMajor === 22 && Number(facts.nodeMinor) >= 18)
    return supportsEnvProxy && facts.envProxyEnabled ? 'proxy-active' : 'proxy-inert'
  }
  return facts.caFile ? 'ca-only' : 'direct'
}

function probeViaProxy(targetUrl, proxyUrl, timeoutMs, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('aborted')
      err.name = 'AbortError'
      return reject(err)
    }
    const target = new URL(targetUrl)
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return reject(new Error(`unsupported target protocol: ${target.protocol}`))
    }
    const host = target.hostname
    const hostHeader = target.host
    const bareHost = host.replace(/^\[|\]$/gu, '')
    const port = Number(target.port) || (target.protocol === 'https:' ? 443 : 80)
    const path = (target.pathname || '/') + (target.search || '')
    let settled = false
    let rawTunnelSocket = null
    let activeSocket = null
    const finish = (err, val) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      // 无论成功或失败均销毁底层探测连接，杜绝探测结束后的 socket 句柄泄漏
      try { activeSocket?.destroy() } catch {}
      try { rawTunnelSocket?.destroy() } catch {}
      if (err) {
        reject(err)
      } else {
        resolve(val)
      }
    }
    const onAbort = () => {
      const err = new Error('aborted')
      err.name = 'AbortError'
      finish(err)
    }
    const hasTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0
    const timer = hasTimeout ? setTimeout(() => {
      const err = new Error('proxy probe timeout')
      err.name = 'TimeoutError'
      finish(err)
    }, timeoutMs) : null
    timer?.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
    openProxyTunnel({ proxyUrl, targetHost: host, targetPort: port, timeoutMs: hasTimeout ? timeoutMs : 0, signal })
      .then((rawSocket) => {
        rawTunnelSocket = rawSocket
        if (!attachTunnelConsumer(rawSocket, (err) => finish(err))) return
        if (settled) { try { rawSocket.destroy() } catch {}; return }
        const tlsTarget = net.isIP(bareHost) ? { host: bareHost } : { servername: bareHost }
        const conn = target.protocol === 'https:'
          ? tls.connect({ socket: rawSocket, ...tlsTarget }, () => {
              if (settled) return
              conn.write(`HEAD ${path} HTTP/1.1\r\nHost: ${hostHeader}\r\nConnection: close\r\n\r\n`)
            })
          : rawSocket
        activeSocket = conn
        if (target.protocol !== 'https:') {
          conn.write(`HEAD ${path} HTTP/1.1\r\nHost: ${hostHeader}\r\nConnection: close\r\n\r\n`)
        }
        let buf = ''
        let bufBytes = 0
        conn.setEncoding('utf8')
        conn.on('data', (chunk) => {
          bufBytes += Buffer.byteLength(chunk, 'utf8')
          if (bufBytes > MAX_PROBE_HEADER_BYTES) {
            try { conn.destroy() } catch {}
            return finish(new Error('proxy probe header too large'))
          }
          buf += chunk
          const m = /^HTTP\/\d\.\d\s+(\d{3})/u.exec(buf)
          if (m) {
            try { conn.destroy() } catch {}
            finish(null, { status: Number(m[1]) })
          }
        })
        conn.once('error', (err) => finish(err))
        conn.once('end', () => {
          const m = /^HTTP\/\d\.\d\s+(\d{3})/u.exec(buf)
          if (m) finish(null, { status: Number(m[1]) })
          else finish(new Error('empty response from target via proxy'))
        })
        if (typeof conn.resume === 'function') conn.resume()
      })
      .catch((err) => finish(err))
  })
}

export async function probeRegionConnectivity({ region = 'intl', timeoutMs = 5000, fetchImpl = fetch, env = process.env, proxyUrl = '', targetUrl = '' } = {}) {
  const key = region === 'intl' ? 'intl' : 'cn'
  const target = String(targetUrl || '').trim() || PROBE_TARGETS[key]
  const cleanProxy = String(proxyUrl ?? '').trim()
  const envProxyKey = PROXY_KEYS.find(name => typeof env?.[name] === 'string' && env[name].trim())
  const envProxyUrl = envProxyKey ? env[envProxyKey].trim() : ''
  const effectiveEnv = cleanProxy ? { ...env, HTTPS_PROXY: cleanProxy } : env
  const facts = networkFacts(effectiveEnv)
  const cleanProxyValid = Boolean(cleanProxy) && validProxyUrl(cleanProxy)
  // 未显式配置插件代理但系统环境变量存在合法代理且 Node 未启用 env 代理时，保持与 CLI 子进程一致走代理隧道探测
  const useEnvProxyFallback = !cleanProxy && Boolean(envProxyUrl) && !facts.envProxyEnabled && fetchImpl === fetch && validProxyUrl(envProxyUrl)
  const activeProxy = cleanProxy || (useEnvProxyFallback ? envProxyUrl : '')
  const network = { ...facts, verdict: networkVerdict(facts, { explicitProxy: cleanProxyValid }) }
  const startedAt = Date.now()
  if (cleanProxy && !validProxyUrl(cleanProxy)) {
    return {
      ok: false,
      region: key,
      target,
      status: 0,
      elapsedMs: 0,
      code: 'PROXY_URL_INVALID',
      message: '代理地址格式不合法，请填写 http://、https://、socks5:// 或 socks5h:// 地址。',
      network,
      viaProxy: endpointOf(cleanProxy)
    }
  }
  const boundedTimeout = Math.max(1000, Math.min(15000, Number(timeoutMs) || 5000))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), boundedTimeout)
  timer.unref?.()
  try {
    let response
    if (activeProxy && fetchImpl === fetch) {
      if (!validProxyUrl(activeProxy)) {
        return {
          ok: false,
          region: key,
          target,
          status: 0,
          elapsedMs: Math.max(0, Date.now() - startedAt),
          code: 'PROXY_URL_INVALID',
          message: '代理地址格式不合法，请填写 http://、https://、socks5:// 或 socks5h:// 地址。',
          network,
          viaProxy: endpointOf(activeProxy)
        }
      }
      response = await probeViaProxy(target, activeProxy, boundedTimeout, controller.signal)
    } else {
      response = await fetchImpl(target, {
        method: 'HEAD',
        cache: 'no-store',
        redirect: 'manual',
        signal: controller.signal
      })
    }
    const elapsedMs = Math.max(0, Date.now() - startedAt)
    const status = Number(response?.status) || 0
    if (status === 0 || status >= 500) {
      return {
        ok: false,
        region: key,
        target,
        status,
        elapsedMs,
        code: 'PROBE_FAILED',
        message: status >= 500 ? `代理或上游网关返回异常状态 HTTP ${status}` : '未收到有效 HTTP 状态响应',
        network,
        viaProxy: activeProxy ? endpointOf(activeProxy) : ''
      }
    }
    return { ok: true, region: key, target, status, elapsedMs, code: '', message: '', network, viaProxy: activeProxy ? endpointOf(activeProxy) : '' }
  } catch (error) {
    const elapsedMs = Math.max(0, Date.now() - startedAt)
    const timedOut = controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError'
    const rawMsg = String(error?.cause?.code || error?.code || error?.message || '')
      .replace(/((?:https?|socks5h?|socks4a?|ftp|wss?):\/\/)([^/\s:@"'<>]{1,128}(?::[^/\s@"'<>]{1,256})?)@/giu, '$1[REDACTED]@')
    const rawReason = rawMsg.replace(/[^a-zA-Z0-9_.:/ -]/gu, ' ').trim().slice(0, 120)
    return {
      ok: false,
      region: key,
      target,
      status: 0,
      elapsedMs,
      code: timedOut ? 'PROBE_TIMEOUT' : 'PROBE_FAILED',
      message: timedOut
        ? (key === 'intl' ? '连接国际站超时，请切换代理节点、开启 TUN 模式或检查代理地址。' : '连接国内官方服务超时，请检查本地网络或代理配置。')
        : (rawReason || '网络连接失败，请检查网络或代理设置。'),
      network,
      viaProxy: activeProxy ? endpointOf(activeProxy) : ''
    }
  } finally {
    clearTimeout(timer)
  }
}

function singleProxiedRequest(cleanProxy, url, { method, headers, body, signal, timeoutMs = DEFAULT_PROXY_FETCH_TIMEOUT_MS, maxResponseBytes = MAX_PROXY_RESPONSE_BYTES }) {
  return new Promise((resolve, reject) => {
    const target = new URL(String(url))
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return reject(new Error(`unsupported target protocol: ${target.protocol}`))
    }
    if (signal?.aborted) {
      const err = new Error('aborted')
      err.name = 'AbortError'
      return reject(err)
    }
    const targetPort = Number(target.port) || (target.protocol === 'https:' ? 443 : 80)
    const bareHost = target.hostname.replace(/^\[|\]$/gu, '')
    let settled = false
    let innerReq = null
    let tunnelSocket = null
    const cleanup = () => {
      if (fallbackTimer) clearTimeout(fallbackTimer)
      signal?.removeEventListener('abort', onAbort)
    }
    const finish = (err, val) => {
      if (settled) return
      settled = true
      cleanup()
      try { tunnelSocket?.destroy() } catch {}
      if (err) reject(err)
      else resolve(val)
    }
    const onAbort = () => {
      try { innerReq?.destroy() } catch {}
      const err = new Error('aborted')
      err.name = 'AbortError'
      finish(err)
    }
    const fallbackTimer = timeoutMs > 0 ? setTimeout(() => {
      try { innerReq?.destroy() } catch {}
      const err = new Error('proxy request timeout')
      err.name = 'TimeoutError'
      finish(err)
    }, timeoutMs) : null
    fallbackTimer?.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
    const reqHeaders = { ...(headers || {}) }
    if (!Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'host')) {
      // 使用 target.host 保留公网 IPv6 字面量方括号与非默认端口（RFC 7230 §5.4）
      reqHeaders.Host = target.host
    }
    if (!Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'accept-encoding')) {
      reqHeaders['Accept-Encoding'] = 'identity'
    }
    if (body && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')) {
      reqHeaders['Content-Length'] = String(Buffer.byteLength(body))
    }
    openProxyTunnel({ proxyUrl: cleanProxy, targetHost: target.hostname, targetPort, timeoutMs, signal })
      .then((socket) => {
        if (settled) {
          tunnelHandoffStateCleanup(socket)
          return
        }
        tunnelSocket = socket
        if (!attachTunnelConsumer(socket, (err) => finish(err))) return
        const transport = target.protocol === 'https:' ? https : http
        const tlsTarget = net.isIP(bareHost) ? { host: bareHost } : { servername: bareHost }
        // 严禁同时传 agent: false：Node.js 遇到 agent: false 会新建默认 Agent 并静默忽略 createConnection，导致请求绕过代理隧道直接裸连目标
        innerReq = transport.request({
          host: bareHost,
          port: targetPort,
          ...tlsTarget,
          path: (target.pathname || '/') + (target.search || ''),
          method,
          headers: reqHeaders,
          createConnection: () => (target.protocol === 'https:'
            ? tls.connect({ socket, ...tlsTarget })
            : socket)
        }, (innerRes) => {
          const chunks = []
          let totalBytes = 0
          innerRes.on('data', (c) => {
            if (settled) return
            const buf = Buffer.isBuffer(c) ? c : Buffer.from(c)
            totalBytes += buf.length
            if (totalBytes > maxResponseBytes) {
              try { innerReq.destroy() } catch {}
              return finish(new Error(`proxy response too large (> ${maxResponseBytes} bytes)`))
            }
            chunks.push(buf)
          })
          innerRes.once('error', (err) => finish(err))
          innerRes.once('close', () => {
            if (!innerRes.complete) finish(new Error('proxy response truncated'))
          })
          innerRes.once('end', () => {
            let rawBuf = null
            let decodedText = null
            const readBuffer = () => {
              if (rawBuf === null) rawBuf = Buffer.concat(chunks, totalBytes)
              return rawBuf
            }
            const readText = () => {
              if (decodedText === null) decodedText = readBuffer().toString('utf8')
              return decodedText
            }
            const rawHeaders = innerRes.headers || {}
            finish(null, {
              ok: (innerRes.statusCode || 0) >= 200 && (innerRes.statusCode || 0) < 300,
              status: innerRes.statusCode || 0,
              url: target.toString(),
              headers: {
                get: (name) => {
                  const val = rawHeaders[String(name || '').toLowerCase()]
                  return Array.isArray(val) ? val.join(', ') : (val ?? null)
                }
              },
              // 延迟到消费侧实际读取正文时再执行 Buffer 拼接与 UTF-8 解码，同时提供原始字节 arrayBuffer()
              arrayBuffer: async () => {
                const buf = readBuffer()
                return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
              },
              text: async () => readText(),
              json: async () => JSON.parse(readText())
            })
          })
        })
        innerReq.once('error', (err) => finish(err))
        if (body) innerReq.write(body)
        innerReq.end()
      })
      .catch((err) => finish(err))
  })
}

function tunnelHandoffStateCleanup(socket) {
  attachTunnelConsumer(socket, () => {})
  try { socket.destroy() } catch {}
}

// Lightweight zero-dependency fetch wrapper over HTTP/HTTPS CONNECT or SOCKS5/SOCKS5H
// proxies with 3xx redirect following, response size cap, Accept-Encoding: identity,
// 规范化标准 Fetch init.headers（支持 Headers 实例、条目数组与普通对象），避免展开 Headers 实例丢失请求头
function normalizeFetchHeaders(raw) {
  const out = {}
  const seen = new Map()
  const put = (key, value) => {
    const k = String(key)
    const lower = k.toLowerCase()
    const prev = seen.get(lower)
    if (prev && prev !== k) delete out[prev]
    seen.set(lower, k)
    out[k] = String(value)
  }
  if (!raw) return out
  if (typeof raw.forEach === 'function') {
    raw.forEach((value, key) => { put(key, value) })
    return out
  }
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (Array.isArray(entry) && entry.length >= 2) put(entry[0], entry[1])
    }
    return out
  }
  if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (v !== undefined) put(k, v)
    }
  }
  return out
}

function normalizeFetchBody(raw) {
  if (raw === undefined || raw === null) return ''
  if (Buffer.isBuffer(raw)) return raw
  if (raw instanceof ArrayBuffer) return Buffer.from(raw)
  if (ArrayBuffer.isView(raw)) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
  return String(raw)
}

// and fallback timeout so quota reads, check-in, and token refresh honour plugin proxyUrl.
export function createProxyFetch(proxyUrl, fallbackFetch = fetch, options = {}) {
  const clean = String(proxyUrl ?? '').trim()
  // 无论是否传入自定义 fallbackFetch，显式配置的非法 proxyUrl 均统一拒绝为 PROXY_URL_INVALID，避免静默回退直连
  if (clean && !validProxyUrl(clean)) {
    return async function invalidProxyFetch() {
      const err = new Error('invalid proxyUrl: expected http://, https://, socks5://, or socks5h://')
      err.code = 'PROXY_URL_INVALID'
      throw err
    }
  }
  if (!clean || fallbackFetch !== fetch) return fallbackFetch
  let isRemoteProxy = false
  try {
    const parsedProxy = new URL(clean)
    isRemoteProxy = parsedProxy.protocol === 'socks5h:' || !isPrivateOrLoopbackHost(parsedProxy.hostname)
  } catch {}
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs >= 0
    ? options.timeoutMs
    : DEFAULT_PROXY_FETCH_TIMEOUT_MS
  const hasTimeout = timeoutMs > 0
  const maxResponseBytes = Number.isFinite(options.maxResponseBytes) ? options.maxResponseBytes : MAX_PROXY_RESPONSE_BYTES
  return async function proxiedFetch(url, init = {}) {
    const followRedirects = (init.redirect || 'follow') !== 'manual'
    let currentUrl = String(url)
    let method = String(init.method || 'GET').toUpperCase()
    let headers = normalizeFetchHeaders(init.headers)
    let body = normalizeFetchBody(init.body)
    const deadlineAt = hasTimeout ? Date.now() + timeoutMs : 0
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let remainingMs = 0
      if (hasTimeout) {
        remainingMs = deadlineAt - Date.now()
        if (remainingMs <= 0) {
          const err = new Error(`proxy request timed out after ${timeoutMs}ms`)
          err.name = 'TimeoutError'
          throw err
        }
      }
      const res = await singleProxiedRequest(clean, currentUrl, {
        method,
        headers,
        body,
        signal: init.signal,
        timeoutMs: hasTimeout ? remainingMs : 0,
        maxResponseBytes
      })
      if (!followRedirects || !REDIRECT_STATUSES.has(res.status)) return res
      const loc = res.headers?.get('location')
      if (!loc) return res
      if (hop === MAX_REDIRECTS) throw new Error(`too many redirects (> ${MAX_REDIRECTS})`)
      const prevParsed = new URL(currentUrl)
      const prevOrigin = prevParsed.origin
      const nextParsed = new URL(loc, currentUrl)
      if (nextParsed.protocol !== 'http:' && nextParsed.protocol !== 'https:') {
        throw new Error(`blocked redirect to unsupported protocol: ${nextParsed.protocol}`)
      }
      if (prevParsed.protocol === 'https:' && nextParsed.protocol === 'http:') {
        throw new Error('blocked insecure downgrade redirect from https: to http:')
      }
      const nextUrl = nextParsed.toString()
      const nextOrigin = nextParsed.origin
      if (nextOrigin !== prevOrigin) {
        if (init.signal?.aborted) {
          const err = new Error('aborted')
          err.name = 'AbortError'
          throw err
        }
        const sourcePrivate = await isPrivateOrDnsReboundHost(prevParsed.hostname, { signal: init.signal, failClosed: false })
        if (init.signal?.aborted) {
          const err = new Error('aborted')
          err.name = 'AbortError'
          throw err
        }
        if (!sourcePrivate && (await isPrivateOrDnsReboundHost(nextParsed.hostname, { signal: init.signal, failClosed: true, remoteProxy: isRemoteProxy }))) {
          throw new Error(`blocked cross-origin redirect to private or loopback host: ${nextParsed.hostname}`)
        }
      }
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
        method = 'GET'
        body = ''
        for (const k of Object.keys(headers)) {
          if (['content-length', 'content-type'].includes(k.toLowerCase())) delete headers[k]
        }
      }
      if (nextOrigin !== prevOrigin) {
        if (body) {
          body = ''
          for (const k of Object.keys(headers)) {
            if (['content-length', 'content-type'].includes(k.toLowerCase())) delete headers[k]
          }
        }
        for (const k of Object.keys(headers)) {
          if (SENSITIVE_REDIRECT_HEADER.test(k)) delete headers[k]
        }
      }
      currentUrl = nextUrl
    }
    throw new Error('redirect loop terminated unexpectedly')
  }
}
