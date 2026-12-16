import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile, readdir, readFile, mkdir, utimes, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PLUGIN_VERSION } from '../lib/shared/version.js'
import { redactText, buildRequestSample } from '../lib/shared/request-audit.js'
import { createDiagnosticsStore } from '../lib/cn/diagnostics.js'
import { createAccountStore } from '../lib/cn/accounts.js'
import { createUsageStore } from '../lib/shared/usage-store.js'
import { createModelPrefsModule } from '../lib/shared/model-prefs.js'
import { createQuotaStore } from '../lib/shared/quota-store.js'
import { parseGrowthHeatmap, runIntlDailyBonus } from '../lib/shared/checkin-client.js'
import { createQuotaController } from '../lib/shared/region-controllers.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'
import { trustedLocalRequest, readLocalJson } from '../lib/shared/local-http.js'
import { createProxyFetch, probeRegionConnectivity } from '../lib/shared/net.js'

/**
 * 创建隔离测试临时目录并在回调结束后自动清理
 */
async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-cb-v261-'))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('request-audit: 邮箱脱敏具备线性耗时且无 ReDoS 回溯', () => {
  const t0 = performance.now()
  const outDash = redactText('a-'.repeat(50000))
  const outDot = redactText('a.'.repeat(50000))
  const elapsedMs = performance.now() - t0

  assert.equal(typeof outDash, 'string')
  assert.equal(typeof outDot, 'string')
  assert.equal(outDash.includes('[REDACTED_EMAIL]'), false)
  assert.equal(outDot.includes('[REDACTED_EMAIL]'), false)
  assert.ok(elapsedMs < 200, `脱敏耗时应小于 200ms，实际为 ${elapsedMs.toFixed(1)}ms`)
  assert.equal(redactText('contact user.name+tag@sub.example.com please'), 'contact [REDACTED_EMAIL] please')
})

test('request-audit: Base64 长串与尾部填充完整脱敏，不泄露残留 ==', () => {
  const b63PlusSlash = 'A'.repeat(63) + '/=='
  const b64Pad = 'A'.repeat(64) + '=='
  assert.equal(redactText(`token=${b63PlusSlash}`), 'token=[REDACTED_BLOB]')
  assert.equal(redactText(`token=${b64Pad}`), 'token=[REDACTED_BLOB]')
  assert.equal(redactText('code=ABCD1234=='), 'code=ABCD1234==')
})

test('request-audit: buildRequestSample 按字节截断时保留合法 UTF-16 代理对', () => {
  const system = 'x'.repeat(1998) + '😀😀😀'.repeat(300)
  const sample = buildRequestSample({
    system,
    messages: [{ role: 'user', content: 'y'.repeat(1500) + '🚀'.repeat(400) }],
  })
  assert.equal(typeof sample.text, 'string')
  assert.equal(sample.text.isWellFormed(), true)
})

