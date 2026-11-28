import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'

// Network capability facts: what proxy and custom CA the running process actually
// has, so "why does the outbound request fail" becomes diagnosable instead of a
// guess. This module performs NO network I/O on startup and stores nothing.
const PROXY_KEYS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']
const SUPPORTED_PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:'])
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5

// Proxy URLs routinely embed credentials; only the endpoint ever leaves this file.
function endpointOf(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//iu.test(raw) ? raw : 'http://' + raw)
    return parsed.protocol + '//' + parsed.host
  } catch {
    return '(unparsable)'
  }
}

export function networkFacts(env = process.env) {
  const key = PROXY_KEYS.find(name => typeof env?.[name] === 'string' && env[name].trim())
  const caFile = typeof env?.NODE_EXTRA_CA_CERTS === 'string' ? env.NODE_EXTRA_CA_CERTS.trim() : ''
  return {
    // Empty string means "no proxy configured", never "unknown".
    proxy: key ? endpointOf(env[key]) : '',
    proxyFrom: key || '',
    caFile,
    // Node >= 24 needs this flag before built-in fetch honours the proxy vars.
    envProxyEnabled: String(env?.NODE_USE_ENV_PROXY ?? '') === '1',
    nodeMajor: Number(String(process.versions.node ?? '').split('.')[0]) || 0
  }
}

// A short honest verdict: configured, configured-but-inert, or absent.
export function networkVerdict(facts) {
  if (!facts || typeof facts !== 'object') return 'unknown'
  if (facts.proxy) return facts.nodeMajor >= 24 && facts.envProxyEnabled ? 'proxy-active' : 'proxy-inert'
  return facts.caFile ? 'ca-only' : 'direct'
}

const PROBE_TARGETS = {
  cn: 'https://www.codebuddy.cn',
  intl: 'https://www.codebuddy.ai'
}

