import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { webcrypto } from 'node:crypto'
import React from 'react'
import renderer, { act } from 'react-test-renderer'
import { PLUGIN_VERSION } from '../lib/shared/version.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { createCliRuntimeModule } from '../lib/shared/cli-runtime.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const clientSource = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')

function nodeText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join(' ')
  if (Array.isArray(node.children)) return node.children.map(nodeText).join(' ')
  return ''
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

function createHarness(fetchHandler, { timers = null } = {}) {
  let api = null
  const dictionaries = {}
  const forms = Object.fromEntries(['cn', 'intl'].map((region) => {
    let snapshot = {
      status: 'ready',
      writable: true,
      revision: 1,
      value: {
        cliPath: '',
        configDir: `${region}-profile`,
        model: 'alpha-model',
        effort: 'high',
        timeoutMs: 180000,
        firstByteTimeoutMs: 0,
        maxConcurrency: 0,
        proxyUrl: '',
        rewriteClientNames: true,
        autoAccountRotation: true
      }
    }
    const listeners = new Set()
    return [region, {
      getSnapshot: () => snapshot,
      subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
      mutateCalls: [],
      async mutate(ops, revision) {
        this.mutateCalls.push(ops)
        snapshot = { ...snapshot, value: { ...snapshot.value }, revision: revision + 1 }
        for (const op of ops) snapshot.value[op.path[0]] = op.value
        listeners.forEach((fn) => fn())
      }
    }]
  }))

  let page = null
  let props = null
  let nextTimerId = 1
  const sandbox = vm.createContext({
    React,
    TextEncoder,
    TextDecoder,
    URLSearchParams,
    Blob,
    crypto: webcrypto,
    Intl,
    AbortController,
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: timers
      ? (fn, ms) => { const id = nextTimerId++; timers.set(id, { fn, ms }); return id }
      : () => 1,
    clearTimeout: timers ? (id) => { timers.delete(id) } : () => {},
    navigator: { clipboard: { writeText: async () => {} } },
    URL: { createObjectURL: () => 'blob:v305', revokeObjectURL() {} },
    document: {
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById: () => null,
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, click() {}, remove() {} }),
      addEventListener() {},
      removeEventListener() {}
    },
    window: {
      __ModuleLoader__: { load(m) { api = m.factory(() => React) } },
      addEventListener() {},
      removeEventListener() {}
    },
    fetch: fetchHandler
  })

  vm.runInContext(clientSource, sandbox)

  const ctx = {
    effect: (fn) => fn(),
    locale: {
      register: (ns, v) => { dictionaries[ns] = v; return () => {} },
      bind: (ns) => (key) => dictionaries[ns]?.zh?.[key] ?? key
    },
    configForms: {
      get: (ns) => forms[ns.endsWith('intl') ? 'intl' : 'cn'],
      whileServed: (_ns, fn) => fn()
    },
    layout: {
      selectPanel() {},
      panelInfo: { getSnapshot: () => ({ activePanelId: null }) }
    },
    slots: {
      inject: (_name, fn) => fn(),
      register(options, component) {
        if (options.name === 'main') {
          page = component
          props = options.inject()
        }
        return () => {}
      }
    }
  }
  api.apply(ctx)
  return { page, props, forms, dictionaries }
}

