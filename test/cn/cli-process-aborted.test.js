import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runProcess } from '../../lib/cn/cli-process.js'
import { createDiagnosticsStore } from '../../lib/cn/diagnostics.js'

test('cn runProcess attaches processDiagnostics and upstream noticeClass on ABORTED', async () => {
  const controller = new AbortController()
  const script = [
    "process.stderr.write('Error: 401 authentication required\\n');",
    'setTimeout(() => {}, 5000);'
  ].join(' ')
  setTimeout(() => controller.abort(), 500)

  await assert.rejects(
    runProcess(process.execPath, ['-e', script], { signal: controller.signal, timeoutMs: 5000 }),
    (error) => {
      assert.equal(error.code, 'ABORTED')
      assert.equal(error.processDiagnostics?.channel, 'text-json')
      assert.equal(error.processDiagnostics?.terminationInitiator, 'caller')
      assert.ok(error.processDiagnostics?.elapsedMs >= 50)
      assert.ok(error.processDiagnostics?.stderrBytes > 0)
      assert.equal(error.responseDiagnostics?.noticeClass, 'auth')
      assert.equal(error.responseDiagnostics?.noticeSource, 'stderr')
      return true
    }
  )
})

test('cn runProcess attaches processDiagnostics when signal is already aborted', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    runProcess(process.execPath, ['-e', ''], { signal: controller.signal, timeoutMs: 5000 }),
    (error) => {
      assert.equal(error.code, 'ABORTED')
      assert.equal(error.processDiagnostics?.terminationInitiator, 'caller')
      assert.equal(error.processDiagnostics?.elapsedMs, 0)
      return true
    }
  )
})

test('cn diagnostics separates ABORTED control events from failures', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-cn-diag-aborted-'))
  t.after(async () => {
    await rm(directory, { recursive: true, force: true })
  })
  const store = createDiagnosticsStore({ directory })
  await store.ready
  await store.record({
    state: 'error',
    at: Date.now(),
    model: 'deepseek-v4.1-flash',
    durationMs: 1200,
    errorCode: 'ABORTED',
    cancelled: true,
    processDiagnostics: {
      channel: 'text-json',
      elapsedMs: 1200,
      terminationInitiator: 'caller',
      closeObserved: false
    }
  })
  assert.equal(store.status().cancellations, 1)
  assert.equal(store.status().failures, 0)
})
