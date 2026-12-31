import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import dns from 'node:dns/promises'

// Network capability facts: what proxy and custom CA the running process actually
// has, so "why does the outbound request fail" becomes diagnosable instead of a
// guess. This module performs NO network I/O on startup and stores nothing.
const PROXY_KEYS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']
const SUPPORTED_PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:'])
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5
const MAX_SOCKS5_HANDSHAKE_BYTES = 4 * 1024
const MAX_PROBE_HEADER_BYTES = 16 * 1024
const MAX_PROXY_RESPONSE_BYTES = 8 * 1024 * 1024
const DEFAULT_PROXY_FETCH_TIMEOUT_MS = 30000

// Proxy URLs routinely embed credentials; only the endpoint ever leaves this file.
export function redactProxyUrl(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//iu.test(raw) ? raw : 'http://' + raw)
    return parsed.protocol + '//' + parsed.host
  } catch {
    return '(unparsable)'
  }
}

export function hasProxyCredentials(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return false
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//iu.test(raw) ? raw : 'http://' + raw)
    return Boolean(parsed.username || parsed.password)
  } catch {
    return false
  }
}

function safeDecodeUri(value) {
  const raw = String(value ?? '')
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

const INTERNAL_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.localdomain']

function isPrivateOrLoopbackHost(hostname) {
  // 剥离 IPv6 方括号、zone id 及 FQDN 末尾点号，防止 localhost. 等形式绕过
  const clean = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/gu, '').split('%')[0].replace(/\.+$/u, '')
  if (!clean) return true
  if (clean === 'localhost' || INTERNAL_HOST_SUFFIXES.some((suffix) => clean.endsWith(suffix))) return true
  if (net.isIPv4(clean)) {
    const [a, b, c] = clean.split('.').map(Number)
    return a === 127 || a === 0 || a === 10 || (a === 100 && b >= 64 && b <= 127)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 192 && b === 0 && c === 0) || (a === 169 && b === 254) || a >= 224
  }
  if (net.isIPv6(clean)) {
    const bytes = parseIpv6Bytes(clean)
    if (!bytes) return true
    const allZeroPrefix = bytes.subarray(0, 15).every((v) => v === 0)
    if (allZeroPrefix && (bytes[15] === 0 || bytes[15] === 1)) return true
    if (bytes.subarray(0, 10).every((v) => v === 0) && bytes[10] === 0xff && bytes[11] === 0xff) {
      return isPrivateOrLoopbackHost(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`)
    }
    // 拦截 IPv4-translated（::ffff:0:0:0/96）与已废弃 IPv4-compatible IPv6（::/96）
    if (bytes.subarray(0, 8).every((v) => v === 0) && bytes[8] === 0xff && bytes[9] === 0xff && bytes[10] === 0 && bytes[11] === 0) {
      return isPrivateOrLoopbackHost(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`)
    }
    if (bytes.subarray(0, 12).every((v) => v === 0)) return true
    // 拦截 IPv6 NAT64（64:ff9b::/96 与 RFC 8215 64:ff9b:1::/48）、6to4（2002::/16）与 Teredo（2001:0000::/32）
    if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b
      && ((bytes[4] === 0x00 && bytes[5] === 0x01) || bytes.subarray(4, 12).every((v) => v === 0))) return true
    if (bytes[0] === 0x20 && bytes[1] === 0x02) return true
    if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) return true
    // 拦截唯一本地地址（fc00::/7）、链路本地（fe80::/10）、站点本地（fec0::/10）与多播（ff00::/8）
    if ((bytes[0] & 0xfe) === 0xfc) return true
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0xc0) return true
    if (bytes[0] === 0xff) return true
    return false
  }
  // 拦截单标签内网主机名（如 metadata、intranet），防止代理侧解析到云元数据或内部服务
  if (!clean.includes('.')) return true
  return false
}

// 跨源重定向时剥离敏感鉴权头与自定义 Host 头（让下一跳按新目标重建 Host）
const SENSITIVE_REDIRECT_HEADER = /^(?:host|authorization|cookie|proxy-authorization|x-refresh-token|x-access-token|x-api-key|x-domain|x-user-id|x-enterprise-id|x-tenant-id|x-no-enterprise-id|x-token|x-session-id|x-auth-[a-z0-9_-]*|x-codebuddy-[a-z0-9_-]*)$/iu

const tunnelHandoffState = new WeakMap()

function armTunnelHandoff(socket) {
  const state = { err: null, onError: null }
  state.onError = (err) => { state.err = err }
  socket.once('error', state.onError)
  tunnelHandoffState.set(socket, state)
}

