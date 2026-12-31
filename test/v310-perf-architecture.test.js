import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'

import { createAccountsModule } from '../lib/shared/accounts.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { CodeBuddyCliError, isErrorResultFrame } from '../lib/shared/cli-response.js'
import { collectResult as collectCnResult } from '../lib/cn/cli-response.js'
import { collectResult as collectIntlResult } from '../lib/intl/cli-response.js'
import { cliAuthDirectory } from '../lib/shared/cli-credentials.js'
import { CLIENT_PARTS, compactCss } from '../scripts/client-build-shared.mjs'
import { CLIENT_SOURCE, createUiHarness, makeStatus } from './helpers/ui-harness.js'

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v310-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

test('v3.1.0 #1: accounts.snapshot() 短 TTL 缓存减负、防调用方污染、实时叠加与全路径主动失效', async (t) => {
  await withTempDir(t, async (dir) => {
    let fakeNow = Date.now()
    const accMod = createAccountsModule({
      region: 'cn',
      prefix: 'dshcb-account:',
      internetEnv: 'internal',
      dirName: 'dsh-test',
      labelPrefix: '',
      siteLabel: 'Chinese Site',
      loginRequiredMessage: 'login',
      CodeBuddyCliError,
      inspectCli: async () => ({ version: '2.191.3', path: 'C:\\cb.exe' }),
      cliInvocation: async () => ({ command: 'node.exe', args: ['cb.js'] })
    })
    const store = accMod.createAccountStore({
      directory: dir,
      platform: 'win32',
      snapshotTtlMs: 4000,
      now: () => fakeNow
    })

    const added = await store.add('主号')
    const authDir = cliAuthDirectory({ home: path.join(dir, added.id, 'home'), platform: 'win32' })
    await mkdir(authDir, { recursive: true })

    // 1. 首次快照建立缓存
    const snap1 = await store.snapshot()
    assert.equal(snap1.accounts[0].credentialsPresent, false)
    assert.equal(snap1.accounts[0].activeCalls, 0)

    // 2. TTL 内磁盘新增凭据文件：应命中缓存不重复扫盘；同时验证返回值修改不会污染缓存
    await writeFile(path.join(authDir, 'cb.info'), JSON.stringify({
      account: { uid: 'u-1', nickname: 'Alice' },
      auth: { domain: 'codebuddy.cn', accessToken: 'tok', refreshToken: 'rt', expiresAt: fakeNow + 3600_000 }
    }), 'utf8')
    snap1.accounts[0].usage = { poisoned: true }
    snap1.verifiedCliVersions.push('9.9.9')

    fakeNow += 2000
    const release = store.begin({ accountId: added.id })
    const snapCached = await store.snapshot()
    assert.equal(snapCached.accounts[0].credentialsPresent, false, 'TTL 内应命中缓存跳过重复扫盘')
    assert.equal(snapCached.accounts[0].usage, undefined, '调用方写 usage 不得污染缓存对象')
    assert.equal(snapCached.verifiedCliVersions.includes('9.9.9'), false, '调用方改 verifiedCliVersions 不得污染缓存')
    assert.equal(snapCached.accounts[0].activeCalls, 1, 'activeCalls 必须实时叠加')
    release()
    assert.equal((await store.snapshot()).accounts[0].activeCalls, 0)

    // 3. TTL 过期后重新读盘可见最新凭据
    fakeNow += 2500
    const snapAfterTtl = await store.snapshot()
    assert.equal(snapAfterTtl.accounts[0].credentialsPresent, true, 'TTL 到期后应重新读盘')

    // 4. 写操作（rename / select / setRotation）与显式失效立即打破缓存
    const writeLoginPs1 = async (tag) => writeFile(path.join(dir, added.id, 'login.ps1'), `# ${tag}\n`, 'utf8')
    assert.equal(snapAfterTtl.accounts[0].loginCommand, '')
    await writeLoginPs1('rename')
    await store.rename(added.id, '主号改名')
    const snapAfterRename = await store.snapshot()
    assert.equal(snapAfterRename.accounts[0].label, '主号改名')
    assert.ok(snapAfterRename.accounts[0].loginCommand.includes('login.ps1'), 'rename 后应立即失效缓存')

    await rm(path.join(dir, added.id, 'login.ps1'))
    assert.ok((await store.snapshot()).accounts[0].loginCommand.includes('login.ps1'), 'TTL 内无写操作仍命中缓存')
    await store.select(added.id)
    assert.equal((await store.snapshot()).accounts[0].loginCommand, '', 'select 后应立即失效缓存')

    await writeLoginPs1('rotation')
    await store.setRotation('quota')
    assert.ok((await store.snapshot()).accounts[0].loginCommand.includes('login.ps1'), 'setRotation 后应立即失效缓存')

    await rm(path.join(dir, added.id, 'login.ps1'))
    assert.ok((await store.snapshot()).accounts[0].loginCommand.includes('login.ps1'))
    assert.equal((await store.snapshot({ force: true })).accounts[0].loginCommand, '', 'force: true 应立即失效缓存')
  })

  // 5. 验证 region-routes: 普通 GET /status 走缓存 + ETag/304；?checkCli=1 与 POST /accounts 主动失效
  let invalidateCalls = 0
  const snapshotArgs = []
  const handlers = {}
  const routeApi = createRegionRoutes({
    region: 'cn',
    provider: 'codebuddy-cli-cn',
    officialHome: 'https://codebuddy.cn',
    installationGuide: '',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    getConfig: () => ({ model: 'm1', effort: 'high', timeoutMs: 180000, firstByteTimeoutMs: 0, proxyUrl: '' }),
    configOf: (c) => c,
    accounts: {
      invalidateSnapshot: () => { invalidateCalls += 1 },
      snapshot: async (opts) => {
        snapshotArgs.push(opts ?? null)
        return { supported: true, selectedId: null, rotation: 'off', accounts: [] }
      },
      selected: async (c) => c,
      rename: async () => ({}),
      assertReady: async () => {}
    },
    prefs: { snapshot: async () => ({ hidden: [] }) },
    logs: { ready: Promise.resolve(), status: () => ({ entries: 0, failures: 0 }) },
    quota: {},
    quotaState: { byKey: new Map() },
    handleQuotaAction: async () => ({}),
    emptyBalance: () => ({ available: false }),
    quotaKey: () => 'legacy',
    metrics: {
      runtimeStatus: { activeCalls: 0, accountError: '', cliCheck: { state: 'available', path: '/cb', version: '2.191.3' }, setup: { state: 'idle' } },
      accountUsageFor: () => ({}),
      accountLastUsed: new Map(),
      deleteAccountMetrics: () => {},
      usageSnapshot: () => ({ calls: 0 })
    },
    lastCliCheckedAt: new Map(),
    checkCli: async () => ({}),
    invalidateCliCheck: () => {},
    getCliCheckEpoch: () => 0,
    cliCheckKeyOf: () => 'k',
    recordCliCheckTime: () => {},
    inspectCli: async () => ({}),
    resolveCli: async () => '',
    ensureCli: async () => ({}),
    loginCommand: () => '',
    getMaintenance: () => null,
    storeForUsage: { ready: Promise.resolve(), query: () => ({}) },
    isUsageStoreActive: () => true,
    controller: new AbortController(),
    isDisposed: () => false,
    CodeBuddyCliError,
    safeErrorCode: (e) => e?.code || 'ERR',
    safeMessage: (e) => e?.message || 'err',
    validModelId: () => true
  })
  routeApi.registerStatusRoute({
    webServer: { register: ({ path: p, handler }) => { handlers[p] = handler; return () => {} } },
    emit: () => {},
    effect: () => {}
  }, { snapshot: () => ({ models: [], state: 'ready' }) })

  const callRoute = async (handler, { method = 'GET', url = '/s', headers = {}, body = null } = {}) => {
    let status = 0
    let resHeaders = {}
    let text = ''
    await handler(
      {
        method,
        url,
        headers: {
          host: '127.0.0.1:3000',
          ...(method === 'POST' ? { 'x-dsh-codebuddy-action': '1', 'content-type': 'application/json' } : {}),
          ...headers
        },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          if (body !== null) yield Buffer.from(JSON.stringify(body))
        }
      },
      { headersSent: false, writeHead: (s, h) => { status = s; resHeaders = h || {} }, end: (b) => { text = b || '' } }
    )
    return { status, headers: resHeaders, text }
  }

  const first = await callRoute(handlers['/s'])
  assert.equal(first.status, 200)
  assert.equal(invalidateCalls, 0)
  assert.equal(snapshotArgs.at(-1), null)

  const cached304 = await callRoute(handlers['/s'], { headers: { 'if-none-match': first.headers.ETag } })
  assert.equal(cached304.status, 304)
  assert.equal(invalidateCalls, 0)

  const forced = await callRoute(handlers['/s'], { url: '/s?checkCli=1', headers: { 'if-none-match': first.headers.ETag } })
  assert.equal(forced.status, 200)
  assert.equal(invalidateCalls, 1)
  assert.deepEqual(snapshotArgs.at(-1), { force: true })

  const renamed = await callRoute(handlers['/ac'], { method: 'POST', url: '/ac', body: { action: 'rename', id: 'id-1', label: 'New' } })
  assert.equal(renamed.status, 200)
  assert.equal(invalidateCalls, 2)
  assert.deepEqual(snapshotArgs.at(-1), { force: true })
})

