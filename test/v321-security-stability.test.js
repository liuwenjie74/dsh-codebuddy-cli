import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createProxyFetch } from '../lib/shared/net.js'
import { createCliRuntimeModule } from '../lib/shared/cli-runtime.js'
import { readBoundedJson, upstreamFailure } from '../lib/shared/upstream-http.js'
import { redactCommonSecrets } from '../lib/shared/redact.js'
import { requestLoginState, exchangeLoginToken } from '../lib/shared/quota-client.js'
import { runCnCheckin } from '../lib/shared/checkin-client.js'
import { createQuotaController } from '../lib/shared/region-controllers.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { createQuotaStore } from '../lib/shared/quota-store.js'
import { CodeBuddyCliError } from '../lib/shared/cli-response.js'
import { loadClientFeedbackKit } from './helpers/ui-harness.js'

const ROOT = path.resolve(import.meta.dirname, '..')

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v321-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

test('v3.2.1 F-11: createProxyFetch 在 timeoutMs: 0 时禁用超时并允许延迟请求正常完成', async () => {
  const targetSrv = http.createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, mode: 'no-timeout' }))
    }, 50)
  })
  await new Promise((resolve) => targetSrv.listen(0, '127.0.0.1', resolve))
  const targetPort = targetSrv.address().port

  const proxySrv = http.createServer()
  proxySrv.on('connect', (_req, clientSocket) => {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    const upstream = net.connect(targetPort, '127.0.0.1')
    clientSocket.pipe(upstream)
    upstream.pipe(clientSocket)
    clientSocket.on('error', () => upstream.destroy())
    upstream.on('error', () => clientSocket.destroy())
  })
  await new Promise((resolve) => proxySrv.listen(0, '127.0.0.1', resolve))
  const proxyPort = proxySrv.address().port

  try {
    const noTimeoutFetch = createProxyFetch(`http://127.0.0.1:${proxyPort}`, fetch, { timeoutMs: 0 })
    const res = await noTimeoutFetch(`http://127.0.0.1:${targetPort}/ok`)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true, mode: 'no-timeout' })

    const shortTimeoutFetch = createProxyFetch(`http://127.0.0.1:${proxyPort}`, fetch, { timeoutMs: 15 })
    await assert.rejects(() => shortTimeoutFetch(`http://127.0.0.1:${targetPort}/ok`), (err) => err?.name === 'TimeoutError')
  } finally {
    await new Promise((resolve) => proxySrv.close(resolve))
    await new Promise((resolve) => targetSrv.close(resolve))
  }
})

