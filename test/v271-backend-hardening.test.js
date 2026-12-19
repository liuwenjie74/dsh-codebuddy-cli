import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'
import { createQuotaStore } from '../lib/shared/quota-store.js'
import { createDiagnosticsModule, redactPemPrivateKeys } from '../lib/shared/diagnostics.js'
import { redactText } from '../lib/shared/request-audit.js'
import { createProxyFetch } from '../lib/shared/net.js'
import { trustedLocalRequest, readLocalJson } from '../lib/shared/local-http.js'
import { createCliRuntimeModule } from '../lib/shared/cli-runtime.js'
import { createAccountEnvHelpers } from '../lib/shared/account-helpers.js'
import { inspectCliCredential, refreshCliCredentialFile } from '../lib/shared/cli-credentials.js'
import { createConcurrencyGate, createQuotaController } from '../lib/shared/region-controllers.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'
import { createUsageStore } from '../lib/shared/usage-store.js'
import { createModelPrefsModule } from '../lib/shared/model-prefs.js'
import { fetchBilling } from '../lib/shared/quota-client.js'
import { runIntlDailyBonus, cstDateString } from '../lib/shared/checkin-client.js'
import { inlineImageDataUriStats } from '../lib/cn/request.js'
import { normalizeCatalog, createModelCatalog } from '../lib/cn/model-catalog.js'
import { parseStructuredResponse, parseModelResponse } from '../lib/cn/model-response.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v271-'))
  t.after(() => rm(dir, { recursive: true, force: true }).catch(() => {}))
  return fn(dir)
}

test('P0: quota-store 队列清理绝不触发 UnhandledPromiseRejection，且拒绝符号链接目录不静默吞错', async (t) => {
  await withTempDir(t, async (dir) => {
    let unhandled = 0
    const onUnhandled = () => { unhandled += 1 }
    process.on('unhandledRejection', onUnhandled)
    t.after(() => process.removeListener('unhandledRejection', onUnhandled))

    const store = createQuotaStore({ directory: path.join(dir, 'quota') })
    await assert.rejects(() => store.write('bad-record', { source: 'device' }), /QUOTA_STORE_INVALID/)
    await assert.rejects(() => store.refreshWithLock('acc-1', async () => { throw new Error('refresh boom') }), /refresh boom/)
    await new Promise((r) => setTimeout(r, 30))
    assert.equal(unhandled, 0, 'serializeKey 与 refreshWithLock 异常绝不能产生未捕获 Promise 拒绝')

    // 根目录为符号链接时 refreshWithLock 必须显式抛出 symlink-not-allowed
    const realDir = path.join(dir, 'real-quota')
    const symDir = path.join(dir, 'sym-quota')
    await mkdir(realDir, { recursive: true })
    await symlink(realDir, symDir, process.platform === 'win32' ? 'junction' : 'dir')
    const symStore = createQuotaStore({ directory: symDir })
    let ran = false
    await assert.rejects(
      () => symStore.refreshWithLock('acc-sym', async () => { ran = true; return 'ok' }),
      /symlink-not-allowed/
    )
    assert.equal(ran, false)
  })
})

