import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { webcrypto } from 'node:crypto'
import React from 'react'
import renderer, { act } from 'react-test-renderer'
import { PLUGIN_VERSION } from '../lib/shared/version.js'
import { CLIENT_STYLE_PARTS } from '../scripts/client-build-shared.mjs'
import { assembleClientBundle } from '../scripts/build-client.mjs'

const clientSource = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

// 递归提取 react-test-renderer 节点树的纯文本内容
function nodeText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join(' ')
  if (Array.isArray(node.children)) return node.children.map(nodeText).join(' ')
  return ''
}

function hasClass(node, cls) {
  return typeof node?.props?.className === 'string' && node.props.className.split(/\s+/u).includes(cls)
}

function createHarness(fetchHandler) {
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
        rewriteClientNames: true,
        autoAccountRotation: true,
        autoAccountCheckin: false,
        autoAccountKeepalive: false,
        captureRequestSamples: false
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
    URL: { createObjectURL: () => 'blob:v300', revokeObjectURL() {} },
    document: {
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById: () => null,
      createElement: () => ({ style: {}, dataset: {}, click() {}, remove() {} }),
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
  return { page, props }
}

function buildRichStatus(region) {
  const now = Date.now()
  return {
    status: 'ready',
    provider: `codebuddy-cli-${region}`,
    pluginVersion: PLUGIN_VERSION,
    timeoutMs: 180000,
    activeCalls: 1,
    cliCheck: { state: 'available', version: '2.190.0', path: '/usr/local/bin/codebuddy', checkedAt: now },
    setup: { state: 'idle' },
    usage: {
      calls: 12,
      inputTokens: 18000,
      cacheReadTokens: 11000,
      outputTokens: 4500,
      recentFailures: [],
      perModel: [
        { model: 'alpha-model', calls: 9, inputTokens: 14000, cacheReadTokens: 9000, outputTokens: 3200 },
        { model: 'beta-model', calls: 3, inputTokens: 4000, cacheReadTokens: 2000, outputTokens: 1300 }
      ]
    },
    catalog: {
      state: 'ready',
      fetchedAt: now,
      models: [
        { id: 'alpha-model', name: 'Alpha Pro', multiplier: 0.5, efforts: [{ id: 'high', name: 'High' }], supportsImages: true, supportsReasoning: true, contextWindow: 200000 },
        { id: 'beta-model', name: 'Beta Legacy', multiplier: 2.5, efforts: [], supportsImages: false, supportsReasoning: false, contextWindow: 64000 }
      ]
    },
    modelPreferences: { hidden: ['beta-model'] },
    accounts: {
      supported: true,
      selectedId: 'acct-1',
      rotationEnabled: true,
      accounts: [
        {
          id: 'acct-1',
          label: '主账号',
          credentialsPresent: true,
          identity: { present: true, nickname: '主开发账号', uid: 'uid12345678', expiresAt: now + 86400000 * 30 },
          usage: { calls: 10, inputTokens: 12000, outputTokens: 3000 }
        },
        {
          id: 'acct-2',
          label: '备用账号',
          credentialsPresent: true,
          identity: { present: true, nickname: '团队备用号', uid: 'uid87654321', expiresAt: now + 86400000 * 15 }
        }
      ]
    },
    logs: { entries: 2, failures: 0, samples: 0, requestSamples: 0, captureArmed: false }
  }
}

test('v3.0.0 构建期 CSS 分层模块化与 Modern Web Guidance 设计令牌合约', async () => {
  assert.deepEqual(CLIENT_STYLE_PARTS, [
    'src/client/styles/00-tokens.css',
    'src/client/styles/10-base.css',
    'src/client/styles/20-components.css',
    'src/client/styles/30-tabs.css'
  ])
  const assembled = await assembleClientBundle()
  assert.equal(assembled, clientSource, 'lib/client.js 必须与源码构建产物字节一致')

  assert.equal(clientSource.includes('@layer '), false, 'CSS 不得包裹在 @layer 中，防止被未分层宿主样式击穿')
  assert.ok(clientSource.includes('.cb-ui .cb-btn'), 'CSS 必须通过 .cb-ui 作用域与物理拼接顺序管理级联')
  assert.ok(clientSource.includes('color-mix(in oklab'), '中性灰表面阶梯必须使用 color-mix(in oklab, ...)')
  assert.equal(clientSource.includes('color-mix(in oklch'), false, '禁止使用 oklch 混合中性灰避免低色度偏粉')
  assert.match(clientSource, /\[data-region=\\?"intl\\?"\]/u, 'CSS 必须提供国际版差异化区域微色锚')
  assert.ok(clientSource.includes('@media (forced-colors: active)'), 'CSS 必须提供 Forced Colors 高对比度兜底')
  assert.ok(clientSource.includes('container-type: inline-size'), '表格容器应启用容器查询')
  assert.ok(clientSource.includes('prefers-reduced-motion: reduce'), 'CSS 必须尊重减弱动画系统偏好')
  assert.ok(clientSource.includes('.cb-seg-has-dot::before'), '地区色点应通过伪元素渲染以保持按钮纯文本 DOM')

  for (const dead of ['const primaryButtonStyle', 'const cardStyle', 'const chipBase']) {
    assert.equal(clientSource.includes(dead), false, `已废弃旧内联样式常量应被清理：${dead}`)
  }
})

test('v3.0.0 壳层、5 大页签与嵌入式反馈面板无头渲染行为验收', async (t) => {
  const now = Date.now()
  const statuses = { cn: buildRichStatus('cn'), intl: buildRichStatus('intl') }
  const balances = {
    'acct-1': {
      available: true,
      remain: 820,
      total: 1000,
      source: 'device',
      packages: [{ name: '月度专业包', remain: 820, total: 1000, expireAt: now + 86400000 * 10 }]
    },
    'acct-2': {
      available: true,
      remain: 450,
      total: 500,
      source: 'device',
      packages: [{ name: '团队补充包', remain: 450, total: 500, expireAt: now + 86400000 * 5 }]
    }
  }
  const usagePayload = {
    retentionDays: 90,
    totals: { calls: 12, inputTokens: 18000, cacheReadTokens: 11000, outputTokens: 4500, avgDurationMs: 640 },
    perModel: statuses.cn.usage.perModel,
    buckets: [
      { key: '2026-12-09 09:00', label: '09:00', calls: 4, errorCalls: 0, inputTokens: 5000, outputTokens: 1200, avgDurationMs: 520 },
      { key: '2026-12-09 10:00', label: '10:00', calls: 8, errorCalls: 0, inputTokens: 13000, outputTokens: 3300, avgDurationMs: 700 }
    ],
    failureCodes: {},
    recentCalls: [
      { id: 'c1', at: now - 60000, model: 'alpha-model', state: 'ok', durationMs: 540, inputTokens: 1200, outputTokens: 320 }
    ]
  }
  const diagPayload = {
    entries: [
      { id: 'l1', at: now - 30000, model: 'alpha-model', state: 'ok', durationMs: 420, inputTokens: 800, outputTokens: 210 }
    ]
  }

  const harness = createHarness(async (url, opts = {}) => {
    const region = url.includes('-intl/') ? 'intl' : 'cn'
    const body = opts.body ? JSON.parse(opts.body) : null
    if (url.includes('/usage')) return { ok: true, json: async () => structuredClone(usagePayload) }
    if (url.endsWith('/diagnostics')) return { ok: true, json: async () => structuredClone(diagPayload) }
    if (url.endsWith('/actions') && (body?.action === 'quotaRead' || body?.action === 'quotaRefresh')) {
      return { ok: true, json: async () => ({ ok: true, balance: structuredClone(balances[body.accountId] || balances['acct-1']) }) }
    }
    return { ok: true, json: async () => structuredClone(statuses[region]) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  const cnPane = () => tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')
  const clickTab = async (label) => {
    const tab = cnPane().findAll((n) => n.props?.role === 'tab' && nodeText(n).includes(label))[0]
    assert.ok(tab, `应存在页签：${label}`)
    await act(async () => { tab.props.onClick() })
    await act(async () => {})
  }

  // 1. 壳层顶栏与地区切换器
  assert.ok(cnPane().findAll((n) => hasClass(n, 'cb-brand-mark')).length >= 1, '顶栏应渲染品牌 SVG 徽标')
  const versionTag = cnPane().findAll((n) => hasClass(n, 'cb-version-tag'))[0]
  assert.equal(nodeText(versionTag), `v${PLUGIN_VERSION}`, '顶栏版本胶囊应展示当前插件版本')
  const regionBtns = cnPane().findAll((n) => hasClass(n, 'cb-seg-has-dot'))
  assert.equal(regionBtns.length, 2, 'CN/INTL 地区切换器按钮应具备伪元素色点类名')

  // 2. 连接页：环境条、三分组开关与双列高级表单
  assert.ok(cnPane().findAll((n) => hasClass(n, 'cb-conn-env-bar')).length >= 1, '连接页应渲染统一环境条')
  assert.equal(cnPane().findAll((n) => hasClass(n, 'cb-group-label')).length, 3, '连接页 8 开关应划分为 3 个功能分组')
  assert.ok(cnPane().findAll((n) => hasClass(n, 'cb-form-grid')).length >= 1, '高级设置应采用 2 列响应表单网格')

  // 3. 模型页：一体化工具栏、可滚容器表与停用行保持开关不弱化
  await clickTab('模型')
  assert.ok(cnPane().findAll((n) => hasClass(n, 'cb-toolbar')).length >= 1, '模型页应渲染一体化工具栏')
  const tableWrap = cnPane().findAll((n) => hasClass(n, 'cb-table-wrap'))[0]
  assert.equal(tableWrap.props.role, 'region', '模型表容器应具备 region 语义')
  assert.equal(tableWrap.props.tabIndex, 0, '模型表容器应支持键盘滚动聚焦')
  const disabledRow = cnPane().findAll((n) => hasClass(n, 'cb-row-disabled'))[0]
  assert.ok(disabledRow, '停用模型行应标记 cb-row-disabled')
  assert.ok(disabledRow.findAll((n) => hasClass(n, 'cb-td-action')).length === 1, '停用模型行右侧开关列应标记 cb-td-action 保持清晰')

  // 4. 账号页：无外框套娃、Avatar 徽标、额度包归位右侧面板、独立其他账号卡
  await clickTab('账号')
  const acctSection = cnPane().findAll((n) => n.props?.['data-settings-group'] === 'accounts')[0]
  assert.ok(hasClass(acctSection, 'cb-section-plain'), '账号页外层应使用 cb-section-plain 消除套娃边框')
  assert.ok(acctSection.findAll((n) => hasClass(n, 'cb-avatar')).length >= 2, '当前账号与其他账号应渲染首字母头像徽标')
  const creditPanels = acctSection.findAll((n) => hasClass(n, 'cb-credit-panel'))
  assert.ok(creditPanels.some((p) => nodeText(p).includes('月度专业包')), '额度包明细应归位在 cb-credit-panel 内部')
  assert.ok(acctSection.findAll((n) => hasClass(n, 'cb-acct-list-card')).length === 1, '其他账号应收纳在独立 cb-acct-list-card 中')

  // 5. 用量页：去卡片化筛选条、矢量 SVG 趋势图即时 Hover Tooltip、零失败健康卡片、融合模型明细
  await clickTab('用量')
  assert.ok(cnPane().findAll((n) => hasClass(n, 'cb-usage-bar')).length === 1, '用量页顶部应使用轻量化筛选条')
  const chartWrap = cnPane().findAll((n) => hasClass(n, 'cb-chart-wrap'))[0]
  assert.ok(chartWrap, '有分桶数据时应渲染矢量 SVG 趋势图容器')
  const hitRects = chartWrap.findAll((n) => n.type === 'rect' && typeof n.props?.onMouseEnter === 'function')
  assert.equal(hitRects.length, 2, '每个分桶应提供交互热区')
  assert.equal(chartWrap.findAll((n) => hasClass(n, 'cb-chart-tip')).length, 0, '未悬停时不显示提示浮层')
  await act(async () => { hitRects[1].props.onMouseEnter() })
  const tip = chartWrap.findAll((n) => hasClass(n, 'cb-chart-tip'))[0]
  assert.ok(tip && nodeText(tip).includes('10:00'), '悬停柱条应立即显示对应时段 Tooltip')
  await act(async () => { chartWrap.props.onMouseLeave() })
  assert.equal(chartWrap.findAll((n) => hasClass(n, 'cb-chart-tip')).length, 0, '移出图表区后 Tooltip 应消失')
  assert.ok(nodeText(cnPane()).includes('当前范围内零失败，调用运行正常'), '零失败时应展示健康态卡片')
  assert.equal(cnPane().findAll((n) => hasClass(n, 'cb-model-usage-row')).length, 2, '融合后的模型构成卡应展示全部模型行')

  // 6. 日志页与嵌入式反馈面板：等宽网格行、无重复卡片标题、自定义上传区
  await clickTab('日志')
  assert.ok(cnPane().findAll((n) => hasClass(n, 'cb-log-list')).length >= 1, '切到日志页后应渲染单容器等宽日志列表')
  assert.ok(cnPane().findAll((n) => hasClass(n, 'cb-log-summary')).length >= 1, '日志行应采用 CSS Grid 等宽摘要行')

  const fbSection = cnPane().findAllByType('section').find((s) => !s.props?.['data-settings-group'] && nodeText(s).includes('问题反馈与取证包'))
  assert.ok(fbSection, '日志页应包含独立的问题反馈卡片')
  const openFbBtn = fbSection.findAllByType('button').find((b) => nodeText(b) === '展开反馈打包器')
  assert.ok(openFbBtn, '问题反馈卡片应提供展开按钮')
  await act(async () => { openFbBtn.props.onClick() })
  await act(async () => {})
  assert.equal(fbSection.findAll((n) => hasClass(n, 'cb-card-hd')).length, 1, '嵌入式反馈面板展开后不应重复渲染第二个 SectionHeading')
  assert.ok(fbSection.findAll((n) => hasClass(n, 'cb-tier-legend')).length === 1, '反馈面板应渲染水平分层图例')
  assert.ok(fbSection.findAll((n) => hasClass(n, 'cb-dropzone')).length >= 1, '反馈面板应渲染自定义上传拖拽区')
})
