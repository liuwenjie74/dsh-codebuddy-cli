import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

import { redactCommonSecrets } from '../lib/shared/redact.js'
import { redactText } from '../lib/shared/request-audit.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'
import { createQuotaStore } from '../lib/shared/quota-store.js'
import { cliAuthDirectory } from '../lib/shared/cli-credentials.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { CodeBuddyCliError } from '../lib/shared/cli-response.js'
import { ACCOUNT_CLI_VERIFIED_VERSIONS } from '../lib/shared/cli-version.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v308-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

async function loadClientFeedbackKit() {
  const src = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  const pathStart = src.indexOf('function redactUserPath(')
  const pathEnd = src.indexOf('async function copyText(', pathStart)
  assert.ok(pathStart > 0 && pathEnd > pathStart, '应在 lib/client.js 中定位 redactUserPath')
  const start = src.indexOf('function createFeedbackKit(')
  const end = src.indexOf('function IssueFeedback(', start)
  assert.ok(start > 0 && end > start, '应在 lib/client.js 中定位 createFeedbackKit')
  const sandbox = vm.createContext({
    TextEncoder,
    DataView,
    Uint8Array,
    ArrayBuffer,
    crypto: globalThis.crypto,
    URL,
    Blob,
    JSON,
    Math,
    Date,
    Promise,
    Set,
    Map,
    Object,
    Array,
    Number,
    String,
    RegExp,
    Error
  })
  return vm.runInContext(`(() => { ${src.slice(pathStart, pathEnd)}\n${src.slice(start, end)}; return createFeedbackKit() })()`, sandbox)
}

function makeWaitCiRunner(releaseSrc) {
  const startToken = '} else if (!localRelease && waitCi) {'
  const endToken = '\n} else {'
  const start = releaseSrc.indexOf(startToken)
  assert.ok(start > 0, '应在 scripts/release.mjs 中定位 --wait-ci 分支')
  const end = releaseSrc.indexOf(endToken, start + startToken.length)
  assert.ok(end > start, '应在 scripts/release.mjs 中定位 --wait-ci 分支结尾')
  const body = releaseSrc.slice(start + startToken.length, end)
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  return new AsyncFunction(
    'deps',
    `const { readToken, tagPushStartedAt, readFile, tgzPath, localSha, createHash, Buffer, tgzName, sumsName, owner, repo, tag, api, log, fail, setTimeout, Date } = deps\n${body}`
  )
}

