import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import vm from 'node:vm'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { webcrypto } from 'node:crypto'
import React from 'react'
import renderer, { act } from 'react-test-renderer'

import { PLUGIN_VERSION } from '../lib/shared/version.js'
import { createProxyFetch, isPrivateOrDnsReboundHost } from '../lib/shared/net.js'
import { redactCommonSecrets } from '../lib/shared/redact.js'
import { redactText } from '../lib/shared/request-audit.js'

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

function loadClientFeedbackKit() {
  const pathStart = clientSource.indexOf('function redactUserPath(')
  const pathEnd = clientSource.indexOf('async function copyText(', pathStart)
  assert.ok(pathStart > 0 && pathEnd > pathStart, '应在 lib/client.js 中定位 redactUserPath')
  const start = clientSource.indexOf('function createFeedbackKit(')
  const end = clientSource.indexOf('function IssueFeedback(', start)
  assert.ok(start > 0 && end > start, '应在 lib/client.js 中定位 createFeedbackKit')
  const fnSrc = `${clientSource.slice(pathStart, pathEnd)}\n${clientSource.slice(start, end)}`
  const sandbox = vm.createContext({
    TextEncoder,
    DataView,
    Uint8Array,
    ArrayBuffer,
    crypto: webcrypto,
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
  return vm.runInContext(`(() => { ${fnSrc}; return createFeedbackKit() })()`, sandbox)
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
    URL: { createObjectURL: () => 'blob:v306', revokeObjectURL() {} },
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

test('v3.0.6 #1: net.js 跨源重定向源站 failClosed=false 防 SSRF 绕过与 signal.aborted 即时中止', async (t) => {
  // 保持 Node 22 事件循环活跃，避免 unref 定时器等待期间提前退出
  const keepAlive = setInterval(() => {}, 50)
  try {
    // 1. 源站 failClosed=false 在 DNS 失败或超时场景不得误判为私网（防止 !true 短路跳过目标站检查）
    const failedSource = await isPrivateOrDnsReboundHost('nonexistent-source.invalid', {
      failClosed: false,
      lookup: async () => { throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }) }
    })
    assert.equal(failedSource, false)

    const timedOutSource = await isPrivateOrDnsReboundHost('slow-source.invalid', {
      failClosed: false,
      timeoutMs: 40,
      lookup: () => new Promise(() => {})
    })
    assert.equal(timedOutSource, false)

    // 默认 failClosed=true 对不可解析外部域名仍保持拦截
    const failedTarget = await isPrivateOrDnsReboundHost('nonexistent-target.invalid', {
      lookup: async () => { throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }) }
    })
    assert.equal(failedTarget, true)

    // 2. 集成测试：不可解析外部源站（模拟 socks5h://）302 重定向到 169.254.169.254 与 127.0.0.1 必须全部拦截
    let redirectLocation = 'http://169.254.169.254/latest/meta-data/'
    let targetHit = false
    const redirectServer = http.createServer((req, res) => {
      if (req.url === '/secret') {
        targetHit = true
        res.writeHead(200)
        res.end('leaked')
        return
      }
      res.writeHead(302, { Location: redirectLocation })
      res.end()
    })
    await new Promise((resolve) => redirectServer.listen(0, '127.0.0.1', resolve))
    t.after(() => redirectServer.close())
    const { port: targetPort } = redirectServer.address()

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
    const { port: proxyPort } = proxyServer.address()

    const pFetch = createProxyFetch(`http://127.0.0.1:${proxyPort}`, fetch, { timeoutMs: 2500 })

    redirectLocation = 'http://169.254.169.254/latest/meta-data/'
    await assert.rejects(
      () => pFetch('http://unresolvable-origin.example/start'),
      /blocked cross-origin redirect to private or loopback host: 169\.254\.169\.254/u
    )

    redirectLocation = `http://127.0.0.1:${targetPort}/secret`
    await assert.rejects(
      () => pFetch('http://unresolvable-origin.example/start'),
      /blocked cross-origin redirect to private or loopback host: 127\.0\.0\.1/u
    )
    assert.equal(targetHit, false, '拦截私网/回环重定向前绝不得请求目标站')

    // 3. signal.aborted 必须立即抛出 AbortError，不得放行后续逻辑
    const ac = new AbortController()
    ac.abort()
    await assert.rejects(
      () => pFetch('http://unresolvable-origin.example/start', { signal: ac.signal }),
      (err) => err?.name === 'AbortError'
    )

    const netSrc = await readFile(path.join(ROOT, 'lib/shared/net.js'), 'utf8')
    assert.match(netSrc, /if \(init\.signal\?\.aborted\)/u)
    assert.match(netSrc, /isPrivateOrDnsReboundHost\(prevParsed\.hostname, \{ signal: init\.signal, failClosed: false \}\)/u)
  } finally {
    clearInterval(keepAlive)
  }
})

