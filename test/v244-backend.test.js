import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import { readLocalJson } from '../lib/shared/local-http.js'
import { createRequestModule } from '../lib/shared/request.js'
import { createModelCatalog } from '../lib/cn/model-catalog.js'
import { createModelPrefs } from '../lib/cn/model-prefs.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'
import { createDiagnosticsStore } from '../lib/cn/diagnostics.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'

test('v2.4.4 local-http: readLocalJson 对畸形 JSON 抛出 invalidError 而非 SyntaxError', async () => {
  const req = Readable.from(['{not-valid-json'])
  await assert.rejects(
    () => readLocalJson(req, 1024, 'custom-invalid-body'),
    (err) => err instanceof Error && err.message === 'custom-invalid-body'
  )
})

test('v2.4.4 request 工厂: 过滤 JSON.stringify 返回 undefined 的字段并兜底非数组 tools', () => {
  const { makeRequest } = createRequestModule({
    CodeBuddyCliError,
    protocol: () => ({ extraField: { toJSON: () => undefined } })
  })
  const built = makeRequest({
    messages: [{ role: 'user', content: 'hi' }],
    tools: null
  })
  assert.equal(built.diagnostics.toolCount, 0)
  const jsonPart = built.prompt.slice(built.prompt.indexOf('{'))
  assert.doesNotThrow(() => JSON.parse(jsonPart))
})

test('v2.4.4 model-catalog: snapshot() 为只读查询，不会写入空条目或驱逐已缓存条目', async () => {
  const catalog = createModelCatalog(async () => ({ models: [{ id: 'm1', name: 'M1' }], currentModelId: 'm1' }))
  await catalog.get({ cliPath: 'cli-0' })
  for (let i = 1; i <= 40; i += 1) {
    const snap = catalog.snapshot({ cliPath: `temp-${i}` })
    assert.equal(snap.state, 'not-checked')
  }
  assert.equal(catalog.snapshot({ cliPath: 'cli-0' }).state, 'ready')
})

test('v2.4.4 model-prefs: 落盘失败时不污染内存 hidden 状态', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v244-prefs-'))
  try {
    // 创建同名文件阻断 mkdir/写入，触发持久化失败
    const blockingFile = path.join(dir, 'blocked')
    await writeFile(blockingFile, 'x', 'utf8')
    const prefs = createModelPrefs({ directory: blockingFile })
    await assert.rejects(() => prefs.setHiddenMany(['m1'], false), { code: 'MODEL_PREFERENCE_UNWRITABLE' })
    const snap = await prefs.snapshot()
    assert.deepEqual(snap.hidden, [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('v2.4.4 account-maintenance: startScheduler 收到已中止 signal 时立即返回', () => {
  const ac = new AbortController()
  ac.abort()
  const maint = createAccountMaintenance({
    region: 'cn',
    quotaStore: { read: async () => null, write: async () => {}, clear: async () => {} },
    getAccounts: () => ({ snapshot: async () => ({ accounts: [] }) }),
    getConfig: () => ({})
  })
  const stop = maint.startScheduler(ac.signal)
  assert.equal(typeof stop, 'function')
  stop()
})

test('v2.4.4 diagnostics: 超出 2 MiB 的旧日志在首次写入前归档备份', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v244-diag-'))
  try {
    const file = path.join(dir, 'diagnostics.json')
    await writeFile(file, 'x'.repeat(2 * 1024 * 1024 + 512), 'utf8')
    const store = createDiagnosticsStore({ directory: dir, pluginVersion: PLUGIN_VERSION })
    await store.record({ id: 'd1', model: 'm1', state: 'ok', durationMs: 10 })
    const files = await readdir(dir)
    const backups = files.filter((n) => n.startsWith('diagnostics.json.oversized-') && n.endsWith('.bak'))
    assert.equal(backups.length, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