test('v3.0.8 #1: release.mjs --wait-ci 校验 SHA256SUMS 新鲜度、大小、digest 及秒级时间截断', async () => {
  const releaseSrc = await readFile(path.join(ROOT, 'scripts/release.mjs'), 'utf8')
  const runWaitCi = makeWaitCiRunner(releaseSrc)

  const tgzBytes = Buffer.from('fake-release-tarball-content-v308', 'utf8')
  const tgzName = 'dsh-codebuddy-cli-3.0.8.tgz'
  const sumsName = 'SHA256SUMS-3.0.8.txt'
  const expectedSha = createHash('sha256').update(tgzBytes).digest('hex')
  const expectedSumsBytes = Buffer.from(`${expectedSha}  ${tgzName}\n`, 'utf8')
  const expectedSumsSha = createHash('sha256').update(expectedSumsBytes).digest('hex')
  const expectedSumsSize = expectedSumsBytes.length
  const staleSha = '0'.repeat(64)

  const baseDeps = (responses, nowFn) => {
    let idx = 0
    return {
      readToken: () => 'tok',
      tagPushStartedAt: 1700000000850,
      readFile: async () => tgzBytes,
      tgzPath: '/tmp/unused.tgz',
      localSha: expectedSha,
      createHash,
      Buffer,
      tgzName,
      sumsName,
      owner: 'owner',
      repo: 'repo',
      tag: 'v3.0.8',
      api: async () => responses[Math.min(idx++, responses.length - 1)],
      log: () => {},
      fail: (msg) => { throw new Error(`RELEASE_FAIL:${msg}`) },
      setTimeout: (fn) => { fn(); return 0 },
      Date: { now: nowFn, parse: Date.parse }
    }
  }

  // 1. 旧 digest 的 SHA256SUMS 在第 1 轮被忽略，第 2 轮新 digest 就绪后通过
  let ticks1 = 0
  let polls1 = 0
  await runWaitCi({
    ...baseDeps([], () => 1700000001000 + (ticks1++ * 1000)),
    api: async () => {
      polls1 += 1
      return {
        status: 200,
        json: {
          html_url: 'https://example.invalid/release',
          assets: [
            { name: tgzName, state: 'uploaded', size: tgzBytes.length, digest: `sha256:${expectedSha}` },
            { name: sumsName, state: 'uploaded', size: expectedSumsSize, digest: `sha256:${polls1 === 1 ? staleSha : expectedSumsSha}` }
          ]
        }
      }
    }
  })
  assert.equal(polls1, 2, '旧 digest 的 SHA256SUMS 不得提前结束轮询')

  // 2. 无 digest 时按秒向下取整：同秒截断（1700000000000 >= floor(1700000000850/1000)*1000）应通过
  let ticks2 = 0
  await runWaitCi(baseDeps([
    {
      status: 200,
      json: {
        assets: [
          { name: tgzName, state: 'uploaded', size: tgzBytes.length, updated_at: '2023-11-14T22:13:20.000Z' },
          { name: sumsName, state: 'uploaded', size: expectedSumsSize, updated_at: '2023-11-14T22:13:20.000Z' }
        ]
      }
    }
  ], () => 1700000000900 + (ticks2++ * 1000)))

  // 3. 无 digest 且 updated_at 早于整秒起点 1 秒时应拒绝并超时
  let ticks3 = 0
  await assert.rejects(
    () => runWaitCi(baseDeps([
      {
        status: 200,
        json: {
          assets: [
            { name: tgzName, state: 'uploaded', size: tgzBytes.length, updated_at: '2023-11-14T22:13:19.000Z' },
            { name: sumsName, state: 'uploaded', size: expectedSumsSize, updated_at: '2023-11-14T22:13:20.000Z' }
          ]
        }
      }
    ], () => 1700000001000 + (ticks3++ * 200_000))),
    /RELEASE_FAIL:等待 CI Release v3\.0\.8 超时/u
  )

  // 4. 无 digest 但 sumsAsset.size 与 expectedSumsSize 不一致时应失败
  let ticks4 = 0
  await assert.rejects(
    () => runWaitCi(baseDeps([
      {
        status: 200,
        json: {
          assets: [
            { name: tgzName, state: 'uploaded', size: tgzBytes.length, updated_at: '2023-11-14T22:13:20.000Z' },
            { name: sumsName, state: 'uploaded', size: expectedSumsSize + 5, updated_at: '2023-11-14T22:13:20.000Z' }
          ]
        }
      }
    ], () => 1700000001000 + (ticks4++ * 1000))),
    new RegExp(`RELEASE_FAIL:服务端 ${sumsName} 大小`, 'u')
  )

  // 5. dry-run --wait-ci 仍可正常退出
  const dry = spawnSync(process.execPath, ['scripts/release.mjs', PLUGIN_VERSION, '--dry-run', '--wait-ci'], {
    cwd: ROOT,
    encoding: 'utf8'
  })
  assert.equal(dry.status, 0, dry.stderr)
})