function makeStatus(region, overrides = {}) {
  const now = Date.now()
  return {
    status: 'ready',
    provider: `codebuddy-cli-${region}`,
    pluginVersion: PLUGIN_VERSION,
    timeoutMs: 180000,
    firstByteTimeoutMs: 0,
    activeCalls: 0,
    cliCheck: { state: 'available', version: '2.190.0', path: '/usr/local/bin/codebuddy', checkedAt: now },
    setup: { state: 'idle' },
    usage: {
      calls: 4,
      inputTokens: 4000,
      cacheReadTokens: 2000,
      outputTokens: 1000,
      recentFailures: [],
      perModel: [{ model: 'alpha-model', calls: 4, inputTokens: 4000, cacheReadTokens: 2000, outputTokens: 1000 }]
    },
    catalog: {
      state: 'ready',
      fetchedAt: now,
      models: [
        { id: 'alpha-model', name: 'Alpha', multiplier: 1, efforts: [], supportsImages: true, supportsReasoning: false, contextWindow: 128000 },
        { id: 'beta-model', name: 'Beta', multiplier: 2, efforts: [], supportsImages: false, supportsReasoning: true, contextWindow: 64000 }
      ]
    },
    modelPreferences: { hidden: [] },
    logs: { entries: 1, failures: 0, samples: 0, requestSamples: 0, captureArmed: false },
    accounts: {
      supported: true,
      selectedId: null,
      defaultLogin: { present: true, code: '', nickname: 'DefaultUser', uid: 'u-default' },
      accounts: []
    },
    maintenance: { checkin: {}, keepalive: {} },
    network: { proxy: '', caFile: '', nodeMajor: 22, verdict: 'absent' },
    ...overrides
  }
}

test('v3.0.5 #1: AccountsTab quotaAction 序号守卫防重入释放锁，且 refreshAll 覆盖纯设备授权/加密凭据/过期默认账号', async () => {
  const refreshTargets = []
  const staleGate = deferred()
  const statusPayload = makeStatus('cn', {
    accounts: {
      supported: true,
      selectedId: 'acc-signed',
      defaultLogin: { present: true, code: 'CLI_CREDENTIAL_EXPIRED', nickname: 'DefaultExpired' },
      accounts: [
        { id: 'acc-signed', label: 'Signed', credentialsPresent: true, identityCode: '', pathError: false },
        { id: 'acc-enc', label: 'Encrypted', credentialsPresent: false, identityCode: 'CLI_CREDENTIAL_ENCRYPTED', pathError: false },
        { id: 'acc-device', label: 'DeviceOnly', credentialsPresent: false, identityCode: 'CLI_CREDENTIAL_MISSING', pathError: false },
        { id: 'acc-badpath', label: 'BadPath', credentialsPresent: true, identityCode: '', pathError: true },
        { id: 'acc-empty', label: 'Empty', credentialsPresent: false, identityCode: 'CLI_CREDENTIAL_MISSING', pathError: false }
      ]
    }
  })

  let removeGate = null
  const harness = createHarness(async (url, init = {}) => {
    const u = String(url)
    if (u.endsWith('/status')) return { ok: true, status: 200, json: async () => statusPayload }
    if (u.endsWith('/actions')) {
      const body = JSON.parse(init.body)
      if (body.action === 'quotaRead') {
        if (body.accountId === 'acc-device') {
          return { ok: true, status: 200, json: async () => ({ ok: true, balance: { available: true, source: 'device', remain: 50, total: 100, used: 50 } }) }
        }
        return { ok: true, status: 200, json: async () => ({ ok: false, code: 'QUOTA_NOT_AUTHORIZED' }) }
      }
      if (body.action === 'quotaRefresh') {
        refreshTargets.push(body.accountId)
        if (body.accountId === 'acc-signed' && refreshTargets.filter((x) => x === 'acc-signed').length === 1) {
          return staleGate.promise
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, balance: { available: true, source: 'device', remain: 88, total: 100, used: 12 } }) }
      }
    }
    if (u.endsWith('/accounts')) {
      const body = JSON.parse(init.body)
      if (body.action === 'remove') {
        removeGate = deferred()
        await removeGate.promise
        return { ok: true, status: 200, json: async () => statusPayload }
      }
    }
    return { ok: true, status: 200, json: async () => statusPayload }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})

  const cnAccountsTab = tree.root.findAll((n) => n.type === 'button' && n.props.id === 'cb-tab-cn-accounts')[0]
  await act(async () => { cnAccountsTab.props.onClick() })
  await act(async () => {})

  const accountsPanel = () => tree.root.findByProps({ id: 'cb-panel-cn-accounts' })
  // 点击顶栏「刷新额度」：应包含过期默认账号(null)、acc-signed、acc-enc、acc-device，排除 pathError 与无凭据无余额账号
  const refreshBtn = accountsPanel().findAllByType('button').find((b) => nodeText(b).trim() === '刷新额度')
  assert.ok(refreshBtn)
  await act(async () => { refreshBtn.props.onClick() })
  await act(async () => {})

  assert.deepEqual(
    [...refreshTargets].sort((a, b) => String(a).localeCompare(String(b))),
    ['acc-device', 'acc-enc', 'acc-signed', null].sort((a, b) => String(a).localeCompare(String(b))),
    'refreshAll 应精准对齐后端维护口径'
  )

  // 验证 finally 序号守卫：源码包含 quotaActionSeq.current[key] === seq 才删除 quotaBusy[key]
  const accountsSrc = await readFile(path.join(ROOT, 'src/client/43-tab-accounts.js'), 'utf8')
  assert.match(accountsSrc, /if \(mountedRef\.current && quotaActionSeq\.current\[key\] === seq\) \{\s*setQuotaBusy/u)

  // 旧请求仍在飞行时模拟 quotaSeq 递增（clearAccountUiCache/confirmLogin 场景）并完成旧请求
  staleGate.resolve({ ok: true, status: 200, json: async () => ({ ok: true, balance: { available: true, remain: 10, total: 100, used: 90 } }) })
  await act(async () => {})
  assert.equal(accountsPanel().findAllByType('button').some((b) => nodeText(b).includes('刷新额度') && b.props.disabled === false), true)
})

