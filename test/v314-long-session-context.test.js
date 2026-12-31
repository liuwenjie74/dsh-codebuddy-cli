import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'

import { normalizeCatalog as cnNormalizeCatalog, modelInfo as cnModelInfo } from '../lib/cn/model-catalog.js'
import { normalizeCatalog as intlNormalizeCatalog, modelInfo as intlModelInfo } from '../lib/intl/model-catalog.js'
import { makeRequest as cnMakeRequest } from '../lib/cn/request.js'
import { makeRequest as intlMakeRequest } from '../lib/intl/request.js'
import { HISTORY_TRIM_STEP, trimHistoricalToolResults } from '../lib/shared/request.js'
import { prepareImages as cnPrepareImages } from '../lib/cn/images.js'
import { prepareImages as intlPrepareImages } from '../lib/intl/images.js'
import { sanitizeRequestDiagnostics } from '../lib/shared/diagnostics.js'
import { createDiagnosticsStore as createCnDiagnosticsStore } from '../lib/cn/diagnostics.js'
import { createDiagnosticsStore as createIntlDiagnosticsStore } from '../lib/intl/diagnostics.js'
import { createRegionPlugin } from '../lib/shared/region-index.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { CodeBuddyCliError } from '../lib/shared/cli-response.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'
import { createUiHarness, loadClientFeedbackKit, makeStatus, nodeText } from './helpers/ui-harness.js'

function hasLoneSurrogate(text) {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true
      i += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }
  return false
}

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
    let status = 0
    let text = ''
    await handler(
      {
        method,
        url,
        headers: {
          host: '127.0.0.1:3000',
          ...(method === 'POST' ? { 'x-dsh-codebuddy-action': '1', 'content-type': 'application/json' } : {})
        },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          if (body !== null) yield Buffer.from(JSON.stringify(body))
        }
      },
      {
        headersSent: false,
        writeHead: (s) => { status = s },
        end: (chunk) => { text = chunk }
      }
    )
    return { status, body: JSON.parse(text) }
  }
  return { handlers, callJson }
}

