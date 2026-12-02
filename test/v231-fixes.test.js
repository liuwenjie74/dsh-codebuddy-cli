import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { readFile } from 'node:fs/promises'
import { probeRegionConnectivity, createProxyFetch } from '../lib/shared/net.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'

test('probeRegionConnectivity does not silently fall back to direct fetch on socks5 proxy', async () => {
  // 2.3.2 really tunnels through SOCKS5, so an unreachable SOCKS5 endpoint must fail
  // loudly instead of being bypassed by a direct fetch. Bind an ephemeral port and
  // close it first: the probe then hits a guaranteed-refused port on any host (a
  // hardcoded 7897 may host a working proxy on a developer machine).
  const probePort = await new Promise((resolve) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
  const res = await probeRegionConnectivity({ region: 'intl', proxyUrl: `socks5://127.0.0.1:${probePort}`, timeoutMs: 2000 })
  assert.equal(res.ok, false)
  assert.ok(['PROBE_FAILED', 'PROBE_TIMEOUT'].includes(res.code), `unexpected code ${res.code}`)
  assert.equal(typeof res.message, 'string')
  assert.equal(res.viaProxy, `socks5://127.0.0.1:${probePort}`)
})

test('createProxyFetch returns fallback when proxyUrl is empty or non-http and returns wrapper for http proxy', () => {
  const dummy = async () => ({ ok: true })
  assert.equal(createProxyFetch('', dummy), dummy)
  assert.equal(createProxyFetch('http://127.0.0.1:7897', dummy), dummy)
  assert.notEqual(createProxyFetch('socks5://127.0.0.1:7897'), fetch)
  const wrapped = createProxyFetch('http://127.0.0.1:7897')
  assert.equal(typeof wrapped, 'function')
  assert.notEqual(wrapped, fetch)
})

test('keepaliveAccount preserves device grant failure when CLI refresh is deferred by active calls', async () => {
  const fakeQuotaStore = {
    read: async () => ({ source: 'device', refreshToken: 'rt-1', accessToken: 'at-1', expiresAt: 0 }),
    write: async () => {}
  }
  const maint = createAccountMaintenance({
    region: 'intl',
    quotaStore: fakeQuotaStore,
    getAccounts: () => ({ snapshot: async () => ({ accounts: [] }) }),
    getConfig: () => ({}),
    getActiveCalls: () => 2,
    fetchImpl: async () => ({ status: 401, text: async () => JSON.stringify({ msg: 'expired' }) })
  })
  const res = await maint.keepaliveAccount({ accountId: 'acc-1' }, { allowCliRefresh: true })
  assert.equal(res.ok, false)
  assert.equal(res.keepalive.deferred, true)
  assert.match(res.message, /顺延/u)
})

test('2.3.1 client fixes rename Save/Cancel labels, sticky Discard label, Toast reset, and backend channelLabel/proxy stripping', async () => {
  const client = await readFile('lib/client.js', 'utf8')
  assert.match(client, /setTimeout\(\(\) => \{ setNotice\(''\); setToastDismissed\(''\) \}, 4500\)/u)
  assert.match(client, /t\('renameSaveBtn'\)/u)
  assert.match(client, /t\('renameCancelBtn'\)/u)
  assert.match(client, /t\('discardChanges'\)/u)
  const rt = await readFile('lib/shared/cli-runtime.js', 'utf8')
  assert.match(rt, /'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'/u)
  const sharedProc = await readFile('lib/shared/cli-process.js', 'utf8')
  assert.match(sharedProc, /const abortedError = \(\) =>/u)
  for (const reg of ['cn', 'intl']) {
    const imgProc = await readFile(`lib/${reg}/cli-image-process.js`, 'utf8')
    assert.match(imgProc, /channelLabel = 'CLI 图片通道'/u)
  }
})
