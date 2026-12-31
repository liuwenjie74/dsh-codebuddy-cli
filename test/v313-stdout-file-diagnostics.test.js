import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { runProcess as runCnProcess } from '../lib/cn/cli-process.js'
import { runProcess as runIntlProcess } from '../lib/intl/cli-process.js'
import { collectStructuredResult as collectCnStructured, collectResult as collectCnResult } from '../lib/cn/cli-response.js'
import { collectStructuredResult as collectIntlStructured, collectResult as collectIntlResult } from '../lib/intl/cli-response.js'
import { runImageProcess as runCnImageProcess } from '../lib/cn/cli-image-process.js'
import { runImageProcess as runIntlImageProcess } from '../lib/intl/cli-image-process.js'
import { createDiagnosticsStore as createCnDiagnostics } from '../lib/cn/diagnostics.js'
import { createDiagnosticsStore as createIntlDiagnostics } from '../lib/intl/diagnostics.js'
import { finalResult } from '../lib/shared/cli-response.js'

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v313-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

async function listOutTempDirs() {
  const entries = await readdir(os.tmpdir()).catch(() => [])
  return new Set(entries.filter((name) => name.startsWith('dsh-cb-out-')))
}

async function waitForNoNewTempDirs(beforeSet, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const current = await listOutTempDirs()
    const leaked = [...current].filter((name) => !beforeSet.has(name))
    if (leaked.length === 0) return []
    await new Promise((r) => setTimeout(r, 40))
  }
  const finalSet = await listOutTempDirs()
  return [...finalSet].filter((name) => !beforeSet.has(name))
}

function assertHiddenRawResult(error, expected) {
  const desc = Object.getOwnPropertyDescriptor(error, 'rawResult')
  assert.ok(desc, '错误对象应挂载 rawResult')
  assert.equal(desc.enumerable, false, 'rawResult 必须为不可枚举属性')
  assert.equal(desc.value, expected)
  assert.equal(Object.keys(error).includes('rawResult'), false, 'Object.keys 不得暴露 rawResult')
  assert.equal(JSON.stringify(error).includes(expected.slice(0, Math.min(32, expected.length))), false, 'JSON.stringify 不得暴露 rawResult')
  assert.equal(error.message.includes(expected.slice(0, Math.min(32, expected.length))), false, 'error.message 不得暴露 rawResult')
}

test('v3.1.3 #1: stdoutToFile=true 根治双区大输出（768 KB）退出竞态截断且无临时文件残留', async () => {
  const before = await listOutTempDirs()
  // 模拟官方 CLI 写出 >512 KB JSON 数组后立即 process.exit(0) 的退出竞态
  const script = [
    "const text = 'OK_' + 'A'.repeat(780 * 1024) + '_END';",
    "const payload = JSON.stringify([{ type: 'system', subtype: 'init' }, { type: 'result', structured_output: { text, toolCalls: [] }, usage: { input_tokens: 1, output_tokens: 2 } }]);",
    'process.stdout.write(payload);',
    'process.exit(0);'
  ].join('')

  for (const [label, runProc, collect] of [
    ['cn', runCnProcess, collectCnStructured],
    ['intl', runIntlProcess, collectIntlStructured]
  ]) {
    const res = await runProc(process.execPath, ['-e', script], { timeoutMs: 10000, stdoutToFile: true })
    assert.ok(res.processDiagnostics.stdoutBytes > 780 * 1024, `${label} stdoutBytes 应完整记录大输出字节数`)
    assert.equal(res.processDiagnostics.closeObserved, true)
    assert.equal(res.processDiagnostics.exitCode, 0)
    const parsed = collect(res.stdout, res)
    assert.ok(parsed.result.text.startsWith('OK_'))
    assert.ok(parsed.result.text.endsWith('_END'))
    assert.equal(parsed.result.text.length, 780 * 1024 + 7)
  }

  assert.deepEqual(await waitForNoNewTempDirs(before), [], '正常完成后不得残留 dsh-cb-out-* 临时目录')
})

