import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import path from 'node:path'
import zlib from 'node:zlib'
import { readFile } from 'node:fs/promises'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'
import { createUiHarness, loadClientFeedbackKit, makeStatus, nodeText } from './helpers/ui-harness.js'
import { createProxyFetch, isPrivateOrDnsReboundHost, isPrivateOrLoopbackHost, probeRegionConnectivity } from '../lib/shared/net.js'
import { createCliProcessModule } from '../lib/shared/cli-process.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { CodeBuddyCliError, extractFrameErrorNotice, stripAnsi } from '../lib/shared/cli-response.js'
import { collectResult as collectCnResult } from '../lib/cn/cli-response.js'
import { collectResult as collectIntlResult } from '../lib/intl/cli-response.js'
import { runImageProcess as runCnImageProcess } from '../lib/cn/cli-image-process.js'
import { runImageProcess as runIntlImageProcess } from '../lib/intl/cli-image-process.js'

const ROOT = path.resolve(import.meta.dirname, '..')

test('v3.2.2 F-30: 非 Windows 平台保留默认账号维护与 INTL 登录命令折叠块，仅隐藏多账号隔离区块', async () => {
  const harness = createUiHarness(async (url) => {
    const u = String(url)
    if (u.endsWith('/status')) {
      const region = u.includes('-intl') ? 'intl' : 'cn'
      return {
        ok: true,
        status: 200,
        json: async () => makeStatus(region, {
          loginCommand: 'codebuddy /login',
          accounts: {
            supported: false,
            selectedId: null,
            accounts: [],
            defaultLogin: { present: true, code: '', nickname: `${region}-mac-user`, uid: 'uid123456', expiresAt: Date.now() + 86400_000 }
          }
        })
      }
    }
    if (u.endsWith('/actions')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, balance: { available: true, remain: 42, total: 100, used: 58, packages: [], source: 'cli' } }) }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})
  await act(async () => {})

  // 切换到国际版：ConnectionTab 在非 Windows 下应展示登录命令折叠块
  const intlRegionBtn = tree.root.findAllByType('button').find((b) => nodeText(b).includes('国际版'))
  assert.ok(intlRegionBtn)
  await act(async () => { intlRegionBtn.props.onClick() })
  await act(async () => {})

  const intlConn = tree.root.findByProps({ id: 'cb-panel-intl-connection' })
  assert.ok(nodeText(intlConn).includes('codebuddy /login'), '非 Windows 国际版连接页必须展示登录命令')

  // 切到账号页：顶部显示平台提示，同时保留当前默认账号卡片与签到/保活按钮，但隐藏新增独立账号卡
  const intlAcctTab = tree.root.findByProps({ id: 'cb-tab-intl-accounts' })
  await act(async () => { intlAcctTab.props.onClick() })
  await act(async () => {})
  await act(async () => {})

  const intlAccounts = tree.root.findByProps({ id: 'cb-panel-intl-accounts' })
  const txt = nodeText(intlAccounts)
  assert.ok(txt.includes('未验证多账号隔离'), '非 Windows 仍需展示多账号不支持提示')
  assert.ok(txt.includes('intl-mac-user'), '非 Windows 国际版应渲染默认账号信息与维护卡')
  assert.ok(intlAccounts.findAllByProps({ id: 'cb-account-current-intl' }).length === 1)
  assert.equal(intlAccounts.findAllByProps({ id: 'cb-account-add-intl' }).length, 0, '非 Windows 应隐藏新增隔离账号卡')
  assert.equal(intlAccounts.findAllByProps({ id: 'cb-account-list-intl' }).length, 0, '非 Windows 应隐藏独立账号列表卡')
  await act(async () => { tree.unmount() })
})