test('v3.0.8 #2: redact.js 与 lib/client.js 放行无引号裸 token 状态值并保持转义 JSON 引号合法与幂等', async () => {
  const kit = await loadClientFeedbackKit()
  const safeLiterals = ['null', 'true', 'false', 'undefined', 'none', 'missing', 'expired', 'invalid', 'empty']
  const statusSample = [
    ...safeLiterals.map((lit) => `{"token":${lit}}`),
    'token: NULL',
    'token=Missing',
    'token: 123'
  ].join('\n')

  const statusBackend = redactCommonSecrets(statusSample, { mode: 'sample' })
  const statusFrontend = kit.redact(statusSample)
  assert.equal(statusBackend, statusSample, '无引号裸 token 状态字面量应原样保留')
  assert.equal(statusFrontend, statusSample, '构建产物 lib/client.js 应单源同步放行状态字面量')

  // 加引号或携带真实凭据的值仍必须脱敏
  const secretSample = [
    '{"token":"expired"}',
    '{"token":"null"}',
    'token=expired_real_secret_987',
    '{"token":"sk_live_secret_12345"}'
  ].join('\n')
  const secretBackend = redactCommonSecrets(secretSample, { mode: 'sample' })
  assert.equal(secretBackend.includes('expired_real_secret_987'), false)
  assert.equal(secretBackend.includes('sk_live_secret_12345'), false)
  assert.equal(secretBackend.includes('"token":"expired"'), false)
  assert.equal(secretBackend.includes('"token":"null"'), false)
  assert.equal(kit.redact(secretSample), secretBackend)

  // audit 模式兼容：64+ Base64 长串仍交由 request-audit 归类为 [REDACTED_BLOB]，短密钥严格脱敏
  assert.equal(redactText(`token=${'A'.repeat(64)}==`), 'token=[REDACTED_BLOB]')
  assert.equal(redactText('{"token":null}'), '{"token":null}')
  assert.equal(redactText('token=real_audit_secret_xyz').includes('real_audit_secret_xyz'), false)

  // 转义 JSON 字符串结构合法性与幂等性
  const inner = {
    access_token: 'at_esc_secret_1',
    refresh_token: 'rt_esc_secret_2',
    token: 'tok_esc_secret_3',
    cookie: 'a=1; sid=cookie_esc_secret_4',
    authorization: 'Bearer auth_esc_secret_5',
    'proxy-authorization': 'Token pauth_esc_secret_6',
    note: 'keep_me'
  }
  const wrapped = JSON.stringify({ inner: JSON.stringify(inner) })
  const wrappedBackend = redactCommonSecrets(wrapped, { mode: 'sample' })
  const wrappedFrontend = kit.redact(wrapped)

  assert.equal(wrappedFrontend, wrappedBackend, '前后端转义 JSON 脱敏结果应完全一致')
  for (const leak of ['at_esc_secret_1', 'rt_esc_secret_2', 'tok_esc_secret_3', 'cookie_esc_secret_4', 'auth_esc_secret_5', 'pauth_esc_secret_6']) {
    assert.equal(wrappedBackend.includes(leak), false, `转义 JSON 不得泄露 ${leak}`)
  }
  const outerParsed = JSON.parse(wrappedBackend)
  const innerParsed = JSON.parse(outerParsed.inner)
  assert.deepEqual(innerParsed, {
    access_token: '[REDACTED]',
    refresh_token: '[REDACTED]',
    token: '[REDACTED]',
    cookie: '[REDACTED]',
    authorization: '[REDACTED]',
    'proxy-authorization': '[REDACTED]',
    note: 'keep_me'
  })
  assert.equal(redactCommonSecrets(wrappedBackend, { mode: 'sample' }), wrappedBackend, '二次脱敏必须完全幂等')
  assert.equal(kit.redact(wrappedFrontend), wrappedFrontend, '前端二次脱敏必须完全幂等')
})

