import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { webcrypto } from 'node:crypto'
import React from 'react'
import renderer, { act } from 'react-test-renderer'

import { PLUGIN_VERSION } from '../lib/shared/version.js'
import { redactCommonSecrets, redactPemPrivateKeys } from '../lib/shared/redact.js'
import { createAccountsModule } from '../lib/shared/accounts.js'
import { createQuotaController } from '../lib/shared/region-controllers.js'
import { CodeBuddyCliError, finalResult } from '../lib/shared/cli-response.js'
import { collectResult as collectCnResult } from '../lib/cn/cli-response.js'
import { collectResult as collectIntlResult } from '../lib/intl/cli-response.js'
import { createCliRuntimeModule } from '../lib/shared/cli-runtime.js'
import { createDiagnosticsModule } from '../lib/shared/diagnostics.js'
import { createUsageStore } from '../lib/shared/usage-store.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const clientSource = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v303-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

function nodeText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join(' ')
  if (Array.isArray(node.children)) return node.children.map(nodeText).join(' ')
  return ''
}

function createUiHarness(fetchHandler) {
  let api = null
  const dictionaries = {}
  const forms = Object.fromEntries(['cn', 'intl'].map((region) => {
    const snapshot = {
      status: 'ready',
      writable: true,
      revision: 1,
      value: {
        cliPath: '',
        configDir: `${region}-profile`,
        model: 'alpha-model',
        effort: 'high',
        timeoutMs: 180000,
        rewriteClientNames: true,
        autoAccountRotation: true
      }
    }
    return [region, { getSnapshot: () => snapshot, subscribe: () => () => {}, async mutate() {} }]
  }))

  let page = null
  let props = null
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
    setTimeout: () => 1,
    clearTimeout() {},
    navigator: { clipboard: { writeText: async () => {} } },
    URL: { createObjectURL: () => 'blob:v303', revokeObjectURL() {} },
    document: {
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById: () => null,
      createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, focus() {}, select() {}, click() {}, remove() {} }),
      execCommand: () => true,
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
    layout: { selectPanel() {}, panelInfo: { getSnapshot: () => ({ activePanelId: null }) } },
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
  return { page, props }
}

function makeBaseStatus(region, overrides = {}) {
  const now = Date.now()
  return {
    status: 'ready',
    provider: `codebuddy-cli-${region}`,
    pluginVersion: PLUGIN_VERSION,
    timeoutMs: 180000,
    activeCalls: 0,
    cliCheck: { state: 'available', version: '2.190.0', path: 'C:\\Users\\AliceSecret\\bin\\cb.exe', checkedAt: now },
    setup: { state: 'idle' },
    network: { caFile: 'C:\\Users\\AliceSecret\\certs\\corp-ca.pem', nodeMajor: 24 },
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
      models: [{ id: 'alpha-model', name: 'Alpha', multiplier: 1, efforts: [], supportsImages: true, supportsReasoning: false, contextWindow: 128000 }]
    },
    modelPreferences: { hidden: [] },
    accounts: { supported: true, selectedId: null, accounts: [] },
    logs: { entries: 1, failures: 0, samples: 0, requestSamples: 0, captureArmed: false },
    ...overrides
  }
}

test('v3.0.3 P1-1 & P2-7: 文本以孤立 PEM 尾块结束必脱敏，KV 截断引号边界覆盖换行', () => {
  // P1-1: 无任何尾随字符时，孤立 -----END ... PRIVATE KEY----- 仍必须脱敏
  const exactEnd = 'MIIEvgIBADANBgkqhkiG9w0SecretBody\n-----END RSA PRIVATE KEY-----'
  assert.equal(redactPemPrivateKeys(exactEnd, { allowUnclosed: true }), '[REDACTED_PRIVATE_KEY]')
  assert.equal(redactCommonSecrets('tok\n-----END EC PRIVATE KEY-----'), '[REDACTED_PRIVATE_KEY]')

  // P2-7: 多行文本中未闭合或折行引号值不得泄露密钥正文
  const multiline = [
    '{"access_token":"secret_line_one',
    'public_field=still_visible',
    "api_key='single_line_secret",
    'next_key=ok_value',
    '{\\"private_key\\":\\"escaped_trunc_secret'
  ].join('\n')
  const masked = redactCommonSecrets(multiline)
  assert.equal(masked.includes('secret_line_one'), false)
  assert.equal(masked.includes('single_line_secret'), false)
  assert.equal(masked.includes('escaped_trunc_secret'), false)
  assert.equal(masked.includes('public_field=still_visible'), true)
  assert.equal(masked.includes('next_key=ok_value'), true)
})