test('v3.2.2 F-31 & F-35: 清空首包超时/并发数不静默保存为 0；陈旧 hiddenModels 不计入隐藏数；AccountsTab 无渲染期 Date.now()', async () => {
  const preflightCalls = []
  const harness = createUiHarness(async (url, init) => {
    const u = String(url)
    if (u.endsWith('/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => makeStatus('cn', {
          catalog: {
            state: 'ready',
            fetchedAt: Date.now(),
            models: [
              { id: 'm1', name: 'Model 1', supportsImages: true, contextWindow: 128000, efforts: [] },
              { id: 'm2', name: 'Model 2', supportsImages: false, contextWindow: 64000, efforts: [] }
            ]
          },
          modelPreferences: {
            // 包含 2 个已下线的陈旧模型 ID，实际当前目录中仅隐藏了 m2（1 个）
            hidden: ['m2', 'deprecated-old-1', 'deprecated-old-2']
          }
        })
      }
    }
    if (u.endsWith('/actions')) {
      const body = JSON.parse(init?.body || '{}')
      if (body.action === 'preflight') preflightCalls.push(body)
      return { ok: true, status: 200, json: async () => ({ ok: true, checks: [] }) }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  }, { formValue: { firstByteTimeoutMs: 30000, maxConcurrency: 4 } })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})

  const conn = () => tree.root.findByProps({ id: 'cb-panel-cn-connection' })
  const saveBtn = () => tree.root.findAllByType('button').find((b) => nodeText(b).trim() === '保存设置')

  // 清空 firstByteTimeoutMs -> 报错而非静默写入 0
  const fbInput = conn().findAllByType('input').find((i) => String(i.props.value) === '30000')
  assert.ok(fbInput)
  await act(async () => { fbInput.props.onChange({ target: { value: '' } }) })
  await act(async () => { saveBtn().props.onClick() })
  await act(async () => {})
  const toast1 = tree.root.findAll((n) => n.props?.className?.includes('cb-toast'))[0]
  assert.ok(nodeText(toast1).includes('PREFLIGHT_FIRST_BYTE_TIMEOUT'))
  assert.equal(harness.forms.cn.mutateCalls.length, 0)

  // 恢复 firstByteTimeoutMs 并清空 maxConcurrency -> 报错而非静默写入 0
  await act(async () => { fbInput.props.onChange({ target: { value: '30000' } }) })
  const mcInput = conn().findAllByType('input').find((i) => i.props.type === 'number' && i.props.max === 32)
  assert.ok(mcInput)
  await act(async () => { mcInput.props.onChange({ target: { value: '' } }) })
  await act(async () => { saveBtn().props.onClick() })
  await act(async () => {})
  const toast2 = tree.root.findAll((n) => n.props?.className?.includes('cb-toast'))[0]
  assert.ok(nodeText(toast2).includes('PREFLIGHT_MAX_CONCURRENCY'))
  assert.equal(harness.forms.cn.mutateCalls.length, 0)

  // 改为合法 maxConcurrency=6 -> 触发服务端 preflight
  await act(async () => { mcInput.props.onChange({ target: { value: '6' } }) })
  await act(async () => { saveBtn().props.onClick() })
  await act(async () => {})
  assert.equal(preflightCalls.length, 1)
  assert.equal(preflightCalls[0].maxConcurrency, 6)

  // F-35: ModelsTab 隐藏计数过滤陈旧模型 ID（应显示 1 而非 3）
  const modelsTab = tree.root.findByProps({ id: 'cb-tab-cn-models' })
  await act(async () => { modelsTab.props.onClick() })
  await act(async () => {})
  const modelsPanel = tree.root.findByProps({ id: 'cb-panel-cn-models' })
  assert.ok(nodeText(modelsPanel).includes('停用 1'), '陈旧 hiddenModels 不得计入当前目录隐藏数')
  assert.equal(nodeText(modelsPanel).includes('停用 3'), false)

  // F-35: AccountsTab 套餐剩余天数计算改用状态时间快照，不直接在渲染体调用 Date.now()
  const accountsSrc = await readFile(path.join(ROOT, 'src/client/43-tab-accounts.js'), 'utf8')
  assert.equal(accountsSrc.includes('expMs - Date.now()'), false)
  assert.ok(accountsSrc.includes('expMs - nowMs'))
  await act(async () => { tree.unmount() })
})

