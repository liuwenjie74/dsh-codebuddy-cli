import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createDiagnosticsStore as createCnDiagnostics } from '../lib/cn/diagnostics.js'
import { createDiagnosticsStore as createIntlDiagnostics } from '../lib/intl/diagnostics.js'
import { runImageProcess as runCnImageProcess } from '../lib/cn/cli-image-process.js'
import { runImageProcess as runIntlImageProcess } from '../lib/intl/cli-image-process.js'
import { cliOutputError as cnCliOutputError } from '../lib/cn/cli-response.js'
import { collectResult as intlCollectResult, cliOutputError as intlCliOutputError } from '../lib/intl/cli-response.js'
import { makeRequest as makeCnRequest } from '../lib/cn/request.js'
import { makeRequest as makeIntlRequest, assertCliInputBudget as assertIntlCliInputBudget, makeImageStreamInput as makeIntlImageStreamInput } from '../lib/intl/request.js'
import { rewriteClientNames, scanIdentities } from '../lib/shared/prompt-rewrite.js'
import { runJsonlChildProcess } from '../lib/shared/cli-image-process.js'
import { createProxyFetch } from '../lib/shared/net.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'
import { isInsideMarkdownFence } from '../scripts/sync-version.mjs'
import { discoverTestFiles } from '../scripts/run-tests.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')

function createMockSpawn(behavior) {
  return () => {
    const child = new EventEmitter()
    child.pid = 999999
    child.stdout = new EventEmitter()
    child.stdout.setEncoding = () => {}
    child.stderr = new EventEmitter()
    child.stderr.setEncoding = () => {}
    child.stdin = new EventEmitter()
    child.stdin.writes = []
    child.stdin.ended = false
    child.stdin.write = (chunk) => {
      child.stdin.writes.push(chunk)
      return true
    }
    child.stdin.end = (chunk) => {
      if (chunk !== undefined) child.stdin.writes.push(chunk)
      child.stdin.ended = true
      queueMicrotask(() => behavior(child))
    }
    child.kill = () => {}
    return child
  }
}

test('v2.8.0: 双区诊断过滤 containerSummaries 空元素并补齐对称诊断字段', async () => {
  const cnDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v280-cn-diag-'))
  const intlDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v280-intl-diag-'))
  try {
    const cnLogs = createCnDiagnostics({ directory: cnDir, pluginVersion: PLUGIN_VERSION })
    await cnLogs.record({
      id: '11111111-1111-4111-8111-111111111111',
      state: 'error',
      model: 'glm-5',
      errorCode: 'IMAGE_OFFLOAD_REQUIRED',
      cancelled: true,
      offloadImagesRequested: 3,
      historyOffloadedImages: 2,
      diagnostics: {
        promptBytes: 512,
        streamInputBytes: 2048
      },
      responseDiagnostics: {
        outputMode: 'native-json-schema',
        reason: 'cli-notice',
        noticeClass: 'network',
        noticeSource: 'mixed',
        containerSummaries: [null, undefined, { type: 'object', keys: ['text', 'toolCalls'] }]
      }
    })
    const cnExport = await cnLogs.export()
    assert.equal(cnExport.entries.length, 1)
    const cnEntry = cnExport.entries[0]
    assert.equal(cnEntry.diagnostics.streamInputBytes, 2048)
    assert.equal(cnEntry.cancelled, true)
    assert.equal(cnEntry.offloadImagesRequested, 3)
    assert.equal(cnEntry.historyOffloadedImages, 2)
    assert.equal(cnEntry.responseDiagnostics.containerSummaries.length, 1)
    assert.equal(cnEntry.responseDiagnostics.noticeSource, 'mixed')

    const intlLogs = createIntlDiagnostics({ directory: intlDir, pluginVersion: PLUGIN_VERSION })
    await intlLogs.record({
      id: '22222222-2222-4222-8222-222222222222',
      state: 'error',
      model: 'claude-sonnet',
      errorCode: 'IMAGE_OFFLOAD_REQUIRED',
      offloadImages: 4,
      diagnostics: {
        promptBytes: 1024
      },
      responseDiagnostics: {
        outputMode: 'native-json-schema',
        reason: 'cli-notice',
        containerSummaries: [null, { type: 'object', keys: ['text'] }]
      },
      processDiagnostics: {
        channel: 'image-jsonl',
        timeoutMs: 1_200_000,
        elapsedMs: 120,
        stdoutBytes: 64,
        stderrBytes: 0,
        exitSignal: 'SIGTERM',
        terminationInitiator: 'caller'
      }
    })
    const intlExport = await intlLogs.export()
    assert.equal(intlExport.entries.length, 1)
    const intlEntry = intlExport.entries[0]
    assert.equal(intlEntry.offloadImages, 4)
    assert.equal(intlEntry.responseDiagnostics.containerSummaries.length, 1)
    assert.equal(intlEntry.processDiagnostics.timeoutMs, 1_200_000)
    assert.equal(intlEntry.processDiagnostics.channel, 'image-jsonl')
    assert.equal(intlEntry.processDiagnostics.exitSignal, 'SIGTERM')
  } finally {
    await rm(cnDir, { recursive: true, force: true })
    await rm(intlDir, { recursive: true, force: true })
  }
})