test('v3.0.5 #2: LogsTab 加载中途切页/切区中断时立即复位 logBusy，防止工具栏按钮永久置灰', async () => {
  let diagCall = 0
  const pendingRefresh = deferred()
  const harness = createHarness(async (url) => {
    const u = String(url)
    if (u.endsWith('/status')) return { ok: true, status: 200, json: async () => makeStatus('cn') }
    if (u.endsWith('/diagnostics')) {
      diagCall += 1
      if (diagCall === 1) return { ok: true, status: 200, json: async () => ({ schemaVersion: 1, entries: [] }) }
      return pendingRefresh.promise
    }
    return { ok: true, status: 200, json: async () => ({}) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})

  const logsTabBtn = () => tree.root.findByProps({ id: 'cb-tab-cn-logs' })
  const connTabBtn = () => tree.root.findByProps({ id: 'cb-tab-cn-connection' })
  const logsPanel = () => tree.root.findByProps({ id: 'cb-panel-cn-logs' })

  await act(async () => { logsTabBtn().props.onClick() })
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })

  // 点击手动刷新触发 logBusy=true（悬而未决）
  const refreshBtn = logsPanel().findAllByType('button').find((b) => nodeText(b).includes('刷新日志'))
  assert.ok(refreshBtn && !refreshBtn.props.disabled)
  refreshBtn.props.onClick()
  await act(async () => {})
  assert.equal(logsPanel().findAllByType('button').find((b) => nodeText(b).includes('刷新日志')).props.disabled, true)

  // 加载尚未完成时切换至连接页，再切回日志页 -> useEffect 应已复位 logBusy 为 false
  await act(async () => { connTabBtn().props.onClick() })
  await act(async () => {})
  await act(async () => { logsTabBtn().props.onClick() })
  await act(async () => {})

  assert.equal(
    logsPanel().findAllByType('button').find((b) => nodeText(b).includes('刷新日志')).props.disabled,
    false,
    '切页中断后切回日志页工具栏按钮必须已恢复可点'
  )
  pendingRefresh.resolve({ ok: true, status: 200, json: async () => ({ schemaVersion: 1, entries: [] }) })
  await act(async () => {})
})

