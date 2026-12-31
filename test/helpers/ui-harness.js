// 公共前端 UI 测试基座：统一收口 lib/client.js 沙箱加载、状态快照、DOM 文本提取、Deferred 与反馈包提取，
// 避免各版本回归测试各自复制夹具并在公共结构演进时出现漂移。

import assert from 'node:assert/strict'
import path from 'node:path'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { webcrypto } from 'node:crypto'
import React from 'react'

import { PLUGIN_VERSION } from '../../lib/shared/version.js'

const ROOT = path.resolve(import.meta.dirname, '../..')

export const CLIENT_SOURCE = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')

export function nodeText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join(' ')
  if (Array.isArray(node.children)) return node.children.map(nodeText).join(' ')
  return ''
}

export function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/**
 * 从 lib/client.js 提取 createFeedbackKit() 及其依赖的 redactUserPath() 闭包。
 */
export function loadClientFeedbackKit({ source = CLIENT_SOURCE, sandboxExtras = null } = {}) {
  const pathStart = source.indexOf('function redactUserPath(')
  const pathEnd = source.indexOf('async function copyText(', pathStart)
  assert.ok(pathStart > 0 && pathEnd > pathStart, '应在 lib/client.js 中定位 redactUserPath')
  const start = source.indexOf('function createFeedbackKit(')
  const end = source.indexOf('function IssueFeedback(', start)
  assert.ok(start > 0 && end > start, '应在 lib/client.js 中定位 createFeedbackKit')
  const fnSrc = `${source.slice(pathStart, pathEnd)}\n${source.slice(start, end)}`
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
    Error,
    ...(sandboxExtras ?? {})
  })
  return vm.runInContext(`(() => { ${fnSrc}; return createFeedbackKit() })()`, sandbox)
}

function defaultFormValue(region) {
  return {
    cliPath: '',
    configDir: `${region}-profile`,
    model: 'alpha-model',
    effort: 'high',
    timeoutMs: 180000,
    firstByteTimeoutMs: 0,
    maxContextWindow: 200000,
    historyTrimEnabled: true,
    keepRecentTrim: 12,
    maxToolResultChars: 2000,
    maxConcurrency: 0,
    proxyUrl: '',
    rewriteClientNames: true,
    autoAccountRotation: true
  }
}

/**
 * 在 vm 沙箱中加载 lib/client.js 并挂载主设置页，返回 { page, props, forms, dictionaries, api }。
 * 支持按需覆写 timers、forms、formValue、locale、clipboard 与 sandboxExtras。
 */
export function createUiHarness(fetchHandler, {
  timers = null,
  forms: customForms = null,
  formValue = null,
  clipboard = null,
  sandboxExtras = null,
  source = CLIENT_SOURCE,
  locale = 'zh'
} = {}) {
  let api = null
  const dictionaries = {}
  const forms = customForms ?? Object.fromEntries(['cn', 'intl'].map((region) => {
    const baseValue = typeof formValue === 'function'
      ? { ...defaultFormValue(region), ...formValue(region) }
      : { ...defaultFormValue(region), ...(formValue ?? {}) }
    let snapshot = {
      status: 'ready',
      writable: true,
      revision: 1,
      value: baseValue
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
    navigator: { clipboard: clipboard ?? { writeText: async () => {} } },
    URL: { createObjectURL: () => 'blob:ui-harness', revokeObjectURL() {} },
    document: {
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById: () => null,
      querySelector: () => null,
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
    fetch: fetchHandler,
    ...(sandboxExtras ?? {})
  })

  vm.runInContext(source, sandbox)

  const ctx = {
    effect: (fn) => fn(),
    locale: {
      register: (ns, v) => { dictionaries[ns] = v; return () => {} },
      bind: (ns) => (key) => dictionaries[ns]?.[locale]?.[key] ?? dictionaries[ns]?.zh?.[key] ?? key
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
  return { page, props, forms, dictionaries, api }
}

export function makeStatus(region, overrides = {}) {
  const now = Date.now()
  return {
    status: 'ready',
    provider: `codebuddy-cli-${region}`,
    pluginVersion: PLUGIN_VERSION,
    timeoutMs: 180000,
    firstByteTimeoutMs: 0,
    maxContextWindow: 200000,
    historyTrimEnabled: true,
    keepRecentTrim: 12,
    maxToolResultChars: 2000,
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