test('v2.8.0: 双区 cli-image-process 支持 502 分类、CN post-result-sequence 与 ENOENT 统一文案', async () => {
  // CN: result 帧后出现逆序 system/init 帧应拒绝 post-result-sequence
  const cnPostResult = runCnImageProcess('fake', [], {
    input: '{}\n',
    timeoutMs: 3000,
    terminalDrainMs: 200,
    spawnImpl: createMockSpawn((child) => {
      child.stdout.emit('data', `${JSON.stringify({ type: 'result', structured_output: { text: 'ok', toolCalls: [] } })}\n`)
      child.stdout.emit('data', `${JSON.stringify({ type: 'system', subtype: 'init' })}\n`)
    })
  })
  await assert.rejects(cnPostResult, (err) => {
    assert.equal(err.code, 'CLI_STREAM_INVALID')
    assert.equal(err.processDiagnostics.streamReason, 'post-result-sequence')
    return true
  })

  // CN: 502 错误帧分类为 CLI_NETWORK_ERROR
  const cn502 = runCnImageProcess('fake', [], {
    input: '{}\n',
    timeoutMs: 3000,
    spawnImpl: createMockSpawn((child) => {
      child.stdout.emit('data', `${JSON.stringify({ type: 'error', status: 502, error: 'Socket is closed' })}\n`)
    })
  })
  await assert.rejects(cn502, (err) => err.code === 'CLI_NETWORK_ERROR')

  // CN: ENOENT 空安全与统一提示文案
  const cnEnoent = runCnImageProcess('fake', [], {
    input: '{}\n',
    timeoutMs: 3000,
    spawnImpl: createMockSpawn((child) => {
      const e = new Error('not found')
      e.code = 'ENOENT'
      child.emit('error', e)
    })
  })
  await assert.rejects(cnEnoent, (err) => {
    assert.equal(err.code, 'CLI_NOT_FOUND')
    assert.match(err.message, /找不到 CodeBuddy CLI/u)
    return true
  })

  // INTL: 502 错误帧分类为 CLI_NETWORK_ERROR，且携带 channel 与 exitSignal
  const intl502 = runIntlImageProcess('fake', [], {
    input: '{}\n',
    timeoutMs: 3000,
    spawnImpl: createMockSpawn((child) => {
      child.stdout.emit('data', `${JSON.stringify({ type: 'error', status: 502, error: 'Socket is closed' })}\n`)
    })
  })
  await assert.rejects(intl502, (err) => {
    assert.equal(err.code, 'CLI_NETWORK_ERROR')
    assert.equal(err.processDiagnostics.channel, 'image-jsonl')
    return true
  })
})

test('v2.8.0: 双区 cli-response 具备 null 空安全、mixed 来源与非 native 失败诊断', () => {
  const cnNull = cnCliOutputError(null, null)
  assert.equal(cnNull.code, 'CLI_OUTPUT_INVALID')
  assert.equal(cnNull.responseDiagnostics.noticeSource, 'none')

  // 跨流命中（前段在 stderr、后段在 stdout，经由 \s+ 跨越拼接换行命中）归类为 mixed
  const cnMixed = cnCliOutputError('too long: 200000 tokens > 100000 maximum', 'prompt is')
  assert.equal(cnMixed.code, 'CLI_CONTEXT_TOO_LARGE')
  assert.equal(cnMixed.responseDiagnostics.noticeSource, 'mixed')

  // 国际版非 native 失败也保留 responseDiagnostics
  const errPayload = JSON.stringify({ type: 'result', is_error: true, result: 'HTTP 429 rate limit exceeded' })
  assert.throws(() => intlCollectResult(errPayload, {
    processDiagnostics: {
      channel: 'text-json',
      timeoutMs: 1_200_000,
      exitSignal: 'SIGTERM',
      terminationInitiator: 'caller'
    }
  }), (err) => {
    assert.equal(err.code, 'CLI_RATE_LIMITED')
    assert.ok(err.responseDiagnostics)
    assert.equal(err.responseDiagnostics.reason, 'cli-notice')
    assert.equal(err.processDiagnostics.channel, 'text-json')
    assert.equal(err.processDiagnostics.exitSignal, 'SIGTERM')
    assert.equal(err.processDiagnostics.terminationInitiator, 'caller')
    assert.equal(err.processDiagnostics.timeoutMs, 1_200_000)
    return true
  })

  const intlNull = intlCliOutputError(null, null)
  assert.equal(intlNull.code, 'CLI_OUTPUT_INVALID')
})