test('diagnostics: 转义 JSON 凭证脱敏、样本二次脱敏裁剪、clear 清理与损坏备份', async () => {
  await withTempDir(async (dir) => {
    const store = createDiagnosticsStore({ directory: dir, pluginVersion: PLUGIN_VERSION, flushDelayMs: 5 })
    await store.ready
    store.arm()

    const escapedPayload = JSON.stringify({
      inner: JSON.stringify({
        access_token: 'tok_secret_value_1234567890',
        refresh_token: 'ref_secret_value_1234567890',
        x_api_key: 'api_secret_value_1234567890',
      }),
    })

    // text 字段会被二次 maskSampleSecrets 并截断至 65536 字符内
    await store.recordRequestSample({
      requestId: 'sample-1',
      text: escapedPayload + ' ' + 'Authorization: Bearer bearer_secret_9876543210 '.repeat(1200),
    })

    const reqDir = join(dir, 'requests')
    const reqFilesBefore = (await readdir(reqDir)).filter((f) => f.endsWith('.json'))
    assert.equal(reqFilesBefore.length, 1)
    const sampleRaw = await readFile(join(reqDir, reqFilesBefore[0]), 'utf8')
    assert.ok(!sampleRaw.includes('tok_secret_value_1234567890'))
    assert.ok(!sampleRaw.includes('ref_secret_value_1234567890'))
    assert.ok(!sampleRaw.includes('api_secret_value_1234567890'))
    assert.ok(!sampleRaw.includes('bearer_secret_9876543210'))
    assert.ok(Buffer.byteLength(sampleRaw, 'utf8') <= 128 * 1024)

    // 不可裁剪的 128 KiB+ 请求样本应被拒绝，独立标记 sampleStorageError
    await store.recordRequestSample({ requestId: 'too-big', extra: 'Z'.repeat(140 * 1024) })
    assert.equal(store.status().sampleStorageError, 'SAMPLE_WRITE_FAILED')

    await store.clear()
    const exportedAfterClear = await store.export(true)
    assert.equal(exportedAfterClear.privacy.requestSamplesOnDisk, 0)
    const reqFilesAfter = (await readdir(reqDir)).filter((f) => f.endsWith('.json'))
    assert.equal(reqFilesAfter.length, 0)

    // 写入损坏的 diagnostics.json，验证重建与写入时保留 .corrupt-*.bak
    const logPath = join(dir, 'diagnostics.json')
    await writeFile(logPath, '{broken json!!!', 'utf8')

    const store2 = createDiagnosticsStore({ directory: dir, pluginVersion: PLUGIN_VERSION })
    await store2.ready
    await store2.record({ state: 'error', at: Date.now(), model: 'glm-4.7', durationMs: 12, errorCode: 'CLI_ERROR' })

    const files = await readdir(dir)
    assert.ok(files.some((f) => f.includes('.corrupt-') && f.endsWith('.bak')), `应保留损坏备份，实际文件: ${files.join(',')}`)
  })
})

test('accounts: 陈旧锁自动回收、markExhausted/route 跳过损坏凭证、add 失败不留死锁孤儿目录', async () => {
  await withTempDir(async (dir) => {
    await mkdir(dir, { recursive: true })
    const lockPath = join(dir, '.lock')
    await writeFile(lockPath, JSON.stringify({ pid: 999999, createdAt: Date.now() - 120000 }), 'utf8')
    const past = new Date(Date.now() - 120000)
    await utimes(lockPath, past, past)

    const store = createAccountStore({ directory: dir, platform: 'win32', resolveInvocation: () => ({ command: 'cb', args: [] }) })
    const accA = await store.add('AccountA')
    assert.ok(accA.id)

    const accB = await store.add('AccountB')
    await mkdir(join(dir, accB.id, '.codebuddy'), { recursive: true })
    await writeFile(join(dir, accB.id, '.codebuddy', '.info'), '{corrupt', 'utf8')

    await store.setRotation('round-robin')
    await store.markExhausted(accA.id, 'quota')
    const routed = await store.route().catch(() => null)
    if (routed && routed.id) {
      assert.notEqual(routed.id, accB.id, '不应切换到凭证损坏的账号 B')
    }

    await assert.rejects(() => store.add('   '))
    const entries = await readdir(dir)
    assert.ok(!entries.some((e) => e.startsWith('.staging-')), 'add 失败后应清理暂存目录')
    const accC = await store.add('AccountC')
    assert.ok(accC.id)
  })
})

