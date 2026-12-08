import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { readFile } from 'node:fs/promises'
import { redactProxyUrl, parseIpv6Bytes, createProxyFetch } from '../lib/shared/net.js'

function startMockHttpConnectProxy() {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => { res.writeHead(405); res.end() })
    server.on('connect', (req, clientSocket, head) => {
      const [host, portStr] = String(req.url || '').split(':')
      const upstream = net.connect(Number(portStr) || 80, host, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head?.length) upstream.write(head)
        upstream.pipe(clientSocket)
        clientSocket.pipe(upstream)
      })
      upstream.on('error', () => { try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n') } catch {} })
    })
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

test('redactProxyUrl strips embedded username and password credentials', () => {
  assert.equal(redactProxyUrl('http://alice:s3cr3t@127.0.0.1:7897'), 'http://127.0.0.1:7897')
  assert.equal(redactProxyUrl('socks5h://bob:p%40ss@proxy.local:1080/'), 'socks5h://proxy.local:1080')
  assert.equal(redactProxyUrl(''), '')
})

test('parseIpv6Bytes encodes compressed and IPv4-mapped IPv6 addresses to 16 bytes', () => {
  const loopback = parseIpv6Bytes('[::1]')
  assert.equal(loopback?.length, 16)
  assert.equal(loopback[15], 1)
  assert.equal(loopback.subarray(0, 15).every((b) => b === 0), true)

  const mapped = parseIpv6Bytes('::ffff:127.0.0.1')
  assert.equal(mapped?.length, 16)
  assert.deepEqual([...mapped.subarray(10)], [0xff, 0xff, 127, 0, 0, 1])
  assert.equal(parseIpv6Bytes('not-an-ip'), null)
})

test('createProxyFetch blocks non-http(s) redirects, caps oversized responses, and sends Accept-Encoding: identity', async () => {
  let seenAcceptEncoding = ''
  const targetServer = http.createServer((req, res) => {
    seenAcceptEncoding = String(req.headers['accept-encoding'] || '')
    if (req.url === '/bad-redirect') {
      res.writeHead(302, { Location: 'file:///etc/passwd' })
      res.end()
      return
    }
    if (req.url === '/huge') {
      res.writeHead(200)
      res.end('A'.repeat(2048))
      return
    }
    res.writeHead(200)
    res.end('ok')
  })
  await new Promise((r) => targetServer.listen(0, '127.0.0.1', r))
  const targetPort = targetServer.address().port
  const { server: httpProxy, port: proxyPort } = await startMockHttpConnectProxy()

  try {
    const proxiedFetch = createProxyFetch(`http://127.0.0.1:${proxyPort}`, fetch, { maxResponseBytes: 512, timeoutMs: 3000 })
    const okRes = await proxiedFetch(`http://127.0.0.1:${targetPort}/ok`)
    assert.equal(okRes.status, 200)
    assert.equal(seenAcceptEncoding, 'identity')

    await assert.rejects(
      () => proxiedFetch(`http://127.0.0.1:${targetPort}/bad-redirect`),
      /blocked redirect to unsupported protocol/u
    )
    await assert.rejects(
      () => proxiedFetch(`http://127.0.0.1:${targetPort}/huge`),
      /proxy response too large/u
    )
  } finally {
    await new Promise((r) => httpProxy.close(r))
    await new Promise((r) => targetServer.close(r))
  }
})

test('openSocks5Tunnel rejects oversized handshake garbage without exhausting memory', async () => {
  const openSockets = new Set()
  const garbageServer = net.createServer((sock) => {
    openSockets.add(sock)
    sock.on('error', () => {})
    sock.on('close', () => openSockets.delete(sock))
    sock.write(Buffer.alloc(8192, 0x41))
  })
  await new Promise((r) => garbageServer.listen(0, '127.0.0.1', r))
  const port = garbageServer.address().port
  try {
    const proxiedFetch = createProxyFetch(`socks5://127.0.0.1:${port}`, fetch, { timeoutMs: 3000 })
    await assert.rejects(
      () => proxiedFetch('http://127.0.0.1:80/'),
      /SOCKS5 handshake response too large/u
    )
  } finally {
    for (const s of openSockets) { try { s.destroy() } catch {} }
    garbageServer.close()
  }
})

test('2.3.3 index.js redacts proxyUrl in /status and client.js validates officialHome https protocol', async () => {
  const routesSrc = await readFile('lib/shared/region-routes.js', 'utf8')
  assert.match(routesSrc, /proxyUrl:\s*redactProxyUrl\(cfg\.proxyUrl\)/u)
  for (const reg of ['cn', 'intl']) {
    const idx = await readFile(`lib/${reg}/index.js`, 'utf8')
    assert.match(idx, /createRegionPlugin\(/u)
  }
  const client = await readFile('lib/client.js', 'utf8')
  assert.match(client, /\^https:\\\/\\\//u)
})
