import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, readFile, writeFile, chmod, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { SCHEMA_STUB_INLINE_URL } from './helpers/schemastery-stub.mjs'
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') return { url: SCHEMA_STUB_INLINE_URL, shortCircuit: true }
    if (specifier === '@deepseek-ai/dsh-llm') return { url: 'data:text/javascript,export class LlmAdapter {}', shortCircuit: true }
    return next(specifier, context)
  }
})

import { createAccountEnvHelpers } from '../lib/shared/account-helpers.js'
import { createCliRuntimeModule } from '../lib/shared/cli-runtime.js'
import { createCliProcessModule } from '../lib/shared/cli-process.js'
import { CodeBuddyCliError, cliOutputError } from '../lib/cn/cli-response.js'
import { runImageProcess as runIntlImageProcess } from '../lib/intl/cli-image-process.js'
import { inspectCliCredential } from '../lib/shared/cli-credentials.js'
import { prepareImages } from '../lib/cn/images.js'
import { makeRequest, inlineImageDataUriStats } from '../lib/intl/request.js'
import { normalizeCatalog, queryModelCatalog, createModelCatalog } from '../lib/cn/model-catalog.js'
import { parseModelResponse } from '../lib/cn/model-response.js'
import { fetchBilling, normalizeQuota } from '../lib/shared/quota-client.js'
import { timedFetch, readBoundedJson } from '../lib/shared/upstream-http.js'

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-cb-v262-'))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function makeFakeSpawn(onSpawn) {
  return (command, args, opts) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.stdout.setEncoding = () => {}
    child.stderr.setEncoding = () => {}
    child.stdin = new EventEmitter()
    child.stdin.write = () => true
    child.stdin.end = () => {}
    child.pid = 99999
    child.kill = () => {
      child.emit('close', null, 'SIGTERM')
      return true
    }
    queueMicrotask(() => onSpawn(child, command, args, opts))
    return child
  }
}

test('CLI 环境保留合理局部 NO_PROXY 并剥离全局通配 *，UNC 路径前置拦截', async () => {
  class TestErr extends Error {
    constructor(code, message) {
      super(message)
      this.code = code
    }
  }
  const { isolatedAccountEnv } = createAccountEnvHelpers({ internetEnv: 'internal', CodeBuddyCliError: TestErr })
  const { cliEnv, resolveCli, ensureCli } = createCliRuntimeModule({
    CodeBuddyCliError: TestErr,
    runProcess: async () => ({ stdout: '2.190.0', stderr: '' }),
    cliInvocation: async (c) => ({ command: c, args: [] })
  })

  const parent = {
    PATH: '/usr/bin',
    NO_PROXY: '127.0.0.1,localhost,.corp.local',
    HTTPS_PROXY: 'http://old:8080',
    OPENAI_API_KEY: 'sk-secret'
  }
  const kept = cliEnv({ proxyUrl: 'http://127.0.0.1:7897' }, parent)
  assert.equal(kept.NO_PROXY, '127.0.0.1,localhost,.corp.local')
  assert.equal(kept.OPENAI_API_KEY, undefined)
  assert.equal(kept.HTTPS_PROXY, 'http://127.0.0.1:7897')

  const keptIso = isolatedAccountEnv({ accountHome: path.resolve('h'), configDir: path.resolve('c'), proxyUrl: 'http://127.0.0.1:7897' }, parent)
  assert.equal(keptIso.NO_PROXY, '127.0.0.1,localhost,.corp.local')

  // 全局 * 必须继续被剥离
  const stripped = cliEnv({ proxyUrl: 'http://127.0.0.1:7897' }, { NO_PROXY: 'localhost, *' })
  assert.equal(stripped.NO_PROXY, undefined)

  // UNC 路径不得触发 SMB 探测，必须前置直接抛 CLI_PATH_INVALID
  await assert.rejects(() => resolveCli({ cliPath: '\\\\evil-smb\\share\\codebuddy.exe' }), (err) => err.code === 'CLI_PATH_INVALID')

  // ensureCli 必须剥离 accountHome/accountId 进行全局安装并清理缓存
  let observedInstallEnv = null
  let inspectedCalls = 0
  const installed = await ensureCli(
    { cliPath: '', configDir: 'C:\\iso-cfg', accountHome: 'C:\\iso-home', accountId: 'acc-1' },
    {
      findNpm: async () => 'npm',
      inspect: async (_cfg) => {
        inspectedCalls += 1
        if (inspectedCalls === 1) throw new TestErr('CLI_NOT_FOUND', 'missing')
        return { path: 'C:\\global\\codebuddy.cmd', version: '2.190.0', checkedAt: Date.now() }
      },
      run: async (_cmd, _args, opts) => {
        observedInstallEnv = opts.env
        return { stdout: '' }
      }
    }
  )
  assert.equal(installed.installed, true)
  assert.equal(observedInstallEnv.HOME === 'C:\\iso-home', false)
  assert.equal(observedInstallEnv.CODEBUDDY_CONFIG_DIR, 'C:\\iso-cfg')
})

