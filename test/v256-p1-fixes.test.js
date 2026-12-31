import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'

import { createQuotaStore } from '../lib/shared/quota-store.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'
import { createAccountStore, isolatedAccountEnv } from '../lib/cn/accounts.js'
import { createConcurrencyGate, createQuotaController } from '../lib/shared/region-controllers.js'
import { runJsonlChildProcess } from '../lib/shared/cli-image-process.js'
import { inspectCliCredential, refreshCliCredentialFile } from '../lib/shared/cli-credentials.js'
import { createProxyFetch } from '../lib/shared/net.js'
import { trustedLocalRequest, readLocalJson } from '../lib/shared/local-http.js'
import { cliEnv } from '../lib/cn/cli-runtime.js'
import { runCnCheckin, runIntlDailyBonus } from '../lib/shared/checkin-client.js'
import { requestLoginState, fetchBilling } from '../lib/shared/quota-client.js'
import { createModelPrefsModule } from '../lib/shared/model-prefs.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

const ROOT = path.resolve(import.meta.dirname, '..')

function startConnectProxy() {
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

test('B-01: quota-store 单飞刷新锁与 CAS clear 防止并发旋转 refreshToken 被误删', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v256-b01-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createQuotaStore({ directory: dir })
  await store.write('acct-1', {
    source: 'device',
    refreshToken: 'rt-v1',
    accessToken: 'at-old',
    expiresAt: Date.now() - 10_000,
    uid: 'u1',
    domain: 'www.codebuddy.cn'
  })

  // CAS clear：模拟磁盘已更新为 rt-v2，携带旧 rt-v1 的 401 清理绝不得误删新令牌
  await store.write('acct-1', {
    source: 'device',
    refreshToken: 'rt-v2',
    accessToken: 'at-new',
    expiresAt: Date.now() + 3600_000,
    uid: 'u1',
    domain: 'www.codebuddy.cn'
  })
  const staleCleared = await store.clear('acct-1', { expectedRefreshToken: 'rt-v1' })
  assert.equal(staleCleared, false, '旧令牌触发的 CAS clear 不得删除已旋转的新令牌')
  assert.equal((await store.read('acct-1'))?.refreshToken, 'rt-v2')

  // 携带当前真实 rt-v2 时允许清除
  const realCleared = await store.clear('acct-1', { expectedRefreshToken: 'rt-v2' })
  assert.equal(realCleared, true)
  assert.equal(await store.read('acct-1'), null)

  // 并发触发签到 + 保活时，通过 refreshWithLock 串行刷新，确保旋转令牌不被二次 401 删除
  await store.write('acct-2', {
    source: 'device',
    refreshToken: 'rt-1',
    accessToken: 'expired',
    expiresAt: Date.now() - 5000,
    uid: 'u2',
    domain: 'www.codebuddy.cn'
  })
  let refreshCalls = 0
  const maint = createAccountMaintenance({
    region: 'cn',
    quotaStore: store,
    getAccounts: () => ({ snapshot: async () => ({ accounts: [] }), configForId: async (b) => b }),
    getConfig: () => ({}),
    fetchImpl: async (url) => {
      if (String(url).includes('/auth/token/refresh')) {
        refreshCalls += 1
        await new Promise((r) => setTimeout(r, 30))
        return { status: 200, text: async () => JSON.stringify({ code: 0, data: { accessToken: `at-${refreshCalls}`, refreshToken: `rt-${refreshCalls + 1}`, expiresIn: 7200 } }) }
      }
      return { status: 200, text: async () => JSON.stringify({ code: 0, data: { today_checked_in: true, streak_days: 3 } }) }
    }
  })
  const [r1, r2] = await Promise.all([
    maint.checkinAccount({ accountId: 'acct-2', accountHome: dir }),
    maint.keepaliveAccount({ accountId: 'acct-2', accountHome: dir })
  ])
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  assert.ok((await store.read('acct-2'))?.refreshToken, '并发刷新后磁盘必须保有最新有效 refreshToken')
})

