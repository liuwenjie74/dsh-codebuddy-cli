import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFile, writeFile, mkdtemp, mkdir, cp, rm, symlink } from 'node:fs/promises'
import { webcrypto } from 'node:crypto'
import React from 'react'
import renderer, { act } from 'react-test-renderer'
import { PLUGIN_VERSION } from '../lib/shared/version.js'
import { assembleClientBundle } from '../scripts/build-client.mjs'

const clientBundleSource = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

// 构造接近真实浏览器的 DOM/Web API 沙箱，用于挂载完整的统一设置页及其子页签
function createUiHarness(fetchHandler, extraGlobals = {}) {
  let api = null
  const windowListeners = new Map()
  const docListeners = new Map()
  const downloads = []
  const abortedUrls = []

  class TrackedAbortController {
    constructor() {
      this.signal = {
        aborted: false,
        _listeners: [],
        addEventListener(type, fn) {
          if (type === 'abort') this._listeners.push(fn)
        },
        removeEventListener(type, fn) {
          this._listeners = this._listeners.filter((x) => x !== fn)
        }
      }
    }
    abort() {
      if (this.signal.aborted) return
      this.signal.aborted = true
      if (this._url) abortedUrls.push(this._url)
      for (const fn of [...this.signal._listeners]) fn()
    }
  }

  const wrappedFetch = async (url, init = {}) => {
    if (init?.signal && typeof init.signal === 'object') {
      // 关联所属 URL 以便观察是否发生非预期 abort
      for (const prop of Object.keys(init)) { void prop }
    }
    return fetchHandler(url, init)
  }

  const sandbox = vmCreate({
    React,
    TextEncoder,
    TextDecoder,
    URLSearchParams,
    Blob,
    crypto: webcrypto,
    Intl,
    URL: { createObjectURL: () => 'blob:v270-test', revokeObjectURL() {} },
    AbortController: TrackedAbortController,
    setTimeout: (fn, ms) => { const timer = setTimeout(fn, ms); if (timer.unref) timer.unref(); return timer },
    clearTimeout,
    setInterval: (fn, ms) => { const timer = setInterval(fn, ms); if (timer.unref) timer.unref(); return timer },
    clearInterval,
    navigator: { userAgent: 'v270-test-browser', language: 'zh-CN', clipboard: { writeText: async () => {} } },
    document: {
      hidden: false,
      visibilityState: 'visible',
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById: () => null,
      querySelector: () => null,
      createElement: () => ({ click() { downloads.push(this.download) }, remove() {}, style: {}, dataset: {} }),
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, new Set())
        docListeners.get(type).add(fn)
      },
      removeEventListener(type, fn) {
        docListeners.get(type)?.delete(fn)
      }
    },
    window: {
      __ModuleLoader__: { load(m) { api = m.factory(() => React) } },
      addEventListener(type, fn) {
        if (!windowListeners.has(type)) windowListeners.set(type, new Set())
        windowListeners.get(type).add(fn)
      },
      removeEventListener(type, fn) {
        windowListeners.get(type)?.delete(fn)
      }
    },
    fetch: wrappedFetch,
    ...extraGlobals
  })

  // 在 Wrapped AbortController 未显式挂载 _url 时也可通过 fetchHandler 的 signal 捕获记录
  sandbox.fetch = async (url, init = {}) => {
    if (init?.signal) {
      init.signal.addEventListener('abort', () => abortedUrls.push(String(url)))
    }
    return fetchHandler(url, init)
  }

  vmRun(clientBundleSource, sandbox)

  const dictionaries = {}
  const forms = Object.fromEntries(['cn', 'intl'].map((region) => {
    let snapshot = {
      status: 'ready',
      writable: true,
      revision: 1,
      value: { cliPath: '', configDir: region + '-dir', model: '', effort: '', timeoutMs: 180000, logLevel: 'info' }
    }
    const listeners = new Set()
    return [region, {
      getSnapshot: () => snapshot,
      subscribe: (f) => { listeners.add(f); return () => listeners.delete(f) },
      async mutate(ops, revision) {
        assert.equal(revision, snapshot.revision)
        snapshot = { ...snapshot, value: { ...snapshot.value }, revision: revision + 1 }
        for (const op of ops) snapshot.value[op.path[0]] = op.value
        listeners.forEach((f) => f())
      }
    }]
  }))

  let page = null
  let props = null
  const ctx = {
    effect: (fn) => fn(),
    locale: {
      register: (ns, v) => { dictionaries[ns] = v; return () => {} },
      bind: (ns) => (key) => dictionaries[ns]?.zh?.[key] ?? key
    },
    configForms: { get: (ns) => forms[ns.endsWith('intl') ? 'intl' : 'cn'], whileServed: (_ns, fn) => fn() },
    layout: { selectPanel() {}, panelInfo: { getSnapshot: () => ({ activePanelId: null }) } },
    slots: {
      inject: (_name, fn) => fn(),
      register(options, component) {
        if (options.name === 'main') { page = component; props = options.inject() }
        return () => {}
      }
    }
  }
  api.apply(ctx)

  return {
    api,
    page,
    props,
    dictionaries,
    forms,
    downloads,
    abortedUrls,
    emitFocus: () => {
      for (const fn of [...(windowListeners.get('focus') ?? [])]) fn()
    },
    emitVisibility: () => {
      for (const fn of [...(docListeners.get('visibilitychange') ?? [])]) fn()
    }
  }
}