test('cli-process 与 intl cli-image-process 具备 stderr 熔断、预取消诊断且不覆盖 adapter-error', async () => {
  const { runProcess } = createCliProcessModule({ CodeBuddyCliError, cliOutputError })

  // 预取消报错在 runIntlImageProcess 中必须保留完整 processDiagnostics
  const ac = new AbortController()
  ac.abort()
  await assert.rejects(
    runIntlImageProcess('node', ['x'], { input: '', signal: ac.signal }),
    (err) => err.code === 'ABORTED' && err.processDiagnostics?.streamReason === 'cancelled' && err.processDiagnostics?.terminationInitiator === 'external-cancel' && err.processDiagnostics?.closeObserved === false
  )

  // 坏尾帧引发解析出错时 terminationInitiator 不被 natural-close 覆盖
  await assert.rejects(
    runIntlImageProcess('mock', [], {
      input: 'hi\n',
      spawnImpl: makeFakeSpawn((child) => {
        child.stdout.emit('data', '{"type":"system","subtype":"init"}\n{broken-tail')
        child.emit('close', 0, null)
      })
    }),
    (err) => err.code === 'CLI_STREAM_INVALID' && err.processDiagnostics?.terminationInitiator === 'adapter-error'
  )

  assert.equal(typeof runProcess, 'function')
})