test('v3.1.0 #2: 前端大模块拆分、CB_CSS 安全压缩保真及拆分图表组件 ARIA 与交互一致性', async () => {
  // 1. CLIENT_PARTS 严格保持依赖顺序
  assert.ok(CLIENT_PARTS.indexOf('src/client/25-feedback-kit.js') >= 0)
  assert.ok(CLIENT_PARTS.indexOf('src/client/25-feedback-kit.js') < CLIENT_PARTS.indexOf('src/client/30-feedback.js'))
  assert.ok(CLIENT_PARTS.indexOf('src/client/43b-usage-charts.js') >= 0)
  assert.ok(CLIENT_PARTS.indexOf('src/client/43b-usage-charts.js') < CLIENT_PARTS.indexOf('src/client/44-tab-usage.js'))

  // 2. compactCss 保真验证
  const sampleCss = [
    '/* 顶部注释 */',
    '.cb-ui :is(button, input):focus-visible {',
    '  content: "a  b /* keep */";',
    '  border-radius: calc(var(--cb-radius-md) - 1px);',
    '  color:   var(--cb-text); /* 行尾注释 */',
    '}',
    '',
    '@media (forced-colors: active) {',
    '  .cb-ui [data-region="intl"] { outline: 1px solid CanvasText; }',
    '}'
  ].join('\n')
  const compacted = compactCss(sampleCss)
  assert.equal(compacted.includes('顶部注释'), false)
  assert.equal(compacted.includes('行尾注释'), false)
  assert.ok(compacted.includes('content: "a  b /* keep */";'), '必须保留引号内空白与注释样字符')
  assert.ok(compacted.includes('calc(var(--cb-radius-md) - 1px)'), '必须保留 calc 运算符空格')
  assert.ok(compacted.includes('.cb-ui :is(button, input):focus-visible {'))
  assert.ok(compacted.includes('@media (forced-colors: active) {'))
  assert.ok(compacted.includes('color: var(--cb-text);'))
  assert.equal(/\n\s+/u.test(compacted), false, '不得残留行首缩进')
  assert.equal(compacted.includes('\n\n'), false, '不得残留空行')

  // 3. 构建产物关键 CSS 顺序与规则完整
  assert.ok(CLIENT_SOURCE.includes('calc(var(--cb-radius-md) - 1px)'))
  assert.ok(CLIENT_SOURCE.includes('@media (forced-colors: active) {'))
  const tableIdx = CLIENT_SOURCE.indexOf('.cb-ui .cb-table tbody tr.cb-row-disabled td:not(.cb-td-action)')
  const containerIdx = CLIENT_SOURCE.indexOf('@container (max-width: 720px)')
  assert.ok(tableIdx > 0 && containerIdx > tableIdx)

  // 4. UsageTab 拆出三张图表子组件后 ARIA 角色、tabIndex 与键盘/Tooltip 交互完全一致
  const harness = createUiHarness(async (url) => {
    const u = String(url)
    if (u.endsWith('/status')) return { ok: true, status: 200, json: async () => makeStatus('cn') }
    if (u.includes('/usage')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          range: '7d',
          retentionDays: 90,
          totals: { calls: 3, okCalls: 3, errorCalls: 0, inputTokens: 1000, cacheReadTokens: 600, outputTokens: 200 },
          buckets: [
            { key: '2026-12-18', label: '12-18', calls: 1, errorCalls: 0, inputTokens: 400, outputTokens: 100, avgDurationMs: 300 },
            { key: '2026-12-19', label: '12-19', calls: 2, errorCalls: 0, inputTokens: 600, outputTokens: 100, avgDurationMs: 250 }
          ],
          perModel: [{ model: 'alpha-model', calls: 3, inputTokens: 1000, cacheReadTokens: 600, outputTokens: 200 }],
          failures: [],
          recentCalls: [],
          availableModels: ['alpha-model']
        })
      }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  })
  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})
  await act(async () => { tree.root.findByProps({ id: 'cb-tab-cn-usage' }).props.onClick() })
  await act(async () => {})
  const panel = tree.root.findByProps({ id: 'cb-panel-cn-usage' })
  assert.equal(panel.findAll((n) => n.type === 'svg' && n.props.role === 'group').length, 1)
  assert.equal(panel.findAll((n) => n.type === 'svg' && n.props.role === 'img').length, 1)
  const ringCard = panel.findAll((n) => n.props?.className === 'cb-section cb-ring-card')[0]
  assert.ok(ringCard)
  assert.equal(ringCard.findAll((n) => n.type === 'svg' && n.props['aria-hidden'] === true).length, 1)
  const bars = panel.findAll((n) => n.type === 'rect' && n.props.role === 'button' && n.props.tabIndex === 0)
  assert.equal(bars.length, 2)
  await act(async () => { bars[0].props.onKeyDown({ key: 'Enter', preventDefault() {} }) })
  assert.equal(panel.findAll((n) => n.props?.className === 'cb-chart-tip' && n.props.role === 'status').length, 1)
  await act(async () => { bars[0].props.onKeyDown({ key: 'Escape' }) })
  assert.equal(panel.findAll((n) => n.props?.className === 'cb-chart-tip').length, 0)
  await act(async () => { tree.unmount() })
})