// Lightweight connectivity probe (HEAD, zero credentials, bounded timeout).
// Distinguishes a dead/blackholed proxy node from an ordinary CLI stall in seconds.
export function validProxyUrl(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return true
  if (raw.length > 512 || /[\x00-\x1f\x7f\s]/u.test(raw)) return false
  try {
    const parsed = new URL(raw)
    return SUPPORTED_PROXY_PROTOCOLS.has(parsed.protocol) && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

// Zero-dependency RFC 1928 / RFC 1929 SOCKS5 CONNECT tunnel over Node's net.Socket.
// Supports no-auth (0x00) and username/password auth (0x02), IPv4 and domain ATYP.
function openSocks5Tunnel({ proxy, targetHost, targetPort, timeoutMs = 0, signal = null }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('aborted')
      err.name = 'AbortError'
      return reject(err)
    }
    const proxyPort = Number(proxy.port) || 1080
    const user = proxy.username ? Buffer.from(decodeURIComponent(proxy.username), 'utf8') : null
    const pass = proxy.password ? Buffer.from(decodeURIComponent(proxy.password), 'utf8') : null
    const hasAuth = Boolean((user && user.length) || (pass && pass.length))
    if (hasAuth && ((user?.length || 0) > 255 || (pass?.length || 0) > 255)) {
      return reject(new Error('SOCKS5 credentials too long'))
    }
    const socket = net.connect({ host: proxy.hostname, port: proxyPort })
    let settled = false
    let stage = 'greeting'
    let buf = Buffer.alloc(0)
    const cleanup = () => {
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      socket.removeListener('data', onData)
      socket.removeListener('error', onError)
      socket.removeListener('close', onClose)
    }
    const fail = (err) => {
      if (settled) return
      settled = true
      cleanup()
      try { socket.destroy() } catch {}
      reject(err)
    }
    const succeed = () => {
      if (settled) return
      settled = true
      cleanup()
      if (buf.length > 0) socket.unshift(buf)
      resolve(socket)
    }
    const onAbort = () => {
      const err = new Error('aborted')
      err.name = 'AbortError'
      fail(err)
    }
    const timer = timeoutMs > 0 ? setTimeout(() => {
      const err = new Error('SOCKS5 proxy timeout')
      err.name = 'TimeoutError'
      fail(err)
    }, timeoutMs) : null
    signal?.addEventListener('abort', onAbort, { once: true })

    const sendConnect = () => {
      stage = 'connect'
      const portBuf = Buffer.alloc(2)
      portBuf.writeUInt16BE(targetPort, 0)
      let addrPart
      if (net.isIPv4(targetHost)) {
        const octets = targetHost.split('.').map((n) => Number(n) & 0xff)
        addrPart = Buffer.from([0x01, ...octets])
      } else {
        const hostBuf = Buffer.from(targetHost, 'utf8')
        if (hostBuf.length > 255) return fail(new Error('SOCKS5 target hostname too long'))
        addrPart = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf])
      }
      socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPart, portBuf]))
    }

    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk])
      while (!settled) {
        if (stage === 'greeting') {
          if (buf.length < 2) return
          const ver = buf[0]
          const method = buf[1]
          buf = buf.subarray(2)
          if (ver !== 0x05) return fail(new Error(`SOCKS5 invalid version ${ver}`))
          if (method === 0x00) {
            sendConnect()
            continue
          }
          if (method === 0x02 && hasAuth) {
            stage = 'auth'
            const u = user || Buffer.alloc(0)
            const p = pass || Buffer.alloc(0)
            socket.write(Buffer.concat([Buffer.from([0x01, u.length]), u, Buffer.from([p.length]), p]))
            continue
          }
          return fail(new Error(`SOCKS5 auth method rejected (0x${method.toString(16)})`))
        }
        if (stage === 'auth') {
          if (buf.length < 2) return
          const authVer = buf[0]
          const authStatus = buf[1]
          buf = buf.subarray(2)
          if (authVer !== 0x01 || authStatus !== 0x00) {
            return fail(new Error(`SOCKS5 authentication failed (${authStatus})`))
          }
          sendConnect()
          continue
        }
        if (stage === 'connect') {
          if (buf.length < 4) return
          const ver = buf[0]
          const rep = buf[1]
          const atyp = buf[3]
          if (ver !== 0x05) return fail(new Error(`SOCKS5 invalid reply version ${ver}`))
          if (rep !== 0x00) return fail(new Error(`SOCKS5 CONNECT failed (0x${rep.toString(16)})`))
          let needed = 0
          if (atyp === 0x01) needed = 4 + 4 + 2
          else if (atyp === 0x04) needed = 4 + 16 + 2
          else if (atyp === 0x03) {
            if (buf.length < 5) return
            needed = 4 + 1 + buf[4] + 2
          } else {
            return fail(new Error(`SOCKS5 unsupported ATYP ${atyp}`))
          }
          if (buf.length < needed) return
          buf = buf.subarray(needed)
          succeed()
          return
        }
      }
    }
    const onError = (err) => fail(err)
    const onClose = () => fail(new Error('SOCKS5 proxy closed before tunnel ready'))
    socket.on('data', onData)
    socket.once('error', onError)
    socket.once('close', onClose)
    socket.once('connect', () => {
      if (settled) return
      socket.write(hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]))
    })
  })
}

function openHttpConnectTunnel({ proxy, targetHost, targetPort, timeoutMs = 0, signal = null }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('aborted')
      err.name = 'AbortError'
      return reject(err)
    }
    const proxyClient = proxy.protocol === 'https:' ? https : http
    const proxyAuth = (proxy.username || proxy.password)
      ? 'Basic ' + Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64')
      : ''
    let settled = false
    const req = proxyClient.request({
      host: proxy.hostname,
      port: Number(proxy.port) || (proxy.protocol === 'https:' ? 443 : 80),
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      headers: { Host: `${targetHost}:${targetPort}`, ...(proxyAuth ? { 'Proxy-Authorization': proxyAuth } : {}) }
    })
    const cleanup = () => {
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const finish = (err, socket) => {
      if (settled) {
        if (socket) { try { socket.destroy() } catch {} }
        return
      }
      settled = true
      cleanup()
      if (err) reject(err)
      else resolve(socket)
    }
    const onAbort = () => {
      try { req.destroy() } catch {}
      const err = new Error('aborted')
      err.name = 'AbortError'
      finish(err)
    }
    const timer = timeoutMs > 0 ? setTimeout(() => {
      try { req.destroy() } catch {}
      const err = new Error('proxy CONNECT timeout')
      err.name = 'TimeoutError'
      finish(err)
    }, timeoutMs) : null
    signal?.addEventListener('abort', onAbort, { once: true })
    req.once('error', (err) => finish(err))
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        try { socket.destroy() } catch {}
        return finish(new Error(`proxy CONNECT HTTP ${res.statusCode}`))
      }
      finish(null, socket)
    })
    req.end()
  })
}