test('v3.2.2 F-32 & F-33 & F-36: CN 用量页展示 outcomeTotals 与流式诊断原因，补齐 fix_LOG_INVALID_SHAPE，查表 CRC32 与 zlib 一致', async () => {
  // F-33: 中英文 fix_LOG_INVALID_SHAPE 齐全
  const guidanceZh = JSON.parse(await readFile(path.join(ROOT, 'locales/guidance.zh.json'), 'utf8'))
  const guidanceEn = JSON.parse(await readFile(path.join(ROOT, 'locales/guidance.en.json'), 'utf8'))
  assert.ok(typeof guidanceZh.fix_LOG_INVALID_SHAPE === 'string' && guidanceZh.fix_LOG_INVALID_SHAPE.length > 5)
  assert.ok(typeof guidanceEn.fix_LOG_INVALID_SHAPE === 'string' && guidanceEn.fix_LOG_INVALID_SHAPE.length > 5)

  // F-36: 反馈包 ZIP 查表 CRC32 与标准 zlib.crc32 完全一致
  const kit = loadClientFeedbackKit()
  const payload = Buffer.from('dsh-codebuddy-cli v3.2.2 crc32 verification payload 中文内容 1234567890', 'utf8')
  const blob = await kit.archive([{ name: 'check.txt', data: payload }])
  const zipBuf = Buffer.from(await blob.arrayBuffer())
  const localCrc = zipBuf.readUInt32LE(14)
  assert.equal(localCrc, zlib.crc32(payload) >>> 0)

  // F-32: CN 端用量页渲染 outcomeTotals 与 textStreamMode streamReason 中文解释
  const harness = createUiHarness(async (url) => {
    const u = String(url)
    if (u.endsWith('/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => makeStatus('cn', {
          usage: {
            calls: 2,
            inputTokens: 100,
            outputTokens: 50,
            cacheReadTokens: 20,
            cancelledRequests: 1,
            imageOffloadRequests: 0,
            offloadImagesRequested: 0,
            historyOffloadedImages: 0,
            perModel: [],
            recentFailures: [{
              id: '11111111-1111-4111-8111-111111111111',
              at: Date.now(),
              model: 'm1',
              errorCode: 'CLI_TIMEOUT',
              errorMessage: 'first byte timeout',
              processDiagnostics: {
                channel: 'text-json',
                streamReason: 'first-byte-timeout',
                streamPhase: 'awaiting-frame',
                frameIndex: 0,
                totalFrames: 0,
                frameBytes: 0,
                initCount: 0,
                finalResultCount: 0,
                lastFrameClass: 'none',
                terminationInitiator: 'deadline',
                closeObserved: false,
                deadlineReached: true
              }
            }]
          }
        })
      }
    }
    if (u.includes('/usage')) {
      return { ok: true, status: 200, json: async () => ({ totals: { calls: 2, okCalls: 1, errorCalls: 1, inputTokens: 100, outputTokens: 50, cacheReadTokens: 20 }, buckets: [], perModel: [], recent: [] }) }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})
  const usageTab = tree.root.findByProps({ id: 'cb-tab-cn-usage' })
  await act(async () => { usageTab.props.onClick() })
  await act(async () => {})
  const usagePanel = tree.root.findByProps({ id: 'cb-panel-cn-usage' })
  const txt = nodeText(usagePanel)
  assert.ok(txt.includes('本地事件统计'), 'CN 用量页必须展示 outcomeTotals')
  assert.ok(txt.includes('首帧超时（无上游响应）'), 'CN 文本流式失败必须翻译并展示 streamReasonFirstByte')
  await act(async () => { tree.unmount() })
})