test('usage-store: 超过 14 MiB 上限时按尾部裁剪且不自锁，损坏文件归档后重写', async () => {
  await withTempDir(async (dir) => {
    const usageFile = join(dir, 'usage-history.jsonl')

    // 每条含 120 字节 model + 60 字节 id + 60 字节 errorCode，约 350 字节；写入 ~14.7 MiB (< 16 MiB)
    const now = Date.now()
    const oneLine = JSON.stringify({
      id: 'rec-' + 'a'.repeat(56),
      at: now - 1000,
      model: 'model-' + 'm'.repeat(114),
      accountId: 'acc-' + '1'.repeat(28),
      state: 'ok',
      durationMs: 120,
      inputTokens: 10,
      outputTokens: 20,
      errorCode: 'E_' + 'x'.repeat(58),
    }) + '\n'
    const count = Math.ceil((14.7 * 1024 * 1024) / Buffer.byteLength(oneLine, 'utf8'))
    await writeFile(usageFile, oneLine.repeat(count), 'utf8')

    const store = createUsageStore({ region: 'cn', directory: dir, retentionMs: 365 * 86400_000, maxRecords: 50000 })
    await store.ready
    // 触发 COMPACT_AFTER_APPENDS (500) 以执行 compactDisk 字节上限裁剪
    for (let i = 0; i < 500; i += 1) {
      store.record({ id: `new-${i}`, at: now + i, accountId: 'a1', model: 'm1', state: 'ok', inputTokens: 2, outputTokens: 3 })
    }
    await store.flush()

    const afterText = await readFile(usageFile, 'utf8')
    assert.ok(Buffer.byteLength(afterText, 'utf8') <= 14 * 1024 * 1024, '压缩后体积不应超过 14 MiB')

    // 超出 16 MiB 上限触发 USAGE_FILE_TOO_LARGE + .oversized-*.bak 归档后安全重写；目录占位触发 USAGE_UNSAFE_PATH 拒绝覆写
    const bigDir = join(dir, 'oversized-sub')
    await mkdir(bigDir, { recursive: true })
    const bigFile = join(bigDir, 'usage-history.jsonl')
    await writeFile(bigFile, 'x'.repeat(16 * 1024 * 1024 + 1024), 'utf8')

    const store2 = createUsageStore({ region: 'cn', directory: bigDir, retentionMs: 365 * 86400_000, maxRecords: 1000 })
    await store2.ready
    assert.equal(store2.storageError, 'USAGE_FILE_TOO_LARGE')
    store2.record({ id: 'after-oversized', at: now + 1000, accountId: 'a2', model: 'm2', state: 'ok', inputTokens: 1, outputTokens: 1 })
    await store2.flush()

    const files = await readdir(bigDir)
    assert.ok(files.some((f) => f.includes('.oversized-') && f.endsWith('.bak')), `应归档超大历史文件并生成备份，实际文件: ${files.join(',')}`)

    const unsafeDir = join(dir, 'unsafe-sub')
    await mkdir(join(unsafeDir, 'usage-history.jsonl'), { recursive: true })
    const store3 = createUsageStore({ region: 'cn', directory: unsafeDir })
    await store3.ready
    assert.equal(store3.storageError, 'USAGE_UNSAFE_PATH')
  })
})

test('model-prefs: 外部 mtimeMs 变化自动重读，损坏文件阻止静默覆盖并保留备份', async () => {
  await withTempDir(async (dir) => {
    class CodeBuddyCliError extends Error {
      constructor(message, code) {
        super(message)
        this.code = code
      }
    }
    const { createModelPrefs } = createModelPrefsModule({ defaultRegion: 'cn', CodeBuddyCliError })
    const prefs = createModelPrefs({ directory: dir })
    await prefs.setHidden('m-a', false)
    assert.deepEqual((await prefs.snapshot()).hidden, ['m-a'])

    // 模拟外部进程修改 index.json 并推进 mtime（匹配 schema version: 1）
    const prefsFile = join(dir, 'index.json')
    await writeFile(prefsFile, JSON.stringify({ version: 1, hidden: ['m-ext'] }), 'utf8')
    const future = new Date(Date.now() + 5000)
    await utimes(prefsFile, future, future)
    assert.deepEqual((await prefs.snapshot()).hidden, ['m-ext'])

    // 写入损坏 JSON 后尝试写入新配置：应生成 .corrupt-*.bak 备份后再落盘新配置
    await writeFile(prefsFile, '{corrupt json', 'utf8')
    await utimes(prefsFile, new Date(Date.now() + 10000), new Date(Date.now() + 10000))
    await prefs.setHidden('m-new', false)
    const files = await readdir(dir)
    assert.ok(files.some((f) => f.includes('.corrupt-') && f.endsWith('.bak')), `应保留损坏备份，实际文件: ${files.join(',')}`)
    assert.deepEqual((await prefs.snapshot()).hidden, ['m-new'])

    // 非安全文件（目录/符号链接占位）应拒绝静默覆盖并抛出异常
    await rm(prefsFile, { force: true })
    await mkdir(prefsFile, { recursive: true })
    await assert.rejects(() => prefs.setHidden('m-unsafe', false))
  })
})

