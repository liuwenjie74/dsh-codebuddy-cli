import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'

import { hasInheritedCliAuthEnv } from '../lib/shared/account-helpers.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { CodeBuddyCliError } from '../lib/shared/cli-response.js'
import { createUiHarness, makeStatus, nodeText } from './helpers/ui-harness.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')

function makeFakeRoutes(getCfg) {
  const handlers = {}
  const routeApi = createRegionRoutes({
    region: 'cn',
    provider: 'codebuddy-cli-cn',
    officialHome: 'https://www.codebuddy.cn',
    installationGuide: '',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    getConfig: getCfg,
    configOf: (c) => c,
    accounts: { snapshot: async () => ({ supported: true, accounts: [] }), selected: async (c) => c, assertReady: async () => {} },
    prefs: { snapshot: async () => ({ hidden: [] }) },
    logs: { ready: Promise.resolve(), status: () => ({ entries: 0, failures: 0 }), export: async () => ({}) },
    quota: {},
    quotaState: { byKey: new Map() },
    handleQuotaAction: async () => ({}),
    emptyBalance: () => ({ available: false }),
    quotaKey: () => 'legacy',
    metrics: {
      runtimeStatus: { activeCalls: 0, accountError: '', cliCheck: { state: 'available', path: '/cli', version: '2.191.3' }, setup: { state: 'idle' } },
      accountUsageFor: () => ({}),
      accountLastUsed: new Map(),
      deleteAccountMetrics: () => {},
      usageSnapshot: () => ({ calls: 0 })
    },
    lastCliCheckedAt: new Map(),
    checkCli: async () => ({ state: 'available' }),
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

  const callJson = async (handler, { method = 'GET', url = '/', body = null } = {}) => {
    const raw = body ? JSON.stringify(body) : ''
    const req = Readable.from(raw ? [raw] : [])
    req.method = method
    req.url = url
    req.headers = {
      host: '127.0.0.1',
      ...(method === 'POST' ? { 'content-type': 'application/json', 'x-dsh-codebuddy-action': '1' } : {})
    }
    let status = 0
    let text = ''
    await handler(req, { writeHead(code) { status = code }, end(chunk) { text += chunk || '' } })
    return { status, body: text ? JSON.parse(text) : null }
  }

  return { handlers, callJson }
}

async function flushUi(times = 6) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => { await Promise.resolve() })
  }
}

test('v3.1.7 CB-08: docs/RELEASE.md、README 与 probeNetwork socks5h:// 提示保持一致', async () => {
  const releaseDoc = await readFile(path.join(REPO_ROOT, 'docs/RELEASE.md'), 'utf8')
  const readmeZh = await readFile(path.join(REPO_ROOT, 'README.md'), 'utf8')
  const readmeEn = await readFile(path.join(REPO_ROOT, 'README.en.md'), 'utf8')

  assert.match(releaseDoc, /--wait-ci/u)
  assert.match(releaseDoc, /npm run lint/u)
  assert.match(releaseDoc, /lib\/shared\/version\.js.*lib\/client\.js/u)

  for (const readme of [readmeZh, readmeEn]) {
    assert.match(readme, /historyTrimEnabled/u)
    assert.match(readme, /maxContextWindow/u)
    assert.match(readme, /keepRecentTrim/u)
    assert.match(readme, /maxToolResultChars/u)
  }
  const zhSwitchLine = readmeZh.split(/\r?\n/u).find((l) => l.includes('连接配置')) || ''
  assert.ok(zhSwitchLine.indexOf('textStreamMode') < zhSwitchLine.indexOf('可折叠的高级连接参数'), 'README.md 应将 textStreamMode 归类为即时功能开关')
  const enSwitchLine = readmeEn.split(/\r?\n/u).find((l) => l.includes('Connection & Switches')) || ''
  assert.ok(enSwitchLine.indexOf('textStreamMode') < enSwitchLine.indexOf('collapsible advanced defaults'), 'README.en.md 应将 textStreamMode 归类为即时功能开关')

  const { handlers, callJson } = makeFakeRoutes(() => ({ timeoutMs: 180000, proxyUrl: '' }))
  const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'probeNetwork', proxyUrl: 'ftp://127.0.0.1:7890' } })
  assert.equal(res.body.ok, false)
  assert.match(res.body.message, /socks5h:\/\//u)
})