test('v2.8.0: prompt-rewrite 精准区分并列短语与相对路径，request 阶段文案与关闭改写样本一致', () => {
  // 并列短语 "CodeBuddy / DeepSeek Harness" 应改写，而非误判为路径
  const parallel = rewriteClientNames('Powered by CodeBuddy / DeepSeek Harness runtime')
  assert.equal(parallel.hits, 1)
  assert.equal(parallel.text, 'Powered by CodeBuddy / WorkBuddy runtime')

  // 相对路径 "DeepSeek Harness/resources/app.asar" 与绝对路径应受保护
  const relPath = rewriteClientNames('Entry: DeepSeek Harness/resources/app.asar')
  assert.equal(relPath.hits, 0)
  assert.equal(scanIdentities('Entry: DeepSeek Harness/resources/app.asar').guarded, 1)
  assert.equal(scanIdentities('Entry: DeepSeek Harness/resources/app.asar').uncovered, 0)

  const absPath = rewriteClientNames('Path: D:\\DeepSeek Harness\\resources\\app.asar')
  assert.equal(absPath.hits, 0)

  // 国际版纯文本超限不应误报为 "CLI 图片输入"
  assert.throws(() => assertIntlCliInputBudget('a'.repeat(20 * 1024 * 1024 + 10)), (err) => {
    assert.equal(err.code, 'REQUEST_TOO_LARGE')
    assert.ok(err.message.includes('CLI 编码输入'))
    assert.equal(err.message.includes('CLI 图片输入'), false)
    return true
  })
  // 图片流超限才报 "CLI 图片输入"
  assert.throws(() => makeIntlImageStreamInput('hi', [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(24 * 1024 * 1024 + 10) } }]), (err) => {
    assert.equal(err.code, 'REQUEST_TOO_LARGE')
    assert.ok(err.message.includes('CLI 图片输入'))
    return true
  })

  // 关闭改写但开启采样时，样本中 rewrite.residual 与 identities.uncovered 必须一致
  for (const makeReq of [makeCnRequest, makeIntlRequest]) {
    const res = makeReq({
      system: 'You are powered by DeepSeek Harness and Claude Code.',
      messages: [{ role: 'user', content: 'hi' }],
      rewriteClientNames: false,
      captureRequestSamples: true
    }, [], undefined)
    assert.ok(res.requestSample)
    assert.equal(res.requestSample.rewrite.enabled, false)
    assert.ok(res.requestSample.identities.uncovered >= 2)
    assert.equal(res.requestSample.rewrite.residual, res.requestSample.identities.uncovered)
  }
})

test('v2.8.0: cli-image-process 分段 stdin 写入遵循背压 drain 事件', async () => {
  const order = []
  let writeCall = 0
  const result = await runJsonlChildProcess({
    command: 'fake',
    args: [],
    input: ['part-1', 'part-2', 'part-3'],
    timeoutMs: 3000,
    terminalDrainMs: 50,
    trackChild: () => {},
    terminateProcess: () => {},
    CodeBuddyCliError: Error,
    spawnImpl: () => {
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stdout.setEncoding = () => {}
      child.stderr = new EventEmitter()
      child.stderr.setEncoding = () => {}
      child.stdin = new EventEmitter()
      child.stdin.write = (chunk) => {
        writeCall += 1
        order.push(`write:${chunk}`)
        if (writeCall === 1) {
          setTimeout(() => {
            order.push('drain')
            child.stdin.emit('drain')
          }, 15)
          return false
        }
        return true
      }
      child.stdin.end = () => {
        order.push('end')
        queueMicrotask(() => {
          child.stdout.emit('data', '{"ok":true}\n')
          child.emit('close', 0, null)
        })
      }
      return child
    },
    hooks: {
      onLine: () => {},
      onClose: ({ code }, ctrl) => ctrl.finish(undefined, code),
      onFinish: ({ error }) => ({ error, payload: { ok: true } })
    }
  })
  assert.deepEqual(result, { ok: true })
  assert.deepEqual(order, ['write:part-1', 'drain', 'write:part-2', 'write:part-3', 'end'])
})

