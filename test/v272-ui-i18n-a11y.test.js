import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import vm from 'node:vm'
import React from 'react'
import renderer from './helpers/react-test-dom.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'

const ROOT = path.resolve(import.meta.dirname, '..')

async function loadClientRuntime({ cryptoOverride } = {}) {
  const src = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  const registered = { main: null, launcher: null, locales: {} }
  const ctx = {
    effect: (fn) => { fn() },
    locale: {
      register: (ns, data) => { registered.locales[ns] = data; return () => {} },
      bind: (ns) => (key) => registered.locales[ns]?.zh?.[key] ?? key
    },
    configForms: {
      get: () => {
        const snap = { status: 'ready', writable: true, revision: 1, value: { logLevel: 'info', imageBase64: true } }
        return {
          subscribe: () => () => {},
          getSnapshot: () => snap,
          mutate: async () => true
        }
      },
      whileServed: (_ids, fn) => fn()
    },
    layout: { selectPanel: () => {}, panelInfo: { getSnapshot: () => ({ activePanelId: null }) } },
    slots: {
      inject: (_name, fn) => fn(),
      register: (meta, comp) => {
        if (meta.name === 'main') registered.main = { meta, comp }
        if (meta.name === 'plugins.row.config' && !registered.launcher) registered.launcher = { meta, comp }
        return () => {}
      }
    }
  }
  const moduleObj = { exports: {} }
  const sandbox = {
    React,
    URL,
    URLSearchParams,
    Blob,
    TextEncoder,
    Uint8Array,
    Uint32Array,
    DataView,
    ArrayBuffer,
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
    Error,
    Promise,
    setTimeout,
    clearTimeout,
    AbortController,
    crypto: cryptoOverride === undefined ? globalThis.crypto : cryptoOverride,
    navigator: { clipboard: { writeText: async () => {} }, userAgent: 'test', language: 'zh-CN' },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    define: (deps, factory) => {
      const args = deps.map((d) => (d === 'react' ? React : d === 'exports' ? moduleObj.exports : d === 'module' ? moduleObj : {}))
      factory(...args)
    },
    __ModuleLoader__: {
      load: (def) => {
        if (typeof def?.factory === 'function') {
          moduleObj.exports = def.factory((n) => (n === 'react' ? React : {}))
        }
      }
    },
    module: moduleObj,
    exports: moduleObj.exports
  }
  sandbox.globalThis = sandbox
  sandbox.window = sandbox
  vm.createContext(sandbox)
  vm.runInContext(src, sandbox)
  moduleObj.exports.apply(ctx)
  return { exports: moduleObj.exports, registered, sandbox }
}

const textOf = (node) => {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children || []).map(textOf).join('')
}

test('v2.7.2: 反馈包在无 crypto.subtle / randomUUID 的非安全上下文下降级计算标准 SHA-256 摘要', async () => {
  const { exports } = await loadClientRuntime({ cryptoOverride: {} })
  const kit = exports.createFeedbackKit()
  const pngBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137])
  const prepared = await kit.prepare({
    form: { title: '测试标题足够长度验证', actual: '这是一个足够长度的问题实际现象描述用于触发降级校验' },
    pictures: [{ bytes: pngBytes }],
    report: { schemaVersion: 1, region: 'cn', entries: [] },
    region: 'cn',
    status: { pluginVersion: PLUGIN_VERSION },
    config: {},
    browser: { userAgent: 'ua', language: 'zh-CN', timezone: 'Asia/Shanghai', utcOffset: '-480' }
  })
  assert.ok(prepared.manifest.reportId.length > 0)
  for (const entry of prepared.manifest.files) {
    const file = prepared.files.find((f) => f.name === entry.path)
    const raw = typeof file.data === 'string' ? Buffer.from(file.data, 'utf8') : Buffer.from(file.data)
    const expected = createHash('sha256').update(raw).digest('hex')
    assert.equal(entry.sha256, expected, `纯 JS SHA-256 降级必须与 Node createHash 逐字节一致：${entry.path}`)
  }
})

