import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { redactCommonSecrets, redactPemPrivateKeys } from '../lib/shared/redact.js'
import { createUsageStore } from '../lib/shared/usage-store.js'
import { createConcurrencyGate } from '../lib/shared/region-controllers.js'
import { createRegionPlugin } from '../lib/shared/region-index.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { createProxyFetch, isPrivateOrDnsReboundHost } from '../lib/shared/net.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v304-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

async function loadClientFeedbackKit() {
  const src = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  const pathStart = src.indexOf('function redactUserPath(')
  const pathEnd = src.indexOf('async function copyText(', pathStart)
  assert.ok(pathStart > 0 && pathEnd > pathStart, '应能定位 redactUserPath')
  const start = src.indexOf('function createFeedbackKit(')
  const end = src.indexOf('function IssueFeedback(', start)
  assert.ok(start > 0 && end > start, '应能从 lib/client.js 提取 createFeedbackKit')
  const sandbox = {
    TextEncoder,
    Uint8Array,
    DataView,
    ArrayBuffer,
    crypto: globalThis.crypto,
    URL,
    Blob,
    JSON,
    Math,
    Date,
    Set,
    Map,
    Object,
    Array,
    Number,
    String,
    RegExp,
    Error
  }
  vm.createContext(sandbox)
  return vm.runInContext(`(() => { ${src.slice(pathStart, pathEnd)}\n${src.slice(start, end)}; return createFeedbackKit() })()`, sandbox)
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function mockRes() {
  let status = 0
  let body = ''
  return {
    headersSent: false,
    writeHead(s) { status = s },
    end(b) { body = b },
    result() { return { status, json: body ? JSON.parse(body) : null } }
  }
}

function postReq(urlPath, payload) {
  return {
    method: 'POST',
    url: urlPath,
    headers: {
      host: '127.0.0.1:3000',
      'x-dsh-codebuddy-action': '1',
      'content-type': 'application/json'
    },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(payload))
    }
  }
}

test('v3.0.4 #1: 多段孤立 PEM 尾块、Proxy-Authorization/Cookie/x-token 与 AWS4/Digest 多参数脱敏及前后端单源一致性', async () => {
  // 1. 多段无头私钥残片：第二段及后续残片均不得泄露原文，同时保留正常尾部文本
  const multiTail = [
    'first_secret_chunk',
    '-----END RSA PRIVATE KEY-----',
    'second_secret_chunk',
    '-----END EC PRIVATE KEY-----',
    'safe_tail_line'
  ].join('\n')
  const maskedMulti = redactPemPrivateKeys(multiTail, { allowUnclosed: true })
  assert.equal(maskedMulti.includes('first_secret_chunk'), false)
  assert.equal(maskedMulti.includes('second_secret_chunk'), false)
  assert.ok(maskedMulti.endsWith('\nsafe_tail_line'))

  // 闭合私钥块后面紧跟孤立尾块同样必须被消费
  const afterClosed = [
    '-----BEGIN RSA PRIVATE KEY-----',
    'closed_body_secret',
    '-----END RSA PRIVATE KEY-----',
    'trailing_headless_secret',
    '-----END OPENSSH PRIVATE KEY-----',
    'visible_after'
  ].join('\n')
  const maskedAfter = redactPemPrivateKeys(afterClosed, { allowUnclosed: true })
  assert.equal(maskedAfter.includes('closed_body_secret'), false)
  assert.equal(maskedAfter.includes('trailing_headless_secret'), false)
  assert.ok(maskedAfter.endsWith('\nvisible_after'))

  // unclosedPlaceholder 支持前端截断占位符契约，且 15000 次重复保持 O(N)
  const hostile = '-----BEGIN PRIVATE KEY-----\n'.repeat(15000)
  const t0 = performance.now()
  assert.equal(redactPemPrivateKeys(hostile, { allowUnclosed: true, unclosedPlaceholder: '[REDACTED_TRUNCATED_PRIVATE_KEY]' }), '[REDACTED_TRUNCATED_PRIVATE_KEY]')
  assert.ok(performance.now() - t0 < 250)

  // 2. 新增请求头/KV 与多段认证方案脱敏
  const samples = [
    'Proxy-Authorization: Bearer proxy_bearer_999',
    'proxy-authorization: Token proxy_tok_secret_123',
    'Cookie: session_id=cookie_secret_abc',
    'Set-Cookie: sid=set_cookie_secret_xyz; Path=/; HttpOnly',
    'x-token: xtok_secret_456',
    'x-auth-token: xauthtok_secret_789',
    'Authorization: AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20261216/us-east-1/s3/aws4_request, SignedHeaders=host;x-amz-date, Signature=deadbeef1234567890abcdef',
    'Authorization: Digest username="alice", realm="api", nonce="nonce123", response="digest_resp_secret_987"',
    'https://tokenOnlyNoColon@proxy.example.com:8443/v1?access_token=qtok_123',
    'img=data:image/png;charset=utf-8;base64,iVBORw0KGgoAAAANSUhEUg==',
    'token=ghp_1234567890abcdef1234567890abcdef'
  ].join('\n')

  const backendMasked = redactCommonSecrets(samples, { mode: 'sample' })
  const kit = await loadClientFeedbackKit()
  const frontendMasked = kit.redact(samples)

  for (const secret of [
    'proxy_bearer_999', 'proxy_tok_secret_123', 'cookie_secret_abc', 'set_cookie_secret_xyz',
    'xtok_secret_456', 'xauthtok_secret_789', 'AKIAIOSFODNN7EXAMPLE', 'deadbeef1234567890abcdef',
    'digest_resp_secret_987', 'tokenOnlyNoColon', 'qtok_123', 'iVBORw0KGgoAAAANSUhEUg==',
    'ghp_1234567890abcdef1234567890abcdef'
  ]) {
    assert.equal(backendMasked.includes(secret), false, `后端脱敏不应泄露：${secret}`)
    assert.equal(frontendMasked.includes(secret), false, `前端脱敏不应泄露：${secret}`)
  }
  assert.equal(frontendMasked, backendMasked, '非本机路径样本下前后端脱敏结果应完全一致')
  assert.equal(kit.redact('-----BEGIN RSA PRIVATE KEY-----\ntruncated_secret'), '[REDACTED_TRUNCATED_PRIVATE_KEY]')
})