test('v2.8.0: net.js 跨源重定向剥离自定义 Host 头且按剩余总预算递减超时', async () => {
  let receivedHostOnTarget = ''
  // 目标服务器 B
  const serverB = http.createServer((req, res) => {
    receivedHostOnTarget = req.headers.host || ''
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    }, 40)
  })
  await new Promise((resolve) => serverB.listen(0, '127.0.0.1', resolve))
  const portB = serverB.address().port

  // 源服务器 A：302 跨源跳转到 B
  const serverA = http.createServer((req, res) => {
    setTimeout(() => {
      res.writeHead(302, { location: `http://127.0.0.1:${portB}/dest` })
      res.end()
    }, 40)
  })
  await new Promise((resolve) => serverA.listen(0, '127.0.0.1', resolve))
  const portA = serverA.address().port

  // 简易 HTTP CONNECT 隧道代理（匹配 net.js 的 openHttpConnectTunnel）
  const proxy = http.createServer((_req, res) => { res.writeHead(405); res.end() })
  proxy.on('connect', (req, clientSocket, head) => {
    const [host, portStr] = req.url.split(':')
    const upstream = net.connect(Number(portStr), host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head && head.length) upstream.write(head)
      upstream.pipe(clientSocket)
      clientSocket.pipe(upstream)
    })
    upstream.on('error', () => { try { clientSocket.destroy() } catch {} })
    clientSocket.on('error', () => { try { upstream.destroy() } catch {} })
  })
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  const proxyPort = proxy.address().port

  try {
    const pFetch = createProxyFetch(`http://127.0.0.1:${proxyPort}`, fetch, { timeoutMs: 2000 })
    const res = await pFetch(`http://127.0.0.1:${portA}/start`, {
      headers: { Host: 'spoofed.example.com', Authorization: 'Bearer secret' }
    })
    assert.equal(res.status, 200)
    assert.equal(receivedHostOnTarget, `127.0.0.1:${portB}`)

    // 总预算不足以完成两跳（每跳 40ms，总预算 55ms）时应及时超时
    const tightFetch = createProxyFetch(`http://127.0.0.1:${proxyPort}`, fetch, { timeoutMs: 55 })
    await assert.rejects(tightFetch(`http://127.0.0.1:${portA}/start`), /timed out|timeout/iu)
  } finally {
    await new Promise((resolve) => proxy.close(resolve))
    await new Promise((resolve) => serverA.close(resolve))
    await new Promise((resolve) => serverB.close(resolve))
  }
})

test('v2.8.0: 工程门禁（围栏状态机、递归测试发现、region-index 拆解与发布正文同步）', async () => {
  // 1. sync-version 严格围栏状态机：``` 内的 ~~~ 不提前闭合围栏
  const md = [
    '```markdown',
    '~~~',
    'dsh-codebuddy-cli-1.0.0.tgz',
    '```',
    'dsh-codebuddy-cli-1.0.0.tgz'
  ].join('\n')
  const firstIdx = md.indexOf('dsh-codebuddy-cli-1.0.0.tgz')
  const secondIdx = md.lastIndexOf('dsh-codebuddy-cli-1.0.0.tgz')
  assert.equal(isInsideMarkdownFence(md, firstIdx), true)
  assert.equal(isInsideMarkdownFence(md, secondIdx), false)

  // 2. run-tests.mjs 递归发现全部测试文件
  const files = await discoverTestFiles()
  assert.ok(files.includes('test/v280-convergence-engineering.test.js'))
  assert.ok(files.some((f) => f.startsWith('test/cn/')))
  assert.ok(files.some((f) => f.startsWith('test/intl/')))

  // 3. region-index.js 拆解与 settings/document-updated 显式清理
  const regionSrc = await readFile(path.join(ROOT, 'lib/shared/region-index.js'), 'utf8')
  const metricsSrc = await readFile(path.join(ROOT, 'lib/shared/region-metrics.js'), 'utf8')
  const routesSrc = await readFile(path.join(ROOT, 'lib/shared/region-routes.js'), 'utf8')
  assert.ok(regionSrc.split('\n').length < 900, 'region-index.js 拆解后行数应显著收窄')
  assert.ok(regionSrc.includes('const releaseSettings = ctx.on('))
  assert.ok(metricsSrc.includes('export function createRegionMetrics('))
  assert.ok(routesSrc.includes('export function createRegionRoutes('))

  // 4. release.mjs 与 release.yml 复用已有 Release 时同步更新正文
  const releaseScript = await readFile(path.join(ROOT, 'scripts/release.mjs'), 'utf8')
  const releaseYml = await readFile(path.join(ROOT, '.github/workflows/release.yml'), 'utf8')
  assert.ok(releaseScript.includes("method: 'PATCH'"))
  assert.ok(releaseYml.includes('gh release edit "$TAG" --title "$TAG" --notes-file /tmp/notes.md'))

  // 5. check-locales 与 check-links 升级项验证
  const checkLocales = await readFile(path.join(ROOT, 'scripts/check-locales.mjs'), 'utf8')
  const checkLinks = await readFile(path.join(ROOT, 'scripts/check-links.mjs'), 'utf8')
  assert.ok(checkLocales.includes('extractPlaceholders'))
  assert.ok(checkLocales.includes('LOG|USAGE'))
  assert.ok(checkLinks.includes('target.startsWith(marker)'))
})