test('v3.1.4 #1: maxContextWindow 封顶、0 透传、未知模型不虚构与 resolveModel/事件联动', async () => {
  const rawPayload = {
    models: {
      currentModelId: 'huge-model',
      availableModels: [
        { modelId: 'huge-model', name: 'Huge', _meta: { maxInputTokens: 960000, supportsReasoning: false } },
        { modelId: 'million-model', name: 'Million', _meta: { maxInputTokens: 1000000, supportsReasoning: false } },
        { modelId: 'normal-model', name: 'Normal', _meta: { maxInputTokens: 128000, supportsReasoning: false } },
        { modelId: 'unknown-null', name: 'UnknownNull', _meta: { maxInputTokens: null } },
        { modelId: 'unknown-zero', name: 'UnknownZero', _meta: { maxInputTokens: 0 } },
        { modelId: 'unknown-missing', name: 'UnknownMissing', _meta: {} }
      ]
    }
  }

  for (const [normalizeCatalog, modelInfo] of [[cnNormalizeCatalog, cnModelInfo], [intlNormalizeCatalog, intlModelInfo]]) {
    const catalog = normalizeCatalog(rawPayload)
    // normalizeCatalog 必须保留 CLI 原始上报值，不得提前封顶
    assert.equal(catalog.models[0].contextWindow, 960000)
    assert.equal(catalog.models[1].contextWindow, 1000000)
    assert.equal(catalog.models[2].contextWindow, 128000)
    assert.equal(catalog.models[3].contextWindow, null)
    assert.equal(catalog.models[4].contextWindow, null)
    assert.equal(catalog.models[5].contextWindow, null)

    // 封顶 200000
    assert.deepEqual(modelInfo('p', catalog.models[0], '', 200000).context, { contextWindow: 200000 })
    assert.deepEqual(modelInfo('p', catalog.models[1], '', 200000).context, { contextWindow: 200000 })
    assert.deepEqual(modelInfo('p', catalog.models[2], '', 200000).context, { contextWindow: 128000 })
    // 0 表示透传
    assert.deepEqual(modelInfo('p', catalog.models[0], '', 0).context, { contextWindow: 960000 })
    assert.deepEqual(modelInfo('p', catalog.models[1], '', 0).context, { contextWindow: 1000000 })
    // 未知/缺失/0/null 绝不虚构 context 字段
    for (const m of [catalog.models[3], catalog.models[4], catalog.models[5], { id: 'x', name: 'X', contextWindow: 0 }, { id: 'y', name: 'Y' }]) {
      assert.equal(Object.hasOwn(modelInfo('p', m, '', 200000), 'context'), false)
    }
    // 再次确认原始目录对象未被篡改
    assert.equal(catalog.models[0].contextWindow, 960000)
  }

  // 通过 createRegionPlugin 验证 resolveModel()、configOf() 容错、streamWith() historyTrim 透传与 settings/document-updated 事件
  const listeners = new Map()
  const emitted = []
  let registeredAdapter = null
  const seenMakeRequestOpts = []
  const currentCfg = { maxContextWindow: 200000, historyTrimEnabled: true, keepRecentTrim: 16, maxToolResultChars: 1500, timeoutMs: 30000, model: 'huge-model', effort: '', logLevel: 'info' }
  const catalogModels = cnNormalizeCatalog(rawPayload).models

  const plugin = createRegionPlugin({
    region: 'cn',
    name: 'llm-codebuddy-cli-cn',
    provider: 'codebuddy-cli-cn',
    providerDisplayName: 'CN',
    officialHome: 'https://www.codebuddy.cn',
    installationGuide: 'guide',
    configDirDescription: 'cfg',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    CodeBuddyCliError,
    collectStructuredResult: () => ({ result: '{}', usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {} }),
    runProcess: async () => ({ stdout: '{}', stderr: '', processDiagnostics: {} }),
    runImageProcess: async () => ({ stdout: '{}', stderr: '', processDiagnostics: {} }),
    hasImageBlocks: () => false,
    hasRetainedImageBlocks: () => false,
    countRetainedImageBlocks: () => 0,
    prepareImages: async () => ({ nativeImages: [], diagnostics: {} }),
    imageTarget: () => null,
    cliEnv: () => ({}),
    inspectCli: async () => ({ version: '2.191.3', path: 'node' }),
    resolveCli: async () => 'node',
    ensureCli: async () => ({ version: '2.191.3', path: 'node' }),
    loginCommand: () => '',
    createModelCatalog: () => ({
      snapshot: () => ({ models: catalogModels, currentModelId: 'huge-model', state: 'ready' }),
      get: async () => ({ models: catalogModels, currentModelId: 'huge-model', state: 'ready' })
    }),
    queryModelCatalog: async () => ({ models: catalogModels }),
    modelInfo: cnModelInfo,
    createAccountStore: () => ({
      snapshot: async () => ({ supported: true, accounts: [], defaultLogin: { present: true } }),
      route: async (cfg, model) => ({ config: cfg, model: model || cfg.model }),
      selected: async (cfg) => cfg,
      assertReady: async () => ({ path: 'node' }),
      begin: () => () => {},
      noteRateLimited: () => {}
    }),
    createModelPrefs: () => ({ ready: Promise.resolve(), hiddenSet: async () => new Set(), snapshot: async () => ({}) }),
    validModelId: () => true,
    assertCliInputBudget: () => ({}),
    assertInlineImageDataUriBudget: () => {},
    inlineImageDataUriStats: () => ({ inlineImageDataUriCount: 0 }),
    makeRequest: (opts) => {
      seenMakeRequestOpts.push(opts.historyTrim)
      return { prompt: 'hi', diagnostics: {} }
    },
    makeImageStreamInput: () => ({ chunks: [], bytes: 0 }),
    MODEL_SYSTEM_PROMPT: 'sys',
    parseStructuredResponse: () => ({ text: 'ok', calls: [], responseDiagnostics: {} }),
    createDiagnosticsStore: () => ({
      ready: Promise.resolve(),
      status: () => ({ entries: 0 }),
      record: async () => {},
      recordRequestSample: async () => {},
      flush: async () => {},
      arm: () => {},
      disarm: () => {},
      clear: async () => {},
      export: async () => ({})
    })
  })

  plugin.apply({
    llm: { registerAdapter: (_ids, adapter) => { registeredAdapter = adapter; return () => {} } },
    attachments: null,
    on: (ev, fn) => { listeners.set(ev, fn); return () => {} },
    emit: (ev, arg) => { emitted.push([ev, arg]) },
    effect: () => {},
    inject: () => {}
  }, currentCfg)

  assert.deepEqual((await registeredAdapter.resolveModel('codebuddy-cli-cn', 'huge-model')).context, { contextWindow: 200000 })
  currentCfg.maxContextWindow = 0
  assert.deepEqual((await registeredAdapter.resolveModel('codebuddy-cli-cn', 'huge-model')).context, { contextWindow: 960000 })
  currentCfg.maxContextWindow = '' // 非法空串应回退默认 200000 而非误转为 0
  assert.deepEqual((await registeredAdapter.resolveModel('codebuddy-cli-cn', 'huge-model')).context, { contextWindow: 200000 })
  currentCfg.maxContextWindow = 999 // 低于 16000 应回退默认 200000
  assert.deepEqual((await registeredAdapter.resolveModel('codebuddy-cli-cn', 'huge-model')).context, { contextWindow: 200000 })
  currentCfg.maxContextWindow = 250000
  assert.deepEqual((await registeredAdapter.resolveModel('codebuddy-cli-cn', 'huge-model')).context, { contextWindow: 250000 })
  assert.equal(Object.hasOwn(await registeredAdapter.resolveModel('codebuddy-cli-cn', 'unknown-null'), 'context'), false)

  // settings/document-updated 必须同步触发 llm/models-updated 与 llm/adapters-updated
  listeners.get('settings/document-updated')()
  assert.ok(emitted.some(([ev, arg]) => ev === 'llm/models-updated' && arg === 'codebuddy-cli-cn'))
  assert.ok(emitted.some(([ev]) => ev === 'llm/adapters-updated'))

  // streamWith() 必须向 makeRequest() 显式透传 historyTrim
  for await (const _chunk of registeredAdapter.stream({ model: 'huge-model', messages: [{ role: 'user', content: 'hi' }] })) {
    void _chunk
  }
  assert.deepEqual(seenMakeRequestOpts, [{ enabled: true, keepRecent: 16, maxChars: 1500 }])
  currentCfg.historyTrimEnabled = false
  for await (const _chunk of registeredAdapter.stream({ model: 'huge-model', messages: [{ role: 'user', content: 'hi' }] })) {
    void _chunk
  }
  assert.deepEqual(seenMakeRequestOpts[1], { enabled: false, keepRecent: 16, maxChars: 1500 })
})

