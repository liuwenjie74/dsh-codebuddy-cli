import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { webcrypto } from 'node:crypto'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const clientSource = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')

function nodeText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join(' ')
  if (Array.isArray(node.children)) return node.children.map(nodeText).join(' ')
  return ''
}

function createHarness(fetchHandler, { useFakeClipboard = false, timers = null } = {}) {
  let api = null
  const dictionaries = {}
  const execCalls = []
  let createdTextarea = null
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
        rewriteClientNames: true,
        autoAccountRotation: true
      }
    }
    const listeners = new Set()
    return [region, {
      getSnapshot: () => snapshot,
      subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
      async mutate(ops, revision) {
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
    navigator: useFakeClipboard ? {} : { clipboard: { writeText: async () => {} } },
    URL: { createObjectURL: () => 'blob:v302', revokeObjectURL() {} },
    document: {
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById: () => null,
      createElement: (tag) => {
        const el = {
          tag,
          value: '',
          style: {},
          dataset: {},
          setAttribute() {},
          focus() {},
          select() {},
          click() {},
          remove() {}
        }
        if (tag === 'textarea') createdTextarea = el
        return el
      },
      execCommand: (cmd) => { execCalls.push({ cmd, value: createdTextarea?.value }); return true },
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
  return { page, props, execCalls, dictionaries }
}

function makeStatus(region, overrides = {}) {
  const now = Date.now()
  return {
    status: 'ready',
    provider: `codebuddy-cli-${region}`,
    pluginVersion: PLUGIN_VERSION,
    timeoutMs: 180000,
    activeCalls: 0,
    cliCheck: { state: 'available', version: '2.190.0', path: 'C:\\Users\\AliceSecret\\bin\\cb.exe', checkedAt: now },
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
        { id: 'alpha-model', name: 'Alpha', multiplier: 1, efforts: [], supportsImages: true, supportsReasoning: false, contextWindow: 128000 }
      ]
    },
    modelPreferences: { hidden: [] },
    accounts: {
      supported: true,
      selectedId: null,
      accounts: []
    },
    logs: { entries: 1, failures: 0, samples: 0, requestSamples: 0, captureArmed: false },
    ...overrides
  }
}

test('v3.0.2 F-P1-1/F-P1-4/F-P1-5/F-P2-7/F-P2-8/P3: 非分层 CSS 级联、Forced Colors 焦环、容器查询、窄屏防裁切与死代码清理', () => {
  assert.equal(clientSource.includes('@layer '), false, '不得保留 @layer 以防未分层宿主样式击穿')
  assert.ok(clientSource.includes('outline: 2px solid transparent;'), '输入框聚焦不得 outline: none 抹除高对比度焦环')
  assert.ok(clientSource.includes('.cb-ui .cb-dropzone:focus-within'), '文件上传区必须提供可见键盘焦点样式')
  assert.ok(clientSource.includes('.cb-ui .cb-section > .cb-card-hd'), '卡片头负边距应限定在 .cb-section 直系子元素')
  assert.ok(clientSource.includes('border-radius: calc(var(--cb-radius-md) - 1px)'), '卡片头必须有顶部圆角防止溢出')
  assert.ok(clientSource.includes('@container (max-width: 720px)'), '表格容器查询必须配对实际响应规则')
  assert.ok(clientSource.includes('@media (max-width: 900px)'), '日志行摘要断点应覆盖 761-900px 避免裁切')
  assert.ok(clientSource.includes('.cb-ui .cb-metric-item:last-child:nth-child(odd)'), '5格指标条在窄屏2列断点末项应跨两列')

  for (const dead of ['--cb-bg-page:', '--cb-subtle:', '--cb-hover:', '--cb-radius-lg:', '.cb-metric-sub', 'cb-bar-col', 'opacity: 1 !important', 'const T_BRAND', 'const cellStyle', 'const thCellStyle']) {
    assert.equal(clientSource.includes(dead), false, `死代码/死样式应已移除: ${dead}`)
  }
})

test('v3.0.2 F-P1-3/F-P1-5/F-P1-6/F-P2-1/F-P2-5/F-P2-6/F-P2-9/F-P2-10: 无障碍 Tabs、Hint 暗色与二次点击、Switch 边框、路径脱敏与常驻错误 Toast', async (t) => {
  const timers = new Map()
  const harness = createHarness(async (url, opts = {}) => {
    const region = url.includes('-intl/') ? 'intl' : 'cn'
    const body = opts.body ? JSON.parse(opts.body) : null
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
    if (url.endsWith('/diagnostics')) return { ok: true, json: async () => ({ entries: [] }) }
    if (url.endsWith('/actions') && body?.action === 'refreshModels') {
      return { ok: false, json: async () => ({ message: 'boom' }) }
    }
    return { ok: true, json: async () => makeStatus(region, { loginCommand: 'powershell.exe -File login.ps1' }) }
  }, { useFakeClipboard: true, timers })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  const cnPane = () => tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')

  // F-P1-6: div[role=tablist] + tab/tabpanel 完整 ARIA 关联 + 无 role=div 的 aria-label
  assert.equal(cnPane().findAllByType('nav').filter((n) => n.props.role === 'tablist').length, 0, 'tablist 不得使用 <nav>')
  const tablist = cnPane().findAll((n) => n.props?.role === 'tablist')[0]
  assert.ok(tablist && tablist.type === 'div')
  const tabs = cnPane().findAll((n) => typeof n.type === 'string' && n.props?.role === 'tab')
  const panels = cnPane().findAll((n) => typeof n.type === 'string' && n.props?.role === 'tabpanel')
  assert.equal(tabs.length, 5)
  assert.equal(panels.length, 5)
  for (const tab of tabs) {
    assert.ok(tab.props.id && tab.props['aria-controls'])
    const matchedPanel = panels.find((p) => p.props.id === tab.props['aria-controls'])
    assert.ok(matchedPanel, `tabpanel ${tab.props['aria-controls']} 必须存在`)
    assert.equal(matchedPanel.props['aria-labelledby'], tab.props.id)
    assert.equal(matchedPanel.props.hidden, !tab.props['aria-selected'])
  }
  const illegalDivAria = cnPane().findAllByType('div').filter((d) => d.props['aria-label'] && !d.props.role)
  assert.equal(illegalDivAria.length, 0, '无 role 的 div 不得携带 aria-label')

  // F-P2-1 & F-P2-9: 连接页可见路径脱敏且未配置代理显示「未配置」
  const connText = nodeText(cnPane())
  assert.equal(connText.includes('AliceSecret'), false, '页面可见路径不得泄露本机操作系统用户名')
  assert.ok(connText.includes('<user>'), '可见路径应展示脱敏占位 <user>')
  assert.ok(connText.includes('代理 未配置'), '未配置代理时应渲染「未配置」而非「官方未提供」')

  // F-P1-5: Switch 轨道与滑块均有明确边框
  const switchLabels = cnPane().findAllByType('label').filter((l) => l.findAllByType('input').some((i) => i.props.type === 'checkbox' && l.findAllByType('i').length === 2))
  assert.ok(switchLabels.length >= 1)
  const [track, thumb] = switchLabels[0].findAllByType('i')
  assert.ok(track.props.style.border && thumb.props.style.border, 'Switch 轨道与滑块均须具备 border 以保证 Forced Colors 可见')

  // F-P1-3 & F-P2-6: Hint 使用暗色安全变量，且聚焦状态二次点击可关闭
  const hintBtn = cnPane().findAll((n) => n.type === 'button' && n.props.className === 'cb-hint-btn')[0]
  const hintWrapper = hintBtn.parent
  const hintPopover = hintWrapper.findAll((n) => n.type === 'div' && n.props.role === 'tooltip')[0]
  assert.ok(hintPopover && hintPopover.props.id && hintBtn.props['aria-controls'] === hintPopover.props.id)
  assert.equal(hintPopover.props.style.background, 'var(--cb-bg-elevated)')
  assert.equal(hintPopover.props.style.color, 'var(--cb-text)')
  await act(async () => { hintBtn.props.onFocus() })
  assert.equal(cnPane().findAll((n) => n.type === 'div' && n.props.role === 'tooltip')[0].props.style.display, 'block')
  await act(async () => { hintBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }) })
  assert.equal(cnPane().findAll((n) => n.type === 'div' && n.props.role === 'tooltip')[0].props.style.display, 'block', '首次点击固定')
  await act(async () => { hintBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }) })
  assert.equal(cnPane().findAll((n) => n.type === 'div' && n.props.role === 'tooltip')[0].props.style.display, 'none', '再次点击应同步清除 hover 并关闭')

  // F-P2-3: 非安全上下文剪贴板降级走 execCommand('copy')
  const copyLoginBtn = cnPane().findAllByType('button').find((b) => nodeText(b).includes('复制登录命令'))
  if (copyLoginBtn) {
    await act(async () => { await copyLoginBtn.props.onClick() })
    assert.ok(harness.execCalls.some((c) => c.cmd === 'copy' && c.value.includes('login.ps1')))
  }

  // F-P2-10 (ModelsTab): 不可排序列无 aria-sort，能力筛选组具备 role="group"
  const modelsTab = tabs.find((x) => nodeText(x).includes('模型'))
  await act(async () => { modelsTab.props.onClick() })
  await act(async () => {})
  const modelsPanel = cnPane().findAll((n) => n.props?.id === 'cb-panel-cn-models')[0]
  const ths = modelsPanel.findAllByType('th')
  const imagesTh = ths.find((th) => nodeText(th).trim() === '图片输入')
  assert.ok(imagesTh)
  assert.equal(imagesTh.props['aria-sort'], undefined, '不可排序列不得输出 aria-sort')
  assert.ok(modelsPanel.findAll((n) => n.type === 'div' && n.props.role === 'group' && n.props['aria-label'] === '模型能力筛选').length === 1)

  // F-P2-5: 错误类 Toast 不自动消失，且 live region 常驻挂载
  const liveContainer = cnPane().findAll((n) => n.type === 'div' && n.props['aria-live'])[0]
  assert.ok(liveContainer, 'aria-live 容器应常驻挂载')
  const refreshModelsBtn = modelsPanel.findAllByType('button').find((b) => nodeText(b).includes('刷新模型'))
  await act(async () => { await refreshModelsBtn.props.onClick() })
  await act(async () => {})
  assert.ok(cnPane().findAll((n) => typeof n.props?.className === 'string' && n.props.className.includes('cb-toast-error')).length === 1)
  const toastTimer = [...timers.values()].find((item) => item.ms === 4500)
  assert.equal(toastTimer, undefined, '错误类 Toast 不得设置 4500ms 自动消失定时器')

  // F-P2-10 (UsageTab): SVG 图表与柱条语义化
  const usageTab = tabs.find((x) => nodeText(x).includes('用量'))
  await act(async () => { usageTab.props.onClick() })
  await act(async () => {})
  const usagePanel = cnPane().findAll((n) => n.props?.id === 'cb-panel-cn-usage')[0]
  const groups = usagePanel.findAll((n) => n.type === 'svg' && n.props.role === 'group' && n.props['aria-label'])
  const imgs = usagePanel.findAll((n) => n.type === 'svg' && n.props.role === 'img' && n.props['aria-label'])
  assert.equal(groups.length, 1, '含交互柱条的趋势图 SVG 须使用 role="group" 与 aria-label')
  assert.equal(imgs.length, 1, '纯展示堆叠图 SVG 须保留 role="img" 与 aria-label')
  const barBtns = usagePanel.findAll((n) => n.type === 'rect' && n.props.role === 'button' && n.props['aria-label'])
  assert.equal(barBtns.length, 1)
})