test('v2.7.2: ModelsTab 支持点击「状态列」降序将已停用模型置顶，并支持跨启停组全局排序', async (t) => {
  const statusPayload = {
    provider: 'codebuddy-cli-cn',
    pluginVersion: PLUGIN_VERSION,
    activeCalls: 0,
    cliCheck: { state: 'available', path: 'C:\\Users\\Alice\\cli\\codebuddy.cmd', version: '2.65.0', checkedAt: Date.now() },
    setup: { state: 'idle' },
    catalog: {
      state: 'ready',
      currentModelId: 'm-enabled',
      models: [
        { id: 'm-enabled', name: 'Alpha', multiplier: 2, contextWindow: 100000, supportsImages: true, supportsReasoning: true, efforts: [] },
        { id: 'm-disabled', name: 'Beta', multiplier: 0.5, contextWindow: 200000, supportsImages: false, supportsReasoning: false, efforts: [] }
      ]
    },
    modelPreferences: { hidden: ['m-disabled'] },
    accounts: { supported: true, selectedId: null, accounts: [], defaultLogin: { present: false, code: 'CLI_CREDENTIAL_MISSING' }, defaultUsage: { calls: 2, inputTokens: 10, outputTokens: 5 } },
    usage: { calls: 99, inputTokens: 1000, outputTokens: 500, recentCalls: [], perModel: [], recentFailures: [] },
    logs: { entries: 0, failures: 0, samples: 0, requestSamples: 0 }
  }
  const { registered, sandbox } = await loadClientRuntime()
  sandbox.fetch = async (url) => ({ ok: true, json: async () => (url.includes('/status') ? statusPayload : { entries: [] }) })

  let tree
  t.after(async () => { if (tree) await renderer.act(async () => { tree.unmount() }) })
  await renderer.act(async () => {
    tree = renderer.create(React.createElement(registered.main.comp, registered.main.meta.inject()))
    await new Promise((r) => setTimeout(r, 20))
  })

  // 切换到模型目录页签
  const tabs = tree.root.findAllByProps({ role: 'tab' })
  assert.equal(tabs.every((btn) => btn.props['aria-pressed'] === undefined), true, 'role=tab 不应再带非法 aria-pressed 属性')
  assert.equal(tabs[0].props.tabIndex, 0, '激活 tab 应为 tabIndex=0')
  assert.equal(tabs[1].props.tabIndex, -1, '非激活 tab 应为 roving tabIndex=-1')

  await renderer.act(async () => { tabs[1].props.onClick() })
  const rowsBefore = tree.root.findAllByType('tbody')[0].findAllByType('tr').map((tr) => textOf(tr))
  assert.ok(rowsBefore[0].includes('Alpha'), '默认排序已启用模型 Alpha 排在前面')

  // 点击「状态」列头第一次（升序）再点击第二次（降序，已停用置顶）
  const stateHeaderBtn = tree.root.findAllByType('th').map((th) => th.findAllByType('button')[0]).filter(Boolean).find((b) => textOf(b).includes('状态'))
  assert.ok(stateHeaderBtn, '应找到状态列排序按钮')
  await renderer.act(async () => { stateHeaderBtn.props.onClick() })
  await renderer.act(async () => { stateHeaderBtn.props.onClick() })
  const rowsDesc = tree.root.findAllByType('tbody')[0].findAllByType('tr').map((tr) => textOf(tr))
  assert.ok(rowsDesc[0].includes('Beta'), '状态列降序后已停用模型 Beta 必须置顶')

  // 点击「倍率」列头升序，跨启停组按 0.5 < 2 排序
  const multHeaderBtn = tree.root.findAllByType('th').map((th) => th.findAllByType('button')[0]).filter(Boolean).find((b) => textOf(b).includes('倍率'))
  await renderer.act(async () => { multHeaderBtn.props.onClick() })
  const rowsMult = tree.root.findAllByType('tbody')[0].findAllByType('tr').map((tr) => textOf(tr))
  assert.ok(rowsMult[0].includes('Beta'), '点击倍率列应跨启停组将低倍率 Beta 排在前面')

  // 校验 ConnectionTab 可执行路径 title 已脱敏且保留盘符与目录结构
  const cliCode = tree.root.findAllByType('code').find((c) => typeof c.props.title === 'string' && c.props.title.includes('<user>'))
  assert.ok(cliCode, 'CLI 路径悬停 title 应展示脱敏后的完整路径')
  assert.equal(cliCode.props.title.includes('Alice'), false)
})