test('v3.1.3 #2: stdoutToFile=true 实时熔断超过 maxStdoutBytes 的失控子进程并清理临时文件', async () => {
  const before = await listOutTempDirs()
  const maxBytes = 64 * 1024
  // 持续写超限后保持存活，验证不等自然退出或总超时即被实时熔断
  const script = "const chunk = 'X'.repeat(32 * 1024); const iv = setInterval(() => process.stdout.write(chunk), 20); setTimeout(() => { clearInterval(iv); process.exit(0) }, 15000);"
  const startedAt = Date.now()
  await assert.rejects(
    runCnProcess(process.execPath, ['-e', script], { timeoutMs: 10000, maxStdoutBytes: maxBytes, stdoutToFile: true }),
    (error) => {
      assert.equal(error.code, 'CLI_OUTPUT_TOO_LARGE')
      assert.equal(error.processDiagnostics.terminationInitiator, 'parser')
      assert.ok(error.processDiagnostics.stdoutBytes > maxBytes)
      return true
    }
  )
  assert.ok(Date.now() - startedAt < 5000, '应在子进程自然退出前实时熔断')
  assert.deepEqual(await waitForNoNewTempDirs(before), [], 'CLI_OUTPUT_TOO_LARGE 后不得残留临时目录')

  // 退出瞬间写爆：close 前 fstat 拦截，防止 readFile OOM
  const fastBurst = "process.stdout.write('Y'.repeat(128 * 1024)); process.exit(0);"
  await assert.rejects(
    runIntlProcess(process.execPath, ['-e', fastBurst], { timeoutMs: 5000, maxStdoutBytes: maxBytes, stdoutToFile: true }),
    (error) => {
      assert.equal(error.code, 'CLI_OUTPUT_TOO_LARGE')
      assert.equal(error.processDiagnostics.terminationInitiator, 'parser')
      return true
    }
  )
  assert.deepEqual(await waitForNoNewTempDirs(before), [], '退出瞬间超限后不得残留临时目录')
})

test('v3.1.3 #3: stdoutToFile=true 首包超时（CLI_TIMEOUT + first-byte-timeout）与有输出后放行慢请求', async () => {
  const before = await listOutTempDirs()

  // 1. 静默挂起子进程：按 firstByteTimeoutMs 提前中止
  const hangStarted = Date.now()
  await assert.rejects(
    runCnProcess(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], {
      timeoutMs: 8000,
      firstByteTimeoutMs: 400,
      stdoutToFile: true
    }),
    (error) => {
      // 保持仓库既有 CLI_TIMEOUT 错误码契约，并以 streamReason 标记首包超时
      assert.equal(error.code, 'CLI_TIMEOUT')
      assert.match(error.message, /首包超时/u)
      assert.equal(error.processDiagnostics.streamReason, 'first-byte-timeout')
      assert.equal(error.processDiagnostics.deadlineReached, true)
      assert.equal(error.processDiagnostics.terminationInitiator, 'deadline')
      assert.equal(error.processDiagnostics.stdoutBytes, 0)
      return true
    }
  )
  assert.ok(Date.now() - hangStarted < 4000, '首包超时应显著早于总超时触发')

  // 2. 在 firstByteTimeoutMs 内（早于 250ms 轮询间隔）已产生输出，随后慢完成：不得误杀且记录 firstByteMs
  const slowScript = "process.stdout.write('{\"type\":\"result\",\"structured_output\":{\"text\":\"'); setTimeout(() => { process.stdout.write('slow_ok\",\"toolCalls\":[]}}'); process.exit(0) }, 650);"
  const ok = await runIntlProcess(process.execPath, ['-e', slowScript], {
    timeoutMs: 5000,
    firstByteTimeoutMs: 180,
    stdoutToFile: true
  })
  assert.equal(collectIntlStructured(ok.stdout, ok).result.text, 'slow_ok')
  assert.ok(Number.isFinite(ok.processDiagnostics.firstByteMs), '应记录 firstByteMs')
  assert.deepEqual(await waitForNoNewTempDirs(before), [], '首包超时与慢请求结束后不得残留临时目录')
})

test('v3.1.3 #4: stdoutToFile=true 在 ABORTED、CLI_TIMEOUT、CLI_NOT_FOUND 全路径下均无临时文件残留', async () => {
  const before = await listOutTempDirs()

  // 1. 预取消
  const preAbort = new AbortController()
  preAbort.abort()
  await assert.rejects(
    runCnProcess(process.execPath, ['-e', ''], { signal: preAbort.signal, stdoutToFile: true }),
    { code: 'ABORTED' }
  )

  // 2. 运行中取消
  const midAbort = new AbortController()
  const running = runCnProcess(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], {
    timeoutMs: 10000,
    signal: midAbort.signal,
    stdoutToFile: true
  })
  setTimeout(() => midAbort.abort(), 120)
  await assert.rejects(running, { code: 'ABORTED' })

  // 3. 总超时（已有首包输出后卡死）
  await assert.rejects(
    runIntlProcess(process.execPath, ['-e', "process.stdout.write('x'); setInterval(()=>{}, 1000)"], {
      timeoutMs: 500,
      firstByteTimeoutMs: 0,
      stdoutToFile: true
    }),
    (error) => error.code === 'CLI_TIMEOUT' && error.processDiagnostics.deadlineReached === true
  )

  // 4. 启动失败（CLI_NOT_FOUND）
  await assert.rejects(
    runCnProcess('definitely-nonexistent-dsh-cb-bin-313', [], { timeoutMs: 2000, stdoutToFile: true }),
    { code: 'CLI_NOT_FOUND' }
  )

  assert.deepEqual(await waitForNoNewTempDirs(before), [], '所有异常路径均不得残留 dsh-cb-out-* 临时目录')
})