test('v3.0.5 #3 & #5: PREFLIGHT_MAX_CONCURRENCY 校验、增量 preflight 与 /status ETag / 304 轮询短路', async () => {
  // 1. 后端 region-routes GET /status 强 ETag 与 304 短路 + ?checkCli=1 跳过 304
  const routeHandlers = {}
  let activeErr = ''
  const routeApi = createRegionRoutes({
    region: 'cn', provider: 'codebuddy-cli-cn', officialHome: 'https://codebuddy.cn', installationGuide: '',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    getConfig: () => ({ model: 'alpha-model', effort: 'high', timeoutMs: 180000, firstByteTimeoutMs: 0, textStreamMode: false, proxyUrl: '' }),
    configOf: (c) => c,
    accounts: { snapshot: async () => ({ supported: true, accounts: [] }), selected: async (c) => c, assertReady: async () => {} },
    prefs: { snapshot: async () => ({ hidden: [] }) },
    logs: { ready: Promise.resolve(), status: () => ({ entries: 0, failures: 0 }) },
    quota: {}, quotaState: { byKey: new Map() }, handleQuotaAction: async () => ({}),
    emptyBalance: () => ({ available: false }), quotaKey: () => 'legacy',
    metrics: {
      runtimeStatus: { activeCalls: 0, accountError: activeErr, cliCheck: { state: 'available', path: '/cli', version: '2.0.0' }, setup: { state: 'idle' } },
      accountUsageFor: () => ({}), accountLastUsed: new Map(), deleteAccountMetrics: () => {},
      usageSnapshot: () => ({ calls: 0 })
    },
    lastCliCheckedAt: new Map(), checkCli: async () => ({ state: 'available' }), invalidateCliCheck: () => {},
    getCliCheckEpoch: () => 0, cliCheckKeyOf: () => 'k', recordCliCheckTime: () => {},
    inspectCli: async () => ({}), resolveCli: async () => '', ensureCli: async () => ({}),
    loginCommand: () => '', getMaintenance: () => null,
    storeForUsage: { ready: Promise.resolve(), query: () => ({}) }, isUsageStoreActive: () => true,
    controller: new AbortController(), isDisposed: () => false,
    CodeBuddyCliError, safeErrorCode: (e) => e?.code || 'ERR', safeMessage: (e) => e?.message || 'err', validModelId: () => true
  })
  routeApi.registerStatusRoute({
    webServer: { register: ({ path: p, handler }) => { routeHandlers[p] = handler; return () => {} } },
    emit: () => {}, effect: () => {}
  }, { snapshot: () => ({ models: [], state: 'ready' }) })

  const callGetStatus = async (reqUrl, headers = {}) => {
    let status = 0
    let resHeaders = {}
    let body = ''
    await routeHandlers['/s'](
      { method: 'GET', url: reqUrl, headers: { host: '127.0.0.1:3000', ...headers }, socket: { remoteAddress: '127.0.0.1' } },
      { writeHead: (s, h) => { status = s; resHeaders = h || {} }, end: (b) => { body = b || '' } }
    )
    return { status, headers: resHeaders, body }
  }

  const firstStatus = await callGetStatus('/s')
  assert.equal(firstStatus.status, 200)
  assert.match(firstStatus.headers.ETag, /^"[A-Za-z0-9_-]+"$/u)

  const cached304 = await callGetStatus('/s', { 'if-none-match': firstStatus.headers.ETag })
  assert.equal(cached304.status, 304)
  assert.equal(cached304.body, '')

  const bypass304 = await callGetStatus('/s?checkCli=1', { 'if-none-match': firstStatus.headers.ETag })
  assert.equal(bypass304.status, 200)

  // 2. 前端 SettingsShell：PREFLIGHT_MAX_CONCURRENCY、增量 preflight 与 ETag 304 跳过 response.json()
  const preflightPayloads = []
  let statusPolls = 0
  let jsonCalledOn304 = false
  const timers = new Map()
  const harness = createHarness(async (url, init = {}) => {
    const u = String(url)
    if (u.includes('dsh-codebuddy-cli-intl/status')) {
      return { ok: false, status: 404, json: async () => ({}) }
    }
    if (u.includes('dsh-codebuddy-cli-cn/status')) {
      statusPolls += 1
      if (statusPolls === 1) {
        return {
          ok: true,
          status: 200,
          headers: { get: (k) => (k.toLowerCase() === 'etag' ? '"etag-v1"' : null) },
          json: async () => makeStatus('cn')
        }
      }
      assert.equal(init.headers?.['If-None-Match'], '"etag-v1"', '后续轮询必须携带上次 ETag')
      return {
        ok: false,
        status: 304,
        headers: { get: () => '"etag-v1"' },
        json: async () => { jsonCalledOn304 = true; return {} }
      }
    }
    if (u.endsWith('/actions')) {
      const body = JSON.parse(init.body)
      if (body.action === 'preflight') {
        preflightPayloads.push(body)
        return { ok: true, status: 200, json: async () => ({ ok: true, checks: [] }) }
      }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  }, { timers })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})

  // 触发一次 10s 轮询定时器 -> 命中 304 并跳过 response.json()
  const pollTimer = [...timers.values()].find((t) => t.ms === 10000)
  assert.ok(pollTimer)
  await act(async () => { pollTimer.fn() })
  await act(async () => {})
  assert.equal(statusPolls, 2)
  assert.equal(jsonCalledOn304, false, '收到 304 时不得调用 response.json()')

  // 修改 maxConcurrency 为越界值 99 -> 报 PREFLIGHT_MAX_CONCURRENCY 且附带指引
  const connPanel = () => tree.root.findByProps({ id: 'cb-panel-cn-connection' })
  const inputs = connPanel().findAllByType('input')
  const mcInput = inputs.find((i) => i.props.type === 'number' && i.props.max === 32)
  assert.ok(mcInput)
  await act(async () => { mcInput.props.onChange({ target: { value: '99' } }) })
  const saveBtn = () => tree.root.findAllByType('button').find((b) => nodeText(b).trim() === '保存设置')
  await act(async () => { saveBtn().props.onClick() })
  await act(async () => {})
  const toastNode = tree.root.findAll((n) => n.props?.className?.includes('cb-toast'))[0]
  assert.ok(nodeText(toastNode).includes('PREFLIGHT_MAX_CONCURRENCY'))
  assert.ok(nodeText(toastNode).includes('0–32'))
  assert.equal(preflightPayloads.length, 0)

  // 仅修改 maxConcurrency 为合法值 4 -> 不触发服务端 preflight，直接 commit
  await act(async () => { mcInput.props.onChange({ target: { value: '4' } }) })
  await act(async () => { saveBtn().props.onClick() })
  await act(async () => {})
  assert.equal(preflightPayloads.length, 0, '仅改 maxConcurrency 时不应请求服务端 preflight')
  assert.equal(harness.forms.cn.mutateCalls.at(-1)?.[0]?.path?.[0], 'maxConcurrency')

  // 修改 timeoutMs=120000 -> 发起增量 preflight，不得传出未改动的 configDir: 'cn-profile'
  const timeoutInput = connPanel().findAllByType('input').find((i) => String(i.props.value) === '180000')
  assert.ok(timeoutInput)
  await act(async () => { timeoutInput.props.onChange({ target: { value: '120000' } }) })
  await act(async () => { saveBtn().props.onClick() })
  await act(async () => {})
  assert.equal(preflightPayloads.length, 1)
  assert.equal(preflightPayloads[0].configDir, '', '未改动 configDir 时增量 preflight 必须传空跳过目录检查')
  assert.equal(preflightPayloads[0].cliPath, '')
  assert.equal(preflightPayloads[0].timeoutMs, 120000)
})