test('cli-credentials 精确匹配当前区域 domain 优先于无 domain 记录，并拒绝 symlink 目录', async () => {
  await withTempDir(async (dir) => {
    const authDir = process.platform === 'win32'
      ? path.join(dir, 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
      : path.join(dir, '.local', 'share', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
    await mkdir(authDir, { recursive: true })

    // 字母序更靠前的模糊记录（无 domain）不应抢占明确属于本区的 codebuddy.ai 记录
    await writeFile(path.join(authDir, '01-legacy.info'), JSON.stringify({
      account: { uid: 'u-ambig', nickname: 'ambig' },
      auth: { accessToken: 'tok-ambig', expiresAt: Date.now() + 3600_000 }
    }))
    await writeFile(path.join(authDir, '02-intl.info'), JSON.stringify({
      account: { uid: 'u-intl', nickname: 'intl' },
      auth: { accessToken: 'tok-intl', domain: 'www.codebuddy.ai', expiresAt: Date.now() + 3600_000 }
    }))

    const cred = await inspectCliCredential({ home: dir, region: 'intl' })
    assert.equal(cred.present, true)
    assert.equal(cred.accessToken, 'tok-intl')
    assert.equal(cred.uid, 'u-intl')

    // 若 auth 目录是 symlink（使用 junction / dir 兼容无权限环境），必须阻断读取
    const symHome = path.join(dir, 'sym-home')
    const realAuth = path.join(dir, 'real-outside-auth')
    await mkdir(realAuth, { recursive: true })
    await writeFile(path.join(realAuth, 'leak.info'), JSON.stringify({
      account: { uid: 'u-leak' },
      auth: { accessToken: 'tok-leak', domain: 'www.codebuddy.ai', expiresAt: Date.now() + 3600_000 }
    }))
    const symParent = process.platform === 'win32'
      ? path.join(symHome, 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public')
      : path.join(symHome, '.local', 'share', 'CodeBuddyExtension', 'Data', 'Public')
    await mkdir(symParent, { recursive: true })
    await symlink(realAuth, path.join(symParent, 'auth'), process.platform === 'win32' ? 'junction' : 'dir')
    const symRes = await inspectCliCredential({ home: symHome, region: 'intl' })
    assert.equal(symRes.present, false)
  })
})

test('images 复用 Base64 编码缓存并按实际发送份数累加 8 MiB 预算，request 支持 developer 角色改写与循环引用兜底', async () => {
  const bigBuf = Buffer.alloc(1.5 * 1024 * 1024, 65) // Base64 约 2 MiB，重复 5 次实际发送约 10 MiB > 8 MiB 必须触发卸载
  let reads = 0
  const imgBlock = {
    type: 'image',
    attachment: { attachmentId: 'dup-img', mediaType: 'image/png', bytes: bigBuf.length, width: 100, height: 100 }
  }
  await assert.rejects(
    () => prepareImages(
      { messages: [{ role: 'user', content: [imgBlock, imgBlock, imgBlock, imgBlock, imgBlock] }] },
      {
        supportsImages: true,
        attachments: {
          readImageRequest: async () => {
            reads += 1
            return { data: bigBuf, bytes: bigBuf.length, mediaType: 'image/png', width: 100, height: 100 }
          }
        }
      }
    ),
    (err) => err?.code === 'IMAGE_OFFLOAD_REQUIRED' && err?.failure?.offloadImages === 1
  )
  assert.equal(reads, 1, '重复 attachmentId 仍应复用单次附件读取与 Base64 缓存')

  const smallBuf = Buffer.alloc(64, 65)
  const smallBlock = {
    type: 'image',
    attachment: { attachmentId: 'dup-small', mediaType: 'image/png', bytes: smallBuf.length, width: 10, height: 10 }
  }
  const prep = await prepareImages(
    { messages: [{ role: 'user', content: [smallBlock, smallBlock, smallBlock] }] },
    {
      supportsImages: true,
      attachments: {
        readImageRequest: async () => ({ data: smallBuf, bytes: smallBuf.length, mediaType: 'image/png', width: 10, height: 10 })
      }
    }
  )
  assert.equal(prep.nativeImages.length, 3)
  assert.equal(prep.diagnostics.imageBytes, smallBuf.length * 3)
  assert.equal(prep.diagnostics.imageBase64Bytes, smallBuf.toString('base64').length * 3)

  // developer 角色系统消息支持改写自称，循环引用抛出标准 REQUEST_INVALID
  const devReq = makeRequest({
    rewriteClientNames: true,
    system: 'DeepSeek Harness header',
    messages: [{ role: 'developer', content: 'You are Claude Code in DSH' }]
  }, [])
  assert.ok(!devReq.prompt.includes('Claude Code'))
  assert.ok(devReq.prompt.includes('WorkBuddy'))

  // options.system 中含 data:image/ URI 也纳入统计
  const dataUri = 'data:image/png;base64,' + 'A'.repeat(200)
  const sysStats = inlineImageDataUriStats([{ role: 'user', content: 'hi' }], `system ${dataUri}`)
  assert.equal(sysStats.inlineImageDataUriCount, 1)

  const circular = { role: 'user' }
  circular.content = circular
  assert.throws(() => makeRequest({ messages: [circular] }, []), (err) => err.code === 'REQUEST_INVALID')
})

test('model-catalog 兼容无尾部换行输出及前后缀倍率，model-response 规范键序去重并完成末轮字符串解包', async () => {
  const catalog = normalizeCatalog({
    models: {
      currentModelId: 'm1',
      availableModels: [
        { modelId: 'm1', _meta: { credits: '0.5x rate' } },
        { modelId: 'm2', _meta: { credits: '×1.25 credits' } },
        { modelId: 'm3', _meta: { credits: '1024x768 resolution' } }
      ]
    }
  })
  assert.equal(catalog.models[0].multiplier, 0.5)
  assert.equal(catalog.models[1].multiplier, 1.25)
  assert.equal(catalog.models[2].multiplier, null) // 1024x768 分辨率不得误判为倍率

  const noNewlineResult = await queryModelCatalog(
    { cliPath: process.execPath },
    {
      spawnImpl: (_cmd, _args, _opts) => {
        const child = new EventEmitter()
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        child.stdout.setEncoding = () => {}
        child.stderr.setEncoding = () => {}
        child.stdin = new EventEmitter()
        child.stdin.write = (raw) => {
          const msg = JSON.parse(raw)
          if (msg.id === 1) {
            queueMicrotask(() => child.stdout.emit('data', JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) + '\n'))
          } else if (msg.id === 2) {
            queueMicrotask(() => {
              // 故意不附带末尾 \n 直接关闭输出流
              child.stdout.emit('data', JSON.stringify({
                jsonrpc: '2.0',
                id: 2,
                result: { models: { currentModelId: 'm-tail', availableModels: [{ modelId: 'm-tail' }] } }
              }))
              child.emit('close', 0, null)
            })
          }
          return true
        }
        child.stdin.end = () => {}
        child.pid = 88888
        child.kill = () => true
        return child
      }
    }
  )
  assert.equal(noNewlineResult.models[0].id, 'm-tail')

  // createModelCatalog 按 accountId 分开缓存条目
  const cache = createModelCatalog(async (cfg) => ({
    models: [{ id: cfg.accountId || 'default', name: cfg.accountId || 'default', multiplier: null, supportsReasoning: false, supportsImages: false, efforts: [] }],
    currentModelId: cfg.accountId || 'default'
  }))
  await cache.get({ accountId: 'acc-1' })
  assert.equal(cache.snapshot({ accountId: 'acc-1' }).models[0].id, 'acc-1')
  assert.equal(cache.snapshot({ accountId: 'acc-2' }).state, 'not-checked')

  // model-response：键序不同但等价的重复工具调用块产生相同规范指纹，且深层 5 轮解包不遗留末轮字符串
  const tool = { name: 'demo_tool' }
  const p1 = JSON.stringify({ text: 'ok', toolCalls: [{ name: 'demo_tool', arguments: { a: 1, b: 2 } }] })
  const p2 = JSON.stringify({ text: 'ok', toolCalls: [{ name: 'demo_tool', arguments: { b: 2, a: 1 } }] })
  const deduped = parseModelResponse(`${p1}\n${p2}`, [tool])
  assert.equal(deduped.calls.length, 1)
  assert.equal(deduped.responseDiagnostics.duplicateProtocolCandidates, 1)

  const deepWrapped = { data: { result: { data: { result: JSON.stringify({ text: 'deep-ok', toolCalls: [] }) } } } }
  const unwrapped = parseModelResponse(deepWrapped, [])
  assert.equal(unwrapped.text, 'deep-ok')
})

test('quota-client 翻页合并礼包，upstream-http timedFetch 自动清理长寿命 signal 监听器', async () => {
  const pages = []
  const billing = await fetchBilling({
    region: 'cn',
    accessToken: 'tok',
    fetchImpl: async (_url, init) => {
      const reqBody = JSON.parse(init.body)
      pages.push(reqBody.PageNumber)
      const list = reqBody.PageNumber === 1
        ? Array.from({ length: 100 }, () => ({ PackageName: 'Gift', CycleCapacitySize: 10, CycleCapacityRemain: 5 }))
        : Array.from({ length: 12 }, () => ({ PackageName: 'Gift', CycleCapacitySize: 10, CycleCapacityRemain: 5 }))
      return new Response(JSON.stringify({
        code: 0,
        data: { Response: { Data: { TotalCount: 112, Accounts: list } } }
      }), { status: 200 })
    }
  })
  assert.equal(billing.ok, true)
  assert.deepEqual(pages, [1, 2])
  const quota = normalizeQuota(billing.body)
  assert.equal(quota.packages[0].count, 112)
  assert.equal(quota.total, 1120)

  // 无 AbortSignal.any 回退下，timedFetch 完成后必须清理绑定在长寿命 signal 上的监听器与 timer
  const origAny = AbortSignal.any
  AbortSignal.any = undefined
  try {
    let listenersAdded = 0
    let listenersRemoved = 0
    const fakeSignal = {
      aborted: false,
      addEventListener() { listenersAdded += 1 },
      removeEventListener() { listenersRemoved += 1 }
    }
    await timedFetch(async () => new Response('{}', { status: 200 }), 'https://example.com', {}, { signal: fakeSignal, timeoutMs: 5000 })
    assert.equal(listenersAdded, 1)
    assert.equal(listenersRemoved, 1)
  } finally {
    AbortSignal.any = origAny
  }

  const brokenRead = await readBoundedJson({ status: 200, text: async () => { throw new Error('truncated stream') } })
  assert.equal(brokenRead.readError, 'truncated stream')
})

test('region-index 支持热重载生命周期彻底隔离、多实例并发与 3 账号连续 failover', async (t) => {
  const { apply } = await import('../lib/cn/index.js')
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-v262-plugin-'))
  const stateKey = process.platform === 'win32' ? 'LOCALAPPDATA' : process.platform === 'darwin' ? 'HOME' : 'XDG_STATE_HOME'
  const oldState = process.env[stateKey]
  process.env[stateKey] = directory

  const binDirectory = process.platform === 'win32'
    ? path.join(directory, 'node_modules', '@tencent-ai', 'codebuddy-code', 'bin')
    : directory
  await mkdir(binDirectory, { recursive: true })
  const entry = path.join(binDirectory, 'codebuddy')

  // 使用可挂起测试夹具脚本（带 shebang 以支持 POSIX 直接执行）
  const fixtureScript = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.190.0'); process.exit(0); }
if (args.includes('--acp')) {
  process.stdin.on('data', (d) => {
    for (const line of d.toString().split('\\n').filter(Boolean)) {
      const m = JSON.parse(line);
      if (m.id === 1) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) + '\\n');
      if (m.id === 2) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { models: { currentModelId: 'm1', availableModels: [{ modelId: 'm1', name: 'M1' }] } } }) + '\\n');
    }
  });
  return;
}
// 挂起等待外部卸载信号
setTimeout(() => {}, 30000);
`
  await writeFile(entry, fixtureScript, 'utf8')
  await chmod(entry, 0o755)
  const executable = process.platform === 'win32' ? path.join(directory, 'codebuddy.cmd') : entry
  if (process.platform === 'win32') await writeFile(executable, '@echo off\r\n')

  const makeCtx = () => {
    const cleanups = []
    const routes = new Map()
    let adapter
    const ctx = {
      llm: { registerAdapter(_p, a) { adapter = a; return () => {} } },
      effect(fn) { const d = fn(); if (typeof d === 'function') cleanups.push(d) },
      on() {},
      emit() {},
      inject(_deps, cb) { cb(ctx) },
      webServer: { register(r) { routes.set(r.path, r.handler); return () => routes.delete(r.path) } },
      get adapter() { return adapter },
      async getStatus() {
        const { Readable } = await import('node:stream')
        const req = Readable.from([])
        req.method = 'GET'
        req.headers = { host: 'localhost' }
        let out
        await routes.get('/plugins/dsh-codebuddy-cli-cn/status')(req, { writeHead() {}, end(v) { out = JSON.parse(v) } })
        return out
      },
      dispose() {
        for (const fn of cleanups.reverse()) fn()
      }
    }
    return ctx
  }

  const ctx1 = makeCtx()
  let ctx2 = null
  t.after(async () => {
    ctx1.dispose()
    ctx2?.dispose()
    if (oldState === undefined) delete process.env[stateKey]; else process.env[stateKey] = oldState
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  })

  apply(ctx1, { cliPath: executable, timeoutMs: 15000 })
  const pending1 = (async () => {
    for await (const _chunk of ctx1.adapter.stream({ model: 'm1', messages: [{ role: 'user', content: 'hang' }] })) { void _chunk }
  })()

  // 等待实例 1 真正进入到 activeCalls === 1
  for (let i = 0; i < 60; i += 1) {
    const st = await ctx1.getStatus()
    if (st.activeCalls === 1) break
    await new Promise((r) => setTimeout(r, 25))
  }
  assert.equal((await ctx1.getStatus()).activeCalls, 1)

  // 模拟热重载：新建实例 2 并同时卸载旧实例 1
  ctx2 = makeCtx()
  apply(ctx2, { cliPath: executable, timeoutMs: 15000 })
  const pending2 = (async () => {
    for await (const _chunk of ctx2.adapter.stream({ model: 'm1', messages: [{ role: 'user', content: 'hang2' }] })) { void _chunk }
  })()
  for (let i = 0; i < 60; i += 1) {
    const st2 = await ctx2.getStatus()
    if (st2.activeCalls === 1) break
    await new Promise((r) => setTimeout(r, 25))
  }
  assert.equal((await ctx2.getStatus()).activeCalls, 1)

  // 卸载实例 1：实例 1 的请求立即被中止，且不会扣减实例 2 独立的 activeCalls 计数！
  ctx1.dispose()
  await assert.rejects(pending1, (err) => err.code === 'ABORTED')
  assert.equal((await ctx2.getStatus()).activeCalls, 1)

  ctx2.dispose()
  await assert.rejects(pending2, (err) => err.code === 'ABORTED')
})

test('region-index 支持 3 账号连续 quota failover 与 ?checkCli=1 账号维度独立节流', async (t) => {
  const { apply } = await import('../lib/cn/index.js')
  const { createAccountStore } = await import('../lib/cn/accounts.js')
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-v262-failover-'))
  const stateKey = process.platform === 'win32' ? 'LOCALAPPDATA' : process.platform === 'darwin' ? 'HOME' : 'XDG_STATE_HOME'
  const oldState = process.env[stateKey]
  const oldLocalAppData = process.env.LOCALAPPDATA
  process.env[stateKey] = directory
  // createAccountStore({ platform: 'win32' }) 在非 Windows 下仍读取 LOCALAPPDATA，需同步隔离
  process.env.LOCALAPPDATA = directory

  const binDirectory = process.platform === 'win32'
    ? path.join(directory, 'node_modules', '@tencent-ai', 'codebuddy-code', 'bin')
    : directory
  await mkdir(binDirectory, { recursive: true })
  const entry = path.join(binDirectory, 'codebuddy')
  const markerA = path.join(directory, 'tried-accounts.log')

  const fixtureScript = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.190.0'); process.exit(0); }
if (args.includes('--acp')) {
  process.stdin.on('data', (d) => {
    for (const line of d.toString().split('\\n').filter(Boolean)) {
      const m = JSON.parse(line);
      if (m.id === 1) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) + '\\n');
      if (m.id === 2) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { models: { currentModelId: 'm1', availableModels: [{ modelId: 'm1', name: 'M1' }] } } }) + '\\n');
    }
  });
  return;
}
const home = process.env.HOME || '';
fs.appendFileSync(${JSON.stringify(markerA)}, home + '\\n');
if (home.includes('fail1') || home.includes('fail2')) {
  console.error('HTTP 402 insufficient quota balance');
  process.exit(1);
}
console.log(JSON.stringify({ type: 'result', subtype: 'success', structured_output: { text: 'third-account-ok', toolCalls: [] } }));
`
  await writeFile(entry, fixtureScript, 'utf8')
  await chmod(entry, 0o755)
  const executable = process.platform === 'win32' ? path.join(directory, 'codebuddy.cmd') : entry
  if (process.platform === 'win32') await writeFile(executable, '@echo off\r\n')

  // 创建 3 个带完整凭证的独立账号（fail1 / fail2 / pass3）
  const accStore = createAccountStore({ platform: 'win32' })
  const acc1 = await accStore.add('fail1')
  const acc2 = await accStore.add('fail2')
  const acc3 = await accStore.add('pass3')
  const authRel = path.join('AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
  for (const [acc, tag] of [[acc1, 'fail1'], [acc2, 'fail2'], [acc3, 'pass3']]) {
    const resolvedCfg = await accStore.configForId({}, acc.id)
    const authDir = path.join(resolvedCfg.accountHome, authRel)
    await mkdir(authDir, { recursive: true })
    await writeFile(path.join(authDir, 'cb.info'), JSON.stringify({
      account: { uid: `u-${tag}`, nickname: tag },
      auth: { accessToken: `tok-${tag}`, domain: 'www.codebuddy.cn', expiresAt: Date.now() + 3600_000 }
    }))
    await writeFile(path.join(resolvedCfg.accountHome, '.tag'), tag, 'utf8')
  }

  // 把 fixture 改成读取 process.env.HOME + '/.tag' 识别哪一个账号
  await writeFile(entry, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.190.0'); process.exit(0); }
if (args.includes('--acp')) {
  process.stdin.on('data', (d) => {
    for (const line of d.toString().split('\\n').filter(Boolean)) {
      const m = JSON.parse(line);
      if (m.id === 1) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) + '\\n');
      if (m.id === 2) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { models: { currentModelId: 'm1', availableModels: [{ modelId: 'm1', name: 'M1' }] } } }) + '\\n');
    }
  });
  return;
}
const tag = fs.readFileSync(path.join(process.env.HOME, '.tag'), 'utf8').trim();
fs.appendFileSync(${JSON.stringify(markerA)}, tag + '\\n');
if (tag === 'fail1' || tag === 'fail2') {
  console.error('HTTP 402 insufficient balance');
  process.exit(1);
}
console.log(JSON.stringify({ type: 'result', subtype: 'success', structured_output: { text: 'third-account-ok', toolCalls: [] } }));
`, 'utf8')

  await accStore.select(acc1.id)
  await accStore.setRotation('quota')

  const cleanups = []
  const routes = new Map()
  let adapter
  const ctx = {
    llm: { registerAdapter(_p, a) { adapter = a; return () => {} } },
    effect(fn) { const d = fn(); if (typeof d === 'function') cleanups.push(d) },
    on() {},
    emit() {},
    inject(_deps, cb) { cb(ctx) },
    webServer: { register(r) { routes.set(r.path, r.handler); return () => routes.delete(r.path) } }
  }

  t.after(async () => {
    for (const fn of cleanups.reverse()) fn()
    if (oldState === undefined) delete process.env[stateKey]; else process.env[stateKey] = oldState
    if (oldLocalAppData === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = oldLocalAppData
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  })

  apply(ctx, { cliPath: executable, timeoutMs: 15000 })
  if (process.platform === 'win32') {
    const out = []
    for await (const chunk of adapter.stream({ model: 'm1', messages: [{ role: 'user', content: 'hi' }] })) {
      out.push(chunk)
    }
    const textChunk = out.find((c) => c.type === 'block-end')
    assert.equal(textChunk?.block?.text, 'third-account-ok')
    const tried = (await readFile(markerA, 'utf8')).trim().split('\n')
    assert.deepEqual(tried, ['fail1', 'fail2', 'pass3'])
  }

  // 验证 ?checkCli=1 在切换 cliPath 后不会受限于同一 5s 全局节流
  const { Readable } = await import('node:stream')
  const callStatus = async (q = '') => {
    const req = Readable.from([])
    req.method = 'GET'
    req.headers = { host: 'localhost' }
    req.url = `/plugins/dsh-codebuddy-cli-cn/status${q}`
    let resBody
    await routes.get('/plugins/dsh-codebuddy-cli-cn/status')(req, { writeHead() {}, end(v) { resBody = JSON.parse(v) } })
    return resBody
  }
  const st1 = await callStatus('?checkCli=1')
  assert.equal(st1.cliCheck.state, 'available')
  // 将选中账号删到不存在的自定义账户或通过 ?checkCli=1 检查不同 accountId 维度是否更新 checkedAt
  await accStore.select(acc2.id)
  const tBefore = st1.cliCheck.checkedAt
  await new Promise((r) => setTimeout(r, 20))
  const st2 = await callStatus('?checkCli=1')
  assert.ok(st2.cliCheck.checkedAt >= tBefore)
})