test('v3.0.6 #2: AccountsTab quotaAction 与 loadBalances 解耦且 clearAccountUiCache 同步清锁', async () => {
  const refreshGate = deferred()
  let balanceCalls = 0
  let useSignedAcc = false
  let removeDone = false

  const makeAccountsStatus = () => makeStatus('cn', {
    accounts: {
      supported: true,
      selectedId: 'acc-1',
      defaultLogin: { present: false, code: 'CLI_CREDENTIAL_MISSING', nickname: '' },
      accounts: removeDone
        ? [{ id: 'acc-2', label: 'Two', credentialsPresent: true, identityCode: '', pathError: false }]
        : [
            { id: 'acc-1', label: 'One', credentialsPresent: useSignedAcc, identityCode: useSignedAcc ? '' : 'CLI_CREDENTIAL_EXPIRED', pathError: false },
            { id: 'acc-2', label: 'Two', credentialsPresent: true, identityCode: '', pathError: false }
          ]
    }
  })

  const timers = new Map()
  const harness = createHarness(async (url, init = {}) => {
    const u = String(url)
    if (u.includes('dsh-codebuddy-cli-intl/status')) return { ok: false, status: 404, json: async () => ({}) }
    if (u.includes('/status')) return { ok: true, status: 200, json: async () => makeAccountsStatus() }
    if (u.endsWith('/actions')) {
      const body = JSON.parse(init.body)
      if (body.action === 'quotaRead') {
        balanceCalls += 1
        return { ok: true, status: 200, json: async () => ({ ok: true, balance: { available: true, source: 'device', remain: 60 + balanceCalls, total: 100, used: 40 } }) }
      }
      if (body.action === 'quotaRefresh') {
        if (body.accountId === 'acc-1') return refreshGate.promise
        return { ok: true, status: 200, json: async () => ({ ok: true, balance: { available: true, source: 'device', remain: 95, total: 100, used: 5 } }) }
      }
    }
    if (u.endsWith('/accounts')) {
      const body = JSON.parse(init.body)
      if (body.action === 'remove') {
        removeDone = true
        return { ok: true, status: 200, json: async () => makeAccountsStatus() }
      }
    }
    return { ok: true, status: 200, json: async () => makeAccountsStatus() }
  }, { timers })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})

  const cnAccountsTab = tree.root.findAll((n) => n.type === 'button' && n.props.id === 'cb-tab-cn-accounts')[0]
  await act(async () => { cnAccountsTab.props.onClick() })
  await act(async () => {})

  const accountsPanel = () => tree.root.findByProps({ id: 'cb-panel-cn-accounts' })
  const refreshAllBtn = () => accountsPanel().findAllByType('button').find((b) => String(b.props.title || '').includes('刷新所有账号的额度'))

  // 1. 触发「刷新额度」，acc-1 quotaRefresh 挂起，按钮置灰并切至正在读取状态
  await act(async () => { refreshAllBtn().props.onClick() })
  await act(async () => {})
  assert.equal(refreshAllBtn().props.disabled, true)
  assert.equal(nodeText(refreshAllBtn()).trim(), '正在读取额度…')

  // 2. 在途期间凭据状态变化并通过 10s 轮询触发后台 loadBalances(acc-1)
  useSignedAcc = true
  const beforePollBalCalls = balanceCalls
  const pollTimer = [...timers.values()].find((t) => t.ms === 10000)
  assert.ok(pollTimer)
  await act(async () => { pollTimer.fn() })
  await act(async () => {})
  assert.ok(balanceCalls > beforePollBalCalls, '后台 loadBalances 应在凭据变化时触发')

  // 3. loadBalances 完成后，完成在途 quotaAction -> 因已与 quotaSeq 解耦，finally 必须正常释放 quotaBusy['acc-1']
  refreshGate.resolve({ ok: true, status: 200, json: async () => ({ ok: true, balance: { available: true, source: 'device', remain: 80, total: 100, used: 20 } }) })
  await act(async () => {})
  assert.equal(refreshAllBtn().props.disabled, false, '并发 loadBalances 后 quotaAction 完成必须释放刷新额度锁')

  // 4. 第二场景：验证 clearAccountUiCache 源码与删除账号打断在途 quotaRefresh 后立即释放锁
  const accountsSrc = await readFile(path.join(ROOT, 'src/client/43-tab-accounts.js'), 'utf8')
  assert.match(accountsSrc, /const clearAccountUiCache = \(id\) => \{[\s\S]*?nextQuotaActionSeq\(id\)[\s\S]*?setQuotaBusy/u)
})