test('v3.0.5 #4 & #7: UsageTab 柱条键盘交互/筛选复位/历史区间免重查，ModelsTab 延迟搜索过滤', async () => {
  let usageFetches = 0
  let currentCalls = 4
  const timers = new Map()
  const harness = createHarness(async (url) => {
    const u = String(url)
    if (u.endsWith('/status')) return { ok: true, status: 200, json: async () => makeStatus('cn', { usage: { calls: currentCalls, inputTokens: 4000, cacheReadTokens: 2000, outputTokens: 1000, recentFailures: [], perModel: [] } }) }
    if (u.includes('/usage')) {
      usageFetches += 1
      return {
        ok: true,
        status: 200,
        json: async () => ({
          range: 'custom',
          retentionDays: 90,
          totals: { calls: 2, okCalls: 2, errorCalls: 0, inputTokens: 200, cacheReadTokens: 50, outputTokens: 100 },
          buckets: [
            { key: '2020-01-01', label: '01-01', calls: 1, errorCalls: 0, inputTokens: 100, outputTokens: 50, avgDurationMs: 300 },
            { key: '2020-01-02', label: '01-02', calls: 1, errorCalls: 0, inputTokens: 100, outputTokens: 50, avgDurationMs: 400 }
          ],
          perModel: [],
          failures: [],
          recentCalls: [],
          availableModels: ['alpha-model', 'beta-model']
        })
      }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  }, { timers })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})

  // ModelsTab 搜索框即时输入 + 过滤结果验证
  const modelsTabBtn = tree.root.findByProps({ id: 'cb-tab-cn-models' })
  await act(async () => { modelsTabBtn.props.onClick() })
  await act(async () => {})
  const modelsPanel = () => tree.root.findByProps({ id: 'cb-panel-cn-models' })
  const searchInput = modelsPanel().findAllByType('input').find((i) => i.props.type === 'search')
  assert.ok(searchInput)
  await act(async () => { searchInput.props.onChange({ target: { value: 'beta' } }) })
  await act(async () => {})
  assert.equal(nodeText(modelsPanel()).includes('Beta'), true)
  assert.equal(nodeText(modelsPanel()).includes('Alpha'), false)

  // UsageTab
  const usageTabBtn = tree.root.findByProps({ id: 'cb-tab-cn-usage' })
  await act(async () => { usageTabBtn.props.onClick() })
  await act(async () => {})
  const usagePanel = () => tree.root.findByProps({ id: 'cb-panel-cn-usage' })

  const bars = usagePanel().findAll((n) => n.type === 'rect' && n.props.role === 'button')
  assert.equal(bars.length, 2)

  // Enter 展示 tooltip，再按 Enter 关闭，再按 Space 展示，Escape 关闭
  await act(async () => { bars[0].props.onKeyDown({ key: 'Enter', preventDefault() {} }) })
  assert.equal(usagePanel().findAll((n) => n.props?.className === 'cb-chart-tip').length, 1)
  await act(async () => { bars[0].props.onKeyDown({ key: 'Enter', preventDefault() {} }) })
  assert.equal(usagePanel().findAll((n) => n.props?.className === 'cb-chart-tip').length, 0)
  await act(async () => { bars[1].props.onKeyDown({ key: ' ', preventDefault() {} }) })
  assert.equal(usagePanel().findAll((n) => n.props?.className === 'cb-chart-tip').length, 1)
  await act(async () => { bars[1].props.onKeyDown({ key: 'Escape' }) })
  assert.equal(usagePanel().findAll((n) => n.props?.className === 'cb-chart-tip').length, 0)

  // 悬停/聚焦第 1 条柱后切换范围到「自定义」并设置结束日期为历史日期 2020-01-02 -> 悬停索引重置
  await act(async () => { bars[0].props.onKeyDown({ key: 'Enter', preventDefault() {} }) })
  assert.equal(usagePanel().findAll((n) => n.props?.className === 'cb-chart-tip').length, 1)
  const customBtn = usagePanel().findAllByType('button').find((b) => nodeText(b).trim() === '自定义')
  await act(async () => { customBtn.props.onClick() })
  await act(async () => {})
  assert.equal(usagePanel().findAll((n) => n.props?.className === 'cb-chart-tip').length, 0, '切换查询条件后必须重置悬停索引')

  const dateInputs = usagePanel().findAllByType('input').filter((i) => i.props.type === 'date')
  assert.equal(dateInputs.length, 2)
  await act(async () => { dateInputs[1].props.onChange({ target: { value: '2020-01-02' } }) })
  await act(async () => {})
  const fetchesOnStaticHistory = usageFetches

  // 模拟 10s /status 轮询返回更大的 usage.calls -> 静态历史区间不得触发重查
  currentCalls = 99
  const pollTimer = [...timers.values()].find((t) => t.ms === 10000)
  assert.ok(pollTimer)
  await act(async () => { pollTimer.fn() })
  await act(async () => {})
  assert.equal(usageFetches, fetchesOnStaticHistory, '静态历史 custom 区间不得因 usage.calls 变化反复重查')
})