test('v3.1.3 #5: 解析失败挂载不可枚举 rawResult 并支持 armCapture 脱敏采集，严守 stderr 与含图隐私红线', async (t) => {
  await withTempDir(t, async (dir) => {
    const cnStore = createCnDiagnostics({ directory: path.join(dir, 'cn') })
    const intlStore = createIntlDiagnostics({ directory: path.join(dir, 'intl') })
    const secretStdout = 'Authorization: Bearer super_secret_tok_987654\n{"type":"result","truncated":'
    const secretStderr = 'STDERR_PRIVATE_MARKER_DO_NOT_CAPTURE'

    // 1. 截断 JSON -> CLI_OUTPUT_INVALID（不含 stderr、不可枚举、脱敏采集）
    for (const [store, collect] of [[cnStore, collectCnStructured], [intlStore, collectIntlStructured]]) {
      let caught = null
      try { collect(secretStdout, { stderr: secretStderr }) } catch (e) { caught = e }
      assert.equal(caught?.code, 'CLI_OUTPUT_INVALID')
      assertHiddenRawResult(caught, secretStdout)
      assert.equal(caught.rawResult.includes('STDERR_PRIVATE_MARKER'), false, 'rawResult 严禁混入 stderr')

      store.arm()
      await store.record({ id: 'call-trunc', state: 'error', errorCode: caught.code, model: 'm1' }, caught.rawResult)
      const brief = await store.export(false)
      const detailed = await store.export(true)
      assert.equal(brief.entries[0].captureAttempted, true)
      assert.equal(brief.entries[0].sampleAvailable, true)
      assert.equal(detailed.entries[0].sample.head.includes('super_secret_tok_987654'), false, '样本必须经 redact.js 脱敏')
      assert.equal(detailed.entries[0].sample.head.includes('[REDACTED]'), true)
      assert.equal(JSON.stringify(detailed).includes('STDERR_PRIVATE_MARKER'), false)
    }

    // 2. !isRecord(document) -> CLI_OUTPUT_INVALID
    const primitiveOut = '"just-a-string-secret-sk-1234567890abcdef"'
    for (const collect of [collectCnResult, collectIntlResult]) {
      assert.throws(() => collect(primitiveOut, { stderr: secretStderr }), (err) => {
        assert.equal(err.code, 'CLI_OUTPUT_INVALID')
        assertHiddenRawResult(err, primitiveOut)
        return true
      })
    }

    // 3. 非 native finalResult 无结果 JSON 数组 -> CLI_OUTPUT_INVALID
    const arrayRaw = JSON.stringify([{ type: 'system', subtype: 'init', token: 'sk-arrsecret1234567890' }])
    assert.throws(() => finalResult(JSON.parse(arrayRaw), false, undefined, arrayRaw), (err) => {
      assert.equal(err.code, 'CLI_OUTPUT_INVALID')
      assertHiddenRawResult(err, arrayRaw)
      return true
    })
    assert.throws(() => collectCnResult(arrayRaw, { stderr: secretStderr }), (err) => {
      assert.equal(err.code, 'CLI_OUTPUT_INVALID')
      assertHiddenRawResult(err, arrayRaw)
      return true
    })
    assert.throws(() => collectIntlResult(arrayRaw, { stderr: secretStderr }), (err) => {
      assert.equal(err.code, 'CLI_OUTPUT_INVALID')
      assertHiddenRawResult(err, arrayRaw)
      return true
    })

    // 4. 纯文本流式 CLI_STREAM_INVALID（partial-tail / json-parse / frame-shape）挂载坏行且不混入 stderr
    const tailText = '{"type":"result","partial":"sk-streamsecret1234567890"'
    const tailScript = `process.stderr.write(${JSON.stringify(secretStderr)}); process.stdout.write(${JSON.stringify(tailText)}); process.exit(0);`
    for (const [runImg, expectedReason] of [[runCnImageProcess, 'partial-tail'], [runIntlImageProcess, 'json-parse']]) {
      await assert.rejects(
        runImg(process.execPath, ['-e', tailScript], { input: '', timeoutMs: 5000, channelLabel: 'CLI 流式通道' }),
        (err) => {
          assert.equal(err.code, 'CLI_STREAM_INVALID')
          assert.equal(err.processDiagnostics.streamReason, expectedReason)
          assertHiddenRawResult(err, tailText)
          assert.equal(err.rawResult.includes('STDERR_PRIVATE_MARKER'), false)
          return true
        }
      )
    }

    // 5. 含图请求即使开启 armCapture，严格保持 sampleAvailable === false
    const imgStore = createCnDiagnostics({ directory: path.join(dir, 'img') })
    imgStore.arm()
    await imgStore.record({ id: 'call-img', state: 'error', errorCode: 'CLI_OUTPUT_INVALID', model: 'm1', imageRequest: true }, undefined)
    const imgBrief = await imgStore.export(false)
    assert.equal(imgBrief.entries[0].captureAttempted, true)
    assert.equal(imgBrief.entries[0].sampleAvailable, false, '含图请求失败严禁落盘样本')
  })
})