function attachTunnelConsumer(socket, onError) {
  const state = tunnelHandoffState.get(socket)
  if (state) {
    tunnelHandoffState.delete(socket)
    if (state.onError) socket.removeListener('error', state.onError)
    if (state.err) {
      onError(state.err)
      return false
    }
  }
  socket.once('error', onError)
  return true
}

const OFFICIAL_REDIRECT_HOST_RE = /(?:^|\.)(?:codebuddy|workbuddy)\.(?:cn|ai)$/iu

export async function isPrivateOrDnsReboundHost(hostname, { signal, timeoutMs = 2500, lookup = dns.lookup, failClosed = true } = {}) {
  if (isPrivateOrLoopbackHost(hostname)) return true
  const bare = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/gu, '').split('%')[0].replace(/\.+$/u, '')
  if (!bare || net.isIP(bare)) return false
  if (signal?.aborted) return true
  let timer = null
  let onAbort = null
  try {
    const records = await new Promise((resolve, reject) => {
      let settled = false
      const finish = (fn, val) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        if (onAbort) signal?.removeEventListener('abort', onAbort)
        fn(val)
      }
      timer = setTimeout(() => {
        const err = new Error(`DNS lookup timed out for ${bare}`)
        err.code = 'ETIMEDOUT'
        finish(reject, err)
      }, timeoutMs)
      timer.unref?.()
      if (signal) {
        onAbort = () => {
          const err = new Error('DNS lookup aborted')
          err.name = 'AbortError'
          finish(reject, err)
        }
        signal.addEventListener('abort', onAbort, { once: true })
      }
      Promise.resolve(lookup(bare, { all: true })).then(
        (res) => finish(resolve, res),
        (err) => finish(reject, err)
      )
    })
    return Array.isArray(records) && records.some((item) => isPrivateOrLoopbackHost(item?.address))
  } catch {
    if (signal?.aborted) return true
    if (!failClosed) return false
    // 仅对官方域名白名单放行代理侧远端 DNS 解析（兼容 socks5h://），其余不可解析跨源目标默认 Fail-Closed 拦截
    return !OFFICIAL_REDIRECT_HOST_RE.test(bare)
  }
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

// Convert a canonical or compressed IPv6 literal (without brackets) into 16 bytes
// for RFC 1928 ATYP=0x04. Returns null if invalid.
export function parseIpv6Bytes(ip) {
  const clean = String(ip ?? '').trim().replace(/^\[|\]$/gu, '').split('%')[0]
  if (!net.isIPv6(clean)) return null
  const halves = clean.split('::')
  if (halves.length > 2) return null
  const parseSide = (part) => {
    if (!part) return []
    const tokens = part.split(':')
    const out = []
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i]
      if (tok.includes('.')) {
        if (i !== tokens.length - 1 || !net.isIPv4(tok)) return null
        const octets = tok.split('.').map(Number)
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3])
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/u.test(tok)) return null
        out.push(parseInt(tok, 16))
      }
    }
    return out
  }
  const left = parseSide(halves[0])
  const right = halves.length === 2 ? parseSide(halves[1]) : []
  if (!left || !right) return null
  const missing = 8 - (left.length + right.length)
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const words = halves.length === 2 ? [...left, ...new Array(missing).fill(0), ...right] : left
  if (words.length !== 8) return null
  const buf = Buffer.alloc(16)
  for (let i = 0; i < 8; i += 1) buf.writeUInt16BE(words[i], i * 2)
  return buf
}