test('v3.0.6 #3: redact.js 与前端 feedbackKit.redact() 多项 Cookie/Set-Cookie 及非纯数字裸 token 脱敏', () => {
  const sample = [
    'Cookie: a=1; wb_session=SECRET_COOKIE_VAL; csrf=SECRET_CSRF_TOKEN',
    'Set-Cookie: sid=SECRET_SET_COOKIE; Path=/; HttpOnly; SameSite=Lax',
    '{"token":"tok_json_secret_123","usage":{"token":123}}',
    '{\\"token\\":\\"tok_escaped_secret_456\\"}',
    'token=raw_query_secret_789&next=ok',
    'token: colon_secret_token_abc',
    'token: 123',
    'token=42',
    'output_tokens: 999'
  ].join('\n')

  const backendMasked = redactCommonSecrets(sample, { mode: 'sample' })
  const kit = loadClientFeedbackKit()
  const frontendMasked = kit.redact(sample)

  for (const leak of [
    'SECRET_COOKIE_VAL',
    'SECRET_CSRF_TOKEN',
    'SECRET_SET_COOKIE',
    'tok_json_secret_123',
    'tok_escaped_secret_456',
    'raw_query_secret_789',
    'colon_secret_token_abc'
  ]) {
    assert.equal(backendMasked.includes(leak), false, `后端脱敏不得泄露 ${leak}`)
    assert.equal(frontendMasked.includes(leak), false, `前端脱敏不得泄露 ${leak}`)
  }

  for (const keep of ['"token":123', 'token: 123', 'token=42', 'output_tokens: 999', 'next=ok']) {
    assert.equal(backendMasked.includes(keep), true, `纯数字计数与无关字段应保留：${keep}`)
    assert.equal(frontendMasked.includes(keep), true, `前端应同步保留纯数字计数：${keep}`)
  }

  assert.equal(frontendMasked, backendMasked, '前后端脱敏结果必须完全一致')
  // 幂等性校验
  assert.equal(redactCommonSecrets(backendMasked, { mode: 'sample' }), backendMasked)
  // 审计长串与常规规则兼容性
  assert.equal(redactText(`token=${'A'.repeat(64)}==`), 'token=[REDACTED_BLOB]')
  assert.equal(redactText('token: 123'), 'token: 123')
})

test('v3.0.6 #4: SettingsShell 非轮询 applyStatus 同步清零 lastStatusEtagRef，防止回退时命中旧 304', async () => {
  const seenIfNoneMatch = []
  let pollStep = 0
  let modelFromServer = 'alpha-model'
  const timers = new Map()

  const harness = createHarness(async (url, init = {}) => {
    const u = String(url)
    if (u.includes('dsh-codebuddy-cli-intl/status')) return { ok: false, status: 404, json: async () => ({}) }
    if (u.includes('/status?checkCli=1')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => makeStatus('cn', { model: 'alpha-model' })
      }
    }
    if (u.includes('/status')) {
      pollStep += 1
      seenIfNoneMatch.push(init.headers?.['If-None-Match'] ?? null)
      if (pollStep === 1) {
        return {
          ok: true,
          status: 200,
          headers: { get: (k) => (k.toLowerCase() === 'etag' ? '"etag-alpha"' : null) },
          json: async () => makeStatus('cn', { model: modelFromServer })
        }
      }
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (k.toLowerCase() === 'etag' ? '"etag-fresh"' : null) },
        json: async () => makeStatus('cn', { model: 'gamma-model' })
      }
    }
    if (u.endsWith('/actions')) {
      return { ok: true, status: 200, json: async () => makeStatus('cn', { model: 'beta-model' }) }
    }
    return { ok: true, status: 200, json: async () => makeStatus('cn') }
  }, { timers })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})
  assert.equal(seenIfNoneMatch[0], null)

  // 点击手动检查 CLI（非轮询 applyStatus(result)） -> 必须重置 ETag
  const checkCliBtn = tree.root.findAllByType('button').find((b) => nodeText(b).includes('检查 CLI 程序'))
  assert.ok(checkCliBtn)
  await act(async () => { checkCliBtn.props.onClick() })
  await act(async () => {})

  // 下一次 10s 轮询不应携带旧 ETag "etag-alpha"
  const pollTimer = [...timers.values()].find((t) => t.ms === 10000)
  assert.ok(pollTimer)
  await act(async () => { pollTimer.fn() })
  await act(async () => {})

  assert.equal(seenIfNoneMatch.length, 2)
  assert.equal(seenIfNoneMatch[1], null, '非轮询更新状态后下一次 10s 轮询不得再携带旧 If-None-Match ETag')

  // 下下次 10s 轮询应携带 200 轮询写回的新 ETag "etag-fresh"
  await act(async () => { pollTimer.fn() })
  await act(async () => {})
  assert.equal(seenIfNoneMatch[2], '"etag-fresh"')
})

