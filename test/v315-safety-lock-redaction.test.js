import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'
import { CLIENT_SOURCE, loadClientFeedbackKit } from './helpers/ui-harness.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')

async function withTempDir(t, prefix, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix))
  t.after(() => rm(dir, { recursive: true, force: true }).catch(() => {}))
  return fn(dir)
}

function runNodeScript(code, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      cwd: REPO_ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.once('error', reject)
    child.once('close', (exitCode) => resolve({ exitCode, stdout, stderr }))
  })
}

function loadRedactUserPath() {
  const start = CLIENT_SOURCE.indexOf('function redactUserPath(')
  const end = CLIENT_SOURCE.indexOf('async function copyText(', start)
  assert.ok(start > 0 && end > start, '应在 lib/client.js 中定位 redactUserPath')
  return vm.runInNewContext(`(${CLIENT_SOURCE.slice(start, end).trim()})`)
}

test('v3.1.5 CB-01: 宿主 process.exit 时同步关闭 fd 并清理 stdoutToFile 临时目录', async (t) => {
  await withTempDir(t, 'dsh-v315-exit-', async (tempRoot) => {
    const cnProcessUrl = pathToFileURL(path.join(REPO_ROOT, 'lib/cn/cli-process.js')).href
    const script = `
      import { readdirSync } from 'node:fs'
      import os from 'node:os'
      import { runProcess } from ${JSON.stringify(cnProcessUrl)}

      const slowScript = "process.stdout.write('secret-reply-marker\\\\n'); setTimeout(() => {}, 15000)"
      void runProcess(process.execPath, ['-e', slowScript], {
        stdoutToFile: true,
        timeoutMs: 20000
      }).catch(() => {})

      const deadline = Date.now() + 5000
      while (Date.now() < deadline) {
        const dirs = readdirSync(os.tmpdir()).filter((n) => n.startsWith('dsh-cb-out-'))
        if (dirs.length > 0) {
          console.log(JSON.stringify({ seen: dirs }))
          await new Promise((r) => setTimeout(r, 80))
          process.exit(0)
        }
        await new Promise((r) => setTimeout(r, 20))
      }
      console.error('timed out waiting for dsh-cb-out-')
      process.exit(2)
    `
    const res = await runNodeScript(script, {
      TMPDIR: tempRoot,
      TEMP: tempRoot,
      TMP: tempRoot
    })
    assert.equal(res.exitCode, 0, `子进程退出异常: ${res.stderr || res.stdout}`)
    const parsed = JSON.parse(res.stdout.trim())
    assert.ok(parsed.seen.length > 0, '退出前应已创建 stdoutToFile 临时目录')
    const remaining = (await readdir(tempRoot)).filter((n) => n.startsWith('dsh-cb-out-'))
    assert.deepEqual(remaining, [], `process.exit 后不得残留临时输出目录，实际残留: ${remaining.join(',')}`)
  })
})