// Zero-dependency RFC 1928 / RFC 1929 SOCKS5 CONNECT tunnel over Node's net.Socket.
// Supports no-auth (0x00) and username/password auth (0x02), IPv4 (0x01), IPv6 (0x04), and domain (0x03).
function openSocks5Tunnel({ proxy, targetHost, targetPort, timeoutMs = 0, signal = null }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('aborted')
      err.name = 'AbortError'
      return reject(err)
    }
    const proxyHost = String(proxy.hostname || '').replace(/^\[|\]$/gu, '')
    const proxyPort = Number(proxy.port) || 1080
    const user = proxy.username ? Buffer.from(safeDecodeUri(proxy.username), 'utf8') : null
    const pass = proxy.password ? Buffer.from(safeDecodeUri(proxy.password), 'utf8') : null
    const hasAuth = Boolean((user && user.length) || (pass && pass.length))
    if (hasAuth && ((user?.length || 0) > 255 || (pass?.length || 0) > 255)) {
      return reject(new Error('SOCKS5 credentials too long'))
    }
    const socket = net.connect({ host: proxyHost, port: proxyPort })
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
      // 交接前保留过渡 error 监听，防止微任务间隙对端发 RST 触发 Unhandled 'error' event
      armTunnelHandoff(socket)
      // 仅存在粘包残留数据时暂停并 unshift 回流缓冲区，交接后再由消费方 resume 消费
      if (buf.length > 0) {
        socket.pause()
        socket.unshift(buf)
      }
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
    timer?.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })

    const sendConnect = () => {
      stage = 'connect'
      const bareHost = String(targetHost || '').replace(/^\[|\]$/gu, '')
      const portBuf = Buffer.alloc(2)
      portBuf.writeUInt16BE(targetPort, 0)
      let addrPart
      if (net.isIPv4(bareHost)) {
        const octets = bareHost.split('.').map((n) => Number(n) & 0xff)
        addrPart = Buffer.from([0x01, ...octets])
      } else if (net.isIPv6(bareHost)) {
        const v6 = parseIpv6Bytes(bareHost)
        if (!v6) return fail(new Error('SOCKS5 invalid IPv6 target'))
        addrPart = Buffer.concat([Buffer.from([0x04]), v6])
      } else {
        const hostBuf = Buffer.from(bareHost, 'utf8')
        if (!hostBuf.length || hostBuf.length > 255) return fail(new Error('SOCKS5 target hostname invalid'))
        addrPart = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf])
      }
      socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPart, portBuf]))
    }

    const onData = (chunk) => {
      if (buf.length + chunk.length > MAX_SOCKS5_HANDSHAKE_BYTES) {
        return fail(new Error('SOCKS5 handshake response too large'))
      }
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
    const proxyHost = String(proxy.hostname || '').replace(/^\[|\]$/gu, '')
    const proxyAuth = (proxy.username || proxy.password)
      ? 'Basic ' + Buffer.from(`${safeDecodeUri(proxy.username)}:${safeDecodeUri(proxy.password)}`).toString('base64')
      : ''
    let settled = false
    const req = proxyClient.request({
      host: proxyHost,
      port: Number(proxy.port) || (proxy.protocol === 'https:' ? 443 : 80),
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      agent: false,
      ...(proxy.protocol === 'https:' ? { servername: net.isIP(proxyHost) ? '' : proxyHost } : {}),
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
      else {
        armTunnelHandoff(socket)
        resolve(socket)
      }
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
    timer?.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
    req.once('error', (err) => finish(err))
    req.once('response', (res) => {
      try { res.resume() } catch {}
      finish(new Error(`proxy CONNECT HTTP ${res.statusCode}`))
    })
    req.once('close', () => finish(new Error('proxy CONNECT closed')))
    req.once('connect', (res, socket, head) => {
      if (res.statusCode !== 200) {
        try { socket.destroy() } catch {}
        return finish(new Error(`proxy CONNECT HTTP ${res.statusCode}`))
      }
      if (head && head.length) socket.pause()
      if (head && head.length) socket.unshift(head)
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
      clearTimeout(timer)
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
    const timer = setTimeout(() => {
      const err = new Error('proxy probe timeout')
      err.name = 'TimeoutError'
      finish(err)
    }, timeoutMs)
    timer.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
    openProxyTunnel({ proxyUrl, targetHost: host, targetPort: port, timeoutMs, signal })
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
          code: 'PROBE_FAILED',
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
          tunnelHandoffState.delete(socket)
          try { socket.destroy() } catch {}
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
  if (fallbackFetch !== fetch) return fallbackFetch
  const clean = String(proxyUrl ?? '').trim()
  if (!clean) return fallbackFetch
  if (!validProxyUrl(clean)) {
    return async function invalidProxyFetch() {
      throw new Error('invalid proxyUrl: expected http://, https://, socks5://, or socks5h://')
    }
  }
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_PROXY_FETCH_TIMEOUT_MS
  const maxResponseBytes = Number.isFinite(options.maxResponseBytes) ? options.maxResponseBytes : MAX_PROXY_RESPONSE_BYTES
  return async function proxiedFetch(url, init = {}) {
    const followRedirects = (init.redirect || 'follow') !== 'manual'
    let currentUrl = String(url)
    let method = String(init.method || 'GET').toUpperCase()
    let headers = normalizeFetchHeaders(init.headers)
    let body = normalizeFetchBody(init.body)
    const deadlineAt = Date.now() + timeoutMs
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const remainingMs = deadlineAt - Date.now()
      if (remainingMs <= 0) {
        const err = new Error(`proxy request timed out after ${timeoutMs}ms`)
        err.name = 'TimeoutError'
        throw err
      }
      const res = await singleProxiedRequest(clean, currentUrl, {
        method,
        headers,
        body,
        signal: init.signal,
        timeoutMs: remainingMs,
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
        if (!sourcePrivate && (await isPrivateOrDnsReboundHost(nextParsed.hostname, { signal: init.signal, failClosed: true }))) {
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
