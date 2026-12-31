import net from 'node:net'
import dns from 'node:dns/promises'

export const SUPPORTED_PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:'])

// 跨源重定向时剥离敏感鉴权头与自定义 Host 头（让下一跳按新目标重建 Host）
export const SENSITIVE_REDIRECT_HEADER = /^(?:host|authorization|cookie|proxy-authorization|x-refresh-token|x-access-token|x-api-key|x-domain|x-user-id|x-enterprise-id|x-tenant-id|x-no-enterprise-id|x-token|x-session-id|x-auth-[a-z0-9_-]*|x-codebuddy-[a-z0-9_-]*)$/iu

const INTERNAL_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.localdomain']
const OFFICIAL_REDIRECT_HOST_RE = /(?:^|\.)(?:codebuddy|workbuddy)\.(?:cn|ai)$/iu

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

export function safeDecodeUri(value) {
  const raw = String(value ?? '')
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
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

export function isPrivateOrLoopbackHost(hostname) {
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

/**
 * 校验跨源重定向目标主机是否属于内网/回环/链路本地/DNS 重绑定风险目标。
 *
 * 远程代理信任边界说明：
 * 当流量经由远程 HTTP CONNECT 或 SOCKS5H 代理转发时，代理服务器会在其所在网络侧独立执行 DNS 解析，
 * 本机 DNS 预检无法完全阻止代理侧 DNS 重绑定。因此在 remoteProxy=true 时：
 * 1) 始终同步拦截明文私有 IP、回环地址、链路本地地址（如 169.254.169.254）与内网域名后缀；
 * 2) 仅放行官方白名单域名（codebuddy/workbuddy .{cn,ai}）或经本地解析确认非私有的常规公网域名，
 *    拒绝无法解析或非官方明文公网 IP 以外的未知跨源目标（Fail-Closed）。
 */
export async function isPrivateOrDnsReboundHost(hostname, { signal, timeoutMs = 2500, lookup = dns.lookup, failClosed = true, remoteProxy = false } = {}) {
  if (isPrivateOrLoopbackHost(hostname)) return true
  const bare = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/gu, '').split('%')[0].replace(/\.+$/u, '')
  if (!bare) return true
  if (net.isIP(bare)) return false
  if (remoteProxy && !OFFICIAL_REDIRECT_HOST_RE.test(bare) && failClosed) {
    // 远程代理跨源重定向仅对官方白名单放行远端解析；非白名单域名仍须通过本地 DNS 非私有校验且不允许吞错放行
    if (signal?.aborted) return true
  }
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