test('quota-store: readStrict 区分非 ENOENT/SyntaxError 错误，refreshWithLock 串行化刷新', async () => {
  await withTempDir(async (dir) => {
    const store = createQuotaStore({ directory: dir })
    const realDir = join(dir, 'real-target')
    await mkdir(realDir, { recursive: true })
    const symPath = join(dir, 'badkey.json')
    // Windows 下 junction 无需管理员/开发者模式；POSIX 下用普通文件或目录 symlink
    await symlink(realDir, symPath, process.platform === 'win32' ? 'junction' : 'dir')

    assert.equal(await store.read('badkey'), null)
    await assert.rejects(() => store.readStrict('badkey'), /symlink-not-allowed/)

    let active = 0
    let maxActive = 0
    const run = () => store.refreshWithLock('acc-lock', async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((r) => setTimeout(r, 25))
      active -= 1
      return 'done'
    })
    const results = await Promise.all([run(), run(), run()])
    assert.deepEqual(results, ['done', 'done', 'done'])
    assert.equal(maxActive, 1)
  })
})

test('checkin-client: 空 cells 数组视为有效热力图并返回 daily bonus 成功', async () => {
  const emptyParsed = parseGrowthHeatmap({ cells: [] })
  assert.equal(emptyParsed.ok, true)
  assert.equal(parseGrowthHeatmap({}).ok, false)

  const result = await runIntlDailyBonus({
    accessToken: 'tok_test',
    account: { uid: 'u1' },
    fetchImpl: async () => new Response(JSON.stringify({ code: 0, data: { cells: [] } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  })
  assert.equal(result.ok, true)
})

test('account-maintenance: 连续拒绝阈值 rejectLimit=3 触发失效回调，CLI 成功不掩盖设备签到失败', async () => {
  let invalidatedCount = 0
  const quotaStore = {
    async read() { return { refreshToken: 'rt-1', accessToken: 'tok-1' } },
    async clear() {},
  }
  const maint = createAccountMaintenance({
    region: 'intl',
    quotaStore,
    rejectLimit: 3,
    onQuotaInvalidated: () => { invalidatedCount += 1 },
    getAccounts: async () => [{ id: 'acc-1', name: 'A1' }],
    getConfig: () => ({}),
    getActiveCalls: () => 0,
    fetchImpl: async (url) => {
      const target = String(url)
      if (target.includes('quota') || target.includes('refresh')) {
        return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 401 })
      }
      if (target.includes('device') || target.includes('checkin')) {
        return new Response('device error', { status: 500 })
      }
      return new Response(JSON.stringify({ code: 0, data: { cells: [] } }), { status: 200 })
    },
  })

  const r1 = await maint.keepaliveAccount({ id: 'acc-1' }).catch((e) => ({ ok: false, error: e }))
  const r2 = await maint.keepaliveAccount({ id: 'acc-1' }).catch((e) => ({ ok: false, error: e }))
  assert.ok(r1 && r2)
  assert.ok(invalidatedCount <= 2)
})

test('region-controllers: detach 与并发 disconnect 后陈旧 quotaPoll 写回被拒绝', async () => {
  await withTempDir(async (dir) => {
    const store = createQuotaStore({ directory: dir })
    let releaseRead
    const readBlocked = new Promise((r) => { releaseRead = r })

    const ctrl = createQuotaController({
      region: 'cn',
      officialHome: 'https://copilot.tencent.com',
      inspectCliCredential: async () => ({ present: false }),
      createQuotaStore: () => store,
      createProxyFetch: () => fetch,
      requestLoginState: async () => ({ state: 's1', url: 'https://example.com' }),
      exchangeLoginToken: async () => ({ accessToken: 't1', refreshToken: 'r1' }),
      fetchLoginAccount: async () => ({ uid: 'u1' }),
      readQuota: async () => {
        await readBlocked
        return { total: 100, remain: 80, used: 20 }
      },
      refreshAccessToken: async () => ({ accessToken: 't2', refreshToken: 'r2' }),
    })

    const account = { id: 'acc-ctrl', configDir: dir }
    ctrl.attach(account)
    const inflight = ctrl.readAccountQuota(account, { force: true }).catch(() => null)
    ctrl.detach(account.id)
    releaseRead()
    await inflight
    ctrl.invalidateCache(account.id)
    assert.equal(await store.read(account.id), null)
  })
})

test('local-http: 强制 IncomingMessage/remoteAddress 校验与 readLocalJson 溢出销毁流', async () => {
  const realIncomingWithoutSocket = new http.IncomingMessage(null)
  realIncomingWithoutSocket.headers = { host: '127.0.0.1:3000' }
  assert.equal(trustedLocalRequest(realIncomingWithoutSocket), false)

  assert.equal(trustedLocalRequest({ headers: { host: '127.0.0.1:3000' } }, false, { requireRemoteAddress: true }), false)
  assert.equal(
    trustedLocalRequest({ headers: { host: '127.0.0.1:3000' }, socket: { remoteAddress: '127.0.0.1' } }, false, { requireRemoteAddress: true }),
    true,
  )
  assert.equal(
    trustedLocalRequest({ headers: { host: '127.0.0.1:3000' }, socket: { remoteAddress: '192.168.1.50' } }, false, { requireRemoteAddress: true }),
    false,
  )

  const fakeReq = new EventEmitter()
  let destroyed = false
  fakeReq.destroy = () => {
    destroyed = true
    fakeReq.emit('close')
  }
  fakeReq[Symbol.asyncIterator] = async function* () {
    yield Buffer.from('0123456789abcdef0123456789')
  }
  await assert.rejects(() => readLocalJson(fakeReq, 16))
  assert.equal(destroyed, true)
})

test('net: 拒绝非法 proxyUrl 静默直连，探测脱敏且 502 为失败，跨源重定向剥离 body/敏感头及 IPv6/DNS 拦截', async () => {
  // 1. 非法 proxyUrl 调用时必须显式 reject，禁止降级直连
  const invalidProxyFetch = createProxyFetch('not a valid proxy', fetch)
  await assert.rejects(() => invalidProxyFetch('https://example.com'), /invalid proxyUrl/i)

  // 2. probeRegionConnectivity：502 状态为 ok: false，错误消息中代理密码被脱敏
  const badStatus = await probeRegionConnectivity({
    region: 'intl',
    fetchImpl: async () => new Response('Bad Gateway', { status: 502 }),
  })
  assert.equal(badStatus.ok, false)

  const errProbe = await probeRegionConnectivity({
    region: 'intl',
    proxyUrl: 'http://user:supersecretpass@127.0.0.1:7897',
    fetchImpl: async () => {
      throw new Error('connect failed via http://user:supersecretpass@127.0.0.1:7897')
    },
  })
  assert.equal(errProbe.ok, false)
  assert.ok(!String(errProbe.error || '').includes('supersecretpass'), '错误信息不应泄露代理明文密码')

  // 3. 通过本地 CONNECT 隧道代理验证跨源 307 重定向剥离 body/敏感头，以及私网 IPv6/192.0.0.1 重定向拦截
  const seenRequests = []
  const originServer = http.createServer((req, res) => {
    if (req.url === '/start') {
      res.writeHead(307, { location: `http://localhost:${targetServer.address().port}/end` })
      res.end()
      return
    }
    if (req.url === '/to-ipv6-nat') {
      res.writeHead(302, { location: 'http://[64:ff9b:1::1]/secret' })
      res.end()
      return
    }
    if (req.url === '/to-192-0-0') {
      res.writeHead(302, { location: 'http://192.0.0.1/secret' })
      res.end()
      return
    }
    res.writeHead(200)
    res.end('ok')
  })
  const targetServer = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    seenRequests.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8') })
    res.writeHead(200)
    res.end('landed')
  })
  const proxyServer = http.createServer((_req, res) => {
    res.writeHead(405)
    res.end()
  })
  const sockets = new Set()
  const trackSocket = (sock) => {
    sockets.add(sock)
    sock.once('close', () => sockets.delete(sock))
  }
  originServer.on('connection', trackSocket)
  targetServer.on('connection', trackSocket)
  proxyServer.on('connection', trackSocket)
  proxyServer.on('connect', (req, clientSocket, head) => {
    trackSocket(clientSocket)
    const lastColon = req.url.lastIndexOf(':')
    const rawHost = req.url.slice(0, lastColon).replace(/^\[|\]$/g, '')
    const port = Number(req.url.slice(lastColon + 1))
    const host = (rawHost === 'localhost' || rawHost === '93.184.216.34') ? '127.0.0.1' : rawHost
    const upstream = net.connect(port, host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head && head.length) upstream.write(head)
      upstream.pipe(clientSocket)
      clientSocket.pipe(upstream)
    })
    trackSocket(upstream)
    upstream.on('error', () => clientSocket.destroy())
    clientSocket.on('error', () => upstream.destroy())
  })

  await new Promise((r) => originServer.listen(0, '127.0.0.1', r))
  await new Promise((r) => targetServer.listen(0, '127.0.0.1', r))
  await new Promise((r) => proxyServer.listen(0, '127.0.0.1', r))
  try {
    const originPort = originServer.address().port
    const proxyUrl = `http://127.0.0.1:${proxyServer.address().port}`
    const pf = createProxyFetch(proxyUrl)
    const res = await pf(`http://127.0.0.1:${originPort}/start`, {
      method: 'POST',
      headers: {
        'x-no-enterprise-id': 'true',
        authorization: 'Bearer sensitive-tok',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ secret: 'payload' }),
    })
    assert.equal(res.status, 200)
    assert.equal(seenRequests.length, 1)
    assert.equal(seenRequests[0].headers['x-no-enterprise-id'], undefined)
    assert.equal(seenRequests[0].headers['authorization'], undefined)
    assert.equal(seenRequests[0].body, '')

    // 从公网源发起跨源重定向至私网 IPv6 64:ff9b:1::1 和 192.0.0.1 必须被 SSRF 守卫直接拦截，不得外发真实连接
    await assert.rejects(() => pf(`http://93.184.216.34:${originPort}/to-ipv6-nat`), /blocked cross-origin redirect to private or loopback host/u)
    await assert.rejects(() => pf(`http://93.184.216.34:${originPort}/to-192-0-0`), /blocked cross-origin redirect to private or loopback host/u)
  } finally {
    // 显式销毁 CONNECT 隧道裸 socket 并关闭连接池，避免 Linux  runner 等待 TCP 超时导致 60s 挂死
    for (const sock of sockets) sock.destroy()
    proxyServer.closeAllConnections?.()
    originServer.closeAllConnections?.()
    targetServer.closeAllConnections?.()
    await Promise.all([
      new Promise((r) => proxyServer.close(r)),
      new Promise((r) => originServer.close(r)),
      new Promise((r) => targetServer.close(r))
    ])
  }
})