test('B-02 & B-03 & B-12: accounts mutate 写盘失败回滚、login.ps1 异步读管道防死锁、failover 过滤跨区账号', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v256-b02-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  // B-02: 若目标 index.json 被意外占用为目录导致 rename 失败，add() 必须回滚清理孤儿 UUID 目录且内存不残留脏值
  const badDir = path.join(dir, 'write-fail')
  await mkdir(path.join(badDir, 'index.json'), { recursive: true })
  const brokenStore = createAccountStore({ directory: badDir, platform: 'win32' })
  await assert.rejects(() => brokenStore.add('失败回滚测试'))
  const leftovers = (await readdir(badDir)).filter((name) => name !== 'index.json' && name !== '.lock')
  assert.deepEqual(leftovers, [], '写盘失败后不得残留孤儿 UUID 目录')
  assert.equal(brokenStore.rotationMode(), 'off')

  // B-03: login.ps1 必须在 WaitForExit 前启动 ReadToEndAsync 避免 4 KiB 管道死锁
  const accountsSrc = await readFile(path.join(ROOT, 'lib', 'shared', 'accounts.js'), 'utf8')
  assert.ok(accountsSrc.includes('$outTask=$checkProcess.StandardOutput.ReadToEndAsync()'))
  assert.ok(accountsSrc.includes('$errTask=$checkProcess.StandardError.ReadToEndAsync()'))
  assert.ok(
    accountsSrc.indexOf('ReadToEndAsync()') < accountsSrc.indexOf('$checkProcess.WaitForExit(10000)'),
    'ReadToEndAsync 必须在 WaitForExit 之前调用'
  )

  // B-12: failover 跳过跨区凭据账号，选择本区可用账号
  const okDir = path.join(dir, 'failover')
  const store = createAccountStore({ directory: okDir, platform: 'win32' })
  const a = await store.add('主账号')
  const foreign = await store.add('误放国际凭据')
  const healthy = await store.add('本区健康备用')
  await store.setRotation('quota')
  await store.select(a.id)
  const authPath = (id) => path.join(okDir, id, 'home', 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
  for (const [id, domain] of [[a.id, 'www.codebuddy.cn'], [foreign.id, 'www.codebuddy.ai'], [healthy.id, 'www.codebuddy.cn']]) {
    await mkdir(authPath(id), { recursive: true })
    await writeFile(path.join(authPath(id), 'cred.info'), JSON.stringify({
      account: { uid: id },
      auth: { accessToken: 'tok', domain, expiresAt: Date.now() + 3600_000 }
    }))
  }
  store.markExhausted(a.id)
  const routed = await store.route({}, 'demo-model')
  assert.equal(routed.config.accountId, healthy.id, 'failover 必须跳过跨区凭据账号并选中本区健康账号')
})

test('B-04: runJsonlChildProcess 在 onFinish 同步抛错时仍正常 settle 并清理定时器，且 stderr 切分不产生孤立代理字符', async () => {
  const err = await runJsonlChildProcess({
    command: process.execPath,
    args: ['-e', 'process.stderr.write("😀".repeat(20000)); process.stdout.write("{\\"type\\":\\"result\\"}\\n")'],
    timeoutMs: 5000,
    trackChild: () => {},
    terminateProcess: (c) => { try { c.kill() } catch {} },
    CodeBuddyCliError,
    hooks: {
      onLine(_line, _isTail, ctrl) { ctrl.finish(null) },
      onFinish() { throw new Error('boom-in-onFinish') },
      onAbort(ctrl) { ctrl.finish(new Error('abort')) },
      onTimeout(ctrl) { ctrl.finish(new Error('timeout')) },
      onFirstByteTimeout(ctrl) { ctrl.finish(new Error('fb')) },
      onStdoutOverflow(ctrl) { ctrl.finish(new Error('overflow')) },
      onSpawnError(e, ctrl) { ctrl.finish(e) },
      onClose(_info, ctrl) { ctrl.finish(null) }
    }
  }).catch((e) => e)
  assert.ok(err instanceof Error && err.message === 'boom-in-onFinish', 'onFinish 同步抛错时必须正常 reject 而非永久挂起')
})