test('v3.1.4 #2: KV-Cache 步长对齐、精准裁剪、代理对安全、不可变性与诊断白名单', async (t) => {
  assert.equal(HISTORY_TRIM_STEP, 8)
  const bigPrefix = 'HEAD-' + 'A'.repeat(6000)
  const bigSuffix = 'B'.repeat(2000) + '-TAIL'
  const bigTool = `${bigPrefix}${bigSuffix}`

  const makeMsgSeq = (len) => Array.from({ length: len }, (_, i) => {
    if (i % 4 === 0) return { role: 'system', content: `SYS-${i}-${'S'.repeat(2500)}` }
    if (i % 4 === 1) return { role: 'user', content: `USR-${i}-${'U'.repeat(2500)}` }
    if (i % 4 === 2) return { role: 'assistant', content: `AST-${i}-${'X'.repeat(2500)}` }
    return { role: 'tool', toolCallId: `call-${i}`, content: `${i}:${bigTool}` }
  })

  // 步长 8 对齐：keepRecent=4 时，长度 12..19 的 cutoff 均为 8；到达长度 20 时 cutoff 跳至 16
  const base12 = makeMsgSeq(12)
  const trim12 = trimHistoricalToolResults(base12, { keepRecent: 4, maxChars: 600, step: 8 })
  assert.equal(trim12.cutoff, 8)
  const base19 = makeMsgSeq(19)
  const trim19 = trimHistoricalToolResults(base19, { keepRecent: 4, maxChars: 600, step: 8 })
  assert.equal(trim19.cutoff, 8)
  // 连续多轮前缀（前 12 条消息）字节完全恒等，保护上游 KV Cache
  assert.equal(JSON.stringify(trim12.messages.slice(0, 12)), JSON.stringify(trim19.messages.slice(0, 12)))

  const base20 = makeMsgSeq(20)
  const trim20 = trimHistoricalToolResults(base20, { keepRecent: 4, maxChars: 600, step: 8 })
  assert.equal(trim20.cutoff, 16)
  assert.notEqual(JSON.stringify(trim19.messages.slice(0, 19)), JSON.stringify(trim20.messages.slice(0, 19)))

  // 非 tool 角色与 >= cutoff 的 tool 消息必须 100% 原样保留
  for (let i = 0; i < 16; i += 1) {
    if (base20[i].role !== 'tool') assert.equal(trim20.messages[i], base20[i])
  }
  for (let i = 16; i < 20; i += 1) {
    assert.equal(trim20.messages[i], base20[i])
  }
  // 原始入参绝不被原地修改
  assert.equal(base20[3].content, `3:${bigTool}`)

  // 头尾保留 + 截断标注 + 长度 <= maxChars + 无孤立 UTF-16 代理对（emoji 正好跨切点）
  const emojiText = '😀'.repeat(1500)
  const emojiMsgs = [
    { role: 'tool', toolCallId: 'c1', content: emojiText },
    { role: 'user', content: 'next' },
    ...Array.from({ length: 12 }, (_, i) => ({ role: 'user', content: `k${i}` }))
  ]
  const emojiTrimmed = trimHistoricalToolResults(emojiMsgs, { keepRecent: 4, maxChars: 200, step: 8 })
  const outEmoji = emojiTrimmed.messages[0].content
  assert.ok(outEmoji.length <= 200, `期望裁剪后长度 <= 200，实际 ${outEmoji.length}`)
  assert.equal(hasLoneSurrogate(outEmoji), false, '不得产生孤立 UTF-16 代理码元')
  assert.match(outEmoji, /truncated/u)
  assert.ok(outEmoji.includes(String(emojiText.length)), '截断标注应包含原始字符数')
  assert.match(outEmoji, /re-run/u)
  assert.ok(outEmoji.startsWith('😀') && outEmoji.endsWith('😀'))

  // 长会话 makeRequest() 默认不裁剪（零破坏），显式启用时体积显著下降并产出诊断计数
  const longMsgs = [
    ...Array.from({ length: 40 }, (_, i) => (
      i % 2 === 0
        ? { role: 'user', content: `ask-${i}` }
        : { role: 'tool', toolCallId: `t-${i}`, content: [{ type: 'text', text: `LOG-${i}-${'Z'.repeat(20000)}-END-${i}` }] }
    )),
    { role: 'developer', content: 'DEV-KEEP-' + 'D'.repeat(5000) }
  ]
  const snapshotBefore = JSON.stringify(longMsgs)
  for (const makeReq of [cnMakeRequest, intlMakeRequest]) {
    const offReq = makeReq({ messages: longMsgs }, [], undefined)
    const disabledReq = makeReq({ messages: longMsgs, historyTrim: { enabled: false, keepRecent: 4, maxChars: 500 } }, [], undefined)
    const onReq = makeReq({ messages: longMsgs, historyTrim: { enabled: true, keepRecent: 4, maxChars: 500 } }, [], undefined)
    assert.equal(offReq.diagnostics.trimmedToolMessages, undefined)
    assert.equal(offReq.diagnostics.trimmedChars, undefined)
    assert.equal(disabledReq.diagnostics.trimmedToolMessages, undefined)
    assert.ok(onReq.diagnostics.trimmedToolMessages > 0)
    assert.ok(onReq.diagnostics.trimmedChars > 50000)
    assert.ok(onReq.diagnostics.messagesBytes < offReq.diagnostics.messagesBytes * 0.25)
    assert.ok(onReq.prompt.includes('DEV-KEEP-'))
    assert.equal(onReq.prompt.includes('Z'.repeat(5000)), true, '最近保留窗口内的 tool 输出应保留全文')
    assert.equal(JSON.stringify(longMsgs), snapshotBefore, 'makeRequest 不得修改调用方入参 messages')
  }

  // 诊断白名单：shared / cn / intl / client feedbackKit 均保留两项纯数字且不泄露正文
  assert.deepEqual(sanitizeRequestDiagnostics({ trimmedToolMessages: 5, trimmedChars: 12345, leaked: 'secret' }), { trimmedToolMessages: 5, trimmedChars: 12345 })
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v314-diag-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  for (const createStore of [createCnDiagnosticsStore, createIntlDiagnosticsStore]) {
    const store = createStore({ directory: dir, pluginVersion: PLUGIN_VERSION })
    await store.ready
    await store.record({
      id: '11111111-1111-4111-8111-111111111111',
      at: Date.now(),
      state: 'success',
      model: 'm1',
      diagnostics: { messageCount: 25, trimmedToolMessages: 8, trimmedChars: 42000, secretBody: 'DO_NOT_SAVE' }
    })
    const exported = await store.export(true)
    const entry = exported.entries[0]
    assert.equal(entry.diagnostics.trimmedToolMessages, 8)
    assert.equal(entry.diagnostics.trimmedChars, 42000)
    assert.equal(entry.diagnostics.secretBody, undefined)
    const kit = loadClientFeedbackKit()
    const clientLogs = kit.logs(exported, false)
    assert.equal(clientLogs.entries[0].diagnostics.trimmedToolMessages, 8)
    assert.equal(clientLogs.entries[0].diagnostics.trimmedChars, 42000)
  }
})