import vm from 'node:vm'
function vmCreate(obj) { return vm.createContext(obj) }
function vmRun(code, ctx) { return vm.runInContext(code, ctx) }

// 递归提取 react-test-renderer 节点树的纯文本内容，避免 Fiber 循环引用导致 JSON.stringify 报错
function nodeText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join(' ')
  if (Array.isArray(node.children)) return node.children.map(nodeText).join(' ')
  return ''
}

function baseStatus(region, overrides = {}) {
  return {
    status: 'ready',
    provider: 'codebuddy-cli-' + region,
    pluginVersion: PLUGIN_VERSION,
    timeoutMs: 180000,
    activeCalls: 0,
    installationGuide: region === 'intl' ? 'https://www.codebuddy.ai/docs/cli/quickstart' : 'https://www.codebuddy.cn/docs/cli/installation',
    cliCheck: { state: 'available', version: '2.185.0', path: '/usr/local/bin/codebuddy', checkedAt: 1793232000000 },
    setup: { state: 'idle' },
    usage: { calls: 3, inputTokens: 1200, cacheReadTokens: 400, outputTokens: 300, recentFailures: [], perModel: [] },
    catalog: {
      state: 'ready',
      fetchedAt: 1793232000000,
      models: [
        { id: 'alpha-model', name: 'Alpha', multiplier: 0.5, efforts: [{ id: 'high', name: 'High' }], supportsImages: true, supportsReasoning: true, contextWindow: 128000 },
        { id: 'beta-model', name: 'Beta', multiplier: 2.0, efforts: [], supportsImages: false, supportsReasoning: false, contextWindow: 64000 }
      ]
    },
    modelPreferences: { hidden: [] },
    accounts: { supported: true, selectedId: null, accounts: [] },
    logs: { entries: 2, failures: 0, samples: 0, requestSamples: 0, captureArmed: false },
    ...overrides
  }
}