test('v3.1.5 CB-02: diagnostics.js 遇瞬态/持续 EBUSY 读锁时不误归档覆盖历史且解锁后自动合并', async (t) => {
  await withTempDir(t, 'dsh-v315-diag-', async (baseDir) => {
    const diagUrl = pathToFileURL(path.join(REPO_ROOT, 'lib/cn/diagnostics.js')).href
    const script = `
      import fsPromises from 'node:fs/promises'
      import { syncBuiltinESMExports } from 'node:module'
      import path from 'node:path'

      const baseDir = ${JSON.stringify(baseDir)}
      const makeErr = (code) => Object.assign(new Error(code), { code })

      const histId = '11111111-1111-4111-8111-111111111111'
      const keepId = '22222222-2222-4222-8222-222222222222'
      const new1Id = '33333333-3333-4333-8333-333333333333'
      const new2Id = '44444444-4444-4444-8444-444444444444'

      // 场景 1：瞬态 EBUSY（第 1 次失败，第 2 次成功）
      const transientDir = path.join(baseDir, 'transient')
      await fsPromises.mkdir(transientDir, { recursive: true })
      const transientFile = path.join(transientDir, 'diagnostics.json')
      await fsPromises.writeFile(transientFile, JSON.stringify({
        schemaVersion: 1,
        entries: [{ id: histId, state: 'ok', model: 'm1', timestamp: 1000 }]
      }), 'utf8')

      // 场景 2：持续 EBUSY（启动与首次写入均失败，解锁后第二次写入合并恢复）
      const lockedDir = path.join(baseDir, 'locked')
      await fsPromises.mkdir(lockedDir, { recursive: true })
      const lockedFile = path.join(lockedDir, 'diagnostics.json')
      await fsPromises.writeFile(lockedFile, JSON.stringify({
        schemaVersion: 1,
        entries: [{ id: keepId, state: 'ok', model: 'm1', timestamp: 2000 }]
      }), 'utf8')

      // 场景 3：真正损坏的 JSON 仍允许归档 .corrupt-*.bak
      const corruptDir = path.join(baseDir, 'corrupt')
      await fsPromises.mkdir(corruptDir, { recursive: true })
      const corruptFile = path.join(corruptDir, 'diagnostics.json')
      await fsPromises.writeFile(corruptFile, '{not-json', 'utf8')

      const origReadFile = fsPromises.readFile.bind(fsPromises)
      let transientCalls = 0
      let lockedActive = true
      fsPromises.readFile = async (p, enc) => {
        if (p === transientFile && transientCalls === 0) {
          transientCalls += 1
          throw makeErr('EBUSY')
        }
        if (p === lockedFile && lockedActive) {
          throw makeErr('EBUSY')
        }
        return origReadFile(p, enc)
      }
      syncBuiltinESMExports()

      const { createDiagnosticsStore } = await import(${JSON.stringify(diagUrl)})

      const s1 = createDiagnosticsStore({ directory: transientDir })
      await s1.ready
      const s1Status = s1.status()
      const s1Files = await fsPromises.readdir(transientDir)

      const s2 = createDiagnosticsStore({ directory: lockedDir })
      await s2.ready
      await s2.record({ id: new1Id, state: 'ok', model: 'm2', timestamp: 3000 })
      const s2LockedStatus = s2.status()
      const s2LockedRaw = JSON.parse(await origReadFile(lockedFile, 'utf8'))
      const s2LockedFiles = await fsPromises.readdir(lockedDir)

      lockedActive = false
      await s2.record({ id: new2Id, state: 'ok', model: 'm2', timestamp: 4000 })
      const s2RecoveredStatus = s2.status()
      const s2RecoveredRaw = JSON.parse(await origReadFile(lockedFile, 'utf8'))

      const s3 = createDiagnosticsStore({ directory: corruptDir })
      await s3.ready
      await s3.record({ id: '55555555-5555-4555-8555-555555555555', state: 'ok', model: 'm3', timestamp: 5000 })
      const s3Files = await fsPromises.readdir(corruptDir)

      console.log(JSON.stringify({
        transientCalls,
        s1Status,
        s1Files,
        s2LockedStatus,
        s2LockedIds: s2LockedRaw.entries.map((e) => e.id),
        s2LockedFiles,
        s2RecoveredStatus,
        s2RecoveredIds: s2RecoveredRaw.entries.map((e) => e.id),
        s3HasBak: s3Files.some((f) => f.includes('.corrupt-') && f.endsWith('.bak'))
      }))
    `
    const res = await runNodeScript(script)
    assert.equal(res.exitCode, 0, `子进程退出异常: ${res.stderr || res.stdout}`)
    const out = JSON.parse(res.stdout.trim())
    assert.equal(out.transientCalls, 1)
    assert.equal(out.s1Status.storageError, null)
    assert.equal(out.s1Status.entries, 1)
    assert.equal(out.s1Files.some((f) => f.includes('.corrupt-')), false)
    assert.equal(out.s2LockedStatus.storageError, 'LOG_READ_FAILED')
    assert.deepEqual(out.s2LockedIds, ['22222222-2222-4222-8222-222222222222'], '持续读锁期间不得覆盖原历史文件')
    assert.equal(out.s2LockedFiles.some((f) => f.includes('.corrupt-')), false, '读锁不得生成 .corrupt-*.bak')
    assert.equal(out.s2RecoveredStatus.storageError, null)
    assert.deepEqual(out.s2RecoveredIds, [
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
      '44444444-4444-4444-8444-444444444444'
    ], '解锁后应合并保留历史与全部新记录')
    assert.equal(out.s3HasBak, true, '真正损坏的 JSON 仍应归档 .corrupt-*.bak')
  })
})