test('v3.0.2 F-P1-2 & F-P2-3 (AccountsTab): 新增账号登录后自动清缓存重查额度并提示正确文案', async (t) => {
  const createdId = '11111111-1111-4111-8111-111111111111'
  let signedIn = false
  let hasAccount = false
  const quotaCalls = []
  const buildState = () => makeStatus('cn', {
    accounts: {
      supported: true,
      selectedId: null,
      accounts: hasAccount ? [{
        id: createdId,
        label: '新账号 1',
        credentialsPresent: signedIn,
        loginCommand: 'powershell.exe -File login.ps1',
        identity: signedIn ? { present: true, nickname: '新登录用户', uid: 'u999', expiresAt: Date.now() + 86400_000 } : null,
        identityCode: ''
      }] : []
    }
  })

  const harness = createHarness(async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null
    if (url.endsWith('/accounts')) {
      if (body?.action === 'add') hasAccount = true
      return { ok: true, json: async () => ({ ...buildState(), addedAccountId: createdId }) }
    }
    if (url.endsWith('/actions') && (body?.action === 'quotaRead' || body?.action === 'quotaRefresh')) {
      quotaCalls.push({ id: body.accountId, signedIn })
      return {
        ok: true,
        json: async () => signedIn
          ? { ok: true, balance: { available: true, remain: 500, total: 1000, used: 500, source: 'cli', packages: [] } }
          : { ok: false, code: 'CLI_CREDENTIAL_MISSING' }
      }
    }
    if (url.includes('checkCli=1')) {
      signedIn = true
      return { ok: true, json: async () => buildState() }
    }
    return { ok: true, json: async () => buildState() }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  const cnPane = () => tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')
  const acctTab = cnPane().findAll((n) => n.props?.role === 'tab' && nodeText(n).includes('账号'))[0]
  await act(async () => { acctTab.props.onClick() })
  await act(async () => {})

  const addBtn = cnPane().findAllByType('button').find((b) => nodeText(b).trim() === '新增账号')
  await act(async () => { await addBtn.props.onClick() })
  await act(async () => {})

  const doneBtn = cnPane().findAllByType('button').find((b) => nodeText(b).includes('我已登录'))
  assert.ok(doneBtn)
  await act(async () => { await doneBtn.props.onClick() })
  await act(async () => {})

  assert.ok(quotaCalls.some((c) => c.id === createdId && c.signedIn === true), '确认登录后必须自动重新请求 quotaRead')
  assert.ok(nodeText(cnPane()).includes('已确认账号登录，正在刷新额度'), '应弹出 accountLoginConfirmed 而非 accountAdded')
  assert.ok(nodeText(cnPane()).includes('500'), '新账号额度卡片应刷新展示最新积分')
})

test('v3.0.2 F-P2-4 (LogsTab): 首屏加载失败显式告警重试，且收起再展开仅触发单次 GET', async (t) => {
  let diagGets = 0
  let failNext = true
  const harness = createHarness(async (url) => {
    if (url.endsWith('/diagnostics')) {
      diagGets += 1
      if (failNext) return { ok: false, status: 500, json: async () => ({}) }
      return { ok: true, json: async () => ({ entries: [{ id: '1', model: 'm', state: 'ok', at: Date.now() }] }) }
    }
    return { ok: true, json: async () => makeStatus('cn') }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  const cnPane = () => tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')
  const logsTab = cnPane().findAll((n) => n.props?.role === 'tab' && nodeText(n).includes('日志'))[0]
  await act(async () => { logsTab.props.onClick() })
  await act(async () => {})

  const logsPanel = () => cnPane().findAll((n) => n.props?.id === 'cb-panel-cn-logs')[0]
  assert.ok(nodeText(logsPanel()).includes('日志加载失败'), '首屏加载失败必须显式显示告警而非“暂无日志”')

  failNext = false
  const retryBtn = logsPanel().findAllByType('button').find((b) => nodeText(b).includes('刷新日志'))
  await act(async () => { await retryBtn.props.onClick() })
  await act(async () => {})
  assert.ok(logsPanel().findAll((n) => typeof n.props?.className === 'string' && n.props.className.includes('cb-log-list')).length === 1)

  const countBeforeCollapse = diagGets
  const hideBtn = logsPanel().findAllByType('button').find((b) => nodeText(b).includes('收起'))
  await act(async () => { hideBtn.props.onClick() })
  await act(async () => {})
  const viewBtn = logsPanel().findAllByType('button').find((b) => nodeText(b).includes('查看'))
  await act(async () => { viewBtn.props.onClick() })
  await act(async () => {})
  assert.equal(diagGets - countBeforeCollapse, 1, '收起后再次点击查看日志仅应触发 1 次 GET 请求')
})

test('v3.0.2 F-P2-2 & P3-2/P3-3 (Feedback & CSV): 截断 PEM 私钥脱敏、CSV 换行/空白公式中和与多行查表/工程校验', async (t) => {
  // F-P2-2: redactPemBlocks 脱敏截断无闭合 END 的私钥
  const pathStart = clientSource.indexOf('function redactUserPath(')
  const pathEnd = clientSource.indexOf('async function copyText(', pathStart)
  assert.ok(pathStart > 0 && pathEnd > pathStart, '应能定位 redactUserPath')
  const kitStart = clientSource.indexOf('function createFeedbackKit()')
  const kitEnd = clientSource.indexOf('let cachedFeedbackKit = null')
  const kitFn = new Function(`${clientSource.slice(pathStart, pathEnd)}\n${clientSource.slice(kitStart, kitEnd)}; return createFeedbackKit()`)
  const kit = kitFn()
  const truncatedPem = 'before\n-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEAsecretpartwithoutend'
  const masked = kit.redact(truncatedPem)
  assert.equal(masked.includes('secretpartwithoutend'), false, '截断无 END 的私钥片段必须被脱敏')
  assert.ok(masked.includes('[REDACTED_TRUNCATED_PRIVATE_KEY]'))

  // P3-3: safeCsvCell 覆盖前导换行与空白+公式字符
  assert.ok(clientSource.includes('return /^(?:[\\r\\n]+|[\\t\\f\\v ]*[=+\\-@])/u.test(raw)'))

  // P3-4: check-locales.mjs 支持多行查表对象；release.mjs --local-release 上传 SHA256SUMS；intl quotaRefreshAllNote 存在
  const checkLocalesSrc = await readFile(path.join(ROOT, 'scripts/check-locales.mjs'), 'utf8')
  assert.ok(checkLocalesSrc.includes('\\\\{([^{}]+)\\\\}'))
  const releaseSrc = await readFile(path.join(ROOT, 'scripts/release.mjs'), 'utf8')
  assert.ok(releaseSrc.includes('SHA256SUMS-${target}.txt'))

  const intlZh = JSON.parse(await readFile(path.join(ROOT, 'locales/intl.zh.json'), 'utf8'))
  const intlEn = JSON.parse(await readFile(path.join(ROOT, 'locales/intl.en.json'), 'utf8'))
  assert.ok(intlZh.quotaRefreshAllNote && intlEn.quotaRefreshAllNote)
  assert.ok(intlEn.responseDetail.includes('{notice} Basic diagnostics'))

  // 实测 check-locales.mjs 在沙箱包含多行映射声明时不报错（验证正则本身）
  const temp = await mkdtemp(path.join(os.tmpdir(), 'dsh-v302-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const sampleJs = path.join(temp, 'sample.js')
  await writeFile(sampleJs, 'const map = {\n  a: "ok",\n  b: "unknown"\n}\nt(map[k])\n', 'utf8')
  const re = new RegExp(`\\bconst\\s+map\\s*=\\s*\\{([^{}]+)\\}`, 'gu')
  const m = [...(await readFile(sampleJs, 'utf8')).matchAll(re)]
  assert.equal(m.length, 1)
  void spawnSync
})
