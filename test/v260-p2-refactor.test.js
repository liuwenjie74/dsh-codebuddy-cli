import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { cleanHeaderValue, readBoundedJson, timedSignal, buildBillingHeaders } from '../lib/shared/upstream-http.js'
import { createAccountEnvHelpers } from '../lib/shared/account-helpers.js'
import { clearCliInvocationCache } from '../lib/shared/cli-invocation.js'
import { clearCliCache } from '../lib/cn/cli-runtime.js'
import { createUsageStore } from '../lib/shared/usage-store.js'
import { createDiagnosticsStore } from '../lib/cn/diagnostics.js'
import { recoverTextEnvelope } from '../lib/shared/text-envelope.js'
import { orderCandidates, pickCandidate } from '../lib/shared/rotation.js'
import { createModelCatalogModule } from '../lib/shared/model-catalog.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

test('C-01: 前端已拆分为 src/client/* 模块树且与单文件产物 lib/client.js 严格一致', () => {
  const res = spawnSync(process.execPath, ['scripts/build-client.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(res.status, 0, res.stderr || res.stdout)
})

test('C-02 & C-03 & C-13: 前端具备 DOM dataset 样式计数、SwitchRow/InlineRename 收敛、按需反馈打包器与死代码清理', async () => {
  const client = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  assert.match(client, /el\.dataset\.cbRefs/u)
  assert.match(client, /function SwitchRow\(/u)
  assert.match(client, /function InlineRename\(/u)
  // C-03: 禁止模块加载期急切实例化 feedbackKit
  assert.equal(client.includes('const feedbackKit = createFeedbackKit()'), false)
  assert.match(client, /const getFeedbackKit = \(\) => \(cachedFeedbackKit \?\?= createFeedbackKit\(\)\)/u)
  assert.match(client, /feedbackOpen\s*\?\s*h\(IssueFeedback/u)
  // C-13: 前端死代码清理验证
  assert.equal(client.includes("const NS = 'llm-codebuddy-cli-cn'"), false)
  assert.equal(client.includes("const STATUS_PATH = '/plugins/dsh-codebuddy-cli-cn/status'"), false)
  assert.equal(client.includes('function Card('), false)
  assert.equal(client.includes('function Field('), false)
  assert.equal(client.includes('const creditFigure ='), false)
  assert.equal(client.includes('let listIndex = 0'), false)
  assert.equal(client.includes('const chipStyle ='), false)
})

test('C-04: upstream-http 共享模块统一头净化、2 MiB 响应限流与超时信号，并被 quota/checkin 共同复用', async () => {
  assert.equal(cleanHeaderValue(' abc\r\n\x00def '), 'abcdef')
  const headers = buildBillingHeaders(
    { chatBase: 'https://www.workbuddy.cn', productCode: 'codebuddy' },
    'tok-123\r\n',
    { uid: 'u-1', domain: 'www.codebuddy.cn' },
    { includeUserId: true }
  )
  assert.equal(headers.Authorization, 'Bearer tok-123')
  assert.equal(headers['X-User-Id'], 'u-1')
  assert.equal(headers['X-No-Enterprise-Id'], '1')

  const oversized = { status: 200, text: async () => 'x'.repeat(2 * 1024 * 1024 + 8) }
  const limited = await readBoundedJson(oversized)
  assert.equal(limited.text, 'response-too-large')
  assert.equal(limited.body, null)

  const ac = new AbortController()
  const { signal } = timedSignal(ac.signal, 5000)
  assert.equal(signal.aborted, false)
  ac.abort('stop')
  assert.equal(signal.aborted, true)

  const quotaSrc = await readFile(path.join(ROOT, 'lib/shared/quota-client.js'), 'utf8')
  const checkinSrc = await readFile(path.join(ROOT, 'lib/shared/checkin-client.js'), 'utf8')
  assert.match(quotaSrc, /from '\.\/upstream-http\.js'/u)
  assert.match(checkinSrc, /from '\.\/upstream-http\.js'/u)
})

test('C-05: cli-runtime 与 accounts 彻底消除 ESM 循环依赖', async () => {
  for (const region of ['cn', 'intl']) {
    const rt = await readFile(path.join(ROOT, `lib/${region}/cli-runtime.js`), 'utf8')
    const acc = await readFile(path.join(ROOT, `lib/${region}/accounts.js`), 'utf8')
    assert.equal(rt.includes("from './accounts.js'"), false, `${region}/cli-runtime.js 不应反向导入 accounts.js`)
    assert.equal(acc.includes('(...args) => inspectCli(...args)'), false, `${region}/accounts.js 不再需要延迟闭包绕过 TDZ`)
  }
})

test('C-06: cliInvocation 与 resolveCli 暴露缓存清理接口', () => {
  assert.equal(typeof clearCliInvocationCache, 'function')
  assert.equal(typeof clearCliCache, 'function')
  clearCliInvocationCache()
  clearCliCache()
})

test('C-07: usage-store 流式加载历史并严格拒绝溢出日期（如 2026-02-31）', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v260-usage-'))
  t.after(async () => { await rm(dir, { recursive: true, force: true }) })
  const now = Date.now()
  const line = JSON.stringify({ id: 'u1', at: now - 1000, model: 'm1', state: 'success', inputTokens: 10, outputTokens: 5 })
  await writeFile(path.join(dir, 'usage-history.jsonl'), `${line}\n`, 'utf8')
  const store = createUsageStore({ directory: dir, region: 'cn' })
  await store.ready
  // 传入非法溢出日期 2026-02-31：应被 parseBoundary 判为 null 并回退安全窗口，而非静默解析为 2026-03-03
  const res = store.query({ range: 'custom', from: '2026-02-31', to: '2026-02-31', now })
  assert.equal(res.totals.calls, 1)
  assert.equal(res.perModel[0].model, 'm1')
})

test('C-08: net.js openHttpConnectTunnel 设 agent: false 且 probeViaProxy 精确按字节计数', async () => {
  const netSrc = [
    await readFile(path.join(ROOT, 'lib/shared/net-tunnel.js'), 'utf8'),
    await readFile(path.join(ROOT, 'lib/shared/net-proxy-fetch.js'), 'utf8')
  ].join('\n')
  assert.match(netSrc, /method: 'CONNECT'[\s\S]{0,120}agent: false/u)
  assert.match(netSrc, /bufBytes \+= Buffer\.byteLength\(chunk, 'utf8'\)/u)
})

test('C-09: model-catalog 保留尾部 stderr 并在鉴权退出时分类为 CLI_LOGIN_REQUIRED', async () => {
  const { queryModelCatalog } = createModelCatalogModule({
    regionLabel: '国内版',
    clientVersion: '2.5.7',
    CodeBuddyCliError,
    terminateProcess() {},
    trackChild() {},
    cliEnv: () => ({}),
    resolveCli: async () => 'codebuddy',
    cliInvocation: async (cmd) => ({ command: cmd, args: [] })
  })
  await assert.rejects(
    () => queryModelCatalog({}, {
      spawnImpl() {
        const child = new EventEmitter()
        child.stdin = new PassThrough()
        child.stdout = new PassThrough()
        child.stderr = new PassThrough()
        child.kill = () => {}
        queueMicrotask(() => {
          child.stderr.write('HTTP 401 Unauthorized: please login first\n')
          child.stderr.end()
          child.stdout.end()
          child.emit('close', 1, null)
        })
        return child
      }
    }),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_LOGIN_REQUIRED'
  )
})

test('C-10: diagnostics 样本写入状态独立维护，不覆写主日志 storageError', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v260-diag-'))
  t.after(async () => { await rm(dir, { recursive: true, force: true }) })
  // 在 diagnostics.json 位置放超大文件制造主日志 LOG_FILE_TOO_LARGE 状态
  await writeFile(path.join(dir, 'diagnostics.json'), 'x'.repeat(2 * 1024 * 1024 + 64), 'utf8')
  const store = createDiagnosticsStore({ directory: dir })
  await store.ready
  assert.equal(store.status().storageError, 'LOG_FILE_TOO_LARGE')
  // 写入一条请求样本不应清掉主日志的 LOG_FILE_TOO_LARGE 错误状态
  await store.recordRequestSample({ schemaVersion: 1, scope: 'system', text: 'sample' })
  assert.equal(store.status().storageError, 'LOG_FILE_TOO_LARGE')
  assert.equal(store.status().requestSamples, 1)
})

test('C-11: text-envelope 切片恢复与 model-response 容器首次解析缓存', async () => {
  const recovered = recoverTextEnvelope('{"text":"C:\\demo\\path\nline2","toolCalls":[]}')
  assert.deepEqual(recovered, { text: 'C:\\demo\\path\nline2', toolCalls: [] })
  const mrSrc = await readFile(path.join(ROOT, 'lib/shared/model-response.js'), 'utf8')
  assert.match(mrSrc, /const parsedSpanCache = new Map\(\)/u)
})

test('C-12: accountInvocationForm 严检 node.exe 参数序列且 rotation 防御非法入参', () => {
  const { accountInvocationForm } = createAccountEnvHelpers({ internetEnv: 'internal', CodeBuddyCliError })
  assert.equal(
    accountInvocationForm({ command: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\npm\\node_modules\\@tencent-ai\\codebuddy-code\\bin\\codebuddy'] }),
    'npm'
  )
  // 附加 -e / 多参数注入必须被拒绝
  assert.equal(
    accountInvocationForm({ command: 'C:\\Program Files\\nodejs\\node.exe', args: ['-e', 'process.exit(0)', 'C:\\npm\\node_modules\\@tencent-ai\\codebuddy-code\\bin\\codebuddy'] }),
    ''
  )
  assert.equal(accountInvocationForm({ command: 'C:\\bin\\codebuddy.exe', args: [] }), 'native')
  assert.equal(accountInvocationForm({ command: 'C:\\bin\\codebuddy.exe', args: ['--extra'] }), '')

  assert.deepEqual(orderCandidates(null, 'a'), [])
  assert.equal(pickCandidate(['a', 'b'], 'a', null), 'a')
  assert.equal(pickCandidate(['a', 'b'], 'a', ['a']), 'b')
})

test('C-13 & C-14: 后端死分支与死导出已清理，默认 npm test 已对齐严格模式', async () => {
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.scripts.test.includes('--test-force-exit'), false, '默认 npm test 应移除 --test-force-exit 对齐 test:strict')
  const cnReq = await readFile(path.join(ROOT, 'lib/cn/request.js'), 'utf8')
  assert.equal(cnReq.includes('EXPORTED_MODEL_SYSTEM_PROMPT'), false)
})