test('P1: 三端 PEM 脱敏严格 O(N) 防 ReDoS，且补齐单引号转义、KV 敏感键与前端反馈脱敏盲区', async () => {
  const hostile = '-----BEGIN PRIVATE KEY-----\n'.repeat(15000)
  const start = performance.now()
  const maskedPem = redactPemPrivateKeys(hostile, { allowUnclosed: true })
  const maskedAudit = redactText(hostile)
  const elapsed = performance.now() - start
  assert.equal(maskedPem, '[REDACTED_PRIVATE_KEY]')
  assert.equal(maskedAudit, '[REDACTED_PRIVATE_KEY]')
  assert.ok(elapsed < 300, `15000 次无闭合 PEM 必须在严格线性时间内完成（实际 ${elapsed.toFixed(1)}ms）`)

  // request-audit 覆盖 KV 敏感键与单引号转义
  const kvSample = `client_secret='foo\\'secret_tail' password="bar\\"tail2" Bearer tok:colon_secret`
  const maskedKv = redactText(kvSample)
  assert.ok(!maskedKv.includes('secret_tail'))
  assert.ok(!maskedKv.includes('tail2'))
  assert.ok(!maskedKv.includes('colon_secret'))

  // 前端 lib/client.js 产物中的 redact() 覆盖 Windows JSON 双反斜杠、含冒号 Bearer 与转义引号
  const src = await readFile(path.resolve('lib/client.js'), 'utf8')
  const pathStart = src.indexOf('function redactUserPath(')
  const pathEnd = src.indexOf('async function copyText(', pathStart)
  assert.ok(pathStart > 0 && pathEnd > pathStart, '应在 lib/client.js 中定位 redactUserPath')
  const fnStart = src.indexOf('function redactPemPrivateKeys(')
  const fnEnd = src.indexOf('const redactObject =', fnStart)
  const fnBody = `const PEM_BEGIN_RE = /^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/u\nconst PEM_END_RE = /^-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----/u\n${src.slice(pathStart, pathEnd)}\n${src.slice(fnStart, fnEnd)}`
  const redactFn = new Function(`${fnBody}; return redact;`)()
  const uiStart = performance.now()
  assert.equal(redactFn(hostile), '[REDACTED_TRUNCATED_PRIVATE_KEY]', '前端无 END 时 O(N) 截断脱敏不卡死且不泄露截断私钥')
  assert.ok(performance.now() - uiStart < 150)
  const uiMasked = redactFn('{"path":"C:\\\\Users\\\\Alice\\\\proj","auth":"Bearer pre:secret123","secret":"a\\"b_leak"}')
  assert.ok(!uiMasked.includes('Alice'), 'JSON 双反斜杠 Windows 用户名必须脱敏')
  assert.ok(!uiMasked.includes('secret123'), '含冒号 Bearer 令牌必须脱敏')
  assert.ok(!uiMasked.includes('b_leak'), '含转义引号的 secret 值必须完整脱敏')
})

test('P1: diagnostics 遇到符号链接 LOG_UNSAFE_PATH 拒绝归档覆盖，且瞬态写失败后保留 dirty 可重试落盘', async (t) => {
  await withTempDir(t, async (dir) => {
    const { createDiagnosticsStore } = createDiagnosticsModule({
      region: 'cn',
      provider: 'test',
      dirName: 'test-diag',
      buildSummary: (e) => ({ at: e.at || Date.now(), state: e.state || 'ok' })
    })
    const realTarget = path.join(dir, 'outside-diag')
    const symDir = path.join(dir, 'sym-diag')
    await mkdir(realTarget, { recursive: true })
    await writeFile(path.join(realTarget, 'diagnostics.json'), '{"schemaVersion":1,"entries":[]}')
    await symlink(realTarget, symDir, process.platform === 'win32' ? 'junction' : 'dir')

    const symStore = createDiagnosticsStore({ directory: symDir })
    await symStore.ready
    assert.equal(symStore.status().storageError, 'LOG_UNSAFE_PATH')
    await symStore.record({ state: 'ok', at: Date.now() })
    assert.equal(symStore.status().storageError, 'LOG_UNSAFE_PATH')
    const outsideFiles = await readdir(realTarget)
    assert.deepEqual(outsideFiles, ['diagnostics.json'], '不得归档或改名符号链接目标目录内的文件')

    // 瞬态写失败（目录初始被普通文件阻塞）后移除阻塞再 flush()，先前记录应成功落盘
    const retryDir = path.join(dir, 'retry-diag')
    await writeFile(retryDir, 'temp blocker')
    const retryStore = createDiagnosticsStore({ directory: retryDir })
    await retryStore.record({ state: 'ok', at: 1700000000000 })
    assert.equal(retryStore.status().storageError, 'LOG_WRITE_FAILED')
    await rm(retryDir)
    await retryStore.flush()
    assert.equal(retryStore.status().storageError, null)
    const persisted = JSON.parse(await readFile(path.join(retryDir, 'diagnostics.json'), 'utf8'))
    assert.equal(persisted.entries.length, 1)
  })
})