test('v3.1.0 #3: 双区 cli-response.js 收敛后错误帧判定、stderr 回落、usage 透传与诊断字段完全一致', () => {
  assert.equal(isErrorResultFrame({ is_error: true }), true)
  assert.equal(isErrorResultFrame({ type: 'error' }), true)
  assert.equal(isErrorResultFrame({ subtype: 'error' }), true)
  assert.equal(isErrorResultFrame({ subtype: 'error_max_turns' }), true)
  assert.equal(isErrorResultFrame({ type: 'result', subtype: 'success' }), false)

  const sampleUsage = { input_tokens: 120, output_tokens: 30 }
  const sampleModelUsage = { 'alpha-model': { inputTokens: 120 } }

  // 1. type === 'error' 主文案命中 401 -> 保留双区差异化 noticeClass/noticeSource 与 usage/modelUsage
  const authFrame = JSON.stringify({
    type: 'error',
    error: { message: 'HTTP 401 Unauthorized' },
    usage: sampleUsage,
    modelUsage: sampleModelUsage
  })
  assert.throws(() => collectCnResult(authFrame), (err) => {
    assert.equal(err.code, 'CLI_AUTH_REQUIRED')
    assert.equal(err.responseDiagnostics.noticeClass, 'auth')
    assert.equal(err.responseDiagnostics.noticeSource, 'final-result')
    assert.deepEqual(err.usage, sampleUsage)
    assert.deepEqual(err.modelUsage, sampleModelUsage)
    return true
  })
  assert.throws(() => collectIntlResult(authFrame, { native: true }), (err) => {
    assert.equal(err.code, 'CLI_AUTH_REQUIRED')
    assert.equal(err.responseDiagnostics.noticeClass, 'authentication')
    assert.equal(err.responseDiagnostics.noticeSource, 'result-frame')
    assert.equal(err.responseDiagnostics.reason, 'cli-notice')
    assert.deepEqual(err.usage, sampleUsage)
    assert.deepEqual(err.modelUsage, sampleModelUsage)
    return true
  })

  // 2. is_error === true 且主文案未识别，回落 stderr 命中 429 -> noticeSource='stderr' 且透传 usage
  const rateFallbackFrame = JSON.stringify({
    type: 'result',
    is_error: true,
    result: 'opaque upstream error',
    usage: sampleUsage
  })
  const rateStderr = 'API Error: HTTP 429 rate limit exceeded'
  assert.throws(() => collectCnResult(rateFallbackFrame, { stderr: rateStderr }), (err) => {
    assert.equal(err.code, 'CLI_RATE_LIMITED')
    assert.equal(err.responseDiagnostics.noticeClass, 'rate-limit')
    assert.equal(err.responseDiagnostics.noticeSource, 'stderr')
    assert.deepEqual(err.usage, sampleUsage)
    return true
  })
  assert.throws(() => collectIntlResult(rateFallbackFrame, { stderr: rateStderr, native: false }), (err) => {
    assert.equal(err.code, 'CLI_RATE_LIMITED')
    assert.equal(err.responseDiagnostics.noticeClass, 'rate-limit')
    assert.equal(err.responseDiagnostics.noticeSource, 'stderr')
    assert.equal(err.responseDiagnostics.reason, 'cli-notice')
    assert.deepEqual(err.usage, sampleUsage)
    return true
  })

  // 3. subtype='error_custom' 且双端均未分类 -> CLI_REQUEST_FAILED，保留区域默认字段
  const unknownFrame = JSON.stringify({ type: 'result', subtype: 'error_custom', error_code: 'E_CUSTOM' })
  assert.throws(() => collectCnResult(unknownFrame), (err) => {
    assert.equal(err.code, 'CLI_REQUEST_FAILED')
    assert.equal(err.responseDiagnostics.noticeClass, 'unknown')
    assert.equal(err.responseDiagnostics.noticeSource, 'none')
    return true
  })
  assert.throws(() => collectIntlResult(unknownFrame, { native: true }), (err) => {
    assert.equal(err.code, 'CLI_REQUEST_FAILED')
    assert.equal(err.responseDiagnostics.reason, 'cli-request-failed')
    assert.equal(err.responseDiagnostics.finalSubtypeClass, 'error')
    return true
  })
})