function openProxyTunnel({ proxyUrl, targetHost, targetPort, timeoutMs = 0, signal = null }) {
  const proxy = new URL(proxyUrl)
  if (proxy.protocol === 'socks5:' || proxy.protocol === 'socks5h:') {
    return openSocks5Tunnel({ proxy, targetHost, targetPort, timeoutMs, signal })
  }
  if (proxy.protocol === 'http:' || proxy.protocol === 'https:') {
    return openHttpConnectTunnel({ proxy, targetHost, targetPort, timeoutMs, signal })
  }
  return Promise.reject(new Error(`unsupported proxy protocol: ${proxy.protocol}`))
}

function probeViaProxy(targetUrl, proxyUrl, timeoutMs) {
  return new Promise((resolve, reject) => {
    const target = new URL(targetUrl)
    const host = target.hostname
    const port = Number(target.port) || (target.protocol === 'https:' ? 443 : 80)
    const path = (target.pathname || '/') + (target.search || '')
    let settled = false
    let activeSocket = null
    const finish = (err, val) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (err) {
        try { activeSocket?.destroy() } catch {}
        reject(err)
      } else {
        resolve(val)
      }
    }
    const timer = setTimeout(() => {
      try { activeSocket?.destroy() } catch {}
      const err = new Error('proxy probe timeout')
      err.name = 'TimeoutError'
      finish(err)
    }, timeoutMs)
    openProxyTunnel({ proxyUrl, targetHost: host, targetPort: port, timeoutMs })
      .then((rawSocket) => {
        if (settled) { try { rawSocket.destroy() } catch {}; return }
        const conn = target.protocol === 'https:'
          ? tls.connect({ socket: rawSocket, servername: host }, () => {
              conn.write(`HEAD ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)
            })
          : rawSocket
        activeSocket = conn
        if (target.protocol !== 'https:') {
          conn.write(`HEAD ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)
        }
        let buf = ''
        conn.setEncoding('utf8')
        conn.on('data', (chunk) => {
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
      })
      .catch((err) => finish(err))
  })
}

export async function probeRegionConnectivity({ region = 'intl', timeoutMs = 5000, fetchImpl = fetch, env = process.env, proxyUrl = '', targetUrl = '' } = {}) {
  const key = region === 'intl' ? 'intl' : 'cn'
  const target = String(targetUrl || '').trim() || PROBE_TARGETS[key]
  const cleanProxy = String(proxyUrl ?? '').trim()
  const effectiveEnv = cleanProxy ? { ...env, HTTPS_PROXY: cleanProxy } : env
  const facts = networkFacts(effectiveEnv)
  const network = { ...facts, verdict: networkVerdict(facts) }
  const startedAt = Date.now()
  const boundedTimeout = Math.max(1000, Math.min(15000, Number(timeoutMs) || 5000))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), boundedTimeout)
  try {
    let response
    if (cleanProxy && fetchImpl === fetch) {
      if (!validProxyUrl(cleanProxy)) {
        return {
          ok: false,
          region: key,
          target,
          status: 0,
          elapsedMs: Math.max(0, Date.now() - startedAt),
          code: 'PROBE_FAILED',
          message: '代理地址格式不合法，请填写 http://、https://、socks5:// 或 socks5h:// 地址。',
          network,
          viaProxy: endpointOf(cleanProxy)
        }
      }
      response = await probeViaProxy(target, cleanProxy, boundedTimeout)
    } else {
      response = await fetchImpl(target, {
        method: 'HEAD',
        cache: 'no-store',
        redirect: 'manual',
        signal: controller.signal
      })
    }
    const elapsedMs = Math.max(0, Date.now() - startedAt)
    return { ok: true, region: key, target, status: Number(response?.status) || 0, elapsedMs, code: '', message: '', network, viaProxy: cleanProxy ? endpointOf(cleanProxy) : '' }
  } catch (error) {
    const elapsedMs = Math.max(0, Date.now() - startedAt)
    const timedOut = controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError'
    const rawReason = String(error?.cause?.code || error?.code || error?.message || '').replace(/[^a-zA-Z0-9_.:/ -]/gu, ' ').trim().slice(0, 120)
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
      viaProxy: cleanProxy ? endpointOf(cleanProxy) : ''
    }
  } finally {
    clearTimeout(timer)
  }
}