test('v2.7.2: 未登录独立账号保留名称与重命名入口、重命名失败保留草稿，且默认账号展示独立 defaultUsage', async (t) => {
  const statusPayload = {
    provider: 'codebuddy-cli-cn',
    pluginVersion: PLUGIN_VERSION,
    activeCalls: 0,
    cliCheck: { state: 'available', path: 'C:\\cli\\codebuddy.cmd', version: '2.65.0', checkedAt: Date.now() },
    setup: { state: 'idle' },
    catalog: { state: 'ready', models: [] },
    modelPreferences: { hidden: [] },
    accounts: {
      supported: true,
      selectedId: '11111111-1111-4111-8111-111111111111',
      defaultLogin: { present: false, code: 'CLI_CREDENTIAL_MISSING' },
      defaultUsage: { calls: 3, inputTokens: 30, outputTokens: 15 },
      accounts: [{
        id: '11111111-1111-4111-8111-111111111111',
        label: '未登录工作号',
        selected: true,
        credentialsPresent: false,
        pathError: false,
        activeCalls: 0,
        identity: null,
        identityCode: 'CLI_CREDENTIAL_MISSING',
        usage: { calls: 0, inputTokens: 0, outputTokens: 0 }
      }]
    },
    usage: { calls: 88, inputTokens: 880, outputTokens: 440, recentCalls: [], perModel: [], recentFailures: [] },
    logs: { entries: 0, failures: 0, samples: 0, requestSamples: 0 }
  }
  const { registered, sandbox } = await loadClientRuntime()
  sandbox.fetch = async (url, init) => {
    if (url.includes('/accounts') && init?.method === 'POST') {
      return { ok: false, json: async () => ({ error: 'ACCOUNT_LABEL_INVALID', message: '名称非法' }) }
    }
    return { ok: true, json: async () => (url.includes('/status') ? statusPayload : { ok: false, balance: { available: false } }) }
  }

  let tree
  t.after(async () => { if (tree) await renderer.act(async () => { tree.unmount() }) })
  await renderer.act(async () => {
    tree = renderer.create(React.createElement(registered.main.comp, registered.main.meta.inject()))
    await new Promise((r) => setTimeout(r, 20))
  })

  const tabs = tree.root.findAllByProps({ role: 'tab' })
  await renderer.act(async () => { tabs[2].props.onClick() }) // 切到账号页

  const pageText = textOf(tree.toJSON())
  assert.ok(pageText.includes('未登录工作号'), '选中未登录独立账号时仍必须展示账号备注名')
  const renameBtn = tree.root.findAllByType('button').find((b) => textOf(b) === '改备注')
  assert.ok(renameBtn, '选中未登录独立账号时必须保留改备注按钮')

  await renderer.act(async () => { renameBtn.props.onClick() })
  const input = tree.root.findAllByType('input').find((i) => i.props['aria-label'] === '账号备注')
  assert.ok(input)
  await renderer.act(async () => { input.props.onChange({ target: { value: '草稿新名称' } }) })
  const saveBtn = tree.root.findAllByType('button').find((b) => textOf(b) === '保存')
  await renderer.act(async () => { await saveBtn.props.onClick() })

  // 服务端拒绝改名后，内联编辑框与用户输入草稿必须保留
  const inputAfterFail = tree.root.findAllByType('input').find((i) => i.props['aria-label'] === '账号备注')
  assert.ok(inputAfterFail, '重命名失败后不得关闭内联编辑框')
  assert.equal(inputAfterFail.props.value, '草稿新名称')
})

test('v2.7.2: 词表纠偏、死键清理、文档同步与源码契约校验', async () => {
  const cnZh = JSON.parse(await readFile(path.join(ROOT, 'locales/cn.zh.json'), 'utf8'))
  const cnEn = JSON.parse(await readFile(path.join(ROOT, 'locales/cn.en.json'), 'utf8'))
  const fbZh = JSON.parse(await readFile(path.join(ROOT, 'locales/feedback.zh.json'), 'utf8'))
  const fbEn = JSON.parse(await readFile(path.join(ROOT, 'locales/feedback.en.json'), 'utf8'))

  assert.equal(cnZh.copied, '已复制')
  assert.equal(cnEn.copied, 'Copied')
  assert.equal(cnZh.copiedLoginCommand, '已复制登录命令')
  assert.equal(cnEn.copiedLoginCommand, 'Sign-in command copied')
  assert.ok(cnZh.noMatchingLogs && cnEn.noMatchingLogs)
  assert.ok(cnZh.closeNotice && cnEn.closeNotice)
  assert.ok(cnZh.noticeDetail.includes('{classification}') && !cnZh.noticeDetail.includes('{kind}'))
  assert.ok(cnEn.noticeDetail.includes('{classification}') && !cnEn.noticeDetail.includes('{kind}'))
  assert.ok(cnZh.accountGuideErrors.includes('ACCOUNT_MODEL_INVALID') && !cnZh.accountGuideErrors.includes('ACCOUNT_MODEL_REQUIRED'))
  for (const dead of ['feedbackBasics', 'feedbackStory', 'feedbackEvidence']) {
    assert.equal(Object.hasOwn(fbZh, dead), false, `feedback.zh.json 不应残留死键 ${dead}`)
    assert.equal(Object.hasOwn(fbEn, dead), false, `feedback.en.json 不应残留死键 ${dead}`)
  }
  assert.equal(fbZh.feedbackReviewStep.startsWith('4.'), false)
  assert.equal(fbEn.feedbackReviewStep.startsWith('4.'), false)

  // 文档同步校验
  const readmeZh = await readFile(path.join(ROOT, 'README.md'), 'utf8')
  const readmeEn = await readFile(path.join(ROOT, 'README.en.md'), 'utf8')
  const migrateZh = await readFile(path.join(ROOT, 'docs/安装与迁移.md'), 'utf8')
  assert.ok(readmeZh.includes('5 格用量总览') && !readmeZh.includes('6 格用量总览'))
  assert.ok(readmeEn.includes('5-up summary') && !readmeEn.includes('6-up summary'))
  assert.ok(migrateZh.includes('默认不自动轮换账号'))

  // SettingsLauncher 调用 useScopedStyles；UsageTab / LogsTab / 50-entry 均带超时与 CSV 安全时间戳保护
  const primSrc = await readFile(path.join(ROOT, 'src/client/20-primitives.js'), 'utf8')
  assert.match(primSrc, /function SettingsLauncher\([^)]*\)\s*\{\s*useScopedStyles\(\)/u)
  const usageSrc = await readFile(path.join(ROOT, 'src/client/44-tab-usage.js'), 'utf8')
  assert.ok(usageSrc.includes('Number.isFinite(ts)'))
  assert.ok(usageSrc.includes('Math.max(Number(r.inputTokens) || 0, Number(r.cacheReadTokens) || 0)'))
})