test('P1/P2: net 跨源重定向拦截末尾点号与常见内网后缀，local-http 拦截 GET cross-site、跨协议 Origin 并兼容 Uint8Array', async (t) => {
  // 构造本地 CONNECT 代理与模拟远端重定向校验
  const blockedTargets = [
    'https://localhost./secret',
    'https://sub.localhost./secret',
    'https://metadata.google.internal/computeMetadata/v1/',
    'http://metadata/latest/meta-data/',
    'https://printer.local/admin',
    'https://router.lan/'
  ]
  let hopLocation = ''
  const originServer = http.createServer((_req, res) => {
    res.writeHead(302, { Location: hopLocation, Connection: 'close' })
    res.end()
  })
  const proxy = http.createServer((_req, res) => { res.writeHead(405); res.end() })
  proxy.on('connect', (_req, clientSocket, head) => {
    const upstream = net.connect(originServer.address().port, '127.0.0.1', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head && head.length) upstream.write(head)
      upstream.pipe(clientSocket)
      clientSocket.pipe(upstream)
    })
    upstream.on('error', () => clientSocket.destroy())
    clientSocket.on('error', () => upstream.destroy())
  })
  await new Promise((resolve) => originServer.listen(0, '127.0.0.1', resolve))
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    proxy.closeAllConnections?.()
    originServer.closeAllConnections?.()
    proxy.close()
    originServer.close()
  })
  const { port } = proxy.address()
  const pFetch = createProxyFetch(`http://127.0.0.1:${port}`, fetch, { timeoutMs: 3000 })
  for (const target of blockedTargets) {
    hopLocation = target
    await assert.rejects(
      () => pFetch('http://93.184.216.34/start'),
      /blocked cross-origin redirect to private or loopback host/,
      `必须拦截跳转到 ${target}`
    )
  }

  // local-http 校验
  assert.equal(trustedLocalRequest({ headers: { host: 'localhost:8080', 'sec-fetch-site': 'cross-site' } }, false), false)
  assert.equal(trustedLocalRequest({
    headers: {
      host: 'localhost:80',
      origin: 'https://localhost',
      'x-dsh-codebuddy-action': '1',
      'content-type': 'application/json'
    }
  }, true), false, 'http 服务必须拒绝 https://localhost 跨协议写请求')

  async function* uint8Stream() {
    yield new Uint8Array(Buffer.from('{"ok":true}', 'utf8'))
  }
  assert.deepEqual(await readLocalJson(uint8Stream()), { ok: true })
})