test('v3.1.7 CB-10: /status 仅在默认单账号模式透出布尔 inheritedCliAuthEnv 且不泄露值，ConnectionTab 渲染提示', async (t) => {
  assert.equal(hasInheritedCliAuthEnv({}), false)
  assert.equal(hasInheritedCliAuthEnv({ CODEBUDDY_API_KEY: '   ' }), false)
  assert.equal(hasInheritedCliAuthEnv({ CODEBUDDY_API_KEY: 'secret-val' }), true)
  assert.equal(hasInheritedCliAuthEnv({ CODEBUDDY_BASE_URL: 'https://example.invalid' }), true)
  assert.equal(hasInheritedCliAuthEnv({ ANTHROPIC_BASE_URL: 'https://example.invalid' }), true)
  assert.equal(hasInheritedCliAuthEnv({ PATH: '/usr/bin' }), false)

  const oldKey = process.env.CODEBUDDY_API_KEY
  t.after(() => {
    if (oldKey === undefined) delete process.env.CODEBUDDY_API_KEY
    else process.env.CODEBUDDY_API_KEY = oldKey
  })
  const cfg = { timeoutMs: 180000, proxyUrl: '', accountId: '' }
  const { handlers, callJson } = makeFakeRoutes(() => cfg)

  delete process.env.CODEBUDDY_API_KEY
  const cleanStatus = await callJson(handlers['/s'])
  assert.equal(cleanStatus.body.inheritedCliAuthEnv, false)

  process.env.CODEBUDDY_API_KEY = 'DO_NOT_LEAK_TOKEN_XYZ'
  const inheritedStatus = await callJson(handlers['/s'])
  assert.equal(inheritedStatus.body.inheritedCliAuthEnv, true)
  assert.equal(JSON.stringify(inheritedStatus.body).includes('DO_NOT_LEAK_TOKEN_XYZ'), false, '绝不得在 /status 泄露环境变量值')

  cfg.accountId = 'isolated-1'
  const isolatedStatus = await callJson(handlers['/s'])
  assert.equal(isolatedStatus.body.inheritedCliAuthEnv, false, '独立账号模式会剥离继承变量，不应误报')

  // 验证 ConnectionTab 仅在 inheritedCliAuthEnv === true 时展示提示
  let showWarning = false
  const harness = createUiHarness(async (url) => {
    const u = String(url)
    if (u.endsWith('/status')) return { ok: true, status: 200, json: async () => makeStatus('cn', { inheritedCliAuthEnv: showWarning }) }
    if (u.endsWith('/usage')) return { ok: true, status: 200, json: async () => ({ totals: { calls: 0 }, perModel: [], buckets: [], failures: [], recentCalls: [], availableModels: [] }) }
    return { ok: true, status: 200, json: async () => ({}) }
  })
  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await flushUi()
  assert.doesNotMatch(nodeText(tree.root), /CODEBUDDY\/ANTHROPIC/u)
  await act(async () => { tree.unmount() })

  showWarning = true
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await flushUi()
  assert.match(nodeText(tree.root), /CODEBUDDY\/ANTHROPIC/u)
  await act(async () => { tree.unmount() })
})

test('v3.1.7 CB-13: region-index.js finally 仅通过 releaseActive() 统一释放', async () => {
  const src = await readFile(path.join(REPO_ROOT, 'lib/shared/region-index.js'), 'utf8')
  const match = /finally\s*\{\s*cleanupSignal\(\)\s*([^}]*)\}/u.exec(src)
  assert.ok(match, '应定位到 streamWith 的 finally 清理块')
  assert.match(match[1], /releaseActive\(\)/u)
  assert.equal(match[1].includes('releaseAccount()'), false, 'finally 不得重复调用已被 releaseActive() 涵盖的 releaseAccount()')
})