test('v3.0.8 #3: account-maintenance 签到 CLI 401 回落复用缓存设备令牌仍 401 时仅再持锁刷新一次', async (t) => {
  await withTempDir(t, async (dir) => {
    const quotaStore = createQuotaStore({ directory: path.join(dir, 'quota') })
    const homeDir = path.join(dir, 'cli-home')
    const authDir = cliAuthDirectory({ home: homeDir })
    await mkdir(authDir, { recursive: true })
    await writeFile(path.join(authDir, 'cb.info'), JSON.stringify({
      account: { uid: 'u-1', nickname: 'User1' },
      auth: { domain: 'codebuddy.cn', accessToken: 'cli-revoked-at', refreshToken: 'cli-rt', expiresAt: Date.now() + 3600_000 }
    }), 'utf8')

    // 场景 A: CLI 401 -> 缓存设备令牌 401 -> 刷新 1 次 -> 新令牌签到成功
    await quotaStore.write('acc-a', {
      source: 'device',
      refreshToken: 'dev-rt-a',
      accessToken: 'dev-revoked-at',
      expiresAt: Date.now() + 3600_000,
      uid: 'u-1',
      nickname: 'User1',
      domain: 'codebuddy.cn',
      savedAt: Date.now()
    })
    const seenAuthA = []
    let refreshCallsA = 0
    const maintA = createAccountMaintenance({
      region: 'cn',
      quotaStore,
      getAccounts: () => ({ snapshot: async () => ({ supported: true, accounts: [] }), configForId: async (b) => b }),
      getConfig: () => ({ proxyUrl: '' }),
      fetchImpl: async (url, init = {}) => {
        const u = String(url)
        if (u.includes('token/refresh')) {
          refreshCallsA += 1
          return new Response(JSON.stringify({
            code: 0,
            data: { accessToken: 'dev-fresh-at', refreshToken: 'dev-rt-a2', expiresAt: Date.now() + 7200_000 }
          }), { status: 200 })
        }
        const auth = new Headers(init.headers).get('authorization') || ''
        seenAuthA.push(auth)
        if (auth === 'Bearer dev-fresh-at') {
          return new Response(JSON.stringify({ code: 0, data: { already: false, credit: 5, energy: 2, streak: 1 } }), { status: 200 })
        }
        return new Response(JSON.stringify({ code: 401, msg: 'revoked' }), { status: 401 })
      }
    })
    const resA = await maintA.checkinAccount({ accountId: 'acc-a', accountHome: homeDir }, { force: true })
    assert.equal(resA.ok, true, '缓存设备令牌 401 后应刷新一次并重试签到成功')
    assert.equal(refreshCallsA, 1)
    assert.deepEqual(seenAuthA.slice(0, 3), ['Bearer cli-revoked-at', 'Bearer dev-revoked-at', 'Bearer dev-fresh-at'])

    // 场景 B: 新令牌依然 401 时必须立即停止，禁止循环刷新重试
    await quotaStore.write('acc-b', {
      source: 'device',
      refreshToken: 'dev-rt-b',
      accessToken: 'dev-revoked-b',
      expiresAt: Date.now() + 3600_000,
      uid: 'u-1',
      nickname: 'User1',
      domain: 'codebuddy.cn',
      savedAt: Date.now()
    })
    const seenAuthB = []
    let refreshCallsB = 0
    const maintB = createAccountMaintenance({
      region: 'cn',
      quotaStore,
      getAccounts: () => ({ snapshot: async () => ({ supported: true, accounts: [] }), configForId: async (b) => b }),
      getConfig: () => ({ proxyUrl: '' }),
      fetchImpl: async (url, init = {}) => {
        const u = String(url)
        if (u.includes('token/refresh')) {
          refreshCallsB += 1
          return new Response(JSON.stringify({
            code: 0,
            data: { accessToken: 'dev-still-bad-at', refreshToken: 'dev-rt-b2', expiresAt: Date.now() + 7200_000 }
          }), { status: 200 })
        }
        seenAuthB.push(new Headers(init.headers).get('authorization') || '')
        return new Response(JSON.stringify({ code: 401, msg: 'still revoked' }), { status: 401 })
      }
    })
    const resB = await maintB.checkinAccount({ accountId: 'acc-b', accountHome: homeDir }, { force: true })
    assert.equal(resB.ok, false)
    assert.equal(resB.code, 'CHECKIN_UNAUTHORIZED')
    assert.equal(refreshCallsB, 1, '二次刷新后仍 401 不得继续循环刷新')
    assert.deepEqual(seenAuthB, ['Bearer cli-revoked-at', 'Bearer dev-revoked-b', 'Bearer dev-still-bad-at'])

    // 场景 C: 缓存设备令牌签到期间账号被 forget()，不得再发起二次刷新
    await quotaStore.write('acc-c', {
      source: 'device',
      refreshToken: 'dev-rt-c',
      accessToken: 'dev-revoked-c',
      expiresAt: Date.now() + 3600_000,
      uid: 'u-1',
      nickname: 'User1',
      domain: 'codebuddy.cn',
      savedAt: Date.now()
    })
    let refreshCallsC = 0
    let maintC
    maintC = createAccountMaintenance({
      region: 'cn',
      quotaStore,
      getAccounts: () => ({ snapshot: async () => ({ supported: true, accounts: [] }), configForId: async (b) => b }),
      getConfig: () => ({ proxyUrl: '' }),
      fetchImpl: async (url, init = {}) => {
        const u = String(url)
        if (u.includes('token/refresh')) {
          refreshCallsC += 1
          return new Response(JSON.stringify({ code: 0, data: { accessToken: 'never', refreshToken: 'never' } }), { status: 200 })
        }
        const auth = new Headers(init.headers).get('authorization') || ''
        if (auth === 'Bearer dev-revoked-c') maintC.forget('acc-c')
        return new Response(JSON.stringify({ code: 401, msg: 'revoked' }), { status: 401 })
      }
    })
    const resC = await maintC.checkinAccount({ accountId: 'acc-c', accountHome: homeDir }, { force: true })
    assert.equal(resC.ok, false)
    assert.equal(resC.code, 'CHECKIN_ABORTED')
    assert.equal(refreshCallsC, 0, 'epoch 变更后不得再执行二次令牌刷新')
  })
})

