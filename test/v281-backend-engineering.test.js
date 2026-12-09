import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createConcurrencyGate } from '../lib/shared/region-controllers.js'
import { createCliRuntimeModule } from '../lib/shared/cli-runtime.js'
import { createQuotaStore } from '../lib/shared/quota-store.js'
import { refreshAccessToken, fetchLoginAccount, fetchBilling } from '../lib/shared/quota-client.js'
import { runCnCheckin } from '../lib/shared/checkin-client.js'
import { makeImageStreamInput as makeCnImageStreamInput } from '../lib/cn/request.js'
import { redactCommonSecrets } from '../lib/shared/redact.js'
import { redactText } from '../lib/shared/request-audit.js'
import { processFacts as intlProcessFacts } from '../lib/intl/diagnostic-facts.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

const ROOT = path.resolve(import.meta.dirname, '..')

test('v2.8.1 P1: maxConcurrency 从 0 热改为正数时，无限制请求结束必须唤醒排队等待者，绝不死锁', async () => {
  let activeCalls = 0
  let currentLimit = 0
  const gate = createConcurrencyGate({
    CodeBuddyCliError,
    getActiveCalls: () => activeCalls,
    setActiveCalls: (v) => { activeCalls = v },
    getLimit: () => currentLimit
  })

  // 1. maxConcurrency = 0 时启动 R1
  const r1 = await gate.acquireCallSlot(currentLimit)
  r1.promote()
  activeCalls += 1

  // 2. 运行时热改 maxConcurrency = 1，随后新请求 R2 进入排队
  currentLimit = 1
  let r2Woke = false
  const p2 = gate.acquireCallSlot(currentLimit).then((slot) => {
    r2Woke = true
    slot.promote()
    activeCalls += 1
    return slot
  })
  await new Promise((r) => setTimeout(r, 15))
  assert.equal(r2Woke, false, 'R1 在途期间 R2 应处于排队状态')

  // 3. R1 结束并 release()，必须立刻唤醒 R2（旧版此处为 () => {} 导致永久死锁）
  activeCalls -= 1
  r1.release()
  const r2 = await Promise.race([
    p2,
    new Promise((_, reject) => setTimeout(() => reject(new Error('R2 死锁未被唤醒')), 500))
  ])
  assert.equal(r2Woke, true)

  // 4. R3/R4 排队时热改回 0（无限制），R2 释放后应全部放行
  const p3 = gate.acquireCallSlot(currentLimit)
  const p4 = gate.acquireCallSlot(currentLimit)
  currentLimit = 0
  activeCalls -= 1
  r2.release()
  const [r3, r4] = await Promise.all([p3, p4])
  r3.release()
  r4.release()
})

test('v2.8.1 P1: 切号与删号触发 cliCheckEpoch 失效重置，不再卡死在旧账号快照', async () => {
  const regionSrc = await readFile(path.join(ROOT, 'lib/shared/region-index.js'), 'utf8')
  const routesSrc = await readFile(path.join(ROOT, 'lib/shared/region-routes.js'), 'utf8')
  assert.ok(regionSrc.includes('const invalidateCliCheck = () =>'))
  assert.ok(regionSrc.includes('checkEpoch !== cliCheckEpoch'))
  assert.ok(routesSrc.includes('invalidateCliCheck?.()'))
})