test('v3.2.2 F-13 & F-01 & F-02: firstByteMs 计时与双端 cli-response / cli-image-process 对齐', async () => {
  // F-13: 非文件模式 runProcess 记录 firstByteMs
  const { runProcess } = createCliProcessModule({
    CodeBuddyCliError,
    cliOutputError: (_o, _e, d, c, m) => Object.assign(new CodeBuddyCliError(c, m), { processDiagnostics: d })
  })
  const procRes = await runProcess(process.execPath, ['-e', 'setTimeout(() => process.stdout.write("hello"), 25)'], {
    timeoutMs: 5000,
    firstByteTimeoutMs: 2000
  })
  assert.equal(procRes.stdout, 'hello')
  assert.ok(Number.isSafeInteger(procRes.processDiagnostics.firstByteMs) && procRes.processDiagnostics.firstByteMs >= 0)

  // F-02: CN 与 INTL runImageProcess 均透出 firstByteMs 并共享错误帧提取
  const fakeScript = [
    'console.log(JSON.stringify({ type: "system", subtype: "init" }))',
    'setTimeout(() => console.log(JSON.stringify({ type: "result", subtype: "success", result: "ok" })), 15)'
  ].join(';')
  const cnImg = await runCnImageProcess(process.execPath, ['-e', fakeScript], { input: '', timeoutMs: 5000, firstByteTimeoutMs: 2000 })
  const intlImg = await runIntlImageProcess(process.execPath, ['-e', fakeScript], { input: '', timeoutMs: 5000, firstByteTimeoutMs: 2000 })
  assert.ok(Number.isSafeInteger(cnImg.processDiagnostics.firstByteMs))
  assert.ok(Number.isSafeInteger(intlImg.processDiagnostics.firstByteMs))

  // F-01: 共享 stripAnsi / extractFrameErrorNotice 与双端错误帧分类一致
  assert.equal(stripAnsi('\u001b[31mHTTP 429\u001b[0m'), 'HTTP 429')
  assert.equal(extractFrameErrorNotice({ status: 403, error: { message: 'denied' } }), 'HTTP 403 denied')
  const errDoc = JSON.stringify({ type: 'result', is_error: true, result: 'HTTP 429 rate limit exceeded' })
  assert.throws(() => collectCnResult(errDoc, { native: true }), (err) => err.code === 'CLI_RATE_LIMITED')
  assert.throws(() => collectIntlResult(errDoc, { native: true }), (err) => err.code === 'CLI_RATE_LIMITED')
})

test('v3.2.2 F-15 & F-16: 非法 proxyUrl 统一拒绝（含自定义 fallbackFetch 与 probeRegionConnectivity），强化远程代理 SSRF 边界', async () => {
  // F-15: 即使传入自定义 fallbackFetch，显式非法 proxyUrl 也必须拒绝为 PROXY_URL_INVALID
  let called = false
  const badFetch = createProxyFetch('ftp://bad-proxy:8080', async () => { called = true; return new Response('ok') })
  await assert.rejects(() => badFetch('https://www.codebuddy.cn'), (err) => err?.code === 'PROXY_URL_INVALID')
  assert.equal(called, false)

  const badProbe = await probeRegionConnectivity({
    region: 'cn',
    proxyUrl: 'ftp://bad-proxy:8080',
    fetchImpl: async () => { called = true; return new Response('', { status: 200 }) }
  })
  assert.equal(badProbe.ok, false)
  assert.equal(badProbe.code, 'PROXY_URL_INVALID')
  assert.equal(called, false)

  // F-16: 同步字面量校验与远程代理边界
  assert.equal(isPrivateOrLoopbackHost('169.254.169.254'), true)
  assert.equal(isPrivateOrLoopbackHost('metadata'), true)
  assert.equal(isPrivateOrLoopbackHost('[::ffff:127.0.0.1]'), true)
  assert.equal(isPrivateOrLoopbackHost('www.codebuddy.cn'), false)
  const blockedUnknown = await isPrivateOrDnsReboundHost('nonexistent.evil.invalid', {
    remoteProxy: true,
    failClosed: true,
    lookup: async () => { throw new Error('ENOTFOUND') }
  })
  assert.equal(blockedUnknown, true)
  const allowedOfficial = await isPrivateOrDnsReboundHost('www.codebuddy.ai', {
    remoteProxy: true,
    failClosed: true,
    lookup: async () => { throw new Error('ENOTFOUND') }
  })
  assert.equal(allowedOfficial, false)
})

