import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { hasProxyCredentials, createProxyFetch } from '../lib/shared/net.js'
import { createUsageStore, usageDirectory } from '../lib/shared/usage-store.js'
import { refreshCliCredentialFile } from '../lib/shared/cli-credentials.js'
import { createAccountStore } from '../lib/cn/accounts.js'
import { ensureCli } from '../lib/cn/cli-runtime.js'
import { cliOutputError as intlCliOutputError } from '../lib/intl/cli-response.js'
import { createDiagnosticsStore as createIntlDiagnostics } from '../lib/intl/diagnostics.js'
import { createDiagnosticsStore as createCnDiagnostics } from '../lib/cn/diagnostics.js'
import { createModelCatalog } from '../lib/cn/model-catalog.js'

// 启动本地 HTTP CONNECT 测试代理服务器（支持验证 Basic 代理认证头）
function startConnectProxy(onConnect) {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => { res.writeHead(405); res.end() })
    server.on('connect', (req, clientSocket, head) => {
      onConnect?.(req)
      const [host, portStr] = String(req.url || '').split(':')
      const upstream = net.connect(Number(portStr) || 80, host, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head?.length) upstream.write(head)
        upstream.pipe(clientSocket)
        clientSocket.pipe(upstream)
      })
      upstream.on('error', () => { try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n') } catch {} })
    })
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

test('P0-1: prepareLogin 绝不将内嵌账密的 proxyUrl 明文写入磁盘 login.ps1', { skip: process.platform !== 'win32' }, async (t) => {
  assert.equal(hasProxyCredentials('http://alice:s3cr3t@127.0.0.1:7897'), true)
  assert.equal(hasProxyCredentials('http://127.0.0.1:7897'), false)

  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v234-acct-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createAccountStore({
    directory: dir,
    platform: 'win32',
    resolveInvocation: async () => ({ command: 'C:\\bin\\codebuddy.exe', args: [] })
  })
  const acct = await store.add('安全测试账号')
  // 使用 mock inspectCli 通过临时替换：prepareLogin 依赖模块绑定的 inspectCli，故构造最小可识别入口
  const binDir = path.join(dir, 'node_modules', '@tencent-ai', 'codebuddy-code', 'bin')
  await mkdir(binDir, { recursive: true })
  await writeFile(path.join(binDir, 'codebuddy'), 'console.log("2.185.0")')
  const shim = path.join(dir, 'codebuddy.cmd')
  await writeFile(shim, '@echo off\r\n')

  await store.prepareLogin({ cliPath: shim, proxyUrl: 'http://alice:TOP_SECRET_PASS@127.0.0.1:7897' }, acct.id)
  const ps1WithAuth = await readFile(path.join(dir, acct.id, 'login.ps1'), 'utf8')
  assert.equal(ps1WithAuth.includes('TOP_SECRET_PASS'), false, '代理密码严禁落盘至 login.ps1')
  assert.equal(ps1WithAuth.includes('alice:'), false, '代理用户名严禁落盘至 login.ps1')

  await store.prepareLogin({ cliPath: shim, proxyUrl: 'http://127.0.0.1:7897' }, acct.id)
  const ps1NoAuth = await readFile(path.join(dir, acct.id, 'login.ps1'), 'utf8')
  assert.equal(ps1NoAuth.includes('http://127.0.0.1:7897'), true, '无凭据本地代理仍正常写入脚本')
})

test('P0-2 & P1-4: createProxyFetch 跨源重定向剥离 X-Refresh-Token 等敏感头，且兼容含未编码 % 的代理密码', async () => {
  let proxyAuthHeader = ''
  let targetBHeaders = null

  const serverB = http.createServer((req, res) => {
    targetBHeaders = req.headers
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  })
  await new Promise((r) => serverB.listen(0, '127.0.0.1', r))
  const portB = serverB.address().port

  const serverA = http.createServer((req, res) => {
    if (req.url === '/cross-origin') {
      res.writeHead(302, { Location: `http://127.0.0.1:${portB}/landed` })
      res.end()
      return
    }
    res.writeHead(200)
    res.end('ok')
  })
  await new Promise((r) => serverA.listen(0, '127.0.0.1', r))
  const portA = serverA.address().port

  const { server: proxy, port: proxyPort } = await startConnectProxy((req) => {
    proxyAuthHeader = String(req.headers['proxy-authorization'] || '')
  })

  try {
    // 密码中含有未编码百分号 100%raw，不应抛出 URIError
    const pFetch = createProxyFetch(`http://user:100%raw@127.0.0.1:${proxyPort}`, fetch, { timeoutMs: 5000 })
    const res = await pFetch(`http://127.0.0.1:${portA}/cross-origin`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer secret-access-token',
        'X-Refresh-Token': 'secret-refresh-token',
        Cookie: 'sid=secret-cookie',
        'X-User-Id': 'u-123',
        'X-Enterprise-Id': 'ent-456',
        'X-Tenant-Id': 'ten-456',
        'Accept-Language': 'zh-CN'
      },
      body: '{}'
    })
    assert.equal(res.status, 200)
    assert.ok(proxyAuthHeader.startsWith('Basic '), '含 % 密码应正常生成代理认证头')
    assert.equal(targetBHeaders['authorization'], undefined, '跨源跳转必须剥离 Authorization')
    assert.equal(targetBHeaders['x-refresh-token'], undefined, '跨源跳转必须剥离 X-Refresh-Token')
    assert.equal(targetBHeaders['cookie'], undefined, '跨源跳转必须剥离 Cookie')
    assert.equal(targetBHeaders['x-user-id'], undefined, '跨源跳转必须剥离 X-User-Id')
    assert.equal(targetBHeaders['x-enterprise-id'], undefined, '跨源跳转必须剥离 X-Enterprise-Id')
    assert.equal(targetBHeaders['accept-language'], 'zh-CN', '普通非敏感头正常保留')
  } finally {
    await new Promise((r) => proxy.close(r))
    await new Promise((r) => serverA.close(r))
    await new Promise((r) => serverB.close(r))
  }
})

