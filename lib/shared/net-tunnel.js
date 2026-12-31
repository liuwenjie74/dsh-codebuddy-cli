import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { safeDecodeUri, parseIpv6Bytes } from './net-ssrf.js'

const MAX_SOCKS5_HANDSHAKE_BYTES = 4 * 1024

const tunnelHandoffState = new WeakMap()

function armTunnelHandoff(socket) {
  const state = { err: null, onError: null }
  state.onError = (err) => { state.err = err }
  socket.once('error', state.onError)
  tunnelHandoffState.set(socket, state)
}

export function attachTunnelConsumer(socket, onError) {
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

export function openProxyTunnel({ proxyUrl, targetHost, targetPort, timeoutMs = 0, signal = null }) {
  const proxy = new URL(proxyUrl)
  if (proxy.protocol === 'socks5:' || proxy.protocol === 'socks5h:') {
    return openSocks5Tunnel({ proxy, targetHost, targetPort, timeoutMs, signal })
  }
  if (proxy.protocol === 'http:' || proxy.protocol === 'https:') {
    return openHttpConnectTunnel({ proxy, targetHost, targetPort, timeoutMs, signal })
  }
  return Promise.reject(new Error(`unsupported proxy protocol: ${proxy.protocol}`))
}