test('v3.1.5 CB-02: usage-store.js 遇瞬态/持续 EPERM 读锁时不误归档覆盖 90 天历史且解锁后自动合并', async (t) => {
  await withTempDir(t, 'dsh-v315-usage-', async (baseDir) => {
    const usageUrl = pathToFileURL(path.join(REPO_ROOT, 'lib/shared/usage-store.js')).href
    const now = Date.now()
    const seedLine = JSON.stringify({
      at: now - 60_000,
      model: 'seed-model',
      state: 'ok',
      inputTokens: 100,
      outputTokens: 20,
      durationMs: 120
    }) + '\n'
    const script = `
      import fs from 'node:fs'
      import fsPromises from 'node:fs/promises'
      import { Readable } from 'node:stream'
      import { syncBuiltinESMExports } from 'node:module'
      import path from 'node:path'

      const baseDir = ${JSON.stringify(baseDir)}
      const seedLine = ${JSON.stringify(seedLine)}
      const now = ${JSON.stringify(now)}
      const makeErr = (code) => Object.assign(new Error(code), { code })

      const transientDir = path.join(baseDir, 'transient')
      await fsPromises.mkdir(transientDir, { recursive: true })
      const transientFile = path.join(transientDir, 'usage-history.jsonl')
      await fsPromises.writeFile(transientFile, seedLine, 'utf8')

      const lockedDir = path.join(baseDir, 'locked')
      await fsPromises.mkdir(lockedDir, { recursive: true })
      const lockedFile = path.join(lockedDir, 'usage-history.jsonl')
      await fsPromises.writeFile(lockedFile, seedLine, 'utf8')

      const origCreateReadStream = fs.createReadStream.bind(fs)
      let transientCalls = 0
      let lockedActive = true
      const failingStream = (code) => new Readable({
        read() { this.destroy(makeErr(code)) }
      })
      fs.createReadStream = (p, opts) => {
        if (p === transientFile && transientCalls === 0) {
          transientCalls += 1
          return failingStream('EBUSY')
        }
        if (p === lockedFile && lockedActive) {
          return failingStream('EPERM')
        }
        return origCreateReadStream(p, opts)
      }
      syncBuiltinESMExports()

      const { createUsageStore } = await import(${JSON.stringify(usageUrl)})

      const s1 = createUsageStore({ region: 'cn', directory: transientDir })
      await s1.ready
      const s1Error = s1.storageError
      const s1Size = s1.size

      const s2 = createUsageStore({ region: 'cn', directory: lockedDir })
      await s2.ready
      s2.record({ at: now - 30_000, model: 'new-1', state: 'ok', inputTokens: 10, outputTokens: 5, durationMs: 50 })
      await s2.flush()
      const s2LockedError = s2.storageError
      const s2LockedLines = (await fsPromises.readFile(lockedFile, 'utf8')).trim().split('\\n').map((l) => JSON.parse(l).model)
      const s2LockedFiles = await fsPromises.readdir(lockedDir)

      lockedActive = false
      s2.record({ at: now - 10_000, model: 'new-2', state: 'ok', inputTokens: 15, outputTokens: 8, durationMs: 60 })
      await s2.flush()
      const s2RecoveredError = s2.storageError
      const s2RecoveredLines = (await fsPromises.readFile(lockedFile, 'utf8')).trim().split('\\n').map((l) => JSON.parse(l).model)

      console.log(JSON.stringify({
        transientCalls,
        s1Error,
        s1Size,
        s2LockedError,
        s2LockedLines,
        s2LockedHasBak: s2LockedFiles.some((f) => f.includes('.corrupt-')),
        s2RecoveredError,
        s2RecoveredLines
      }))
    `
    const res = await runNodeScript(script)
    assert.equal(res.exitCode, 0, `子进程退出异常: ${res.stderr || res.stdout}`)
    const out = JSON.parse(res.stdout.trim())
    assert.equal(out.transientCalls, 1)
    assert.equal(out.s1Error, null)
    assert.equal(out.s1Size, 1)
    assert.equal(out.s2LockedError, 'USAGE_READ_FAILED')
    assert.deepEqual(out.s2LockedLines, ['seed-model'], '持续读锁期间不得覆盖或追加破坏原用量历史')
    assert.equal(out.s2LockedHasBak, false, '读锁不得生成 .corrupt-*.bak')
    assert.equal(out.s2RecoveredError, null)
    assert.deepEqual(out.s2RecoveredLines, ['seed-model', 'new-1', 'new-2'], '解锁后应合并保留历史与全部新记录')
  })
})