test('v3.2.2 F-23 & F-24: /status?checkCli=1 隔离账号单次探测不重复执行；preflight 与 configOf 严格安全整数校验统一', async () => {
  let inspectCalls = 0
  let checkCliPrefetched = null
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
      snapshot: async () => ({ accounts: [{ id: 'acc-1', label: 'A1' }], supported: true, selectedId: 'acc-1' }),
      selected: async (c) => ({ ...c, accountId: 'acc-1' }),
      configForId: async (c) => c,
      assertReady: async (cfg, inspect) => inspect(cfg)
    },
    prefs: { hidden: () => new Set(), snapshot: async () => ({ hidden: [] }) },
    logs: { ready: Promise.resolve(), export: async () => ({}), status: () => ({}) },
    quota: {},
    quotaState: { byKey: new Map(), pending: new Map() },
    emptyBalance: () => ({ available: false }),
    quotaKey: () => 'acc-1',
    handleQuotaAction: async () => ({ ok: true }),
    getConfig: () => ({ timeoutMs: 300000, firstByteTimeoutMs: 0, maxConcurrency: 0, maxContextWindow: 200000, keepRecentTrim: 12, maxToolResultChars: 2000 }),
    configOf: (c) => c,
    inspectCli: async () => {
      inspectCalls += 1
      return { path: '/usr/bin/codebuddy', version: '2.191.3', checkedAt: Date.now() }
    },
    checkCli: async (_cfg, _sig, opts) => {
      checkCliPrefetched = opts?.prefetched || null
      if (!checkCliPrefetched) inspectCalls += 1
      return { state: 'available', ...(checkCliPrefetched || {}) }
    },
    ensureCli: async () => ({}),
    resolveCli: async () => '',
    loginCommand: () => '',
    storeForUsage: { ready: Promise.resolve(), query: () => ({}) },
    isUsageStoreActive: () => true,
    getMaintenance: () => null,
    metrics: {
      runtimeStatus: { activeCalls: 0, setup: { state: 'idle' }, cliCheck: { state: 'idle' } },
      accountUsageFor: () => ({}),
      accountLastUsed: new Map(),
      deleteAccountMetrics: () => {},
      usageSnapshot: () => ({})
    },
    lastCliCheckedAt: new Map(),
    cliCheckKeyOf: () => 'k',
    recordCliCheckTime: () => {},
    isDisposed: () => false,
    controller: new AbortController()
  })

  const handlers = {}
  routes.registerStatusRoute({
    webServer: {
      register({ path: p, handler }) { handlers[p] = handler; return () => {} }
    },
    emit() {},
    effect() {}
  }, { snapshot: () => ({ models: [] }), get: async () => ({}) })

  const srv = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const fn = handlers[pathname]
    if (fn) void fn(req, res)
    else { res.writeHead(404); res.end() }
  })
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
  const srvPort = srv.address().port
  try {
    // F-23: /status?checkCli=1 在选中隔离账号时仅执行 1 次 inspectCli
    const stRes = await fetch(`http://127.0.0.1:${srvPort}/s?checkCli=1`, {
      headers: { origin: `http://127.0.0.1:${srvPort}`, 'sec-fetch-site': 'same-origin' }
    })
    assert.equal(stRes.status, 200)
    assert.equal(inspectCalls, 1, '单次 /status?checkCli=1 绝不能重复拉起两次 CLI --version')
    assert.equal(checkCliPrefetched?.version, '2.191.3')

    // F-24: preflight 对 timeoutMs / firstByteTimeoutMs 严格拒绝空串、布尔与数组
    const preRes = await fetch(`http://127.0.0.1:${srvPort}/a`, {
      method: 'POST',
      headers: {
        origin: `http://127.0.0.1:${srvPort}`,
        'sec-fetch-site': 'same-origin',
        'x-dsh-codebuddy-action': '1',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ action: 'preflight', timeoutMs: '', firstByteTimeoutMs: false, maxConcurrency: [] })
    })
    assert.equal(preRes.status, 200)
    const report = await preRes.json()
    assert.equal(report.ok, false)
    assert.equal(report.checks.find((c) => c.key === 'timeoutMs')?.code, 'PREFLIGHT_TIMEOUT_RANGE')
    assert.equal(report.checks.find((c) => c.key === 'firstByteTimeoutMs')?.code, 'PREFLIGHT_FIRST_BYTE_TIMEOUT')
    assert.equal(report.checks.find((c) => c.key === 'maxConcurrency')?.code, 'PREFLIGHT_MAX_CONCURRENCY')
  } finally {
    await new Promise((resolve) => srv.close(resolve))
  }
})