test('v3.2.1 F-12: ensureCli 强制校验非空 response.url、响应类型、体积上限及脚本内容合法性', async () => {
  const runtime = createCliRuntimeModule({
    regionDirName: 'dsh-v321-test',
    installBaseUrl: 'https://www.codebuddy.cn',
    trustedInstallHosts: ['codebuddy.cn'],
    CodeBuddyCliError,
    runProcess: async () => ({ stdout: '', stderr: '' }),
    cliInvocation: (p) => ({ command: p, args: [] })
  })

  const runCase = async (response) => {
    let executed = false
    try {
      await runtime.ensureCli({}, {
        findNpm: async () => null,
        allowRemoteScript: true,
        inspect: async () => { throw new CodeBuddyCliError('CLI_NOT_FOUND', 'missing') },
        fetchImpl: async () => response,
        run: async () => { executed = true; throw new Error('SENTINEL_RUN') }
      })
      return { executed, scriptErrorCode: '' }
    } catch (err) {
      return { executed, scriptErrorCode: err?.installDiagnostics?.scriptErrorCode || '' }
    }
  }

  // 1. 空 response.url 或非法/带 userinfo 的 URL 必须拒绝
  const emptyUrlRes = await runCase(new Response('#!/bin/bash\necho hi'))
  assert.equal(emptyUrlRes.executed, false)
  assert.equal(emptyUrlRes.scriptErrorCode, 'installer redirected to untrusted origin')

  const userinfoUrlRes = await runCase({
    ok: true,
    url: 'https://user:pass@www.codebuddy.cn/cli/install.sh',
    headers: new Headers(),
    text: async () => '#!/bin/bash\necho hi'
  })
  assert.equal(userinfoUrlRes.executed, false)
  assert.equal(userinfoUrlRes.scriptErrorCode, 'installer redirected to untrusted origin')

  // 2. 非脚本 Content-Type 或 JSON 报错体必须拒绝
  const htmlTypeRes = await runCase({
    ok: true,
    url: 'https://www.codebuddy.cn/cli/install.sh',
    headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
    text: async () => '# looks like script'
  })
  assert.equal(htmlTypeRes.executed, false)
  assert.equal(htmlTypeRes.scriptErrorCode, 'installer content failed validation')

  const jsonBodyRes = await runCase({
    ok: true,
    url: 'https://www.codebuddy.cn/cli/install.sh',
    headers: new Headers({ 'content-type': 'text/plain' }),
    text: async () => '{"error":"forbidden"}'
  })
  assert.equal(jsonBodyRes.executed, false)
  assert.equal(jsonBodyRes.scriptErrorCode, 'installer content failed validation')

  // 3. 超出 256 KiB Content-Length 或正文必须拒绝
  const oversizedHeaderRes = await runCase({
    ok: true,
    url: 'https://www.codebuddy.cn/cli/install.sh',
    headers: new Headers({ 'content-length': String(300 * 1024) }),
    text: async () => '# short'
  })
  assert.equal(oversizedHeaderRes.executed, false)
  assert.equal(oversizedHeaderRes.scriptErrorCode, 'installer too large')

  // 4. 合法白名单 HTTPS 与脚本文本放行
  const validRes = await runCase({
    ok: true,
    url: 'https://www.codebuddy.cn/cli/install.sh',
    headers: new Headers({ 'content-type': 'text/plain' }),
    text: async () => '#!/bin/bash\necho install'
  })
  assert.equal(validRes.executed, true)
  assert.equal(validRes.scriptErrorCode, 'SENTINEL_RUN')
})

test('v3.2.1 F-17: readBoundedJson 在流式读体中途立即响应 AbortSignal 并取消 reader', async () => {
  let cancelCalled = false
  const hangingStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"partial":'))
    },
    pull() {
      return new Promise(() => {})
    },
    cancel() {
      cancelCalled = true
    }
  })

  const ac = new AbortController()
  setTimeout(() => ac.abort(), 35)
  const t0 = Date.now()
  await assert.rejects(
    () => readBoundedJson(new Response(hangingStream, { status: 200 }), 4096, { timeoutMs: 5000, signal: ac.signal }),
    (err) => err?.name === 'AbortError'
  )
  assert.equal(cancelCalled, true, 'abort 时必须主动取消底层 reader')
  assert.ok(Date.now() - t0 < 1000, 'abort 必须立即中断读取，不得等到 timeoutMs')

  // 预中止 signal 立即抛 AbortError
  const preAborted = new AbortController()
  preAborted.abort()
  await assert.rejects(
    () => readBoundedJson({ status: 200, text: async () => '{}' }, 4096, { signal: preAborted.signal }),
    (err) => err?.name === 'AbortError'
  )

  // checkin-client 读体中途 abort 优雅返回 CHECKIN_ABORTED
  const ckAc = new AbortController()
  const ckRes = await runCnCheckin({
    accessToken: 'at-1',
    signal: ckAc.signal,
    fetchImpl: async () => {
      setTimeout(() => ckAc.abort(), 25)
      return new Response(new ReadableStream({ pull() { return new Promise(() => {}) } }), { status: 200 })
    }
  })
  assert.equal(ckRes.ok, false)
  assert.equal(ckRes.code, 'CHECKIN_ABORTED')
})