test('P1/P2: cli-runtime 扫描 node_modules/.bin、预取消零探测、SOCKS5 注入 ALL_PROXY；cli-credentials 4层符号链接与过期解析', async (t) => {
  await withTempDir(t, async (dir) => {
    let runCalls = 0
    const rt = createCliRuntimeModule({
      regionDirName: 'dsh-codebuddy-cli-cn',
      CodeBuddyCliError,
      runProcess: async () => { runCalls += 1; return { stdout: '2.65.0', stderr: '' } },
      cliInvocation: async (p) => ({ command: p, args: [] })
    })
    const winCands = rt.cliCandidates('', { platform: 'win32', env: { LOCALAPPDATA: 'C:\\Local', PATH: '' }, home: 'C:\\Users\\demo' })
    assert.ok(winCands.some((c) => c.toLowerCase().endsWith('\\dsh-codebuddy-cli-cn\\cli\\node_modules\\.bin\\codebuddy.cmd')))
    const unixCands = rt.cliCandidates('', { platform: 'linux', env: { PATH: '' }, home: '/home/demo' })
    assert.ok(unixCands.includes('/home/demo/.dsh-codebuddy-cli-cn/cli/node_modules/.bin/codebuddy'))

    const env = rt.cliEnv({ proxyUrl: 'socks5h://127.0.0.1:1080' }, { PATH: '/usr/bin' })
    assert.equal(env.ALL_PROXY, 'socks5h://127.0.0.1:1080')
    assert.equal(env.all_proxy, 'socks5h://127.0.0.1:1080')

    const { isolatedAccountEnv } = createAccountEnvHelpers({ internetEnv: 'internal', CodeBuddyCliError })
    const isoEnv = isolatedAccountEnv(
      { accountHome: path.join(dir, 'h'), configDir: path.join(dir, 'c'), proxyUrl: 'socks5://127.0.0.1:1080' },
      { HOMEDRIVE: 'C:', HOMEPATH: '\\Users\\real', ALL_PROXY: 'http://old' }
    )
    assert.equal(isoEnv.HOMEDRIVE, undefined)
    assert.equal(isoEnv.HOMEPATH, undefined)
    assert.equal(isoEnv.ALL_PROXY, 'socks5://127.0.0.1:1080')

    const aborted = new AbortController()
    aborted.abort()
    await assert.rejects(() => rt.inspectCli({ cliPath: '' }, { signal: aborted.signal }), (e) => e.code === 'ABORTED')
    assert.equal(runCalls, 0, '预取消信号不得启动后台探测子进程')

    // cli-credentials: 第 4 层 CodeBuddyExtension 为符号链接时透传 CLI_CREDENTIAL_UNSAFE
    const symHome = path.join(dir, 'cred-sym-home')
    const outsideExt = path.join(dir, 'outside-ext')
    await mkdir(path.join(outsideExt, 'Data', 'Public', 'auth'), { recursive: true })
    const localBase = process.platform === 'win32'
      ? path.join(symHome, 'AppData', 'Local')
      : path.join(symHome, '.local', 'share')
    await mkdir(localBase, { recursive: true })
    await symlink(outsideExt, path.join(localBase, 'CodeBuddyExtension'), process.platform === 'win32' ? 'junction' : 'dir')
    const symCheck = await inspectCliCredential({ home: symHome, region: 'cn' })
    assert.equal(symCheck.code, 'CLI_CREDENTIAL_UNSAFE')

    // 字符串/浮点过期时间正确判过期；多文件按 expMs 降序选最新
    const normalHome = path.join(dir, 'cred-normal-home')
    const authDir = process.platform === 'win32'
      ? path.join(normalHome, 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
      : path.join(normalHome, '.local', 'share', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
    await mkdir(authDir, { recursive: true })
    await writeFile(path.join(authDir, 'a-old.info'), JSON.stringify({
      account: { uid: 'u1', nickname: 'old' },
      auth: { accessToken: 'old-tok', refreshToken: 'r1', domain: 'www.codebuddy.cn', expiresAt: '1700000000.5' }
    }))
    const expired = await inspectCliCredential({ home: normalHome, region: 'cn', now: 1750000000000 })
    assert.equal(expired.code, 'CLI_CREDENTIAL_EXPIRED')

    await writeFile(path.join(authDir, 'b-new.info'), JSON.stringify({
      account: { uid: 'u1', nickname: 'new' },
      auth: { accessToken: 'new-tok', refreshToken: 'r2', domain: 'www.codebuddy.cn', expiresAt: 1800000000000 }
    }))
    const picked = await inspectCliCredential({ home: normalHome, region: 'cn', now: 1750000000000 })
    assert.equal(picked.code, '')
    assert.equal(picked.accessToken, 'new-tok')

    // refreshFn 抛异常时返回结构化失败而不崩溃
    const errRef = await refreshCliCredentialFile({
      home: normalHome,
      region: 'cn',
      now: 1750000000000,
      refreshFn: async () => { throw new Error('upstream boom') }
    })
    assert.equal(errRef.ok, false)
    assert.equal(errRef.code, 'CLI_REFRESH_FAILED')
  })
})

test('P1/P2: region-controllers 删除账号防幽灵凭据复活 & 并发门控 FIFO handoff；account-maintenance 取消不覆写成功记录', async (t) => {
  await withTempDir(t, async (dir) => {
    // 1. 删除账号后在途读额不得将凭据写回磁盘或缓存
    const qStore = createQuotaStore({ directory: path.join(dir, 'q-ghost') })
    await qStore.write('acc-ghost', {
      source: 'device', refreshToken: 'rt-old', accessToken: '', expiresAt: 0, uid: 'u1', nickname: 'n1', domain: 'www.codebuddy.cn', savedAt: Date.now()
    })
    let releaseRefresh
    const refreshGate = new Promise((r) => { releaseRefresh = r })
    const ctrl = createQuotaController({
      region: 'cn',
      officialHome: 'https://www.codebuddy.cn',
      inspectCliCredential: async () => ({ present: false, code: 'CLI_CREDENTIAL_MISSING' }),
      createQuotaStore: () => qStore,
      createProxyFetch: () => fetch,
      requestLoginState: async () => ({ ok: false }),
      exchangeLoginToken: async () => ({ ok: false }),
      fetchLoginAccount: async () => ({ ok: false }),
      readQuota: async () => ({ ok: true, total: 100, remain: 50, used: 50, packages: [] }),
      refreshAccessToken: async () => {
        await refreshGate
        return { ok: true, accessToken: 'at-ghost', refreshToken: 'rt-ghost', expiresAt: Date.now() + 3600_000 }
      }
    })
    ctrl.attach(null, null)
    const inFlightRead = ctrl.handleQuotaAction('quotaRefresh', { accountId: 'acc-ghost' })
    await new Promise((r) => setTimeout(r, 20))
    await ctrl.removeAccount('acc-ghost')
    releaseRefresh()
    const readRes = await inFlightRead
    assert.equal(readRes.ok, false)
    assert.equal(await qStore.read('acc-ghost'), null, '已删账号的凭据绝不可被在途刷新幽灵复活')
    assert.equal(ctrl.quotaState.byKey.has('acc-ghost'), false)

    // 2. 并发门控 FIFO handoff：满槽时排队请求先于后到新请求获得槽位
    let activeCalls = 0
    const gate = createConcurrencyGate({
      CodeBuddyCliError,
      getActiveCalls: () => activeCalls,
      setActiveCalls: (v) => { activeCalls = v }
    })
    const order = []
    const s1 = await gate.acquireCallSlot(1)
    s1.promote(); activeCalls += 1
    const p2 = gate.acquireCallSlot(1).then((slot) => { order.push('queued-2'); slot.promote(); activeCalls += 1; return slot })
    // 释放 s1 同时立即发起新请求 s3
    activeCalls -= 1
    s1.release()
    const p3 = gate.acquireCallSlot(1).then((slot) => { order.push('late-3'); slot.promote(); activeCalls += 1; return slot })
    const s2 = await p2
    activeCalls -= 1
    s2.release()
    const s3 = await p3
    activeCalls -= 1
    s3.release()
    assert.deepEqual(order, ['queued-2', 'late-3'], '队首等待者必须通过 handoff 优先获得槽位，禁止插队饥饿')

    // 3. account-maintenance：取消不覆写当日成功缓存 + 国际版单账号纳入 legacy
    const mStore = createQuotaStore({ directory: path.join(dir, 'm-store') })
    await mStore.write('legacy', {
      source: 'device', refreshToken: 'rt-m', accessToken: 'at-m', expiresAt: Date.now() + 3600_000, uid: 'uid-intl', nickname: 'intl', domain: 'www.codebuddy.ai', savedAt: Date.now()
    })
    let callNum = 0
    const maint = createAccountMaintenance({
      region: 'intl',
      quotaStore: mStore,
      getAccounts: () => ({
        snapshot: async () => ({ supported: false, accounts: [], defaultLogin: { present: false, code: 'CLI_CREDENTIAL_MISSING' } }),
        configForId: async (base) => ({ ...base, accountId: '' })
      }),
      getConfig: () => ({}),
      fetchImpl: async (url, init) => {
        callNum += 1
        if (callNum === 3) {
          // 模拟可中止的慢请求
          await new Promise((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
          })
        }
        if (url.includes('/heatmap')) return new Response(JSON.stringify({ code: 0, data: { cells: [{ date: cstDateString(), score: 1 }] } }), { status: 200 })
        if (url.includes('/streak')) return new Response(JSON.stringify({ code: 0, data: { streak: { days: 3 } } }), { status: 200 })
        return new Response(JSON.stringify({ code: 0 }), { status: 200 })
      }
    })
    const allRes = await maint.checkinAll({}, { force: false })
    assert.equal(allRes.ok, true, '国际版非多账号/无独立账号时应纳入 legacy 执行维护')
    const ac = new AbortController()
    const slow = maint.checkinAccount({}, { force: true, signal: ac.signal })
    await new Promise((r) => setTimeout(r, 15))
    ac.abort()
    const abortedRes = await slow
    assert.equal(abortedRes.code, 'CHECKIN_ABORTED')
    assert.equal(maint.snapshot().checkin.legacy?.ok, true, '取消不得覆写当日既有成功签到缓存')
  })
})

test('P1/P2: usage-store 只读查询不删历史、反序日期完整、image-offload 不算 errorCalls；model-prefs 保留 MODEL_PREFS_UNSAFE', async (t) => {
  await withTempDir(t, async (dir) => {
    const store = createUsageStore({ region: 'cn', directory: path.join(dir, 'usage') })
    await store.ready
    const now = Date.now()
    const d1 = new Date(now - 8 * 86400_000)
    const d2 = new Date(now - 3 * 86400_000)
    const fmtDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const t1 = new Date(d1.getFullYear(), d1.getMonth(), d1.getDate(), 9, 0, 0).getTime()
    const t2 = new Date(d2.getFullYear(), d2.getMonth(), d2.getDate(), 21, 0, 0).getTime()
    store.record({ at: t1, model: 'm1', state: 'ok', inputTokens: 10, outputTokens: 5 })
    store.record({ at: t2, model: 'm1', state: 'error', controlClass: 'image-offload', errorCode: 'IMAGE_OFFLOAD_REQUIRED' })
    await store.flush()

    // 传入未来时间查询不得清空内存历史
    store.query({ range: 'all', now: now + 365 * 86400_000 })
    const rev = store.query({ range: 'custom', from: fmtDate(d2), to: fmtDate(d1), now })
    assert.equal(rev.totals.calls, 2, '反序日期重算边界应完整包含首尾整天')
    assert.equal(rev.totals.errorCalls, 0, 'image-offload 控制事件不应计入 errorCalls')
    assert.equal(rev.failures.length, 0, 'image-offload 不应出现在 failures 列表中')

    // model-prefs 保留 MODEL_PREFS_UNSAFE
    const { createModelPrefs } = createModelPrefsModule({ defaultRegion: 'cn', CodeBuddyCliError })
    const prefsDir = path.join(dir, 'prefs-unsafe')
    await mkdir(prefsDir, { recursive: true })
    await writeFile(path.join(prefsDir, 'index.json'), 'x'.repeat(300 * 1024))
    const prefs = createModelPrefs({ directory: prefsDir })
    await assert.rejects(() => prefs.setHiddenMany(['m1'], false), (e) => e.code === 'MODEL_PREFS_UNSAFE')
  })
})

test('P2: quota-client 翻页报错不截断返回、checkin-client 拒空对象、request/model-catalog/model-response 边界修复', async () => {
  // quota-client 翻页中途 500 必须整体失败
  let pageHit = 0
  const pagedRes = await fetchBilling({
    region: 'cn',
    accessToken: 'tok',
    fetchImpl: async () => {
      pageHit += 1
      if (pageHit === 1) {
        const accounts = Array.from({ length: 100 }, () => ({ PackageCode: 'pc_free', CycleCapacitySizePrecise: '10', CycleCapacityRemainPrecise: '10' }))
        return new Response(JSON.stringify({ code: 0, data: { Accounts: accounts, TotalCount: 150 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ code: 500, msg: 'page2 err' }), { status: 500 })
    }
  })
  assert.equal(pagedRes.ok, false)

  // checkin-client 拒绝 HTTP 200 {} 假成功
  const emptyRep = await runIntlDailyBonus({
    accessToken: 'tok',
    account: { uid: 'u1' },
    now: Date.UTC(2026, 10, 20, 17, 0, 0),
    fetchImpl: async (url) => {
      if (url.includes('/heatmap')) return new Response(JSON.stringify({ code: 0, data: { cells: [] } }), { status: 200 })
      return new Response('{}', { status: 200 })
    }
  })
  assert.equal(emptyRep.ok, false)
  assert.equal(emptyRep.code, 'CHECKIN_REPORT_FAILED')

  // request.js MIME 参数与换行折行 data URI
  const foldedUri = `data:image/svg+xml;charset=utf-8;base64,${'ABCD'.repeat(5)}\n${'EFGH'.repeat(5)}==`
  const stats = inlineImageDataUriStats([{ role: 'user', content: `img ${foldedUri} trailing` }])
  assert.equal(stats.inlineImageDataUriCount, 1)
  assert.equal(stats.inlineImageDataUriChars, foldedUri.length)

  // model-catalog 倍率正则防字母粘连误判 & ABORTED 不入 60s 冷却
  const cat = normalizeCatalog({
    models: {
      availableModels: [
        { modelId: 'm-mix', name: 'Mix', _meta: { credits: 'Mix 10 credits' } },
        { modelId: 'm-xl', name: 'XL', _meta: { credits: '100 xlarge' } },
        { modelId: 'm-ok', name: 'OK', _meta: { credits: '0.5x' } }
      ]
    }
  })
  assert.equal(cat.models[0].multiplier, null)
  assert.equal(cat.models[1].multiplier, null)
  assert.equal(cat.models[2].multiplier, 0.5)

  let attempts = 0
  const catalogStore = createModelCatalog(async () => {
    attempts += 1
    if (attempts === 1) throw new CodeBuddyCliError('ABORTED', 'cancelled')
    return { models: [{ id: 'm1', name: 'M1', efforts: [] }], currentModelId: 'm1' }
  })
  const firstSnap = await catalogStore.get({})
  assert.equal(firstSnap.errorCode, 'ABORTED')
  const secondSnap = await catalogStore.get({})
  assert.equal(secondSnap.state, 'ready', 'ABORTED 不应进入 60s 失败冷却')

  // model-response: 原生 text:null 严格报错、深嵌套参数不栈溢出、多代码块不跨块剥离 fence
  assert.throws(
    () => parseStructuredResponse({ text: null, toolCalls: [{ name: 't1', arguments: {} }] }, [{ name: 't1' }]),
    (e) => e.responseDiagnostics?.reason === 'invalid-text-field'
  )
  let deep = { a: 1 }
  for (let i = 0; i < 60; i += 1) deep = { nested: deep }
  const deepJson = JSON.stringify({ text: '', toolCalls: [{ name: 't1', arguments: deep }] })
  assert.doesNotThrow(() => parseModelResponse(deepJson, [{ name: 't1' }]))
  const multiFence = '```json\n{"a":1}\n```\n说明文字\n```python\nprint(1)\n```'
  assert.throws(
    () => parseModelResponse(multiFence, []),
    (e) => e.responseDiagnostics?.normalizations?.includes('markdown-fence') === false
  )
})