test('v3.1.4 #3: prepareImages() 产生的未卸载与已卸载截图占位块在 < cutoff 窗口绝不被裁剪', async () => {
  const longId = 'a'.repeat(240)
  const fakeImg = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  const attachments = {
    readImageRequest: async () => ({
      data: fakeImg,
      bytes: fakeImg.byteLength,
      width: 1920,
      height: 1080,
      mediaType: 'image/png'
    })
  }
  const makeImageMessages = () => [
    {
      role: 'tool',
      toolCallId: 'img-call-1',
      content: [
        { type: 'image', attachment: { attachmentId: longId, mediaType: 'image/png', bytes: 8, width: 1920, height: 1080 } },
        { type: 'image', offloaded: true, attachment: { attachmentId: `off-${longId.slice(0, 220)}`, mediaType: 'image/png', bytes: 8, width: 800, height: 600 } },
        { type: 'text', text: 'PAYLOAD-' + 'Q'.repeat(4000) + '-TAIL' }
      ]
    },
    ...Array.from({ length: 16 }, (_, i) => ({ role: 'user', content: `turn-${i}` }))
  ]

  for (const prepareImages of [cnPrepareImages, intlPrepareImages]) {
    const prepared = await prepareImages({ messages: makeImageMessages() }, { attachments, supportsImages: true })
    const rawPlaceholders = prepared.options.messages[0].content.slice(0, 2).map((b) => b.text)
    // 使用最小合法字符上限 200 施压验证占位块仍完整保留
    const trimmed = trimHistoricalToolResults(prepared.options.messages, { keepRecent: 4, maxChars: 200, step: 8 })
    assert.equal(trimmed.messages[0].content[0].text, rawPlaceholders[0], '未卸载 CLI image 占位块必须原样保留')
    assert.equal(trimmed.messages[0].content[1].text, rawPlaceholders[1], '已卸载 DSH image 占位块必须原样保留')
    assert.ok(trimmed.messages[0].content[2].text.length <= 200, '同消息内的超长普通文本块仍应正常裁剪')
    assert.match(trimmed.messages[0].content[2].text, /truncated/u)
  }
})