test('v3.0.8 #4: region-routes preflight 校验 maxConcurrency，且 /status 与 /usage 500 输出脱敏轻量诊断', async () => {
  const handlers = {}
  let statusError = null
  let usageError = null
  let currentCfg = { timeoutMs: 60000, firstByteTimeoutMs: 0, maxConcurrency: 4 }
  const routeApi = createRegionRoutes({
    region: 'cn',
    provider: 'p',
    officialHome: '',
    installationGuide: '',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    getConfig: () => currentCfg,
    configOf: (c) => c,
    accounts: { snapshot: async () => ({ accounts: [] }), configForId: async (b) => b, selected: async (b) => b },
    prefs: { get: () => ({}), update: async () => ({}), snapshot: async () => ({}) },
    logs: {
      get ready() { return statusError ? Promise.reject(statusError) : Promise.resolve() },
      status: () => ({}),
      export: async () => ({})
    },
    quota: { snapshot: () => ({}) },
    quotaState: { byKey: new Map() },
    handleQuotaAction: async () => ({}),
    emptyBalance: () => ({}),
    quotaKey: () => 'legacy',
    metrics: { runtimeStatus: { cliCheck: {}, setup: {} }, accountUsageFor: () => ({}), accountLastUsed: new Map(), deleteAccountMetrics: () => {}, usageSnapshot: () => ({}) },
    lastCliCheckedAt: new Map(),
    checkCli: async () => ({}),
    invalidateCliCheck: () => {},
    cliCheckKeyOf: () => 'k',
    recordCliCheckTime: () => {},
    inspectCli: async () => ({}),
    resolveCli: async () => '',
    ensureCli: async () => ({}),
    loginCommand: () => '',
    getMaintenance: () => null,
    storeForUsage: {
      ready: Promise.resolve(),
      query: () => {
        if (usageError) throw usageError
        return { ok: true }
      }
    },
    isUsageStoreActive: () => true,
    controller: new AbortController(),
    isDisposed: () => false,
    CodeBuddyCliError,
    safeErrorCode: (e) => (e instanceof CodeBuddyCliError ? e.code : (e?.safeCode || 'CLI_ERROR')),
    safeMessage: (e) => e?.message || 'err',
    validModelId: () => true
  })
  routeApi.registerStatusRoute({
    webServer: { register: ({ path: p, handler }) => { handlers[p] = handler; return () => {} } },
    emit: () => {},
    effect: () => {}
  }, { snapshot: () => ({}) })

  const callJson = async (handler, { method = 'GET', url = '/', body = null } = {}) => {
    let status = 0
    let text = ''
    await handler(
      {
        method,
        url,
        headers: {
          host: '127.0.0.1:3000',
          ...(method === 'POST' ? { 'x-dsh-codebuddy-action': '1', 'content-type': 'application/json' } : {})
        },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          if (body !== null) yield Buffer.from(JSON.stringify(body))
        }
      },
      {
        headersSent: false,
        writeHead: (s) => { status = s },
        end: (chunk) => { text = chunk }
      }
    )
    return { status, body: JSON.parse(text) }
  }

  // 1. preflight maxConcurrency：未传取 current.maxConcurrency ?? 0
  const omittedOk = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight' } })
  assert.equal(omittedOk.status, 200)
  assert.deepEqual(omittedOk.body.checks.find((c) => c.key === 'maxConcurrency'), { key: 'maxConcurrency', ok: true })

  currentCfg = { timeoutMs: 60000, firstByteTimeoutMs: 0, maxConcurrency: 99 }
  const omittedBad = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight' } })
  assert.equal(omittedBad.body.ok, false)
  assert.deepEqual(omittedBad.body.checks.find((c) => c.key === 'maxConcurrency'), { key: 'maxConcurrency', ok: false, code: 'PREFLIGHT_MAX_CONCURRENCY' })
  currentCfg = { timeoutMs: 60000, firstByteTimeoutMs: 0, maxConcurrency: 0 }

  for (const good of [0, 16, 32, '8']) {
    const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight', maxConcurrency: good } })
    assert.deepEqual(res.body.checks.find((c) => c.key === 'maxConcurrency'), { key: 'maxConcurrency', ok: true })
  }
  for (const bad of [-1, 33, 1.5, 'abc', '', null, true, false, [], Number.MAX_SAFE_INTEGER + 1]) {
    const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight', maxConcurrency: bad } })
    assert.equal(res.body.ok, false)
    assert.deepEqual(res.body.checks.find((c) => c.key === 'maxConcurrency'), { key: 'maxConcurrency', ok: false, code: 'PREFLIGHT_MAX_CONCURRENCY' })
  }

  // 2. GET /status 与 GET /usage 500：保持响应结构不变，且诊断输出脱敏不泄露凭据或路径
  const warns = []
  const origWarn = console.warn
  console.warn = (...args) => { warns.push(args.join(' ')) }
  try {
    statusError = new Error('token=sk-live-secret123456 C:\\Users\\Alice\\status.json')
    const sRes = await callJson(handlers['/s'], { method: 'GET', url: '/s' })
    assert.equal(sRes.status, 500)
    assert.deepEqual(sRes.body, { error: 'status-unavailable' })

    usageError = Object.assign(new Error('leak=/home/bob/usage.db'), { safeCode: 'AKIAIOSFODNN7EXAMPLE' })
    const uRes = await callJson(handlers['/u'], { method: 'GET', url: '/u' })
    assert.equal(uRes.status, 500)
    assert.deepEqual(uRes.body, { error: 'usage-unavailable' })
  } finally {
    console.warn = origWarn
  }
  assert.equal(warns.length, 2)
  assert.match(warns[0], /GET \/status 500/u)
  assert.match(warns[1], /GET \/usage 500/u)
  for (const line of warns) {
    assert.equal(line.includes('sk-live-secret123456'), false)
    assert.equal(line.includes('Alice'), false)
    assert.equal(line.includes('status.json'), false)
    assert.equal(line.includes('/home/bob'), false)
    assert.equal(line.includes('usage.db'), false)
    assert.equal(line.includes('AKIAIOSFODNN7EXAMPLE'), false)
  }
})