function singleProxiedRequest(cleanProxy, url, { method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const target = new URL(String(url))
    if (signal?.aborted) {
      const err = new Error('aborted')
      err.name = 'AbortError'
      return reject(err)
    }
    const targetPort = Number(target.port) || (target.protocol === 'https:' ? 443 : 80)
    let settled = false
    let innerReq = null
    const cleanup = () => { signal?.removeEventListener('abort', onAbort) }
    const finish = (err, val) => {
      if (settled) return
      settled = true
      cleanup()
      if (err) reject(err)
      else resolve(val)
    }
    const onAbort = () => {
      try { innerReq?.destroy() } catch {}
      const err = new Error('aborted')
      err.name = 'AbortError'
      finish(err)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    const reqHeaders = { ...(headers || {}) }
    if (body && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')) {
      reqHeaders['Content-Length'] = String(Buffer.byteLength(body))
    }
    openProxyTunnel({ proxyUrl: cleanProxy, targetHost: target.hostname, targetPort, signal })
      .then((socket) => {
        if (settled) { try { socket.destroy() } catch {}; return }
        const transport = target.protocol === 'https:' ? https : http
        innerReq = transport.request({
          host: target.hostname,
          port: targetPort,
          servername: target.hostname,
          path: (target.pathname || '/') + (target.search || ''),
          method,
          headers: reqHeaders,
          createConnection: () => (target.protocol === 'https:' ? tls.connect({ socket, servername: target.hostname }) : socket)
        }, (innerRes) => {
          const chunks = []
          innerRes.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
          innerRes.once('error', (err) => finish(err))
          innerRes.once('end', () => {
            const textBody = Buffer.concat(chunks).toString('utf8')
            const rawHeaders = innerRes.headers || {}
            finish(null, {
              ok: (innerRes.statusCode || 0) >= 200 && (innerRes.statusCode || 0) < 300,
              status: innerRes.statusCode || 0,
              headers: {
                get: (name) => {
                  const val = rawHeaders[String(name || '').toLowerCase()]
                  return Array.isArray(val) ? val.join(', ') : (val ?? null)
                }
              },
              text: async () => textBody,
              json: async () => JSON.parse(textBody)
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

// Lightweight zero-dependency fetch wrapper over HTTP/HTTPS CONNECT or SOCKS5/SOCKS5H
// proxies with 3xx redirect following, so quota reads, check-in, and token refresh
// honour plugin-configured proxyUrl without OS-level TUN mode or NODE_USE_ENV_PROXY.
export function createProxyFetch(proxyUrl, fallbackFetch = fetch) {
  const clean = String(proxyUrl ?? '').trim()
  if (!clean || !validProxyUrl(clean) || fallbackFetch !== fetch) return fallbackFetch
  return async function proxiedFetch(url, init = {}) {
    const followRedirects = (init.redirect || 'follow') !== 'manual'
    let currentUrl = String(url)
    let method = String(init.method || 'GET').toUpperCase()
    let headers = { ...(init.headers || {}) }
    let body = init.body !== undefined && init.body !== null ? String(init.body) : ''
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const res = await singleProxiedRequest(clean, currentUrl, {
        method,
        headers,
        body,
        signal: init.signal
      })
      if (!followRedirects || !REDIRECT_STATUSES.has(res.status)) return res
      const loc = res.headers?.get('location')
      if (!loc) return res
      if (hop === MAX_REDIRECTS) throw new Error(`too many redirects (> ${MAX_REDIRECTS})`)
      const prevOrigin = new URL(currentUrl).origin
      const nextUrl = new URL(loc, currentUrl).toString()
      const nextOrigin = new URL(nextUrl).origin
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
        method = 'GET'
        body = ''
        for (const k of Object.keys(headers)) {
          if (['content-length', 'content-type'].includes(k.toLowerCase())) delete headers[k]
        }
      }
      if (nextOrigin !== prevOrigin) {
        for (const k of Object.keys(headers)) {
          if (k.toLowerCase() === 'authorization') delete headers[k]
        }
      }
      currentUrl = nextUrl
    }
    throw new Error('redirect loop terminated unexpectedly')
  }
}