test('B-05: region-controllers 修复并发门控跨生命周期隔离、force 并发折叠与 quotaLoggedAt 前缀清理', async () => {
  let active = 0
  const gate = createConcurrencyGate({
    CodeBuddyCliError,
    getActiveCalls: () => active,
    setActiveCalls: (v) => { active = v }
  })
  const oldSlot = await gate.acquireCallSlot(1)
  oldSlot.promote()
  active = 1
  // 模拟插件热重载重置门控
  gate.resetConcurrencyGate()
  const newSlot = await gate.acquireCallSlot(1)
  newSlot.promote()
  active = 1
  // 等待队列中的第二个新请求不应被旧生命周期的 oldSlot.release() 误唤醒
  let wokenEarly = false
  const waiter = gate.acquireCallSlot(1).then((s) => { wokenEarly = true; return s })
  oldSlot.release()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(wokenEarly, false, '旧生命周期 slot.release() 不得误唤醒新实例等待队列')
  active = 0
  newSlot.release()
  const s2 = await waiter
  assert.equal(wokenEarly, true)
  s2.release()

  // readAccountQuota force: true 不得被非 force 在途请求错误折叠
  let calls = 0
  let releaseFirst
  const firstHold = new Promise((r) => { releaseFirst = r })
  const ctrl = createQuotaController({
    region: 'cn',
    officialHome: 'https://www.codebuddy.cn',
    inspectCliCredential: async () => {
      calls += 1
      if (calls === 1) await firstHold
      return { present: false, code: 'CLI_CREDENTIAL_MISSING' }
    },
    createQuotaStore: () => ({ read: async () => null, write: async () => true, clear: async () => true, describe: async () => ({ authorized: false }), refreshWithLock: (_k, fn) => fn() }),
    createProxyFetch: () => fetch,
    requestLoginState: async () => ({ ok: false }),
    exchangeLoginToken: async () => ({ ok: false }),
    fetchLoginAccount: async () => ({ ok: false }),
    readQuota: async () => ({ ok: false }),
    refreshAccessToken: async () => ({ ok: false })
  })
  const p1 = ctrl.readAccountQuota({ accountId: 'a1' }, { force: false })
  const p2 = ctrl.readAccountQuota({ accountId: 'a1' }, { force: true })
  releaseFirst()
  await Promise.all([p1, p2])
  assert.equal(calls, 2, 'force: true 不应被非 force 在途请求错误折叠')
})

test('B-06: cli-credentials 在 localOnly 拒绝无 domain 跨区认领，且秒级文件续期统一返回毫秒级 expiresAt', async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), 'dsh-v256-b06-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const authDir = path.join(home, 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
  await mkdir(authDir, { recursive: true })

  // 1. 仅存在无 domain 的模糊 .info 文件时，localOnly: true（默认目录）必须拒绝跨区认领
  await writeFile(path.join(authDir, 'ambiguous.info'), JSON.stringify({
    account: { uid: 'u-amb' },
    auth: { accessToken: 'tok-amb', refreshToken: 'rt-amb', domain: '', expiresAt: Math.floor(Date.now() / 1000) + 3600 }
  }))
  const cnLocal = await inspectCliCredential({ home, region: 'cn', platform: 'win32', localOnly: true })
  assert.equal(cnLocal.present, false, 'localOnly 默认目录不得认领无 domain 的模糊记录')
  const refreshLocal = await refreshCliCredentialFile({
    home, region: 'cn', platform: 'win32', localOnly: true,
    refreshFn: async () => { throw new Error('must not refresh ambiguous localOnly credential') }
  })
  assert.equal(refreshLocal.ok, false)
  assert.equal(refreshLocal.code, 'CLI_CREDENTIAL_NOT_REFRESHABLE')

  // 2. 秒级 expiresAt 文件续期：磁盘保持秒级，返回值统一为毫秒级
  const secFile = path.join(authDir, 'sec-cn.info')
  const nowSec = Math.floor(Date.now() / 1000)
  await writeFile(secFile, JSON.stringify({
    account: { uid: 'u-cn' },
    auth: { accessToken: 'old-at', refreshToken: 'old-rt', domain: 'www.codebuddy.cn', expiresAt: nowSec + 100 }
  }))
  const nextMs = Date.now() + 7200_000
  const res = await refreshCliCredentialFile({
    home, region: 'cn', platform: 'win32', localOnly: true,
    refreshFn: async () => ({ ok: true, accessToken: 'new-at', refreshToken: 'new-rt', expiresAt: nextMs })
  })
  assert.equal(res.ok, true)
  assert.ok(res.expiresAt >= 1e12, `返回给上层的 expiresAt 必须为毫秒级，实际 ${res.expiresAt}`)
  const saved = JSON.parse(await readFile(secFile, 'utf8'))
  assert.ok(saved.auth.expiresAt < 1e12, '磁盘文件应保持原秒级时间戳单位')
})