test('v3.2.1 F-14 & F-22 & F-34: Cookie/新型密钥前缀脱敏前后端一致、upstreamFailure 脱敏及外链 noopener noreferrer', async () => {
  // 动态拼接假密钥样本，避免静态测试字面量触发 GitHub Push Protection 误报
  const synth = (...parts) => parts.join('')
  const fakeKeys = [
    synth('AS', 'IA', '1234567890ABCDEF'),
    synth('AK', 'ID', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('LT', 'AI', '1234567890abcdef'),
    synth('xo', 'xb-', '1234567890-secretSlackToken'),
    synth('gl', 'pat-', 'abcdefghijklmnopqrst'),
    synth('h', 'f_', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('np', 'm_', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('gs', 'k_', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('pp', 'lx_', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('xa', 'i-', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('wh', 'sec_', 'abcdefghijklmnopqrstuvwxyz'),
    synth('sk_', 'live_', 'abcdefghijklmnopqrstuvwxyz'),
    synth('ya', '29.', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('S', 'G.', 'abcdefghijklmnop.qrstuvwxyz123456'),
    synth('PM', 'AK-', '1234567890abcdef1234567890'),
    synth('sb', 'p_', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('lin_', 'api_', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('nt', 'n_', 'abcdefghijklmnopqrstuvwxyz1234'),
    synth('dop_', 'v1_', '0123456789abcdef0123456789abcdef'),
    synth('da', 'pi', '0123456789abcdef0123456789abcdef')
  ]
  const sample = [
    'Cookie: sid=cookie_hdr_secret_1; csrf=cookie_hdr_secret_2',
    'Set-Cookie: session=set_cookie_secret_3; Path=/; HttpOnly',
    'cookie=sid=cookie_eq_secret_4; theme=dark',
    'cookie=single_cookie_eq_5 next=keep_visible',
    'https://api.example.com/v1?cookie=query_cookie_6&ok=1',
    'JSESSIONID=jsess_secret_7 PHPSESSID=phpsess_secret_8 session_id=sid_secret_9',
    ...fakeKeys
  ].join('\n')

  const backend = redactCommonSecrets(sample, { mode: 'sample' })
  const kit = loadClientFeedbackKit()
  const frontend = kit.redact(sample)
  assert.equal(frontend, backend, '前后端 @redact-block 脱敏输出必须完全一致')

  const leaks = [
    'cookie_hdr_secret_1', 'cookie_hdr_secret_2', 'set_cookie_secret_3',
    'cookie_eq_secret_4', 'single_cookie_eq_5', 'query_cookie_6',
    'jsess_secret_7', 'phpsess_secret_8', 'sid_secret_9',
    ...fakeKeys
  ]
  for (const leak of leaks) {
    assert.equal(backend.includes(leak), false, `脱敏后不得泄露: ${leak}`)
  }
  assert.ok(backend.includes('next=keep_visible'), '无分号 cookie= 不得吞掉同行后续非敏感字段')
  assert.ok(backend.includes('&ok=1'), '查询串 ?cookie= 脱敏不得吞掉后续 &ok=1')
  assert.equal(redactCommonSecrets(backend, { mode: 'sample' }), backend, '二次脱敏必须严格幂等')

  // F-22: upstreamFailure 与 quota-client/checkin-client 错误摘要脱敏
  const fail = upstreamFailure('QUOTA_BILLING_FAILED', 'upstream rejected Authorization: Bearer top_secret_tok_999 Cookie: sid=leak_cookie_999')
  assert.equal(fail.message.includes('top_secret_tok_999'), false)
  assert.equal(fail.message.includes('leak_cookie_999'), false)

  const pendingRes = await exchangeLoginToken({
    region: 'cn',
    state: 'st-1',
    fetchImpl: async () => new Response(JSON.stringify({ code: '11217', msg: 'pending Authorization: Bearer pending_secret_123' }), { status: 200 })
  })
  assert.equal(pendingRes.code, 'QUOTA_PENDING')
  assert.equal(pendingRes.message.includes('pending_secret_123'), false)

  const loginStateFail = await requestLoginState({
    region: 'cn',
    fetchImpl: async () => new Response('Set-Cookie: sess=gateway_leak_abc; HttpOnly', { status: 502 })
  })
  assert.equal(loginStateFail.ok, false)
  assert.equal(loginStateFail.message.includes('gateway_leak_abc'), false)

  // F-34: 前端所有 target="_blank" 外链必须包含 noopener noreferrer
  const fbSrc = await readFile(path.join(ROOT, 'src/client/30-feedback.js'), 'utf8')
  const clientSrc = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  assert.equal(fbSrc.includes("rel: 'noreferrer'"), false)
  assert.ok(fbSrc.includes("rel: 'noopener noreferrer'"))
  assert.equal(clientSrc.includes("rel: 'noreferrer'"), false)
})

test('v3.2.1 F-21: 非法 proxyUrl 在账号维护/额度控制器与 /actions 路由均返回结构化 PROXY_URL_INVALID 而非 500', async (t) => {
  await withTempDir(t, async (dir) => {
    const invalidFetch = createProxyFetch('not-a-valid-proxy', fetch)
    await assert.rejects(() => invalidFetch('https://example.com'), (err) => err?.code === 'PROXY_URL_INVALID')

    const store = createQuotaStore({ directory: path.join(dir, 'quota') })
    const ctrl = createQuotaController({
      region: 'cn',
      officialHome: 'https://www.codebuddy.cn',
      inspectCliCredential: async () => ({ present: false, code: 'CLI_CREDENTIAL_MISSING' }),
      createQuotaStore: () => store,
      createProxyFetch,
      requestLoginState: async () => ({ ok: true, state: 's', url: 'https://www.codebuddy.cn/a' }),
      exchangeLoginToken: async () => ({ ok: true, accessToken: 'a', refreshToken: 'r' }),
      fetchLoginAccount: async () => ({ ok: true, uid: 'u1', nickname: 'n', domain: 'codebuddy.cn' }),
      readQuota: async () => ({ ok: true, remain: 1, total: 10, used: 9, packages: [], fetchedAt: Date.now() }),
      refreshAccessToken: async () => ({ ok: true, accessToken: 'a', refreshToken: 'r' })
    })
    const startRes = await ctrl.handleQuotaAction('quotaStart', { proxyUrl: 'ftp://bad-proxy:8080' })
    assert.equal(startRes.ok, false)
    assert.equal(startRes.code, 'PROXY_URL_INVALID')

    const maint = createAccountMaintenance({
      region: 'cn',
      quotaStore: store,
      getAccounts: () => ({ snapshot: async () => ({ accounts: [], supported: false }), configForId: async (c) => c }),
      getConfig: () => ({ proxyUrl: 'ftp://bad-proxy:8080' })
    })
    const ck = await maint.checkinAccount({ proxyUrl: 'ftp://bad-proxy:8080' }, { force: true })
    assert.equal(ck.ok, false)
    assert.equal(ck.code, 'PROXY_URL_INVALID')

    const ka = await maint.keepaliveAccount({ proxyUrl: 'ftp://bad-proxy:8080' })
    assert.equal(ka.ok, false)
    assert.equal(ka.code, 'PROXY_URL_INVALID')

    // 路由层兜底捕获同步抛出的 PROXY_URL_INVALID 返回 400 而非 500
    let actionHandler = null
    const routes = createRegionRoutes({
      region: 'cn',
      provider: 'codebuddy-cli-cn',
      routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
      officialHome: 'https://www.codebuddy.cn',
      installationGuide: 'https://www.codebuddy.cn',
      CodeBuddyCliError,
      safeErrorCode: (e) => e?.code || 'ERR',
      safeMessage: (e) => e?.message || 'err',
      validModelId: () => true,
      accounts: {
        snapshot: async () => ({ accounts: [] }),
        selected: async (c) => c,
        configForId: async (c) => c
      },
      prefs: { hidden: () => new Set() },
      logs: { export: async () => ({}) },
      quota: {},
      quotaState: { byKey: new Map(), pending: new Map() },
      emptyBalance: () => ({ available: false }),
      quotaKey: () => 'legacy',
      handleQuotaAction: async () => {
        const err = new Error('invalid proxyUrl')
        err.code = 'PROXY_URL_INVALID'
        throw err
      },
      getConfig: () => ({}),
      configOf: (c) => c,
      checkCli: async () => ({ state: 'available' }),
      ensureCli: async () => ({}),
      inspectCli: async () => ({}),
      resolveCli: async () => '',
      loginCommand: () => '',
      storeForUsage: { ready: Promise.resolve(), query: () => ({}) },
      isUsageStoreActive: () => true,
      getMaintenance: () => maint,
      metrics: {
        runtimeStatus: { activeCalls: 0, setup: { state: 'idle' }, cliCheck: { state: 'idle' } },
        accountUsageFor: () => ({}),
        accountLastUsed: () => 0,
        deleteAccountMetrics: () => {},
        usageSnapshot: () => ({})
      },
      lastCliCheckedAt: new Map(),
      cliCheckKeyOf: () => 'k',
      recordCliCheckTime: () => {},
      isDisposed: () => false,
      controller: new AbortController()
    })
    routes.registerStatusRoute({
      webServer: {
        register({ path: p, handler }) {
          if (p === '/a') actionHandler = handler
          return () => {}
        }
      },
      emit() {},
      effect() {}
    }, { snapshot: () => ({ models: [] }), get: async () => ({}) })

    const srv = http.createServer((req, res) => { void actionHandler(req, res) })
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
    const srvPort = srv.address().port
    try {
      const resp = await fetch(`http://127.0.0.1:${srvPort}/a`, {
        method: 'POST',
        headers: {
          origin: `http://127.0.0.1:${srvPort}`,
          'sec-fetch-site': 'same-origin',
          'x-dsh-codebuddy-action': '1',
          'content-type': 'application/json'
        },
        body: JSON.stringify({ action: 'quotaStart' })
      })
      assert.equal(resp.status, 400, '非法 proxyUrl 绝不能返回 HTTP 500')
      const payload = await resp.json()
      assert.equal(payload.code, 'PROXY_URL_INVALID')
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }
  })
})

test('v3.2.1 F-25: quotaPoll 在 readQuota 失败前已完成 refreshToken 持久化，避免一次性授权凭据丢失', async (t) => {
  await withTempDir(t, async (dir) => {
    const store = createQuotaStore({ directory: path.join(dir, 'quota') })
    let readAttempts = 0
    const ctrl = createQuotaController({
      region: 'cn',
      officialHome: 'https://www.codebuddy.cn',
      inspectCliCredential: async () => ({ present: false, code: 'CLI_CREDENTIAL_MISSING' }),
      createQuotaStore: () => store,
      createProxyFetch: () => async () => { throw new Error('unexpected') },
      requestLoginState: async () => ({ ok: true, state: 'st-f25', url: 'https://www.codebuddy.cn/login' }),
      exchangeLoginToken: async () => ({ ok: true, accessToken: 'at-new', refreshToken: 'rt-rotated-once', expiresAt: Date.now() + 7200_000 }),
      fetchLoginAccount: async () => ({ ok: true, uid: 'u-f25', nickname: 'Alice', domain: 'codebuddy.cn' }),
      readQuota: async () => {
        readAttempts += 1
        if (readAttempts === 1) return { ok: false, code: 'QUOTA_NETWORK', message: 'temporary network blip' }
        return { ok: true, remain: 88, total: 100, used: 12, packages: [], fetchedAt: Date.now() }
      },
      refreshAccessToken: async () => ({ ok: true, accessToken: 'at-new', refreshToken: 'rt-rotated-once', expiresAt: Date.now() + 7200_000 })
    })

    await ctrl.handleQuotaAction('quotaStart', {})
    const firstPoll = await ctrl.handleQuotaAction('quotaPoll', {})
    assert.equal(firstPoll.ok, false)
    assert.equal(firstPoll.code, 'QUOTA_NETWORK')

    // 虽然首次 readQuota 失败，但新签发的 refreshToken 必须已原子持久化落盘
    const saved = await store.read('legacy')
    assert.equal(saved?.refreshToken, 'rt-rotated-once')
    assert.equal(saved?.accessToken, 'at-new')

    // 后续直接刷新额度即可复用已落盘凭据成功，无需重新走设备授权
    const refreshRes = await ctrl.handleQuotaAction('quotaRefresh', {})
    assert.equal(refreshRes.ok, true)
    assert.equal(refreshRes.balance.remain, 88)
  })
})

test('v3.2.1 F-26: quotaFailures 与 quotaRejects 共享统一计数口径，交替瞬态失败不干扰且成功后统一清零', async (t) => {
  await withTempDir(t, async (dir) => {
    const store = createQuotaStore({ directory: path.join(dir, 'quota') })
    const seed = async (rt = 'rt-shared') => {
      await store.write('legacy', {
        source: 'device',
        refreshToken: rt,
        accessToken: 'at-expired',
        expiresAt: 1,
        uid: 'u-f26',
        nickname: 'Tester',
        domain: 'codebuddy.cn',
        savedAt: Date.now()
      })
    }
    await seed('rt-shared-1')

    let nextRefreshBehavior = 'reject'
    const ctrl = createQuotaController({
      region: 'cn',
      officialHome: 'https://www.codebuddy.cn',
      inspectCliCredential: async () => ({ present: false, code: 'CLI_CREDENTIAL_MISSING' }),
      createQuotaStore: () => store,
      createProxyFetch: () => async () => { throw new Error('unexpected') },
      requestLoginState: async () => ({ ok: true, state: 's', url: 'https://www.codebuddy.cn/a' }),
      exchangeLoginToken: async () => ({ ok: true, accessToken: 'a', refreshToken: 'r' }),
      fetchLoginAccount: async () => ({ ok: true, uid: 'u-f26', nickname: 'Tester', domain: 'codebuddy.cn' }),
      readQuota: async () => ({ ok: true, remain: 50, total: 100, used: 50, packages: [], fetchedAt: Date.now() }),
      refreshAccessToken: async () => {
        if (nextRefreshBehavior === 'network') return { ok: false, code: 'QUOTA_NETWORK', message: 'net hiccup' }
        if (nextRefreshBehavior === 'ok') return { ok: true, accessToken: 'at-fresh', refreshToken: 'rt-shared-2', expiresAt: Date.now() + 7200_000 }
        return { ok: false, code: 'QUOTA_REFRESH_REJECTED', status: 401, message: 'revoked' }
      }
    })

    const maint = createAccountMaintenance({
      region: 'cn',
      quotaStore: store,
      getAccounts: () => ({ snapshot: async () => ({ accounts: [], supported: false }), configForId: async (c) => c }),
      getConfig: () => ({}),
      onQuotaInvalidated: (key) => ctrl.invalidateCache(key),
      recordQuotaRejection: (key, opts) => ctrl.recordQuotaRejection(key, opts),
      resetQuotaRejections: (key) => ctrl.resetQuotaRejections(key),
      fetchImpl: async () => new Response(JSON.stringify({ code: 401, msg: 'revoked' }), { status: 401 })
    })

    // 第 1 次拒绝来自保活维护模块 -> 共享计数=1（onQuotaInvalidated 仅清缓存，不清计数）
    const ka1 = await maint.keepaliveAccount({})
    assert.equal(ka1.ok, false)
    assert.equal(ka1.code, 'QUOTA_REFRESH_REJECTED')
    assert.ok(await store.read('legacy'), '第 1 次拒绝后应保留凭据')

    // 中间插入瞬态网络错误 -> 不累加也不清零拒绝计数
    nextRefreshBehavior = 'network'
    const netErr = await ctrl.handleQuotaAction('quotaRefresh', {})
    assert.equal(netErr.code, 'QUOTA_NETWORK')
    assert.ok(await store.read('legacy'))

    // 第 2 次拒绝来自额度控制器 -> 共享计数=2
    nextRefreshBehavior = 'reject'
    const q2 = await ctrl.handleQuotaAction('quotaRefresh', {})
    assert.equal(q2.attempts, 2)
    assert.equal(q2.cleared, undefined)
    assert.ok(await store.read('legacy'))

    // 第 3 次拒绝来自额度控制器 -> 累计满 3 次，立即清除本地凭据
    const q3 = await ctrl.handleQuotaAction('quotaRefresh', {})
    assert.equal(q3.attempts, 3)
    assert.equal(q3.cleared, true)
    assert.equal(await store.read('legacy'), null)

    // 验证成功后统一清零：重新写入凭据 -> 保活拒绝 2 次 -> 控制器刷新成功 -> 再拒绝 1 次应重新从 1 计数且不删凭据
    await seed('rt-shared-reset')
    await maint.keepaliveAccount({})
    await maint.keepaliveAccount({})
    nextRefreshBehavior = 'ok'
    const okRes = await ctrl.handleQuotaAction('quotaRefresh', {})
    assert.equal(okRes.ok, true)

    await seed('rt-shared-after-ok')
    nextRefreshBehavior = 'reject'
    const afterReset = await ctrl.handleQuotaAction('quotaRefresh', {})
    assert.equal(afterReset.attempts, 1)
    assert.equal(afterReset.cleared, undefined)
    assert.ok(await store.read('legacy'))
  })
})