test('v2.8.1 P2: inspectCli 末位订阅者取消时同步移除 inFlight，后续并发调用不被僵尸任务连坐', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v281-cli-'))
  try {
    const fakeBin = path.join(dir, process.platform === 'win32' ? 'codebuddy.cmd' : 'codebuddy')
    await writeFile(fakeBin, process.platform === 'win32' ? '@echo off\necho 1.2.3\n' : '#!/bin/sh\necho 1.2.3\n', { mode: 0o755 })
    let calls = 0
    const runtime = createCliRuntimeModule({
      region: 'cn',
      CodeBuddyCliError,
      cliInvocation: async (p) => ({ command: p, args: [] }),
      runProcess: (_cmd, _args, { signal }) => {
        calls += 1
        const seq = calls
        if (seq === 1) {
          return new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              // 故意延迟异步 settle，制造僵尸 inFlight 窗口
              setTimeout(() => reject(new CodeBuddyCliError('ABORTED', '请求已取消。')), 40)
            }, { once: true })
          })
        }
        return Promise.resolve({ stdout: '2.44.0\n', stderr: '' })
      }
    })

    const ac1 = new AbortController()
    const p1 = runtime.inspectCli({ cliPath: fakeBin }, { signal: ac1.signal })
    await new Promise((r) => setTimeout(r, 10))
    ac1.abort()
    await assert.rejects(p1, { code: 'ABORTED' })

    // 紧接着在 p1 底层 Promise 尚未 settle 的窗口内发起新探测，必须成功而不复用到已中止的僵尸任务
    const res2 = await runtime.inspectCli({ cliPath: fakeBin })
    assert.equal(res2.version, '2.44.0')
    assert.equal(calls, 2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('v2.8.1 P2: quota 鉴权头净化、quota-store 拒绝控制字符令牌、翻页网络错统一 QUOTA_NETWORK 与签到非 JSON 401', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v281-quota-'))
  try {
    const store = createQuotaStore({ directory: dir })
    await assert.rejects(
      store.write('legacy', { source: 'device', refreshToken: 'bad\r\nX-Injected: 1', accessToken: 'ok', expiresAt: Date.now() + 60000 }),
      /QUOTA_STORE_INVALID/u
    )

    // 鉴权头传入含控制字符的值时应被 cleanHeaderValue 净化
    const seenHeaders = []
    await refreshAccessToken({
      region: 'cn',
      refreshToken: 'rt-good\r\nEvil: 1',
      fetchImpl: async (_url, init) => {
        seenHeaders.push(init.headers['X-Refresh-Token'])
        return new Response(JSON.stringify({ code: 0, data: { accessToken: 'at-1' } }), { status: 200 })
      }
    })
    assert.equal(seenHeaders[0].includes('\r'), false)
    assert.equal(seenHeaders[0].includes('\n'), false)

    await fetchLoginAccount({
      region: 'cn',
      state: 'st-1',
      accessToken: 'at-good\nInjected',
      fetchImpl: async (_url, init) => {
        seenHeaders.push(init.headers.Authorization)
        return new Response(JSON.stringify({ code: 0, data: { uid: 'u1' } }), { status: 200 })
      }
    })
    assert.equal(seenHeaders[1].includes('\n'), false)

    // fetchBilling 第 2 页翻页网络异常统一返回 QUOTA_NETWORK
    let pageCalls = 0
    const pagedRes = await fetchBilling({
      region: 'cn',
      accessToken: 'at-1',
      account: { uid: 'u1' },
      fetchImpl: async () => {
        pageCalls += 1
        if (pageCalls === 1) {
          const Accounts = Array.from({ length: 100 }, (_, i) => ({ PackageName: `pkg-${i}`, Remain: 1, Total: 1 }))
          return new Response(JSON.stringify({ code: 0, data: { TotalCount: 150, Accounts } }), { status: 200 })
        }
        throw new Error('ECONNRESET')
      }
    })
    assert.equal(pagedRes.ok, false)
    assert.equal(pagedRes.code, 'QUOTA_NETWORK')

    // checkin-client 国内版领奖步非 JSON 401 必须返回 CHECKIN_UNAUTHORIZED，且外部取消返回 CHECKIN_ABORTED
    let step = 0
    const unauthRes = await runCnCheckin({
      accessToken: 'at-1',
      account: { uid: 'u1' },
      fetchImpl: async () => {
        step += 1
        if (step === 1) throw new Error('precheck transient error')
        return new Response('Unauthorized plain text', { status: 401 })
      }
    })
    assert.equal(unauthRes.ok, false)
    assert.equal(unauthRes.code, 'CHECKIN_UNAUTHORIZED')

    const ac = new AbortController()
    ac.abort()
    const abortRes = await runCnCheckin({
      accessToken: 'at-1',
      account: { uid: 'u1' },
      signal: ac.signal,
      fetchImpl: async () => { throw new Error('aborted') }
    })
    assert.equal(abortRes.code, 'CHECKIN_ABORTED')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('v2.8.1: makeImageStreamInput 产出分段数组并兼容惰性 input，脱敏规则与国际版诊断事实源统一', async () => {
  const stream = makeCnImageStreamInput('hello world', [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'BBBB' } }
  ])
  assert.ok(Array.isArray(stream.chunks) && stream.chunks.length >= 6)
  assert.equal(stream.bytes, Buffer.byteLength(stream.input))
  const parsed = JSON.parse(stream.input)
  assert.equal(parsed.type, 'user')
  assert.equal(parsed.message.content.length, 3)
  assert.equal(parsed.message.content[0].text, 'hello world')

  // 共享脱敏支持 RFC 2397 带 MIME 参数的 Data URI
  const mimeUri = 'prefix data:image/png;charset=utf-8;base64,iVBORw0KGgo= suffix'
  assert.equal(redactCommonSecrets(mimeUri), 'prefix [REDACTED_DATA_URI] suffix')
  assert.equal(redactText(mimeUri), 'prefix [REDACTED_DATA_URI] suffix')

  // 国际版诊断单一事实源过滤非法字段并保留合法边界
  const facts = intlProcessFacts({ channel: 'image-jsonl', timeoutMs: 1_000_000, exitSignal: 'SIGTERM', invalidKey: 'drop' })
  assert.deepEqual(facts, { timeoutMs: 1_000_000, channel: 'image-jsonl', exitSignal: 'SIGTERM' })

  // 包体减重与工程脚本核验
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.files.includes('CHANGELOG.md'), false, 'CHANGELOG.md 不应随用户插件包分发')
  assert.equal(pkg.files.includes('docs'), false, '应显式列出用户文档以排除内部 docs/RELEASE.md')
  const releaseSrc = await readFile(path.join(ROOT, 'scripts/release.mjs'), 'utf8')
  assert.ok(releaseSrc.includes('discoverTestFiles'))
  const checkLocalesSrc = await readFile(path.join(ROOT, 'scripts/check-locales.mjs'), 'utf8')
  assert.ok(checkLocalesSrc.includes('intlOnlyUsed'))
})