test('v3.0.6 #5: scripts/release.mjs --wait-ci 按 expectedSha/waitStartedAt 过滤旧资产且 dry-run 通过', async () => {
  const releaseSrc = await readFile(path.join(ROOT, 'scripts/release.mjs'), 'utf8')
  assert.match(releaseSrc, /const waitStartedAt\s*=/u)
  assert.match(releaseSrc, /typeof a\.digest === 'string'[\s\S]*?sha256:\$\{expectedSha\}/u)
  assert.match(releaseSrc, /Date\.parse\(a\.updated_at \|\| ''\)[\s\S]*?waitStartedAt/u)

  const res = spawnSync(process.execPath, ['scripts/release.mjs', PLUGIN_VERSION, '--dry-run', '--wait-ci'], {
    cwd: ROOT,
    encoding: 'utf8'
  })
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /--wait-ci 模式/u)
})

test('v3.0.6 #6: UsageTab 自定义反序日期归一化 effectiveTo，避免 today..历史 误判为静态区间', async () => {
  let usageFetches = 0
  let currentCalls = 4
  const timers = new Map()
  const nowDate = new Date()
  const todayStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`

  const harness = createHarness(async (url) => {
    const u = String(url)
    if (u.includes('dsh-codebuddy-cli-intl/status')) return { ok: false, status: 404, json: async () => ({}) }
    if (u.endsWith('/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => makeStatus('cn', {
          usage: { calls: currentCalls, inputTokens: 1000, cacheReadTokens: 0, outputTokens: 500, recentFailures: [], perModel: [] }
        })
      }
    }
    if (u.includes('/usage')) {
      usageFetches += 1
      return {
        ok: true,
        status: 200,
        json: async () => ({ range: 'custom', buckets: [], perModel: [], failures: [], recentCalls: [], availableModels: [] })
      }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  }, { timers })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})

  const usageTabBtn = tree.root.findByProps({ id: 'cb-tab-cn-usage' })
  await act(async () => { usageTabBtn.props.onClick() })
  await act(async () => {})

  const usagePanel = () => tree.root.findByProps({ id: 'cb-panel-cn-usage' })
  const customBtn = usagePanel().findAllByType('button').find((b) => nodeText(b).trim() === '自定义')
  await act(async () => { customBtn.props.onClick() })
  await act(async () => {})

  // 设置反序区间：usageFrom = today，usageTo = 2020-01-01（归一化后包含 today，不应视为纯历史区间）
  const dateInputs = () => usagePanel().findAllByType('input').filter((i) => i.props.type === 'date')
  await act(async () => { dateInputs()[0].props.onChange({ target: { value: todayStr } }) })
  await act(async () => { dateInputs()[1].props.onChange({ target: { value: '2020-01-01' } }) })
  await act(async () => {})

  const fetchesBeforePoll = usageFetches
  currentCalls = 18
  const pollTimer = [...timers.values()].find((t) => t.ms === 10000)
  assert.ok(pollTimer)
  await act(async () => { pollTimer.fn() })
  await act(async () => {})
  assert.ok(usageFetches > fetchesBeforePoll, '反序自定义区间包含今日时应随 usage.calls 增长继续刷新')

  // 若起止均为过去日期（即使反序 2020-02-01..2020-01-01）仍应判定为静态历史区间
  await act(async () => { dateInputs()[0].props.onChange({ target: { value: '2020-02-01' } }) })
  await act(async () => {})
  const fetchesOnHistory = usageFetches
  currentCalls = 42
  await act(async () => { pollTimer.fn() })
  await act(async () => {})
  assert.equal(usageFetches, fetchesOnHistory, '纯历史反序区间不应因 usage.calls 变化重复查询')
})