test('v3.1.5 CB-03: redactUserPath 兼容混合斜杠与转义斜杠且不吞噬后续路径', async () => {
  const redactUserPath = loadRedactUserPath()
  assert.equal(redactUserPath('C:\\Users\\Alice\\.codebuddy'), 'C:\\Users\\<user>\\.codebuddy')
  assert.equal(redactUserPath('C:\\\\Users\\\\Alice\\\\.codebuddy'), 'C:\\\\Users\\\\<user>\\\\.codebuddy')
  assert.equal(redactUserPath('C:\\Users/Alice/cli/codebuddy.cmd'), 'C:\\Users/<user>/cli/codebuddy.cmd')
  assert.equal(redactUserPath('C:/Users/Alice\\AppData\\Local\\dsh'), 'C:/Users/<user>\\AppData\\Local\\dsh')
  assert.equal(redactUserPath('C:\\/Users\\/Alice\\/.codebuddy'), 'C:\\/Users\\/<user>\\/.codebuddy')
  assert.equal(redactUserPath('/Users/bob/app'), '/Users/<user>/app')
  assert.equal(redactUserPath('/home/charlie/.local/state'), '/home/<user>/.local/state')
  assert.equal(redactUserPath('\\/home\\/charlie\\/.local'), '\\/home\\/<user>\\/.local')

  // 同步校验反馈取证包导出的 report.json 与 diagnostics.json 不泄露混合/转义斜杠用户名
  const feedbackZh = JSON.parse(await readFile(path.join(REPO_ROOT, 'locales/feedback.zh.json'), 'utf8'))
  const feedbackEn = JSON.parse(await readFile(path.join(REPO_ROOT, 'locales/feedback.en.json'), 'utf8'))
  const kit = loadClientFeedbackKit({
    sandboxExtras: {
      feedbackZh,
      feedbackEn,
      PLUGIN_VERSION,
      navigator: { userAgent: 'synthetic-browser', language: 'zh-CN' }
    }
  })
  assert.equal(kit.redact('C:\\Users/Alice/bin C:\\/Users\\/Alice\\/.codebuddy'), 'C:\\Users/<user>/bin C:\\/Users\\/<user>\\/.codebuddy')
  const eventId = '12345678-1234-4234-8234-123456789abc'
  const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64'))
  const bundle = await kit.prepare({
    region: 'cn',
    form: {
      title: '测试混合斜杠路径脱敏效果',
      occurredAt: '2026-12-30T12:00',
      dshVersion: '0.4.0',
      model: 'm1',
      sessionId: 's1',
      diagnosticId: eventId,
      steps: '路径 C:\\Users/Alice/bin 与 C:\\/Users\\/Alice\\/.codebuddy',
      expected: '用户名被正确脱敏',
      actual: '报错 C:/Users/Bob\\AppData\\Local\\dsh',
      errorText: 'ENOENT \\/home\\/charlie\\/.local/bin',
      tool: 'none',
      frequency: 'once',
      network: 'direct'
    },
    pictures: [{ bytes: png }],
    status: {
      activeCalls: 0,
      cliCheck: { state: 'available', path: 'C:\\Users/Alice/cli/codebuddy.cmd' },
      network: { caFile: 'C:\\/Users\\/Alice\\/ca.pem' },
      usage: { calls: 0 }
    },
    report: {
      schemaVersion: 1,
      region: 'cn',
      provider: 'codebuddy-cli-cn',
      entries: [{ id: eventId, state: 'error', pluginVersion: PLUGIN_VERSION, errorCode: 'CLI_NOT_FOUND', errorText: 'C:/Users/Bob\\AppData\\Local' }]
    },
    attachments: []
  })
  const combined = bundle.files.filter((f) => typeof f.data === 'string').map((f) => f.data).join('\n')
  assert.doesNotMatch(combined, /Alice|Bob|charlie/u)
  assert.match(combined, /AppData\\\\Local|AppData\\Local/u)
})
