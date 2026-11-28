import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { readFile } from 'node:fs/promises'
import { probeRegionConnectivity, createProxyFetch } from '../lib/shared/net.js'

function startMockSocks5Server({ requireAuth = false, expectedUser = 'u', expectedPass = 'p' } = {}) {
  return new Promise((resolve) => {
    const server = net.createServer((clientSock) => {
      let stage = 'greeting'
      let buf = Buffer.alloc(0)
      let upstream = null
      const cleanup = () => {
        try { upstream?.destroy() } catch {}
        try { clientSock.destroy() } catch {}
      }
      clientSock.on('error', cleanup)
      clientSock.on('data', (chunk) => {
        if (stage === 'tunnel') {
          upstream?.write(chunk)
          return
        }
        buf = Buffer.concat([buf, chunk])
        while (stage !== 'tunnel') {
          if (stage === 'greeting') {
            if (buf.length < 2) return
            const nMethods = buf[1]
            if (buf.length < 2 + nMethods) return
            const methods = buf.subarray(2, 2 + nMethods)
            buf = buf.subarray(2 + nMethods)
            if (requireAuth && methods.includes(0x02)) {
              stage = 'auth'
              clientSock.write(Buffer.from([0x05, 0x02]))
            } else if (!requireAuth && methods.includes(0x00)) {
              stage = 'request'
              clientSock.write(Buffer.from([0x05, 0x00]))
            } else {
              clientSock.end(Buffer.from([0x05, 0xff]))
              return
            }
          } else if (stage === 'auth') {
            if (buf.length < 2) return
            const ulen = buf[1]
            if (buf.length < 2 + ulen + 1) return
            const user = buf.subarray(2, 2 + ulen).toString('utf8')
            const plen = buf[2 + ulen]
            if (buf.length < 2 + ulen + 1 + plen) return
            const pass = buf.subarray(2 + ulen + 1, 2 + ulen + 1 + plen).toString('utf8')
            buf = buf.subarray(2 + ulen + 1 + plen)
            if (user === expectedUser && pass === expectedPass) {
              stage = 'request'
              clientSock.write(Buffer.from([0x01, 0x00]))
            } else {
              clientSock.end(Buffer.from([0x01, 0x01]))
              return
            }
          } else if (stage === 'request') {
            if (buf.length < 4) return
            const atyp = buf[3]
            let host = ''
            let offset = 4
            if (atyp === 0x01) {
              if (buf.length < 10) return
              host = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`
              offset = 8
            } else if (atyp === 0x03) {
              if (buf.length < 5) return
              const len = buf[4]
              if (buf.length < 5 + len + 2) return
              host = buf.subarray(5, 5 + len).toString('utf8')
              offset = 5 + len
            } else {
              clientSock.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]))
              return
            }
            const port = buf.readUInt16BE(offset)
            const extra = buf.subarray(offset + 2)
            buf = Buffer.alloc(0)
            stage = 'tunnel'
            upstream = net.connect({ host, port }, () => {
              clientSock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]))
              if (extra.length) upstream.write(extra)
            })
            upstream.on('data', (d) => clientSock.write(d))
            upstream.on('end', () => clientSock.end())
            upstream.on('error', cleanup)
            clientSock.on('end', () => upstream?.end())
            return
          }
        }
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: addr.port })
    })
  })
}

function startMockHttpConnectProxy() {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(405)
      res.end()
    })
    server.on('connect', (req, clientSocket, head) => {
      const [host, portStr] = String(req.url || '').split(':')
      const port = Number(portStr) || 80
      const upstream = net.connect(port, host, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head?.length) upstream.write(head)
        upstream.pipe(clientSocket)
        clientSocket.pipe(upstream)
      })
      upstream.on('error', () => {
        try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n') } catch {}
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: addr.port })
    })
  })
}

test('intl locales say International Site rather than Chinese Site', async () => {
  for (const file of ['locales/intl.zh.json', 'locales/intl.en.json']) {
    const raw = await readFile(file, 'utf8')
    assert.equal(raw.includes('Chinese Site'), false, `${file} must not mention Chinese Site`)
    const parsed = JSON.parse(raw)
    assert.match(parsed.accountAdded, /International Site/u)
    assert.match(parsed.accountGuideSteps, /International Site/u)
  }
})

test('createProxyFetch and probeRegionConnectivity work end-to-end over RFC 1928 SOCKS5 (with auth)', async () => {
  const targetServer = http.createServer((req, res) => {
    if (req.method === 'HEAD') {
      res.writeHead(204)
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, path: req.url }))
  })
  await new Promise((r) => targetServer.listen(0, '127.0.0.1', r))
  const targetPort = targetServer.address().port
  const { server: socksServer, port: socksPort } = await startMockSocks5Server({ requireAuth: true, expectedUser: 'alice', expectedPass: 's3cr3t' })

  try {
    const proxyUrl = `socks5h://alice:s3cr3t@127.0.0.1:${socksPort}`
    const probe = await probeRegionConnectivity({
      region: 'intl',
      proxyUrl,
      targetUrl: `http://127.0.0.1:${targetPort}/health`
    })
    assert.equal(probe.ok, true)
    assert.equal(probe.status, 204)
    assert.equal(probe.viaProxy, `socks5h://127.0.0.1:${socksPort}`)

    const proxiedFetch = createProxyFetch(proxyUrl)
    const res = await proxiedFetch(`http://127.0.0.1:${targetPort}/quota`)
    assert.equal(res.ok, true)
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.deepEqual(data, { ok: true, path: '/quota' })
  } finally {
    await new Promise((r) => socksServer.close(r))
    await new Promise((r) => targetServer.close(r))
  }
})

test('createProxyFetch follows HTTP 302 redirects and respects redirect: manual', async () => {
  const targetServer = http.createServer((req, res) => {
    if (req.url === '/old') {
      res.writeHead(302, { Location: '/final' })
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ landed: req.url, method: req.method }))
  })
  await new Promise((r) => targetServer.listen(0, '127.0.0.1', r))
  const targetPort = targetServer.address().port
  const { server: httpProxy, port: proxyPort } = await startMockHttpConnectProxy()

  try {
    const proxiedFetch = createProxyFetch(`http://127.0.0.1:${proxyPort}`)
    const followed = await proxiedFetch(`http://127.0.0.1:${targetPort}/old`, { method: 'POST', body: 'hi' })
    assert.equal(followed.ok, true)
    assert.equal(followed.status, 200)
    assert.deepEqual(await followed.json(), { landed: '/final', method: 'GET' })

    const manual = await proxiedFetch(`http://127.0.0.1:${targetPort}/old`, { redirect: 'manual' })
    assert.equal(manual.status, 302)
    assert.equal(manual.headers.get('location'), '/final')
  } finally {
    await new Promise((r) => httpProxy.close(r))
    await new Promise((r) => targetServer.close(r))
  }
})

test('2.3.2 client UX polishes: rename autoFocus, rename/remove mutual exclusion, netProbe reset, and failure firstByteMs', async () => {
  const client = await readFile('lib/client.js', 'utf8')
  assert.match(client, /autoFocus:\s*true/u)
  assert.match(client, /if \(key === 'proxyUrl'\) setNetProbe\(null\)/u)
  assert.match(client, /setConfirmAccountRemoval\(''\); setRenamingId\(account\.id\)/u)
  assert.match(client, /setRenamingId\(''\); setRenameDraft\(''\); setConfirmAccountRemoval\(account\.id\)/u)
  assert.match(client, /firstByteMs/u)
  assert.match(client, /首包耗时/u)
})