test('P1-1: ensureCli 拦截被网关篡改的 HTML 安装响应并安全回退或报错', async () => {
  let executed = false
  await assert.rejects(
    () => ensureCli({}, {
      inspect: async () => { throw new Error('missing') },
      fetchImpl: async () => new Response('<!DOCTYPE html><html><body>Captive Portal</body></html>', { status: 200 }),
      findNpm: async () => null,
      run: async () => { executed = true; return { stdout: '' } }
    }),
    (err) => err.code === 'CLI_INSTALL_FAILED'
  )
  assert.equal(executed, false, 'HTML 劫持页严禁被当作安装脚本执行')
})

test('P1-2: usage-store 国内目录名统一为 dsh-codebuddy-cli-cn，且冷启动窗口期并发 record 不会被异步加载覆盖', async (t) => {
  assert.match(usageDirectory('cn'), /dsh-codebuddy-cli-cn[\\/]usage$/u)
  assert.match(usageDirectory('intl'), /dsh-codebuddy-cli-intl[\\/]usage$/u)

  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v234-usage-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const now = Date.now()
  // 预先写入一条磁盘历史记录
  await writeFile(
    path.join(dir, 'usage-history.jsonl'),
    JSON.stringify({ id: 'disk-1', at: now - 5000, model: 'm-disk', state: 'ok', inputTokens: 100, outputTokens: 50 }) + '\n',
    'utf8'
  )
  // 创建新实例并立即在不 await ready 的情况下并发写入一条记录
  const store = createUsageStore({ directory: dir })
  store.record({ id: 'early-mem-1', at: now - 1000, model: 'm-early', state: 'ok', inputTokens: 200, outputTokens: 80 })
  await store.flush()

  const q = store.query({ range: 'all', now })
  assert.equal(q.totals.calls, 2, '磁盘原有记录与冷启动期间写入的记录均应完整保留')
  assert.deepEqual(q.recentCalls.map((r) => r.id).sort(), ['disk-1', 'early-mem-1'])
})

test('P1-3: refreshCliCredentialFile 遵循 localOnly 并优先选择本区域名匹配且未过期的凭据', async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), 'dsh-v234-cred-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const authDir = path.join(home, 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
  await mkdir(authDir, { recursive: true })
  const now = Date.now()

  // 01-ambiguous.info 排在字典序最前，但无 domain 且已过期
  await writeFile(path.join(authDir, '01-ambiguous.info'), JSON.stringify({
    account: { uid: 'u1' },
    auth: { accessToken: 'old-tok', refreshToken: 'ref-ambiguous', domain: '', expiresAt: now - 3600_000 }
  }))
  // 02-cn-valid.info 具有明确的 codebuddy.cn 域名且未过期
  await writeFile(path.join(authDir, '02-cn-valid.info'), JSON.stringify({
    account: { uid: 'u2' },
    auth: { accessToken: 'cn-tok', refreshToken: 'ref-cn-exact', domain: 'www.codebuddy.cn', expiresAt: now + 3600_000 }
  }))

  let usedRefreshToken = ''
  const res = await refreshCliCredentialFile({
    home,
    region: 'cn',
    platform: 'win32',
    localOnly: true,
    now,
    refreshFn: async ({ refreshToken }) => {
      usedRefreshToken = refreshToken
      return { ok: true, accessToken: 'cn-tok-new', refreshToken: 'ref-cn-rotated', expiresAt: now + 7200_000 }
    }
  })
  assert.equal(res.ok, true)
  assert.equal(res.file, '02-cn-valid.info')
  assert.equal(usedRefreshToken, 'ref-cn-exact')
})