test('v3.0.8 #5: sync-version.mjs 与 30-feedback.js 单源冗余清理且路径脱敏行为保持一致', async () => {
  const syncVerSrc = await readFile(path.join(ROOT, 'scripts/sync-version.mjs'), 'utf8')
  const unrelatedMatch = syncVerSrc.match(/const UNRELATED_VERSIONS = new Set\(\[([\s\S]*?)\]\)/u)
  assert.ok(unrelatedMatch, '应找到 UNRELATED_VERSIONS 定义')
  assert.match(unrelatedMatch[1], /\.\.\.ACCOUNT_CLI_VERIFIED_VERSIONS/u)
  assert.equal(unrelatedMatch[1].includes("'2.191.3'"), false, 'UNRELATED_VERSIONS 不得再重复手写 2.191.3')
  assert.equal(ACCOUNT_CLI_VERIFIED_VERSIONS.includes('2.191.3'), true)

  const feedbackSrc = await readFile(path.join(ROOT, 'src/client/30-feedback.js'), 'utf8')
  const redactFnMatch = feedbackSrc.match(/function redact\(text\) \{([\s\S]*?)\n      \}/u)
  assert.ok(redactFnMatch, '应找到 30-feedback.js redact 函数')
  assert.match(redactFnMatch[1], /return redactUserPath\(out\)/u)
  assert.equal(redactFnMatch[1].includes('Users|home'), false, 'redact() 不得重复编写用户名路径正则')

  const kit = await loadClientFeedbackKit()
  const masked = kit.redact('win=C:\\Users\\Alice\\a mac=/Users/Bob/b linux=/home/carol/c')
  assert.equal(masked, 'win=C:\\Users\\<user>\\a mac=/Users/<user>/b linux=/home/<user>/c')
})