test('v3.0.5 #6: check-locales 显式 @intl-lookup-start/@intl-lookup-end 边界校验与缺失必败', async (t) => {
  const usageSrc = await readFile(path.join(ROOT, 'src/client/44-tab-usage.js'), 'utf8')
  assert.ok(usageSrc.includes('// @intl-lookup-start'))
  assert.ok(usageSrc.includes('// @intl-lookup-end'))

  const okRes = spawnSync(process.execPath, ['scripts/check-locales.mjs'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(okRes.status, 0, okRes.stderr)

  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v305-locales-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await cp(path.join(ROOT, 'scripts'), path.join(dir, 'scripts'), { recursive: true })
  await cp(path.join(ROOT, 'locales'), path.join(dir, 'locales'), { recursive: true })
  await cp(path.join(ROOT, 'src'), path.join(dir, 'src'), { recursive: true })
  await cp(path.join(ROOT, 'lib'), path.join(dir, 'lib'), { recursive: true })

  // 移除 @intl-lookup-start 标记 -> check-locales 必须显式报错退出非 0
  await writeFile(
    path.join(dir, 'src/client/44-tab-usage.js'),
    usageSrc.replace('// @intl-lookup-start', '// removed-marker'),
    'utf8'
  )
  const badRes = spawnSync(process.execPath, ['scripts/check-locales.mjs'], { cwd: dir, encoding: 'utf8' })
  assert.notEqual(badRes.status, 0)
  assert.match(`${badRes.stdout}${badRes.stderr}`, /@intl-lookup-start/u)
})

test('v3.0.5 #8: cli-runtime installMethod 字段、CHANGELOG 归档链接与 release.mjs --wait-ci 演练', async () => {
  const runtime = createCliRuntimeModule({
    regionLabel: '中国区',
    regionDirName: 'dsh-codebuddy-test',
    installBaseUrl: 'https://www.codebuddy.cn',
    CodeBuddyCliError
  })

  // 1. npm 安装分支返回 installMethod: 'npm'
  let checksNpm = 0
  const npmRes = await runtime.ensureCli({}, {
    inspect: async () => { if (++checksNpm === 1) throw new Error('missing'); return { path: '/npm/cli', version: '2.63.2' } },
    findNpm: async () => '/usr/bin/npm',
    run: async () => ({ stdout: '', stderr: '' }),
    fetchImpl: async () => { throw new Error('should not fetch script') }
  })
  assert.equal(npmRes.installed, true)
  assert.equal(npmRes.installMethod, 'npm')

  // 2. 脚本回退分支返回 installMethod: 'script'
  let checksScript = 0
  const scriptRes = await runtime.ensureCli({}, {
    inspect: async () => { if (++checksScript === 1) throw new Error('missing'); return { path: '/script/cli', version: '2.63.2' } },
    findNpm: async () => null,
    fetchImpl: async () => new Response('# installer fixture'),
    run: async () => ({ stdout: '', stderr: '' })
  })
  assert.equal(scriptRes.installed, true)
  assert.equal(scriptRes.installMethod, 'script')

  // 3. CHANGELOG 归档与链接校验
  const changelog = await readFile(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
  const archive = await readFile(path.join(ROOT, 'docs/CHANGELOG-archive.md'), 'utf8')
  assert.ok(changelog.includes('docs/CHANGELOG-archive.md'))
  assert.equal(changelog.includes('## 2.8.1'), false, 'v2.x 应已归档出主 CHANGELOG.md')
  assert.ok(archive.includes('## 2.8.1'))

  const secRes = spawnSync(process.execPath, ['scripts/changelog-section.mjs', PLUGIN_VERSION], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(secRes.status, 0, secRes.stderr)

  const linkRes = spawnSync(process.execPath, ['scripts/check-links.mjs'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(linkRes.status, 0, linkRes.stderr)

  const dryWaitRes = spawnSync(process.execPath, ['scripts/release.mjs', PLUGIN_VERSION, '--dry-run', '--wait-ci'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(dryWaitRes.status, 0, dryWaitRes.stderr)
  assert.match(dryWaitRes.stdout, /--wait-ci 模式/u)
})