test('B-07: createProxyFetch 兼容标准 Headers 实例与 Uint8Array body，并拦截 NAT64/6to4/Teredo 重定向与扩展敏感头', async () => {
  let receivedHeaders = null
  let receivedBody = ''
  const target = http.createServer((req, res) => {
    receivedHeaders = req.headers
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      receivedBody = Buffer.concat(chunks).toString('utf8')
      if (req.url === '/to-nat64') {
        res.writeHead(302, { Location: 'http://[64:ff9b::127.0.0.1]/secret' })
        res.end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"ok":true}')
    })
  })
  await new Promise((r) => target.listen(0, '127.0.0.1', r))
  const targetPort = target.address().port
  const { server: proxy, port: proxyPort } = await startConnectProxy()

  try {
    const pFetch = createProxyFetch(`http://127.0.0.1:${proxyPort}`, fetch, { timeoutMs: 5000 })
    const h = new Headers({ 'X-Custom-Token': 'hello-headers', 'Content-Type': 'text/plain' })
    const res = await pFetch(`http://127.0.0.1:${targetPort}/echo`, {
      method: 'POST',
      headers: h,
      body: new TextEncoder().encode('binary-payload-ok')
    })
    assert.equal(res.status, 200)
    assert.equal(receivedHeaders['x-custom-token'], 'hello-headers', 'Headers 实例中的请求头必须完整透传')
    assert.equal(receivedBody, 'binary-payload-ok', 'Uint8Array body 必须原样传输而非转成逗号数字串')

    const netSrc = await readFile(path.join(ROOT, 'lib', 'shared', 'net-ssrf.js'), 'utf8')
    assert.ok(netSrc.includes('x-api-key') && netSrc.includes('x-access-token') && netSrc.includes('x-domain'))
    assert.ok(netSrc.includes('0x64') && netSrc.includes('0x9b') && netSrc.includes('0x20'))
  } finally {
    proxy.closeAllConnections?.()
    target.closeAllConnections?.()
    await new Promise((r) => proxy.close(r))
    await new Promise((r) => target.close(r))
  }
})

test('B-08: local-http 强校验 remoteAddress 回环、Sec-Fetch-Site、默认端口规范化与读取超时', async () => {
  const baseHeaders = {
    host: 'localhost:80',
    origin: 'http://localhost',
    'x-dsh-codebuddy-action': '1',
    'content-type': 'application/json',
    'sec-fetch-site': 'same-origin'
  }
  assert.equal(trustedLocalRequest({ headers: baseHeaders, socket: { remoteAddress: '127.0.0.1' } }, true), true, 'localhost:80 与 http://localhost 规范化后同源放行')
  assert.equal(trustedLocalRequest({ headers: baseHeaders, socket: { remoteAddress: '::ffff:127.0.0.1' } }, true), true)
  assert.equal(trustedLocalRequest({ headers: baseHeaders, socket: { remoteAddress: '10.0.0.9' } }, true), false, '非回环 remoteAddress 必须拒绝')
  assert.equal(trustedLocalRequest({ headers: { ...baseHeaders, 'sec-fetch-site': 'cross-site' }, socket: { remoteAddress: '127.0.0.1' } }, true), false, 'cross-site 写请求必须拒绝')

  // 慢速流超时
  const hanging = new Readable({ read() {} })
  const keepAlive = setInterval(() => {}, 50)
  try {
    await assert.rejects(() => readLocalJson(hanging, 1024, 'invalid-body', 60), /request-timeout/u)
  } finally {
    clearInterval(keepAlive)
  }
})