test('v3.0.4 #2: usage-store 归档/压缩失败冷却退避、归档事务保护与冷却期内保留 USAGE_WRITE_FAILED', async (t) => {
  await withTempDir(t, async (dir) => {
    // 源码契约：统一冷却门控、延迟清零待归档标记、归档后 rename 失败置 mustCompactBeforeAppend，及常规分支保留失败态
    const usageSrc = await readFile(path.join(ROOT, 'lib/shared/usage-store.js'), 'utf8')
    assert.match(usageSrc, /if \(compactCooldown === 0 && \(pendingOversizedArchive \|\| pendingCorruptArchive \|\| migratedFromLegacy \|\| mustCompactBeforeAppend \|\| appendsSinceCompact >= COMPACT_AFTER_APPENDS \|\| needsCompact\)\)/u)
    assert.match(usageSrc, /if \(!needsCompact && !mustCompactBeforeAppend && storageError === 'USAGE_WRITE_FAILED'\) storageError = null/u)
    assert.match(usageSrc, /if \(archivedSource\) mustCompactBeforeAppend = true/u)

    // 1. 行为验证：普通压缩失败后进入 20 次冷却退避，期间允许 appendFile 但不得提前清零 USAGE_WRITE_FAILED，直到第 21 次压缩成功才清除
    const normalDir = path.join(dir, 'normal-cooldown')
    const store = createUsageStore({ region: 'cn', directory: normalDir })
    await store.ready
    const baseAt = Date.now() - 10_000
    store.record({ at: baseAt, model: 'm1', state: 'ok', inputTokens: 10, outputTokens: 5 })
    await store.flush()

    // 第 1..499 条写入后第 500 条触发 compactDisk()；在第 500 条前破坏目录以确定性触发写盘失败
    for (let i = 1; i < 499; i += 1) {
      store.record({ at: baseAt + i, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
    }
    await store.flush()
    const historyFile = path.join(normalDir, 'usage-history.jsonl')
    const savedBeforeFail = await readFile(historyFile, 'utf8')

    await rm(normalDir, { recursive: true, force: true })
    await writeFile(normalDir, 'dir-blocked', 'utf8')
    store.record({ at: baseAt + 499, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
    await store.flush()
    assert.equal(store.storageError, 'USAGE_WRITE_FAILED')

    // 恢复目录：模拟后续 19 次写入处于冷却期内（appends 走 appendFile 成功），但 needsCompact 仍为 true -> 不得早清 USAGE_WRITE_FAILED
    await rm(normalDir, { force: true })
    await mkdir(normalDir, { recursive: true })
    await writeFile(historyFile, savedBeforeFail, 'utf8')

    for (let i = 500; i < 519; i += 1) {
      store.record({ at: baseAt + i, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
      await store.flush()
      assert.equal(store.storageError, 'USAGE_WRITE_FAILED', `冷却期内第 ${i - 499} 次追加不应早清 USAGE_WRITE_FAILED`)
    }
    // 第 20 次追加（compactCooldown 归零）触发 compactDisk() 成功，清除 USAGE_WRITE_FAILED
    store.record({ at: baseAt + 519, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
    await store.flush()
    assert.equal(store.storageError, null)
    assert.equal(store.query({ range: 'today', now: baseAt + 1000 }).totals.calls, 520)

    // 2. 行为验证：pendingOversizedArchive 在首轮压缩失败后受 compactCooldown 门控保护，冷却期内既不重复压缩也不向超大文件追加
    const oversizedDir = path.join(dir, 'oversized-cooldown')
    await mkdir(oversizedDir, { recursive: true })
    const bigFile = path.join(oversizedDir, 'usage-history.jsonl')
    const bigLine = JSON.stringify({ at: baseAt, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 }) + '\n'
    const bigBuf = Buffer.from(bigLine.repeat(Math.ceil((16 * 1024 * 1024 + 4096) / bigLine.length)), 'utf8')
    await writeFile(bigFile, bigBuf)

    const bigStore = createUsageStore({ region: 'cn', directory: oversizedDir })
    await bigStore.ready
    assert.equal(bigStore.storageError, 'USAGE_FILE_TOO_LARGE')

    // 制造第 1 次压缩失败（目录被阻塞文件占位）
    await rm(oversizedDir, { recursive: true, force: true })
    await writeFile(oversizedDir, 'dir-blocked', 'utf8')
    bigStore.record({ at: baseAt + 1, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
    await bigStore.flush()
    assert.equal(bigStore.storageError, 'USAGE_WRITE_FAILED')

    // 恢复超大文件后，冷却期内 19 次写入不得修改或扩大原超大文件
    await rm(oversizedDir, { force: true })
    await mkdir(oversizedDir, { recursive: true })
    await writeFile(bigFile, bigBuf)
    const sizeBeforeCooldown = (await stat(bigFile)).size
    for (let i = 0; i < 19; i += 1) {
      bigStore.record({ at: baseAt + 2 + i, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
    }
    await bigStore.flush()
    assert.equal((await stat(bigFile)).size, sizeBeforeCooldown, '冷却期内待归档状态不得追加污染原超大文件')
    assert.equal(bigStore.storageError, 'USAGE_WRITE_FAILED')

    // 第 20 次写入（cooldown === 0）触发 compactDisk()：归档原超大文件并写出仅含新记录的小快照
    bigStore.record({ at: baseAt + 21, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
    await bigStore.flush()
    assert.equal(bigStore.storageError, null)
    const oversizedFiles = await readdir(oversizedDir)
    assert.ok(oversizedFiles.some((f) => f.includes('.oversized-') && f.endsWith('.bak')), '冷却期满后应生成 .oversized-*.bak 归档')
    assert.ok((await stat(bigFile)).size < 16384, '冷却期满后成功压缩归档并替换为精简快照')
  })
})

test('v3.0.4 #3 & #6(setup): 切号/删号同步清零 accountError，且 setup 期间切号禁止旧 epoch 回写 cliCheck', async () => {
  const routeHandlers = {}
  const runtimeStatus = {
    activeCalls: 0,
    accountError: 'ACCOUNT_EXPIRED',
    cliCheck: { state: 'available', path: '/old/cli', version: '1.0.0', accountId: 'acc-1' },
    setup: { state: 'idle' }
  }
  let cliCheckEpoch = 0
  let selectedId = 'acc-1'
  const ensureGate = deferred()
  let ensureGateUsed = false

  const routeApi = createRegionRoutes({
    region: 'cn',
    provider: 'codebuddy-cli-cn',
    officialHome: 'https://codebuddy.cn',
    installationGuide: 'guide',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    getConfig: () => ({}),
    configOf: (c) => c,
    accounts: {
      snapshot: async () => ({ supported: true, selectedId, accounts: [{ id: selectedId, label: selectedId }] }),
      selected: async (c) => ({ ...c, accountId: selectedId }),
      select: async (id) => { selectedId = id },
      remove: async (id) => { if (selectedId === id) selectedId = null },
      configForId: async (c, id) => ({ ...c, accountId: id })
    },
    prefs: { snapshot: async () => ({}) },
    logs: { ready: Promise.resolve(), status: () => ({}), export: async () => ({}) },
    quota: { removeAccount: async () => {} },
    quotaState: { byKey: new Map() },
    handleQuotaAction: async () => ({}),
    emptyBalance: () => ({}),
    quotaKey: (c) => c.accountId || 'legacy',
    metrics: {
      runtimeStatus,
      accountUsageFor: () => ({}),
      accountLastUsed: new Map(),
      deleteAccountMetrics: () => {},
      usageSnapshot: () => ({})
    },
    lastCliCheckedAt: new Map(),
    checkCli: async () => runtimeStatus.cliCheck,
    invalidateCliCheck: () => {
      cliCheckEpoch += 1
      runtimeStatus.cliCheck = { state: 'not-checked' }
      runtimeStatus.accountError = ''
    },
    getCliCheckEpoch: () => cliCheckEpoch,
    cliCheckKeyOf: (c) => JSON.stringify(['', '', c.accountId || '']),
    recordCliCheckTime: () => {},
    inspectCli: async () => ({}),
    resolveCli: async () => '',
    ensureCli: async () => {
      if (!ensureGateUsed) {
        ensureGateUsed = true
        return ensureGate.promise
      }
      return { path: '/new/cli', version: '2.0.0', checkedAt: 2222 }
    },
    loginCommand: () => '',
    getMaintenance: () => null,
    storeForUsage: { ready: Promise.resolve(), query: () => ({}) },
    isUsageStoreActive: () => true,
    controller: new AbortController(),
    isDisposed: () => false,
    CodeBuddyCliError,
    safeErrorCode: (e) => e?.code || 'CLI_ERROR',
    safeMessage: (e) => e?.message || 'error',
    validModelId: () => true
  })

  routeApi.registerStatusRoute({
    webServer: { register: ({ path: p, handler }) => { routeHandlers[p] = handler; return () => {} } },
    emit: () => {},
    effect: () => {}
  }, { snapshot: () => ({ models: [] }) })

  // 1. setup 期间触发切号（acc-1 -> acc-2），随后 setup 完成不得覆盖 acc-2 的 cliCheck
  const resSetup = mockRes()
  await routeHandlers['/a'](postReq('/a', { action: 'setup' }), resSetup)
  assert.equal(resSetup.result().status, 202)

  const resSelect = mockRes()
  await routeHandlers['/ac'](postReq('/ac', { action: 'select', id: 'acc-2' }), resSelect)
  assert.equal(resSelect.result().status, 200)
  assert.equal(runtimeStatus.accountError, '', '切号必须同步清空 accountError')
  assert.equal(runtimeStatus.cliCheck.state, 'not-checked')

  ensureGate.resolve({ path: '/stale/cli', version: '1.0.0', checkedAt: 1111 })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(runtimeStatus.cliCheck.state, 'not-checked', 'setup 期间切号后旧 epoch 不得回写 cliCheck')
  assert.equal(runtimeStatus.setup.state, 'ready')

  // 2. 删号同样清空 accountError；未切号时的 setup 成功回写应附带当前 accountId
  runtimeStatus.accountError = 'ACCOUNT_INVALID'
  const resRemove = mockRes()
  await routeHandlers['/ac'](postReq('/ac', { action: 'remove', id: 'acc-2' }), resRemove)
  assert.equal(resRemove.result().status, 200)
  assert.equal(runtimeStatus.accountError, '', '删号必须同步清空 accountError')

  selectedId = 'acc-3'
  const resSetup2 = mockRes()
  await routeHandlers['/a'](postReq('/a', { action: 'setup' }), resSetup2)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(runtimeStatus.cliCheck.state, 'available')
  assert.equal(runtimeStatus.cliCheck.accountId, 'acc-3')

  // 3. 验证 region-index.js invalidateCliCheck 本身同步清空 runtimeStatus.accountError
  const idxSrc = await readFile(path.join(ROOT, 'lib/shared/region-index.js'), 'utf8')
  assert.match(idxSrc, /const invalidateCliCheck = \(\) => \{\s*cliCheckEpoch \+= 1\s*runtimeStatus\.cliCheck = \{ state: 'not-checked' \}\s*runtimeStatus\.accountError = ''(?:\s*accounts\.invalidateSnapshot\?\.\(\))?\s*\}/u)
})

test('v3.0.4 #4: createConcurrencyGate 热调大 maxConcurrency（1 -> 3 与 1 -> 0）即时唤醒队列且新请求不被旧队列阻塞', async () => {
  // 场景 A：1 -> 3 热调大并触发 notifyLimitChanged()
  let activeCalls = 0
  let limit = 1
  const gateA = createConcurrencyGate({
    CodeBuddyCliError,
    getActiveCalls: () => activeCalls,
    setActiveCalls: (v) => { activeCalls = v },
    getLimit: () => limit
  })

  const s1 = await gateA.acquireCallSlot(limit)
  s1.promote()
  activeCalls += 1

  let s2Resolved = false
  let s3Resolved = false
  const p2 = gateA.acquireCallSlot(limit).then((s) => { s2Resolved = true; return s })
  const p3 = gateA.acquireCallSlot(limit).then((s) => { s3Resolved = true; return s })
  await new Promise((r) => setTimeout(r, 15))
  assert.equal(s2Resolved, false)
  assert.equal(s3Resolved, false)

  limit = 3
  gateA.notifyLimitChanged()
  const [s2, s3] = await Promise.all([p2, p3])
  assert.equal(s2Resolved, true)
  assert.equal(s3Resolved, true)
  s1.release(); s2.release(); s3.release()

  // 场景 B：1 -> 0（切回无限制）热唤醒全部等待者
  activeCalls = 0
  limit = 1
  const gateB = createConcurrencyGate({
    CodeBuddyCliError,
    getActiveCalls: () => activeCalls,
    setActiveCalls: (v) => { activeCalls = v },
    getLimit: () => limit
  })
  const b1 = await gateB.acquireCallSlot(limit)
  b1.promote()
  activeCalls += 1
  const pb2 = gateB.acquireCallSlot(limit)
  const pb3 = gateB.acquireCallSlot(limit)
  await new Promise((r) => setTimeout(r, 15))
  limit = 0
  gateB.notifyLimitChanged()
  const [b2, b3] = await Promise.all([pb2, pb3])
  b1.release(); b2.release(); b3.release()

  // 场景 C：上限调大后未经过 notifyLimitChanged，直接来新请求 acquireCallSlot(3) 也先排空旧队列而不被虚假阻塞
  activeCalls = 0
  limit = 1
  const gateC = createConcurrencyGate({
    CodeBuddyCliError,
    getActiveCalls: () => activeCalls,
    setActiveCalls: (v) => { activeCalls = v },
    getLimit: () => limit
  })
  const c1 = await gateC.acquireCallSlot(limit)
  c1.promote()
  activeCalls += 1
  const pc2 = gateC.acquireCallSlot(limit)
  await new Promise((r) => setTimeout(r, 15))
  limit = 3
  const c3 = await gateC.acquireCallSlot(limit)
  const c2 = await pc2
  c1.release(); c2.release(); c3.release()
})

test('v3.0.4 #6(disposed) & #4(settings): region-index 卸载后成功路径不再触发 logs.record()，且 settings/document-updated 唤醒排队', async () => {
  const listeners = new Map()
  const cleanups = []
  let registeredAdapter = null
  let logRecords = 0
  let currentCfg = { maxConcurrency: 1, model: 'm1', effort: '', timeoutMs: 30000, logLevel: 'info' }
  const firstRun = deferred()
  let runCount = 0

  const plugin = createRegionPlugin({
    region: 'cn',
    name: 'llm-codebuddy-cli-cn',
    provider: 'codebuddy-cli-cn',
    providerDisplayName: 'CN',
    officialHome: 'https://codebuddy.cn',
    installationGuide: 'guide',
    configDirDescription: 'cfg',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    CodeBuddyCliError,
    collectStructuredResult: () => ({ result: '{}', usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {} }),
    runProcess: async () => {
      runCount += 1
      if (runCount === 1) await firstRun.promise
      return { stdout: '{}', stderr: '', processDiagnostics: {} }
    },
    runImageProcess: async () => ({ stdout: '{}', stderr: '', processDiagnostics: {} }),
    hasImageBlocks: () => false,
    hasRetainedImageBlocks: () => false,
    countRetainedImageBlocks: () => 0,
    prepareImages: async () => ({ nativeImages: [], diagnostics: {} }),
    imageTarget: () => null,
    cliEnv: () => ({}),
    inspectCli: async () => ({ version: '2.0.0', path: 'node' }),
    resolveCli: async () => 'node',
    ensureCli: async () => ({ version: '2.0.0', path: 'node' }),
    loginCommand: () => '',
    createModelCatalog: () => ({
      snapshot: () => ({ models: [{ id: 'm1', supportsReasoning: false, efforts: [] }], currentModelId: 'm1', state: 'available' }),
      get: async () => ({ models: [{ id: 'm1', supportsReasoning: false, efforts: [] }], currentModelId: 'm1', state: 'available' })
    }),
    queryModelCatalog: async () => ({ models: [] }),
    modelInfo: () => ({}),
    createAccountStore: () => ({
      snapshot: async () => ({ supported: true, accounts: [], defaultLogin: { present: true } }),
      route: async (cfg) => ({ config: cfg, model: cfg.model }),
      selected: async (cfg) => cfg,
      assertReady: async () => ({ path: 'node' }),
      begin: () => () => {},
      noteRateLimited: () => {}
    }),
    createModelPrefs: () => ({ ready: Promise.resolve(), hiddenSet: async () => new Set(), snapshot: async () => ({}) }),
    validModelId: () => true,
    assertCliInputBudget: () => ({}),
    assertInlineImageDataUriBudget: () => {},
    inlineImageDataUriStats: () => ({ inlineImageDataUriCount: 0 }),
    makeRequest: () => ({ prompt: 'hi', diagnostics: {} }),
    makeImageStreamInput: () => ({ chunks: [], bytes: 0 }),
    MODEL_SYSTEM_PROMPT: 'sys',
    parseStructuredResponse: () => ({ text: 'ok', calls: [], responseDiagnostics: {} }),
    createDiagnosticsStore: () => ({
      ready: Promise.resolve(),
      status: () => ({ entries: logRecords }),
      record: async () => { logRecords += 1 },
      recordRequestSample: async () => {},
      flush: async () => {}
    })
  })

  const ctx = {
    attachments: null,
    llm: { registerAdapter: (_providers, adapter) => { registeredAdapter = adapter; return () => {} } },
    on: (ev, fn) => { listeners.set(ev, fn); return () => listeners.delete(ev) },
    emit: () => {},
    inject: () => {},
    effect: (fn) => { const c = fn(); if (typeof c === 'function') cleanups.push(c) }
  }

  plugin.apply(ctx, currentCfg)
  assert.ok(registeredAdapter)

  // 启动第 1 个请求占据 maxConcurrency=1 槽位；第 2 个请求排队等待
  const stream1 = registeredAdapter.stream({ model: 'm1', messages: [{ role: 'user', content: 'hi' }] })
  const iter1 = stream1[Symbol.asyncIterator]()
  const p1Next = iter1.next()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(runCount, 1)

  const stream2 = registeredAdapter.stream({ model: 'm1', messages: [{ role: 'user', content: 'hi2' }] })
  const iter2 = stream2[Symbol.asyncIterator]()
  const p2Next = iter2.next()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(runCount, 1, '上限为 1 时第 2 个请求应排队')

  // 热调大 maxConcurrency=2 并触发 settings/document-updated -> 立即唤醒第 2 个请求
  currentCfg.maxConcurrency = 2
  listeners.get('settings/document-updated')?.()
  await iter2.return?.()
  await p2Next.catch(() => {})
  // 验证第 2 个请求已在不等待第 1 个请求释放的前提下进入 runProcess
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(runCount, 2, 'settings/document-updated 应即时唤醒排队请求')

  // 触发插件卸载（disposed = true），随后让第 1 个请求正常返回 -> 不得再写入 logs.record()
  const logsBeforeDispose = logRecords
  for (const cleanup of cleanups) cleanup()
  firstRun.resolve()
  await p1Next.catch(() => {})
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(logRecords, logsBeforeDispose, '卸载后迟到正常完成回调不得再触发 logs.record()')
})

test('v3.0.4 #5: net.js 跨源重定向 DNS 失败 Fail-Closed、2.5s 超时兜底、信号联动与官方域名白名单', async (t) => {
  // 保持 Node 22 事件循环活跃，避免 unref 定时器等待期间提前退出
  const keepAlive = setInterval(() => {}, 50)
  try {
  // 1. 未知/不可解析域名默认 Fail-Closed 返回 true
  const unknownBlocked = await isPrivateOrDnsReboundHost('evil-unresolvable.example', {
    lookup: async () => { throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }) }
  })
  assert.equal(unknownBlocked, true)

  // 2. 官方域名白名单放行代理侧远端 DNS 解析（兼容 socks5h://）
  for (const host of ['copilot.codebuddy.cn', 'api.workbuddy.ai', 'codebuddy.cn', 'workbuddy.cn.']) {
    const blocked = await isPrivateOrDnsReboundHost(host, {
      lookup: async () => { throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }) }
    })
    assert.equal(blocked, false, `官方域名 ${host} 在本地 DNS 不可达时应放行代理远端解析`)
  }

  // 仿冒后缀/前缀不得命中白名单
  for (const fake of ['codebuddy.cn.evil.com', 'fake-codebuddy.cn', 'workbuddy.ai.attacker.org']) {
    const blocked = await isPrivateOrDnsReboundHost(fake, {
      lookup: async () => { throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }) }
    })
    assert.equal(blocked, true, `仿冒域名 ${fake} 必须被 Fail-Closed 拦截`)
  }

  // 3. DNS 卡死超时兜底 + signal 中止即时返回
  const t0 = performance.now()
  const timedOut = await isPrivateOrDnsReboundHost('hang.example.com', {
    timeoutMs: 40,
    lookup: () => new Promise(() => {})
  })
  assert.equal(timedOut, true)
  assert.ok(performance.now() - t0 < 250)

  const ac = new AbortController()
  const t1 = performance.now()
  const abortPromise = isPrivateOrDnsReboundHost('copilot.codebuddy.cn', {
    signal: ac.signal,
    timeoutMs: 5000,
    lookup: () => new Promise(() => {})
  })
  setTimeout(() => ac.abort(), 20)
  assert.equal(await abortPromise, true)
  assert.ok(performance.now() - t1 < 250)

  // 4. 集成验证：createProxyFetch 跨源重定向至不可解析非官方域名时 Fail-Closed 拦截
  const targetServer = http.createServer((_req, res) => {
    res.writeHead(302, { Location: 'https://nonexistent.invalid/secret' })
    res.end()
  })
  await new Promise((resolve) => targetServer.listen(0, '127.0.0.1', resolve))
  t.after(() => targetServer.close())
  const { port: targetPort } = targetServer.address()

  const proxyServer = http.createServer((_req, res) => { res.writeHead(405); res.end() })
  proxyServer.on('connect', (_req, clientSocket, head) => {
    const upstream = net.connect(targetPort, '127.0.0.1', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head?.length) upstream.write(head)
      upstream.pipe(clientSocket)
      clientSocket.pipe(upstream)
    })
    upstream.on('error', () => clientSocket.destroy())
    clientSocket.on('error', () => upstream.destroy())
  })
  await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve))
  t.after(() => proxyServer.close())
  const { port } = proxyServer.address()
  const pFetch = createProxyFetch(`http://127.0.0.1:${port}`, fetch, { timeoutMs: 2000 })
  await assert.rejects(
    () => pFetch('http://copilot.codebuddy.cn/start'),
    /blocked cross-origin redirect to private or loopback host/u
  )
  } finally {
    clearInterval(keepAlive)
  }
})