test('v3.0.3 P1-2 & P2-14: accounts 读取异常中止回滚防误删；已删账号触发 route/markExhausted 绝不静默切换', async (t) => {
  await withTempDir(t, async (dir) => {
    const acc = createAccountsModule({
      region: 'cn',
      prefix: 'dshcb-account:',
      internetEnv: 'internal',
      dirName: 'dsh-test',
      labelPrefix: '',
      siteLabel: 'Chinese Site',
      loginRequiredMessage: 'login',
      CodeBuddyCliError,
      inspectCli: async () => ({ version: '2.190.0', path: 'node.exe' }),
      cliInvocation: async () => ({ command: 'node.exe', args: ['cb.js'] })
    })

    // P2-14: quota 轮换模式下已删账号即便曾标记 exhausted，route() 仍必须报 ACCOUNT_NOT_FOUND
    const store = acc.createAccountStore({ directory: path.join(dir, 'accts'), platform: 'win32' })
    const a1 = await store.add('主号')
    const a2 = await store.add('备号')
    for (const row of [a1, a2]) {
      const authDir = path.join(dir, 'accts', row.id, '.codebuddy', 'auth')
      await mkdir(authDir, { recursive: true })
      await writeFile(path.join(authDir, 'user_default.info'), JSON.stringify({ accessToken: 'at', refreshToken: 'rt', uid: row.id, expiresAt: Date.now() + 86400_000 }))
    }
    await store.setRotation('quota')
    store.markExhausted(a1.id)
    store.markExhausted('00000000-0000-4000-8000-000000000099')
    await store.remove(a1.id)
    await assert.rejects(() => store.route({}, `dshcb-account:${a1.id}:alpha`), (err) => err?.code === 'ACCOUNT_NOT_FOUND')

    // P1-2: 源码与回滚保护契约（非 ENOENT 读取异常中止；prevMetadataSeen 时禁止 unlink）
    const accSrc = await readFile(path.join(ROOT, 'lib/shared/accounts.js'), 'utf8')
    assert.match(accSrc, /if \(e\?\.code !== 'ENOENT'\) throw e/u)
    assert.match(accSrc, /prevIndexRaw !== null \? prevIndexRaw : \(prevMetadataSeen \? JSON\.stringify\(prevState\) : null\)/u)
    assert.match(accSrc, /const preferredExists = Boolean\(preferredId && state\.accounts\.some\(\(a\) => a\.id === preferredId\)\)/u)
  })
})

test('v3.0.3 P2-1: quotaPoll 写盘 await 期间并发断开/删号，返回 QUOTA_NOT_AUTHORIZED 且不复活幽灵缓存', async () => {
  let resolveWrite
  const writeInFlight = new Promise((r) => { resolveWrite = r })
  let stored = null
  const fakeStore = {
    read: async () => stored,
    write: async (_k, v) => { await writeInFlight; stored = v },
    clear: async () => { stored = null }
  }
  const ctrl = createQuotaController({
    region: 'cn',
    createQuotaStore: () => fakeStore,
    createProxyFetch: () => async () => { throw new Error('unexpected') },
    inspectCliCredential: async () => ({ present: false, code: 'CLI_CREDENTIAL_MISSING' }),
    readQuota: async () => ({ ok: true, used: 1, total: 100, resetsAt: null, packages: [] }),
    refreshAccessToken: async () => ({ ok: false, code: 'QUOTA_NETWORK', message: 'net' }),
    requestLoginState: async () => ({ ok: true, state: 'st-p21', url: 'https://example.com/login' }),
    exchangeLoginToken: async () => ({ ok: true, accessToken: 'at-1', refreshToken: 'rt-1', expiresAt: Date.now() + 7200_000 }),
    fetchLoginAccount: async () => ({ ok: true, uid: 'u1', nickname: 'tester', domain: 'codebuddy.cn' }),
    quotaSummary: (q, acc, source) => ({ available: true, source, uid: acc.uid, used: q.used, total: q.total, updatedAt: Date.now() }),
    emptyBalance: () => ({ available: false, source: 'none', updatedAt: 0 }),
    quotaKey: (cfg) => cfg?.accountId || 'legacy',
    logQuotaFailure: () => {}
  })

  await ctrl.handleQuotaAction('quotaStart', {})
  const pollPromise = ctrl.handleQuotaAction('quotaPoll', {})
  await new Promise((r) => setTimeout(r, 10))
  await ctrl.handleQuotaAction('quotaDisconnect', {})
  resolveWrite()

  const res = await pollPromise
  assert.equal(res.ok, false)
  assert.equal(res.code, 'QUOTA_NOT_AUTHORIZED')
  // 确保后续 quotaRead 不会命中被复活的幽灵缓存（必须因未授权返回 false）
  stored = null
  const afterRead = await ctrl.handleQuotaAction('quotaRead', {})
  assert.equal(afterRead.ok, false)
})