test('P1-5 & P2-2 & P2-5: 国际版原生工具错误识别、IMAGE_OFFLOAD 不消耗单次抓包、采样脱敏与目录缓存键隔离', async (t) => {
  const err = intlCliOutputError('Error: Tool read_file not found in agent cli.', '')
  assert.equal(err.code, 'CLI_TOOL_PROTOCOL_ERROR')
  assert.equal(err.responseDiagnostics.noticeClass, 'tool-protocol')

  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v234-diag-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const intlDiag = createIntlDiagnostics({ directory: path.join(dir, 'intl') })
  intlDiag.arm()
  await intlDiag.record({ state: 'error', at: Date.now(), model: 'm1', errorCode: 'IMAGE_OFFLOAD_REQUIRED' }, 'SHOULD_NOT_CONSUME')
  assert.equal(intlDiag.status().captureArmed, true, 'IMAGE_OFFLOAD_REQUIRED 控制事件不得消耗单次失败采样')

  const cnDiag = createCnDiagnostics({ directory: path.join(dir, 'cn') })
  cnDiag.arm()
  await cnDiag.record(
    { state: 'error', at: Date.now(), model: 'm1', errorCode: 'STRUCTURED_OUTPUT_INVALID' },
    'raw output with Bearer eyJhbGciOiJIUzI1NiJ9.secret and apiKey="topsecret123"'
  )
  const exported = await cnDiag.export(true)
  const head = exported.entries[0].sample.head
  assert.equal(head.includes('eyJhbGciOiJIUzI1NiJ9.secret'), false, '采样落盘必须脱敏 Bearer 令牌')
  assert.equal(head.includes('topsecret123'), false, '采样落盘必须脱敏键值密钥')

  let loaderCalls = 0
  const cat = createModelCatalog(async () => {
    loaderCalls += 1
    if (loaderCalls === 1) throw new Error('timeout without proxy')
    return { models: [{ id: 'm1', name: 'M1', efforts: [] }], currentModelId: 'm1' }
  }, { retryMs: 60000 })
  await cat.get({ cliPath: '', configDir: '', proxyUrl: '' })
  const withProxy = await cat.get({ cliPath: '', configDir: '', proxyUrl: 'http://127.0.0.1:7897' })
  assert.equal(withProxy.state, 'ready', '修改 proxyUrl 后不应被无代理时的失败缓存锁死')
  assert.equal(loaderCalls, 2)

  // 验证构建脚本已移除 new Function 且前端包含 CSV 公式转义与指南外链
  const buildScript = await readFile('scripts/build-client-locales.mjs', 'utf8')
  assert.equal(buildScript.includes('new Function'), false)
  const clientCode = await readFile('lib/client.js', 'utf8')
  assert.match(clientCode, /const safeCsvCell =/u)
  assert.match(clientCode, /t\('accountGuideUrl'\)/u)
})

test('方案A收口：前端无未受控裸 fetch、setup 轮询支持卸载中止、release 脚本无 shell:true 且死词条已清理', async () => {
  const clientCode = await readFile('lib/client.js', 'utf8')
  // 所有组件内 fetch 调用必须要么带 signal（Effect 级别 AbortController），要么走 fetchBounded
  const rawFetchLines = clientCode
    .split('\n')
    .map((line, idx) => ({ line: line.trim(), num: idx + 1 }))
    .filter(({ line }) => /\bfetch\(/.test(line) && !/fetchBounded\(/.test(line))
  for (const hit of rawFetchLines) {
    const allowed = /signal:/.test(hit.line) || /typeof AbortController !== 'function'/.test(hit.line)
    assert.equal(allowed, true, `lib/client.js:${hit.num} 存在未受控的裸 fetch: ${hit.line}`)
  }

  // 验证 setup 轮询已接入 mountedRef.current 与 sleepBounded
  const setupStart = clientCode.indexOf('const setup = React.useCallback(async () => {')
  const setupEnd = clientCode.indexOf('const checkCli = React.useCallback(async () => {', setupStart)
  const setupBody = clientCode.slice(setupStart, setupEnd)
  assert.match(setupBody, /mountedRef\.current/u)
  assert.match(setupBody, /sleepBounded\(/u)
  assert.match(setupBody, /fetchBounded\(statusUrl/u)

  // 验证 release.mjs 不再使用 shell: true（消除 Node 24 DEP0190 警告）
  const releaseScript = await readFile('scripts/release.mjs', 'utf8')
  assert.equal(releaseScript.includes('shell: true'), false)
  assert.match(releaseScript, /cross-spawn/u)

  // 验证国际版词表不再残留 guideCliError / guideLocalSize / guideSize 死键
  for (const file of ['locales/intl.zh.json', 'locales/intl.en.json']) {
    const data = JSON.parse(await readFile(file, 'utf8'))
    for (const deadKey of ['guideCliError', 'guideCliErrorTitle', 'guideLocalSize', 'guideLocalSizeTitle', 'guideSize', 'guideSizeTitle']) {
      assert.equal(Object.hasOwn(data, deadKey), false, `${file} 不应再残留死词条 ${deadKey}`)
    }
  }
})