test('B-09: cliEnv 与 isolatedAccountEnv 剥离第三方敏感凭证/NODE_TLS_REJECT_UNAUTHORIZED/NO_PROXY，且 CN 开启运行期入口校验', async () => {
  const parent = {
    OPENAI_API_KEY: 'sk-openai',
    DEEPSEEK_API_KEY: 'sk-ds',
    GITHUB_TOKEN: 'ghp_xxx',
    AWS_SECRET_ACCESS_KEY: 'aws-sec',
    NODE_OPTIONS: '--require evil',
    NODE_TLS_REJECT_UNAUTHORIZED: '0',
    NO_PROXY: '*',
    PATH: '/usr/bin'
  }
  const single = cliEnv({ proxyUrl: 'http://127.0.0.1:7897' }, parent)
  for (const key of ['OPENAI_API_KEY', 'DEEPSEEK_API_KEY', 'GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'NODE_OPTIONS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NO_PROXY']) {
    assert.equal(single[key], undefined, `单账号 cliEnv 必须剥离 ${key}`)
  }
  const isolated = isolatedAccountEnv({ accountHome: path.resolve('iso-home'), configDir: path.resolve('iso-cfg'), proxyUrl: 'http://127.0.0.1:7897' }, parent)
  for (const key of ['OPENAI_API_KEY', 'DEEPSEEK_API_KEY', 'GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'NODE_OPTIONS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NO_PROXY']) {
    assert.equal(isolated[key], undefined, `多账号 isolatedAccountEnv 必须剥离 ${key}`)
  }
  const cnAccountsSrc = await readFile(path.join(ROOT, 'lib', 'cn', 'accounts.js'), 'utf8')
  assert.ok(cnAccountsSrc.includes('checkInvocationInAssertReady: true'), 'CN 必须与 INTL 一致启用运行期 CLI 入口白名单校验')
})

test('B-10 & B-11: checkin/quota/maintenance/model-prefs 边界与跨平台加固', async (t) => {
  // 1. 国际版活跃上报返回 HTML 网关错误页或字符串错误码不得误判成功
  const htmlRes = await runIntlDailyBonus({
    accessToken: 'tok',
    account: { uid: 'u1' },
    fetchImpl: async (url) => {
      if (String(url).includes('/heatmap')) return { status: 200, text: async () => JSON.stringify({ code: 0, data: { cells: [{ date: '2020-01-01', score: 1 }] } }) }
      if (String(url).includes('/report')) return { status: 200, text: async () => '<html>502 Bad Gateway</html>' }
      return { status: 200, text: async () => '{}' }
    }
  })
  assert.equal(htmlRes.ok, false)
  assert.equal(htmlRes.code, 'CHECKIN_REPORT_FAILED')

  const strCodeRes = await runIntlDailyBonus({
    accessToken: 'tok',
    account: { uid: 'u1' },
    fetchImpl: async (url) => {
      if (String(url).includes('/heatmap')) return { status: 200, text: async () => JSON.stringify({ code: 0, data: { cells: [{ date: '2020-01-01', score: 1 }] } }) }
      if (String(url).includes('/report')) return { status: 200, text: async () => JSON.stringify({ code: '40001', msg: 'denied' }) }
      return { status: 200, text: async () => '{}' }
    }
  })
  assert.equal(strCodeRes.ok, false)
  assert.equal(strCodeRes.code, 'CHECKIN_REPORT_FAILED')

  // 2. CN Step 1 预检 401 直接短路返回 CHECKIN_UNAUTHORIZED，不发 Step 2
  let cnCalls = 0
  const cnUnauth = await runCnCheckin({
    accessToken: 'expired',
    fetchImpl: async () => { cnCalls += 1; return { status: 401, text: async () => '{"msg":"expired"}' } }
  })
  assert.equal(cnUnauth.ok, false)
  assert.equal(cnUnauth.code, 'CHECKIN_UNAUTHORIZED')
  assert.equal(cnCalls, 1, 'Step 1 返回 401 后不得继续发起 Step 2 领奖请求')

  // 3. quota-client requestLoginState 按区严格隔离授权跳转域，拒绝跨区及带 userinfo 的 URL
  const cnGotAi = await requestLoginState({
    region: 'cn',
    fetchImpl: async () => ({ status: 200, text: async () => JSON.stringify({ code: 0, data: { state: 's1', url: 'https://www.codebuddy.ai/login' } }) })
  })
  assert.equal(cnGotAi.ok, false, 'CN 区域不得接受 .ai 跳转域名')
  const userinfoUrl = await requestLoginState({
    region: 'cn',
    fetchImpl: async () => ({ status: 200, text: async () => JSON.stringify({ code: 0, data: { state: 's1', url: 'https://evil:pass@www.codebuddy.cn/login' } }) })
  })
  assert.equal(userinfoUrl.ok, false, '不得接受含内嵌 userinfo 的授权链接')

  // 4. quota-client 直连超大响应 >2 MiB 被安全截断拒绝
  const hugeRes = await fetchBilling({
    region: 'cn',
    accessToken: 'tok',
    fetchImpl: async () => ({ status: 200, text: async () => 'x'.repeat(2 * 1024 * 1024 + 64) })
  })
  assert.equal(hugeRes.ok, false)

  // 5. account-maintenance listTargetConfigs 纳入仅绑定设备授权（无 CLI .info）的账号
  const qDir = await mkdtemp(path.join(tmpdir(), 'dsh-v256-maint-'))
  t.after(() => rm(qDir, { recursive: true, force: true }))
  const qStore = createQuotaStore({ directory: qDir })
  await qStore.write('dev-only', { source: 'device', refreshToken: 'rt-ok', accessToken: 'at-ok', expiresAt: Date.now() + 3600_000, uid: 'u-dev', domain: 'www.codebuddy.cn' })
  const maint = createAccountMaintenance({
    region: 'cn',
    quotaStore: qStore,
    getAccounts: () => ({
      snapshot: async () => ({ defaultLogin: { present: false, code: 'CLI_CREDENTIAL_MISSING' }, accounts: [{ id: 'dev-only', credentialsPresent: false }] }),
      configForId: async (base, id) => ({ ...base, accountId: id, accountHome: qDir })
    }),
    getConfig: () => ({}),
    fetchImpl: async () => ({ status: 200, text: async () => JSON.stringify({ code: 0, data: { today_checked_in: true, streak_days: 1 } }) })
  })
  const allRes = await maint.checkinAll({})
  assert.equal(allRes.ok, true, '仅绑定设备授权的账号应被纳入批量签到')
  assert.equal(allRes.results['dev-only']?.ok, true)

  // 6. model-prefs 跨平台路径不再在 macOS/Linux 硬编码 AppData/Local
  const prefsMod = createModelPrefsModule({ defaultRegion: 'cn', CodeBuddyCliError })
  const macDir = prefsMod.preferencesDirectory('cn', 'darwin', {})
  const linDir = prefsMod.preferencesDirectory('cn', 'linux', { XDG_CONFIG_HOME: '/tmp/xdg' })
  assert.ok(macDir.includes('Library') && !macDir.includes('AppData'), 'macOS 应使用 Library/Application Support')
  assert.ok(linDir.startsWith(path.join('/tmp/xdg', 'dsh-codebuddy-cli-cn')) && !linDir.includes('AppData'), 'Linux 应使用 XDG_CONFIG_HOME')
})