test('ConnectionTab 消费服务端 installationGuide 并渲染 setup.installDiagnostics 诊断细节', async (t) => {
  const customGuideUrl = 'https://www.codebuddy.ai/docs/cli/custom-quickstart-v270'
  const statuses = {
    cn: baseStatus('cn', {
      installationGuide: 'https://www.codebuddy.cn/docs/cli/custom-install',
      setup: {
        state: 'error',
        code: 'CLI_INSTALL_FAILED',
        message: '自动安装脚本执行失败',
        installDiagnostics: { npmErrorCode: 'NPM_TIMEOUT', scriptErrorCode: 'REMOTE_SCRIPT_DISABLED' }
      }
    }),
    intl: baseStatus('intl', { installationGuide: customGuideUrl })
  }

  const harness = createUiHarness(async (url, opts = {}) => {
    const region = url.includes('-intl/') ? 'intl' : 'cn'
    const body = opts.body ? JSON.parse(opts.body) : null
    if (url.endsWith('/actions') && body?.action === 'setup') {
      return { ok: true, json: async () => structuredClone(statuses[region]) }
    }
    return { ok: true, json: async () => structuredClone(statuses[region]) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  const cnPane = tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')
  const diagBox = cnPane.findAll((n) => n.props?.['data-setup-diagnostics'] === '1')[0]
  assert.ok(diagBox, '安装处于 error 态且含 installDiagnostics 时应渲染诊断提示框')
  const diagText = nodeText(diagBox)
  assert.match(diagText, /NPM_TIMEOUT/)
  assert.match(diagText, /REMOTE_SCRIPT_DISABLED/)

  // 切换到国际版区域触发 /intl/status 拉取，确认国际版安装指南链接优先读取服务端下发 URL
  const regionGroup = tree.root.findAll((n) => n.props?.role === 'group' && n.props?.['aria-label'] === '配置区域')[0]
  const intlSwitchBtn = regionGroup.findAllByType('button').find((n) => nodeText(n) === '国际版')
  await act(async () => { intlSwitchBtn.props.onClick() })
  await act(async () => {})
  const intlPane = tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'intl')
  const links = intlPane.findAllByType('a').map((n) => n.props.href)
  assert.ok(links.includes(customGuideUrl), '国际版安装指南链接应优先采用服务端返回的 installationGuide')

  // 切回国内版并点击一键配置触发 setup 错误通知时，alert Toast 内也必须带上 npm/script 诊断码
  const cnSwitchBtn = regionGroup.findAllByType('button').find((n) => nodeText(n) === '国内版')
  await act(async () => { cnSwitchBtn.props.onClick() })
  const setupBtn = cnPane.findAllByType('button').find((n) => n.children.join('') === '一键配置 CLI')
  await act(async () => { await setupBtn.props.onClick() })
  const toast = cnPane.findAll((n) => n.props?.role === 'alert' && nodeText(n).includes('NPM_TIMEOUT'))[0]
  assert.ok(toast, '点击 setup 失败后 Toast 应展示 installDiagnostics 详情')
})

test('addAccount 优先读取服务端 addedAccountId，不因 label 规范化失配；状态轮询不因 action 变动中止', async (t) => {
  const calls = []
  const statuses = {
    cn: baseStatus('cn'),
    intl: baseStatus('intl')
  }

  const harness = createUiHarness(async (url, opts = {}) => {
    const region = url.includes('-intl/') ? 'intl' : 'cn'
    const body = opts.body ? JSON.parse(opts.body) : null
    calls.push({ url, region, body })
    if (url.endsWith('/accounts') && body?.action === 'add') {
      // 刻意返回与提交 label 不同的规范化别名，验证前端依赖 addedAccountId 而非字符串匹配
      const addedId = 'server-assigned-uuid-270'
      statuses[region].accounts.accounts.push({ id: addedId, label: '规范化后的服务器标签', credentialsPresent: false })
      return { ok: true, json: async () => ({ ...structuredClone(statuses[region]), addedAccountId: addedId }) }
    }
    if (url.endsWith('/accounts') && body?.action === 'prepareLogin') {
      const target = statuses[region].accounts.accounts.find((x) => x.id === body.id)
      if (target) target.loginCommand = `codebuddy --login ${body.id}`
    }
    return { ok: true, json: async () => structuredClone(statuses[region]) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  const cnPane = tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')
  const addBtn = cnPane.findAllByType('button').find((n) => n.children.join('') === '新增账号')
  await act(async () => { await addBtn.props.onClick() })

  const prepareCall = calls.findLast((c) => c.body?.action === 'prepareLogin')
  assert.equal(prepareCall?.body?.id, 'server-assigned-uuid-270', 'addAccount 应使用服务端返回的 addedAccountId 发起 prepareLogin')

  // 操作期间与完成后，不应出现因 action 变化导致 /status 请求被 abort 的情况
  const statusAborts = harness.abortedUrls.filter((u) => u.endsWith('/status'))
  assert.equal(statusAborts.length, 0, 'action 切换过程不应频繁重建主 /status 轮询或中断在途请求')

  // 同时验证实际渲染出的账号指南折叠区不含误渲染的 accountRemoved 文案
  const guideSummary = cnPane.findAllByType('summary').find((n) => nodeText(n).includes('多账号使用指南'))
  assert.ok(guideSummary, '应找到多账号使用指南折叠标题')
  assert.equal(nodeText(guideSummary.parent).includes('已移除该账号'), false)
})

test('useRegionReadiness 对单区域用户应用冷却节流，避免快速切屏反复刷 /intl/status', async (t) => {
  const intlProbeCalls = []
  const harness = createUiHarness(async (url) => {
    if (url.includes('-intl/status')) {
      intlProbeCalls.push(Date.now())
      return { ok: false, status: 404, json: async () => ({ error: 'not-enabled' }) }
    }
    return { ok: true, json: async () => structuredClone(baseStatus('cn')) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  // 让有界重试阶段跑完或至少记录初始探活次数后，连续模拟 focus/visibilitychange
  const beforeFocusCount = intlProbeCalls.length
  assert.ok(beforeFocusCount >= 1)

  // 快速连续触发 5 次 focus 与 visibilitychange
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      harness.emitFocus()
      harness.emitVisibility()
    })
  }
  const afterFocusDelta = intlProbeCalls.length - beforeFocusCount
  // 由于 retries 尚未耗尽时会重置一次或冷却后拦住，确认绝不会按 10 次每次累加爆炸
  assert.ok(afterFocusDelta <= 6, `快速焦点切换后的探测增量 (${afterFocusDelta}) 应受到节流约束`)
})

test('ModelsTab、UsageTab 与 LogsTab（含 IssueFeedback 附件稳定 key）完整渲染与交互', async (t) => {
  const statuses = {
    cn: baseStatus('cn', {
      usage: {
        calls: 4,
        inputTokens: 2000,
        cacheReadTokens: 1000,
        outputTokens: 500,
        recentFailures: [{ id: 'fail-1', model: 'alpha-model', errorCode: 'TOOL_CALL_INVALID', errorMessage: 'bad args', at: 1793232000000 }],
        perModel: [{ model: 'alpha-model', calls: 4, inputTokens: 2000, cacheReadTokens: 1000, outputTokens: 500 }]
      }
    }),
    intl: baseStatus('intl')
  }

  const harness = createUiHarness(async (url) => {
    if (url.includes('/usage')) {
      return {
        ok: true,
        json: async () => ({
          retentionDays: 90,
          totals: { calls: 4, okCalls: 3, errorCalls: 1, inputTokens: 2000, cacheReadTokens: 1000, outputTokens: 500 },
          perModel: [{ model: 'alpha-model', calls: 4, inputTokens: 2000, cacheReadTokens: 1000, outputTokens: 500 }],
          buckets: [{ key: 'today', label: '今日', calls: 4, errorCalls: 1, inputTokens: 2000, outputTokens: 500, avgDurationMs: 1200 }],
          failures: [{ errorCode: 'TOOL_CALL_INVALID', count: 1 }],
          recentCalls: [{ id: 'c1', model: 'alpha-model', state: 'ok', durationMs: 900, inputTokens: 500, outputTokens: 100, at: 1793232000000 }],
          availableModels: ['alpha-model', 'beta-model']
        })
      }
    }
    if (url.includes('/diagnostics')) {
      return { ok: true, json: async () => ({ region: 'cn', provider: 'codebuddy-cli-cn', entries: [{ id: 'e1', model: 'alpha-model', state: 'ok', at: 1793232000000 }] }) }
    }
    return { ok: true, json: async () => structuredClone(statuses.cn) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  t.after(() => act(() => tree.unmount()))
  await act(async () => {})

  const cnPane = tree.root.findAllByType('div').find((n) => n.props['data-region'] === 'cn')
  const tabBtns = cnPane.findAll((n) => n.type === 'button' && n.props.role === 'tab')

  // 1) 切到模型目录页签并验证搜索筛选（仅检索 ModelsTab 的 tbody，避免误检 ConnectionTab 折叠下拉框）
  await act(async () => { tabBtns[1].props.onClick() })
  const modelsSection = cnPane.find((n) => n.props?.['data-settings-group'] === 'models')
  const searchInput = modelsSection.findAllByType('input').find((n) => n.props.type === 'search' && n.props.placeholder === '搜索模型名称或 ID')
  await act(async () => { searchInput.props.onChange({ target: { value: 'alpha' } }) })
  const modelsTbodyText = nodeText(modelsSection.findByType('tbody'))
  assert.ok(modelsTbodyText.includes('alpha-model'))
  assert.equal(modelsTbodyText.includes('beta-model'), false)

  // 2) 切到用量看板页签并验证 TOOL_CALL_INVALID 中文错误指引渲染
  await act(async () => { tabBtns[3].props.onClick() })
  await act(async () => {})
  const usageText = JSON.stringify(tree.toJSON())
  assert.match(usageText, /TOOL_CALL_INVALID/)
  assert.match(usageText, /工具调用格式无效/)

  // 3) 切到日志与取证页签，展开反馈工具并测试多附件添加/删除（验证 key 稳定性与无崩溃）
  await act(async () => { tabBtns[4].props.onClick() })
  await act(async () => {})
  const openLabel = harness.dictionaries['settings.codebuddy-cli'].zh.openFeedbackTool
  const openFbBtn = cnPane.findAllByType('button').find((n) => nodeText(n) === openLabel)
  assert.ok(openFbBtn, '应找到展开反馈打包器按钮')
  await act(async () => { openFbBtn.props.onClick() })
  const attInput = cnPane.findAllByType('input').find((n) => n.props.accept === '.txt,.md,.json,.log')
  const makeTextFile = (name, body) => ({
    name,
    size: body.length,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer
  })
  await act(async () => {
    await attInput.props.onChange({ target: { files: [makeTextFile('a.txt', 'first note'), makeTextFile('b.log', 'second note')], value: '' } })
  })
  const attNodes = cnPane.findAll((n) => n.type === 'summary' && /^context-\d+\.txt$/.test(n.children.join('')))
  assert.equal(attNodes.length, 2, '应挂载两个补充文本附件')
  // 删除第一个附件，确保第二个保留且无重渲染索引错位
  const firstDivKeyBefore = attNodes[0].parent.parent._fiber?.key
  const secondDivKeyBefore = attNodes[1].parent.parent._fiber?.key
  assert.ok(firstDivKeyBefore && secondDivKeyBefore && firstDivKeyBefore !== secondDivKeyBefore, '附件列表应使用稳定唯一 key 而非数组下标')
  assert.ok(!/^\d+$/.test(String(secondDivKeyBefore)), '附件 key 不应是数字索引')
  const removeFirstBtn = attNodes[0].parent.parent.findByType('button')
  await act(async () => { removeFirstBtn.props.onClick() })
  const remainingAtt = cnPane.findAll((n) => n.type === 'summary' && /^context-\d+\.txt$/.test(n.children.join('')))
  assert.equal(remainingAtt.length, 1)
  assert.equal(remainingAtt[0].parent.parent._fiber?.key, secondDivKeyBefore, '移除首项后剩余附件的 key 应保持不变')
})

test('scripts/build-client 与 build-client-locales 构建产物与 locales 严格一致', async () => {
  const assembled = await assembleClientBundle()
  const onDisk = (await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')).replace(/\r\n/gu, '\n')
  assert.equal(onDisk, assembled, 'lib/client.js 必须与 assembleClientBundle() 输出完全一致')

  for (const script of ['scripts/build-client.mjs', 'scripts/build-client-locales.mjs', 'scripts/check-locales.mjs', 'scripts/check-links.mjs']) {
    const args = script.startsWith('scripts/build-client') ? [script, '--check'] : [script]
    const res = spawnSync(process.execPath, args, { cwd: process.cwd(), encoding: 'utf8' })
    assert.equal(res.status, 0, `${script} 应返回 0，实际 stderr: ${res.stderr}`)
  }
})

test('scripts/sync-version.mjs 精确更新插件上下文版本且跳过围栏代码块与第三方版本；scripts/release.mjs --dry-run 全流程隔离演练', async (t) => {
  const sandboxRepo = await mkdtemp(path.join(tmpdir(), 'dsh-v270-release-dry-'))
  t.after(() => rm(sandboxRepo, { recursive: true, force: true }))

  // 复制构建、同步、发布与词表所需最小文件集，test/ 放单条轻量冒烟测试避免递归调用真实全套 test/
  await cp(path.join(process.cwd(), 'scripts'), path.join(sandboxRepo, 'scripts'), { recursive: true })
  await cp(path.join(process.cwd(), 'locales'), path.join(sandboxRepo, 'locales'), { recursive: true })
  await cp(path.join(process.cwd(), 'docs'), path.join(sandboxRepo, 'docs'), { recursive: true })
  await cp(path.join(process.cwd(), 'src'), path.join(sandboxRepo, 'src'), { recursive: true })
  await mkdir(path.join(sandboxRepo, 'lib', 'shared'), { recursive: true })
  await mkdir(path.join(sandboxRepo, 'test'), { recursive: true })

  for (const relFile of ['package.json', 'LICENSE', 'eslint.config.js', 'README.md', 'README.en.md', 'lib/client.js', 'lib/shared/version.js', 'lib/shared/cli-version.js', 'lib/shared/atomic-fs.js', 'lib/shared/redact.js']) {
    await cp(path.join(process.cwd(), relFile), path.join(sandboxRepo, relFile))
  }
  // 写入仅含当前目标版本小节的 CHANGELOG 夹具，避免历史版本里的测试文件链接引发 check-links 缺失误报
  await writeFile(path.join(sandboxRepo, 'CHANGELOG.md'), `# Changelog\n\n## ${PLUGIN_VERSION} - 2026-12-08\n\n- Dry-run release test fixture.\n`, 'utf8')
  await writeFile(path.join(sandboxRepo, 'docs', 'CHANGELOG-archive.md'), '# Archive Fixture\n', 'utf8')
  await writeFile(path.join(sandboxRepo, '.gitignore'), 'node_modules/\nreleases/\n', 'utf8')
  await symlink(path.join(process.cwd(), 'node_modules'), path.join(sandboxRepo, 'node_modules'), 'junction')
  await writeFile(path.join(sandboxRepo, 'test', 'smoke.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('smoke', () => { assert.ok(true) })\n", 'utf8')

  // 运行 sync-version.mjs --check：校验文档插件上下文与围栏跳过
  const git = (args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: sandboxRepo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git(['init'])
  git(['checkout', '-b', 'main'])
  const migrateDoc = path.join(sandboxRepo, 'docs', '安装与迁移.md')
  const origMigrate = await readFile(migrateDoc, 'utf8')
  await writeFile(migrateDoc, origMigrate + '\n补充示例：Node 22.19.0 环境说明\n```bash\ndsh-codebuddy-cli-0.0.1.tgz\n```\n', 'utf8')
  // 将临时 package.json 改回仅测试 docs/安装与迁移.md（sync-version 不报残留在 docs/ 的非围栏第三方版本或围栏版本）
  const syncRes = spawnSync(process.execPath, ['scripts/sync-version.mjs'], { cwd: sandboxRepo, encoding: 'utf8' })
  assert.equal(syncRes.status, 0, `sync-version 应正常完成，输出: ${syncRes.stdout} ${syncRes.stderr}`)
  const afterMigrate = await readFile(migrateDoc, 'utf8')
  assert.ok(afterMigrate.includes('Node 22.19.0 环境说明'), 'sync-version 不应篡改文档中的第三方软件版本号 22.19.0')
  assert.ok(afterMigrate.includes('dsh-codebuddy-cli-0.0.1.tgz'), 'sync-version 不应篡改 Markdown 围栏代码块内部示例版本')

  // 恢复纯净文档后提交测试 dry-run 发布链
  await writeFile(migrateDoc, origMigrate, 'utf8')
  git(['add', '.'])
  git(['commit', '-m', 'init sandbox'])

  const dryRes = spawnSync(process.execPath, ['scripts/release.mjs', PLUGIN_VERSION, '--dry-run'], { cwd: sandboxRepo, encoding: 'utf8' })
  assert.equal(dryRes.status, 0, `release.mjs --dry-run 应在隔离沙箱中完整跑通：\n${dryRes.stdout}\n${dryRes.stderr}`)
  assert.match(dryRes.stdout, /只读前置门禁通过/)
  assert.match(dryRes.stdout, /dry-run，未做真实发布/)

  // 制造含中文文件名的未提交改动，验证 release.mjs 能借助 -c core.quotePath=false 正确拦截且输出真实中文路径
  await writeFile(migrateDoc, origMigrate + '\n临时脏改动\n', 'utf8')
  const dirtyRes = spawnSync(process.execPath, ['scripts/release.mjs', PLUGIN_VERSION], { cwd: sandboxRepo, encoding: 'utf8' })
  assert.notEqual(dirtyRes.status, 0, '工作区存在未提交改动时正式发布必须报错中止')
  assert.match(dirtyRes.stderr + dirtyRes.stdout, /工作区不干净/)
  assert.match(dirtyRes.stderr + dirtyRes.stdout, /docs\/安装与迁移\.md/, '开启 core.quotePath=false 后报错中应包含未转义的中文文件名')
})