test('v3.1.4 #4: /status 透出 4 个新字段，preflight 覆盖合法边界与非法输入', async () => {
  const currentCfg = {
    timeoutMs: 180000,
    firstByteTimeoutMs: 0,
    maxConcurrency: 0,
    maxContextWindow: 200000,
    historyTrimEnabled: false,
    keepRecentTrim: 16,
    maxToolResultChars: 3000
  }
  const { handlers, callJson } = makeFakeRoutes(() => currentCfg)

  const st = await callJson(handlers['/s'])
  assert.equal(st.status, 200)
  assert.equal(st.body.maxContextWindow, 200000)
  assert.equal(st.body.historyTrimEnabled, false)
  assert.equal(st.body.keepRecentTrim, 16)
  assert.equal(st.body.maxToolResultChars, 3000)

  const find = (res, key) => res.body.checks.find((c) => c.key === key)

  for (const good of [0, 16000, 2000000, '200000']) {
    const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight', maxContextWindow: good } })
    assert.deepEqual(find(res, 'maxContextWindow'), { key: 'maxContextWindow', ok: true })
  }
  for (const bad of [-1, 15999, 2000001, 1.5, '', null, true, false, 'abc']) {
    const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight', maxContextWindow: bad } })
    assert.equal(res.body.ok, false)
    assert.deepEqual(find(res, 'maxContextWindow'), { key: 'maxContextWindow', ok: false, code: 'PREFLIGHT_MAX_CONTEXT_WINDOW' })
  }

  for (const good of [4, 12, 200, '24']) {
    const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight', keepRecentTrim: good } })
    assert.deepEqual(find(res, 'keepRecentTrim'), { key: 'keepRecentTrim', ok: true })
  }
  for (const bad of [0, 3, 201, 12.5, '', null, true, false]) {
    const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight', keepRecentTrim: bad } })
    assert.equal(res.body.ok, false)
    assert.deepEqual(find(res, 'keepRecentTrim'), { key: 'keepRecentTrim', ok: false, code: 'PREFLIGHT_KEEP_RECENT_TRIM' })
  }

  for (const good of [200, 2000, 50000, '5000']) {
    const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight', maxToolResultChars: good } })
    assert.deepEqual(find(res, 'maxToolResultChars'), { key: 'maxToolResultChars', ok: true })
  }
  for (const bad of [0, 199, 50001, 200.5, '', null, true, false]) {
    const res = await callJson(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'preflight', maxToolResultChars: bad } })
    assert.equal(res.body.ok, false)
    assert.deepEqual(find(res, 'maxToolResultChars'), { key: 'maxToolResultChars', ok: false, code: 'PREFLIGHT_MAX_TOOL_RESULT_CHARS' })
  }
})