test('v3.0.3 P2-2 & P2-4: finalResult 透传数组 error 帧至双区分类；loginCommand Win32 Base64 括号可执行', () => {
  const errArr = [
    { type: 'system', subtype: 'init' },
    { type: 'error', is_error: true, result: 'HTTP 402 insufficient_balance' }
  ]
  assert.equal(finalResult(errArr, true).type, 'error')
  assert.equal(finalResult(errArr, false).type, 'error')

  assert.throws(
    () => collectCnResult(JSON.stringify(errArr), { stderr: '', native: true }),
    (e) => e?.code === 'CLI_INSUFFICIENT_BALANCE'
  )
  assert.throws(
    () => collectIntlResult(JSON.stringify(errArr), { stderr: '', native: false }),
    (e) => e?.code === 'CLI_INSUFFICIENT_BALANCE'
  )

  const runtime = createCliRuntimeModule({ CodeBuddyCliError })
  const cmd = runtime.loginCommand({ configDir: "C:\\user’s\\cfg" }, "C:\\dir’s\\codebuddy.exe", 'win32')
  assert.match(cmd, /& \(\[Text\.Encoding\]::UTF8\.GetString\(\[Convert\]::FromBase64String\('/u)
  if (process.platform === 'win32') {
    const b64 = Buffer.from('Write-Output', 'utf8').toString('base64')
    const psRun = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `& ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))) "V303_PS_OK"`], { encoding: 'utf8', timeout: 10000 })
    assert.equal(psRun.status, 0, psRun.stderr)
    assert.match(psRun.stdout, /V303_PS_OK/u)
  }
})

test('v3.0.3 P2-3 & P2-13 & P2-8 & P2-9: usageStore 冷却退避与迁移保护；diagnostics 保留安全码并兜底尾部折行/JWT', async (t) => {
  await withTempDir(t, async (dir) => {
    // P2-3 & P2-13: 确认 usage-store 源码与持久化冷却契约完整
    const usageSrc = await readFile(path.join(ROOT, 'lib/shared/usage-store.js'), 'utf8')
    assert.match(usageSrc, /let compactCooldown = 0/u)
    assert.match(usageSrc, /if \(compactCooldown > 0\) compactCooldown -= 1/u)
    assert.match(usageSrc, /compactCooldown === 0 && \(pendingOversizedArchive \|\| pendingCorruptArchive \|\| migratedFromLegacy \|\| mustCompactBeforeAppend \|\| appendsSinceCompact >= COMPACT_AFTER_APPENDS \|\| needsCompact\)/u)
    assert.match(usageSrc, /!pendingOversizedArchive && !pendingCorruptArchive && !migratedFromLegacy && !mustCompactBeforeAppend && err\?\.code !== 'USAGE_UNSAFE_PATH'/u)

    const uStore = createUsageStore({ region: 'cn', directory: path.join(dir, 'usage') })
    await uStore.ready
    uStore.record({ model: 'm1', state: 'ok', at: Date.now(), inputTokens: 10, outputTokens: 5 })
    await uStore.flush()
    assert.equal(uStore.query({ range: 'today' }).totals.calls, 1)

    // P2-8: clear() 遇到符号链接 requests/ 必须保留 LOG_UNSAFE_PATH
    const diag = createDiagnosticsModule({ region: 'cn', provider: 'test', dirName: 'dsh-test', buildSummary: (e) => ({ id: e.id, state: e.state }) })
    const logDir = path.join(dir, 'diag-clear')
    const extDir = path.join(dir, 'ext')
    await mkdir(logDir, { recursive: true })
    await mkdir(extDir, { recursive: true })
    await symlink(extDir, path.join(logDir, 'requests'), process.platform === 'win32' ? 'junction' : 'dir')
    const dStore = diag.createDiagnosticsStore({ directory: logDir })
    await dStore.ready
    await dStore.clear()
    assert.equal(dStore.status().sampleStorageError, 'LOG_UNSAFE_PATH')

    // P2-9: >2 MiB 样本尾部含折行 Base64 与超大含 . JWT 均必须触发尾部兜底脱敏
    const foldedDir = path.join(dir, 'diag-folded')
    const dStore2 = diag.createDiagnosticsStore({ directory: foldedDir })
    await dStore2.ready
    dStore2.arm()
    const foldedLines = Array.from({ length: 2400 }, () => 'ABCD1234EFGH5678'.repeat(4)).join('\r\n')
    const hugeFolded = 'ok '.repeat(750000) + 'data:image/png;base64,' + foldedLines
    await dStore2.record({ id: 'fold-1', state: 'error', errorCode: 'CLI_OUTPUT_INVALID', imageRequest: false }, hugeFolded)
    dStore2.arm()
    const bigJwt = 'ok '.repeat(750000) + 'eyJ' + 'A'.repeat(60000) + '.' + 'B'.repeat(60000) + '.' + 'C'.repeat(60000)
    await dStore2.record({ id: 'jwt-1', state: 'error', errorCode: 'CLI_OUTPUT_INVALID', imageRequest: false }, bigJwt)
    const exp = await dStore2.export(true)
    assert.ok(exp.entries[0]?.sample?.tail?.startsWith('[REDACTED_TAIL_SECRET]'), '折行 Base64 跨切点尾部应脱敏')
    assert.ok(exp.entries[1]?.sample?.tail?.startsWith('[REDACTED_TAIL_SECRET]'), '超大含点号 JWT 跨切点尾部应脱敏')
  })
})

test('v3.0.3 P2-5/P2-6/P2-10/P2-11/P2-12/P2-15: Logs 重试链路、Accounts 骨架面板、caFile 脱敏、趋势图 ARIA 与 CSS 优先级', async (t) => {
  // P2-12 & P2-15: CSS Forced Colors 覆盖 intl 且 @container 在 .cb-table 基础规则之后
  const forcedMatch = clientSource.match(/@media \(forced-colors: active\) \{[\s\S]*?\}\s*\}/u)
  assert.ok(forcedMatch && /data-region=\\?"intl\\?"/u.test(forcedMatch[0]), 'forced-colors 必须显式覆盖国际版选择器')
  const baseTableIdx = clientSource.indexOf('.cb-ui .cb-table tbody tr.cb-row-disabled td:not(.cb-td-action)')
  const containerQueryIdx = clientSource.indexOf('@container (max-width: 720px)')
  assert.ok(baseTableIdx > 0 && containerQueryIdx > baseTableIdx, '@container (max-width: 720px) 必须位于 .cb-table 基础规则之后')

  // P2-6: accountState 缺失时不返回 null，仍保持 role="tabpanel" 骨架挂载
  const unreadyHarness = createUiHarness(async (url) => {
    if (url.endsWith('/diagnostics')) return { ok: true, json: async () => ({ entries: [] }) }
    return { ok: false, status: 503, json: async () => ({}) }
  })
  let unreadyTree
  await act(async () => { unreadyTree = renderer.create(React.createElement(unreadyHarness.page, unreadyHarness.props)) })
  t.after(() => act(() => unreadyTree.unmount()))
  await act(async () => {})
  const cnUnready = unreadyTree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')
  const acctSkeletonPanel = cnUnready.findAll((n) => n.props?.id === 'cb-panel-cn-accounts')[0]
  assert.ok(acctSkeletonPanel && acctSkeletonPanel.props.role === 'tabpanel' && acctSkeletonPanel.props['aria-labelledby'] === 'cb-tab-cn-accounts')

  // P2-5, P2-10, P2-11
  let diagGets = 0
  let diagMode = 'fail'
  const harness = createUiHarness(async (url) => {
    const region = url.includes('-intl/') ? 'intl' : 'cn'
    if (url.includes('/usage')) {
      return {
        ok: true,
        json: async () => ({
          retentionDays: 90,
          totals: { calls: 4, okCalls: 4, errorCalls: 0, inputTokens: 4000, cacheReadTokens: 2000, outputTokens: 1000 },
          perModel: [{ model: 'alpha-model', calls: 4, inputTokens: 4000, cacheReadTokens: 2000, outputTokens: 1000 }],
          buckets: [{ key: '2026-12-10 10:00', label: '10:00', calls: 4, errorCalls: 0, inputTokens: 4000, outputTokens: 1000, avgDurationMs: 250 }],
          failures: [],
          recentCalls: [{ id: 'c1', at: Date.now(), model: 'alpha-model', state: 'ok', durationMs: 250, inputTokens: 1000, outputTokens: 250 }]
        })
      }
    }
    if (url.endsWith('/diagnostics')) {
      diagGets += 1
      if (diagMode === 'fail') return { ok: false, status: 500, json: async () => ({}) }
      return { ok: true, json: async () => ({ entries: [{ id: 'e1', model: 'm', state: 'ok', at: Date.now() }] }) }
    }
    return { ok: true, json: async () => makeBaseStatus(region) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  const cnPane = () => tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')
  const tabs = cnPane().findAll((n) => typeof n.type === 'string' && n.props?.role === 'tab')

  // P2-10 (ConnectionTab): caFile 不得露出本机用户名
  const connText = nodeText(cnPane())
  assert.equal(connText.includes('AliceSecret'), false)
  assert.ok(connText.includes('<user>'))

  // P2-11 (UsageTab): 含交互柱条的趋势图必须使用 role="group"
  const usageTab = tabs.find((x) => nodeText(x).includes('用量'))
  await act(async () => { usageTab.props.onClick() })
  await act(async () => {})
  const usagePanel = cnPane().findAll((n) => n.props?.id === 'cb-panel-cn-usage')[0]
  assert.equal(usagePanel.findAll((n) => n.type === 'svg' && n.props.role === 'group' && n.props['aria-label']).length, 1)
  assert.equal(usagePanel.findAll((n) => n.type === 'svg' && n.props.role === 'img' && n.props['aria-label']).length, 1)

  // P2-5 & P2-10 (LogsTab): 首屏失败 -> 点工具栏查看普通日志仍发 GET -> 失败保留错误态 -> 成功恢复列表，且 caFile 脱敏
  const logsTab = tabs.find((x) => nodeText(x).includes('日志'))
  await act(async () => { logsTab.props.onClick() })
  await act(async () => {})
  const logsPanel = () => cnPane().findAll((n) => n.props?.id === 'cb-panel-cn-logs')[0]
  assert.equal(nodeText(logsPanel()).includes('AliceSecret'), false)
  assert.ok(nodeText(logsPanel()).includes('日志加载失败'))
  assert.equal(diagGets, 1)

  const viewLogsBtn = logsPanel().findAllByType('button').find((b) => nodeText(b).trim() === '查看普通日志')
  assert.ok(viewLogsBtn)
  await act(async () => { await viewLogsBtn.props.onClick() })
  await act(async () => {})
  assert.equal(diagGets, 2, '首屏加载失败后点击“查看普通日志”必须直接触发重试 GET')
  assert.ok(nodeText(logsPanel()).includes('日志加载失败'), '重试失败后必须保留 logLoadError 错误告警而非退回假空态')

  diagMode = 'ok'
  const retryBtn = logsPanel().findAllByType('button').find((b) => nodeText(b).includes('刷新日志'))
  await act(async () => { await retryBtn.props.onClick() })
  await act(async () => {})
  assert.equal(diagGets, 3)
  assert.equal(nodeText(logsPanel()).includes('日志加载失败'), false)
})