test('v3.1.4 #5: 前端黑盒 UI 切换 historyTrimEnabled 与 preflight 错误字段标签映射', async () => {
  for (const locale of ['zh', 'en']) {
    const preflightBodies = []
    let failKey = 'maxContextWindow'
    const failCodes = {
      maxContextWindow: 'PREFLIGHT_MAX_CONTEXT_WINDOW',
      keepRecentTrim: 'PREFLIGHT_KEEP_RECENT_TRIM',
      maxToolResultChars: 'PREFLIGHT_MAX_TOOL_RESULT_CHARS'
    }
    const harness = createUiHarness(async (url, init) => {
      const u = String(url)
      if (u.endsWith('/status')) return { ok: true, status: 200, json: async () => makeStatus('cn') }
      if (u.endsWith('/actions') && init?.body) {
        const payload = JSON.parse(init.body)
        if (payload.action === 'preflight') {
          preflightBodies.push(payload)
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: false,
              checks: [{ key: failKey, ok: false, code: failCodes[failKey] }]
            })
          }
        }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    }, { locale })

    let tree
    await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
    await act(async () => {})

    const dict = harness.dictionaries['settings.codebuddy-cli'][locale]
    const cnPanel = () => tree.root.findByProps({ id: 'cb-panel-cn-connection' })
    const trimSwitch = cnPanel().findAll((n) => n.type === 'input' && n.props.type === 'checkbox' && n.props['aria-label'] === dict.historyTrimTitle)[0]
    assert.ok(trimSwitch, `${locale} 模式下应渲染历史工具结果裁剪开关`)

    // 即时切换 historyTrimEnabled 调用 form.mutate（跨 vm realm 使用 JSON 归一化避免原型差异）
    await act(async () => { await trimSwitch.props.onChange({ target: { checked: false } }) })
    await act(async () => {})
    assert.deepEqual(
      JSON.parse(JSON.stringify(harness.forms.cn.mutateCalls.at(-1))),
      [{ op: 'set', path: ['historyTrimEnabled'], value: false }]
    )

    const findNumInput = (min, max) => cnPanel().find((n) => n.type === 'input' && n.props.type === 'number' && n.props.min === min && n.props.max === max)
    const saveBtn = () => cnPanel().findAll((n) => n.type === 'button' && nodeText(n).includes(dict.save))[0]

    const cases = [
      { key: 'maxContextWindow', min: 0, max: 2000000, value: '300000', labelKey: 'maxContextWindowLabel' },
      { key: 'keepRecentTrim', min: 4, max: 200, value: '16', labelKey: 'keepRecentTrimLabel' },
      { key: 'maxToolResultChars', min: 200, max: 50000, value: '4000', labelKey: 'maxToolResultCharsLabel' }
    ]
    for (const c of cases) {
      failKey = c.key
      await act(async () => { findNumInput(c.min, c.max).props.onChange({ target: { value: c.value } }) })
      await act(async () => { await saveBtn().props.onClick() })
      await act(async () => {})
      assert.equal(preflightBodies.at(-1)[c.key], Number(c.value), `${locale}: ${c.key} 应透传至 preflight`)
      const rendered = nodeText(tree.toJSON())
      const expected = dict.preflightFailed.replace('{item}', dict[c.labelKey]).replace('{code}', failCodes[c.key])
      const wrong = dict.preflightFailed.replace('{item}', dict.cliPath).replace('{code}', failCodes[c.key])
      assert.ok(rendered.includes(expected), `${locale}: 报错应展示 ${c.labelKey}，实际不含 "${expected}"`)
      assert.equal(rendered.includes(wrong), false, `${locale}: 报错不得回退为 cliPath`)
    }
  }
})
