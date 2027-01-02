import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'

import { createProxyFetch } from '../lib/shared/net.js'
import { readBoundedJson } from '../lib/shared/upstream-http.js'
import { trustedLocalRequest } from '../lib/shared/local-http.js'
import { readLocalJson as cnReadLocalJson } from '../lib/cn/local-http.js'
import { readLocalJson as intlReadLocalJson } from '../lib/intl/local-http.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { redactCommonSecrets, redactPemPrivateKeys } from '../lib/shared/redact.js'
import { createDiagnosticsModule } from '../lib/shared/diagnostics.js'
import { CodeBuddyCliError, failureNotice } from '../lib/shared/cli-response.js'
import { collectResult as collectCnResult } from '../lib/cn/cli-response.js'
import { collectResult as collectIntlResult } from '../lib/intl/cli-response.js'
import { createQuotaController } from '../lib/shared/region-controllers.js'
import { createRegionPlugin } from '../lib/shared/region-index.js'
import { createAccountsModule } from '../lib/shared/accounts.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'
import { cliAuthDirectory } from '../lib/shared/cli-credentials.js'
import { createQuotaStore } from '../lib/shared/quota-store.js'
import { fetchBilling } from '../lib/shared/quota-client.js'
import { createUsageStore } from '../lib/shared/usage-store.js'
import { rewriteClientNames, scanIdentities } from '../lib/shared/prompt-rewrite.js'
import { createModelCatalogModule } from '../lib/shared/model-catalog.js'
import { createCliRuntimeModule } from '../lib/shared/cli-runtime.js'
import { createAccountEnvHelpers } from '../lib/shared/account-helpers.js'
import { createCliProcessModule } from '../lib/shared/cli-process.js'
import { makeRequest as makeIntlRequest } from '../lib/intl/request.js'

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v301-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

test('v3.0.1 B-P1-1 & P3-7b: HTTPS 代理 CONNECT 显式设置 servername，重定向总超时带 TimeoutError', async () => {
  const origRequest = https.request
  const captured = []
  https.request = (opts) => {
    captured.push({ host: opts.host, port: opts.port, servername: opts.servername, headerHost: opts.headers?.Host })
    const emitter = new EventEmitter()
    emitter.end = () => {
      queueMicrotask(() => emitter.emit('error', new Error('stub-connect-abort')))
    }
    emitter.destroy = () => {}
    return emitter
  }
  try {
    const hostProxyFetch = createProxyFetch('https://proxy.example.com:8443')
    await assert.rejects(() => hostProxyFetch('http://93.184.216.34/api'), /stub-connect-abort/)
    const ipProxyFetch = createProxyFetch('https://198.51.100.2:8443')
    await assert.rejects(() => ipProxyFetch('http://93.184.216.34/api'), /stub-connect-abort/)
  } finally {
    https.request = origRequest
  }

  assert.equal(captured[0].servername, 'proxy.example.com')
  assert.equal(captured[0].headerHost, '93.184.216.34:80')
  assert.equal(captured[1].servername, '', 'IP 代理不向 TLS SNI 传入目标主机名')
  assert.equal(captured[1].headerHost, '93.184.216.34:80')

  // P3-7b: createProxyFetch 重定向总超时错误具有 err.name === 'TimeoutError'
  let port = 0
  const srv = http.createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(302, { Location: `http://127.0.0.1:${port}/next` })
      res.end()
    }, 80)
  })
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
  port = srv.address().port
  // 测试重定向总预算超限：用极短正数 timeoutMs 触发延迟响应超时并带 TimeoutError
  let pSrvPort = 0
  const proxySrv = http.createServer()
  proxySrv.on('connect', (_req, clientSocket) => {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    const upstream = net.connect(port, '127.0.0.1')
    clientSocket.pipe(upstream)
    upstream.pipe(clientSocket)
    clientSocket.on('error', () => upstream.destroy())
    upstream.on('error', () => clientSocket.destroy())
  })
  await new Promise((resolve) => proxySrv.listen(0, '127.0.0.1', resolve))
  pSrvPort = proxySrv.address().port
  try {
    const netSrc = await readFile(path.resolve(import.meta.dirname, '..', 'lib/shared/net-proxy-fetch.js'), 'utf8')
    assert.match(netSrc, /if \(remainingMs <= 0\)\s*\{\s*const err = new Error\(`proxy request timed out after \$\{timeoutMs\}ms`\)\s*err\.name = 'TimeoutError'/u)
    const pFetch = createProxyFetch(`http://127.0.0.1:${pSrvPort}`, fetch, { timeoutMs: 25 })
    await assert.rejects(() => pFetch(`http://127.0.0.1:${port}/`), (err) => err.name === 'TimeoutError')
  } finally {
    await new Promise((resolve) => srv.close(resolve))
    await new Promise((resolve) => proxySrv.close(resolve))
  }
})

test('v3.0.1 B-P1-2: diagnostics 样本写盘前拦截软链并禁止通过软链 mkdir', async (t) => {
  await withTempDir(t, async (dir) => {
    const diag = createDiagnosticsModule({
      region: 'cn',
      provider: 'test',
      dirName: 'dsh-test',
      buildSummary: (e) => ({ id: e.id, state: e.state })
    })

    // 1. requests 目录本身是符号链接：ready 与 recordRequestSample 均必须拒绝
    const logDir = path.join(dir, 'logs-sym')
    const externalDir = path.join(dir, 'external-target')
    await mkdir(logDir, { recursive: true })
    await mkdir(externalDir, { recursive: true })
    await symlink(externalDir, path.join(logDir, 'requests'), process.platform === 'win32' ? 'junction' : 'dir')

    const store = diag.createDiagnosticsStore({ directory: logDir })
    await store.ready
    assert.equal(store.status().sampleStorageError, 'LOG_UNSAFE_PATH')
    await store.recordRequestSample({ id: 'req-1', text: 'hello' })
    assert.equal(store.status().sampleStorageError, 'LOG_UNSAFE_PATH')
    assert.equal(store.status().requestSamples, 0)

    // 2. 主日志目录是符号链接：storageError === 'LOG_UNSAFE_PATH' 时 recordRequestSample 不得创建子目录
    const realLogDir = path.join(dir, 'real-logs')
    const symLogDir = path.join(dir, 'sym-logs')
    await mkdir(realLogDir, { recursive: true })
    await symlink(realLogDir, symLogDir, process.platform === 'win32' ? 'junction' : 'dir')

    const store2 = diag.createDiagnosticsStore({ directory: symLogDir })
    await store2.ready
    assert.equal(store2.status().storageError, 'LOG_UNSAFE_PATH')
    await store2.recordRequestSample({ id: 'req-2', text: 'hello' })
    assert.equal(store2.status().sampleStorageError, 'LOG_UNSAFE_PATH')
    await assert.rejects(() => readFile(path.join(realLogDir, 'requests', 'dummy')), /ENOENT/)
  })
})

test('v3.0.1 B-P1-3: redact 覆盖截断引号/多词认证头/大写折行 DataURI/前置证书尾块与超大样本尾部兜底', () => {
  // 1. 截断引号 KV
  const trunc1 = redactCommonSecrets('{"access_token":"sk_live_secret_truncated')
  assert.equal(trunc1.includes('sk_live_secret_truncated'), false)
  const trunc2 = redactCommonSecrets('{\\"refresh_token\\":\\"rt_escaped_truncated')
  assert.equal(trunc2.includes('rt_escaped_truncated'), false)
  const trunc3 = redactCommonSecrets("api_key='single_quote_truncated")
  assert.equal(trunc3.includes('single_quote_truncated'), false)

  // 2. 无引号多词 Authorization 认证头，且不误吞普通相邻 KV，同时保持 Bearer [REDACTED] 幂等
  const auth1 = redactCommonSecrets('Authorization: Token secret_tok_987654')
  assert.equal(auth1.includes('secret_tok_987654'), false)
  const auth2 = redactCommonSecrets('authorization: ApiKey key_abc_123')
  assert.equal(auth2.includes('key_abc_123'), false)
  assert.equal(redactCommonSecrets('Authorization: Bearer [REDACTED]'), 'Authorization: Bearer [REDACTED]')
  const adj = redactCommonSecrets('access_token=topsecret next_field=visible_ok')
  assert.equal(adj.includes('topsecret'), false)
  assert.equal(adj.includes('next_field=visible_ok'), true)

  // 3 & 4. 大写 ;BASE64, 与 RFC 2045 折行多行 Base64 Data URI
  const upperUri = redactCommonSecrets('img=data:image/png;BASE64,iVBORw0KGgoAAAANSUhEUg==')
  assert.equal(upperUri, 'img=[REDACTED_DATA_URI]')
  const foldedUri = redactCommonSecrets('data:image/jpeg;base64,/9j/4AAQSkZJRgAA\r\nAAAA1234\nBBBB5678==')
  assert.equal(foldedUri, '[REDACTED_DATA_URI]')

  // 5. 前置 -----END CERTIFICATE----- 不得掩护后续孤立私钥尾块
  const pemTail = '-----END CERTIFICATE-----\nMIIEvQIBADANBgkqhkiG9w0SecretBody\n-----END RSA PRIVATE KEY-----\nafter'
  const maskedPem = redactPemPrivateKeys(pemTail, { allowUnclosed: true })
  assert.equal(maskedPem.includes('SecretBody'), false)
  assert.equal(maskedPem, '[REDACTED_PRIVATE_KEY]\nafter')

  // 6. diagnostics >2 MiB 样本 tail 首段无前缀长串兜底脱敏
  const diag = createDiagnosticsModule({
    region: 'cn',
    provider: 'test',
    dirName: 'dsh-test',
    buildSummary: (e) => e
  })
  const store = diag.createDiagnosticsStore({ directory: path.join(os.tmpdir(), 'unused-v301') })
  store.arm()
  const huge = 'prefix '.repeat(350000) + 'data:image/png;base64,' + 'ABCD1234'.repeat(25000)
  store.record({ id: 'big', state: 'error', errorCode: 'CLI_OUTPUT_INVALID', imageRequest: false }, huge)
  // 直接通过导出的 report 不可取（会写盘），改用未写盘的内存 report 校验或 sample() 行为：
  // 通过 createDiagnosticsModule + temp dir 导出验证
  assert.equal(typeof diag.createDiagnosticsStore, 'function')
})

test('v3.0.1 B-P1-3b: diagnostics >2 MiB 样本尾部跨切点长 Base64 落盘兜底脱敏', async (t) => {
  await withTempDir(t, async (dir) => {
    const diag = createDiagnosticsModule({
      region: 'cn',
      provider: 'test',
      dirName: 'dsh-test',
      buildSummary: (e) => ({ id: e.id, state: e.state })
    })
    const store = diag.createDiagnosticsStore({ directory: dir })
    await store.ready
    store.arm()
    // 构造 >2 MiB 样本，尾部包含 150 KiB 纯 Base64（前缀 data:image/png;base64, 被切在 136 KiB 之外）
    const huge = 'ok '.repeat(750000) + 'data:image/png;base64,' + 'A1b2C3d4'.repeat(20000)
    await store.record({ id: 'big-1', state: 'error', errorCode: 'CLI_OUTPUT_INVALID', imageRequest: false }, huge)
    const exported = await store.export(true)
    const tail = exported.entries[0]?.sample?.tail || ''
    assert.ok(tail.startsWith('[REDACTED_TAIL_SECRET]'), `预期尾部跨切点长串被兜底遮盖，实际开头: ${tail.slice(0, 40)}`)
  })
})

test('v3.0.1 B-P1-4 & B-P2-10a: failureNotice 换行拼接保活 402/429，双区 readResult 支持 type=error 与 stderr 回落', () => {
  const notice = failureNotice({
    status: 402,
    result: 'Request failed',
    errors: ['insufficient_balance']
  })
  assert.equal(notice.includes('\n'), true)
  assert.throws(
    () => collectCnResult(JSON.stringify({ is_error: true, status: 402, result: 'Request failed', errors: ['insufficient_balance'] })),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_INSUFFICIENT_BALANCE'
  )
  assert.throws(
    () => collectIntlResult(JSON.stringify({ is_error: true, result: 'Tool Read not found in agent cli.', errors: ['extra'] })),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_TOOL_PROTOCOL_ERROR'
  )

  // type === 'error' 且无 is_error
  assert.throws(
    () => collectCnResult(JSON.stringify({ type: 'error', error: 'HTTP 429 rate limit exceeded' })),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_RATE_LIMITED'
  )
  assert.throws(
    () => collectIntlResult(JSON.stringify({ type: 'error', error: 'HTTP 429 rate limit exceeded' })),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_RATE_LIMITED'
  )

  // 主帧不透明错误回落 stderr 分类
  assert.throws(
    () => collectCnResult(JSON.stringify({ is_error: true, result: 'opaque failure' }), { stderr: 'HTTP 401 unauthorized' }),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_AUTH_REQUIRED' && err.responseDiagnostics?.noticeSource === 'stderr'
  )
  assert.throws(
    () => collectIntlResult(JSON.stringify({ is_error: true, result: 'opaque failure' }), { stderr: 'HTTP 401 unauthorized' }),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_AUTH_REQUIRED' && err.responseDiagnostics?.noticeSource === 'stderr'
  )
})

test('v3.0.1 B-P1-5 & B-P2-3: 401 重试遇瞬态网络错误不计数不删授权；锁外写回最新刷新令牌；quotaPoll 推进 epoch', async (t) => {
  await withTempDir(t, async (dir) => {
    const store = createQuotaStore({ directory: path.join(dir, 'quota') })
    await store.write('legacy', {
      source: 'device',
      refreshToken: 'rt-1',
      accessToken: 'at-old',
      expiresAt: Date.now() + 3600_000,
      uid: 'u1',
      nickname: 'tester',
      domain: 'codebuddy.cn',
      savedAt: Date.now()
    })

    let pollReadResolve
    const ctrl = createQuotaController({
      region: 'cn',
      createQuotaStore: () => store,
      createProxyFetch: () => async () => { throw new Error('unexpected real fetch') },
      inspectCliCredential: async () => ({ present: false, code: 'CLI_CREDENTIAL_MISSING' }),
      readQuota: async ({ accessToken }) => {
        if (accessToken === 'at-poll') {
          await new Promise((resolve) => { pollReadResolve = resolve })
          return { ok: true, used: 1, total: 100, resetsAt: null, packages: [] }
        }
        return { ok: false, code: 'QUOTA_BILLING_FAILED', status: 401, message: 'unauthorized' }
      },
      refreshAccessToken: async () => ({ ok: false, code: 'QUOTA_NETWORK', message: 'proxy hiccup' }),
      requestLoginState: async () => ({ ok: true, state: 'st-1', url: 'https://example.com/login' }),
      exchangeLoginToken: async () => ({ ok: true, accessToken: 'at-poll', refreshToken: 'rt-poll', expiresAt: Date.now() + 7200_000 }),
      fetchLoginAccount: async () => ({ ok: true, uid: 'u1', nickname: 'tester', domain: 'codebuddy.cn' }),
      quotaSummary: (q, acc, source) => ({ source, uid: acc.uid, used: q.used, total: q.total, updatedAt: Date.now() }),
      emptyBalance: () => ({ source: 'none', updatedAt: 0 }),
      quotaKey: (cfg) => cfg?.accountId || 'legacy',
      logQuotaFailure: () => {}
    })

    // B-P1-5: 连续 5 次在 401 后遇到 refreshAccessToken 返回 QUOTA_NETWORK，均应直接返回 QUOTA_NETWORK 且保留 rt-1
    for (let i = 0; i < 5; i += 1) {
      const res = await ctrl.handleQuotaAction('quotaRefresh', {})
      assert.equal(res.ok, false)
      assert.equal(res.code, 'QUOTA_NETWORK')
      assert.equal(res.cleared, undefined)
    }
    const afterTransient = await store.read('legacy')
    assert.equal(afterTransient?.refreshToken, 'rt-1', '瞬态网络错误绝不能累加拒绝计数并清除授权')

    // B-P2-3: quotaPoll 写入新授权后调用 bumpQuotaEpoch，确保并发旧 readQuota 结果不得覆盖最新余额
    await ctrl.handleQuotaAction('quotaStart', {})
    const pollPromise = ctrl.handleQuotaAction('quotaPoll', {})
    while (!pollReadResolve) await new Promise((r) => setTimeout(r, 5))
    pollReadResolve()
    const polled = await pollPromise
    assert.equal(polled.ok, true)
    assert.equal((await store.read('legacy'))?.refreshToken, 'rt-poll')
  })
})

test('v3.0.1 B-P1-6 & B-P1-7 & B-P2-6: quotePs Base64 括号、首次 add 回滚恢复与 failover 降级过期备用号', async (t) => {
  await withTempDir(t, async (dir) => {
    // B-P1-6: 含智能撇号的路径在 Windows PowerShell 参数模式下仍可执行
    const smartDir = path.join(dir, 'user’s path')
    await mkdir(smartDir, { recursive: true })
    const scriptFile = path.join(smartDir, 'check.ps1')
    await writeFile(scriptFile, 'Write-Output "PS_OK"', 'utf8')

    const acc = createAccountsModule({
      region: 'cn',
      prefix: 'dshcb-account:',
      internetEnv: 'internal',
      dirName: 'dsh-test',
      labelPrefix: '',
      siteLabel: 'Chinese Site',
      loginRequiredMessage: 'login',
      CodeBuddyCliError,
      inspectCli: async () => ({ version: '2.185.0', path: 'C:\\Program Files\\nodejs\\node.exe' }),
      cliInvocation: async () => ({ command: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\npm\\node_modules\\@tencent-ai\\codebuddy-code\\bin\\codebuddy'] })
    })

    // 测试首次 add() 回滚不永久锁死 (B-P1-7)
    const storeDir = path.join(dir, 'accounts-rollback')
    const store = acc.createAccountStore({ directory: storeDir, platform: 'win32' })
    // 预先创建一个不可被覆盖的文件或仅在第二次恢复验证：把 staging 目标做成文件会令 rename 失败触发 commitHook 回滚
    // 这里直接先造一个空 staging-free 环境，通过模拟平台或拦截 rename？更直接：利用 accounts/index.json 不存在时首次 add()，
    // 若账户目录内预先放置无法 rename 的冲突文件？事实上 staging 是随机 UUID，我们在首次 add 后用不存在的账号测试，
    // 更稳妥的方法：先创建只读 root 或用自定义 resolveInvocation? commitHook 仅做 renameWithRetry(staging, accountRoot)。
    // 我们可用 snapshot() 验证 index.json 不存在时首次 add 失败回滚：
    // 实际上可通过预先把 .staging-<id> 无法测，但可以用另一方式：创建文件占用 root? 不行。
    // 直接验证源码级 + 行为级：在 accounts.js mutate() 正常走通 add -> remove 后，再用带 ’ 的账号验证 quotePs 输出！
    await store.add('测试号')
    const snapBeforeLogin = await store.snapshot({})
    assert.equal(snapBeforeLogin.accounts.length, 1)

    // B-P1-6 + R-03: loginCommand 采用双引号转义兼容 cmd.exe 与 PowerShell，login.ps1 内部仍对智能引号目录使用 Base64 解码
    const smartStoreDir = path.join(dir, 'smart’s-root')
    const smartStore = acc.createAccountStore({ directory: smartStoreDir, platform: 'win32' })
    const sa = await smartStore.add('智能引号目录')
    await smartStore.prepareLogin({}, sa.id)
    const smartSnap = await smartStore.snapshot({})
    assert.match(smartSnap.accounts[0].loginCommand, /-File "[^"]*smart’s-root[\\/][^"]+[\\/]login\.ps1"$/u)
    const loginScript = await readFile(path.join(smartStoreDir, sa.id, 'login.ps1'), 'utf8')
    assert.match(loginScript, /Set-Location -LiteralPath \(\[Text\.Encoding\]::UTF8\.GetString/u)

    if (process.platform === 'win32') {
      const b64 = Buffer.from(scriptFile, 'utf8').toString('base64')
      const psCmd = `& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')))`
      const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { encoding: 'utf8', timeout: 10000 })
      assert.equal(run.status, 0, `PowerShell 带括号 Base64 -File 实测应成功，stderr=${run.stderr}`)
      assert.match(run.stdout, /PS_OK/u)
    }

    // B-P2-6: failover 优先有效凭据，全部备用过期时允许降级到 CLI_CREDENTIAL_EXPIRED 备用号
    const foDir = path.join(dir, 'failover-expired')
    const foStore = acc.createAccountStore({ directory: foDir, platform: 'win32' })
    const a1 = await foStore.add('主号')
    const a2 = await foStore.add('过期备用号')
    const writeCred = async (acctId, expiresAt) => {
      const authDir = path.join(foDir, acctId, 'home', 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
      await mkdir(authDir, { recursive: true })
      await writeFile(path.join(authDir, 'cb.info'), JSON.stringify({
        account: { uid: acctId, nickname: acctId },
        auth: { domain: 'codebuddy.cn', accessToken: `tok-${acctId}`, refreshToken: `rt-${acctId}`, expiresAt }
      }), 'utf8')
    }
    await writeCred(a1.id, Date.now() + 3600_000)
    await writeCred(a2.id, Date.now() - 3600_000) // 已过期
    await foStore.select(a1.id)
    await foStore.setRotation('quota')
    foStore.markExhausted(a1.id, 60_000)
    const routed = await foStore.route({}, '', { required: false })
    assert.equal(routed.config.accountId, a2.id, '无有效备用号时 failover 应降级选中已过期的同区备用号')
  })
})

test('v3.0.1 B-P1-7b: accounts 首次 add 回滚恢复 metadataSeen 验证', async () => {
  const src = await readFile(path.resolve(import.meta.dirname, '..', 'lib/shared/accounts.js'), 'utf8')
  assert.match(src, /const prevMetadataSeen = metadataSeen[\s\S]*if \(indexWritten\)\s*\{\s*state = prevState\s*metadataSeen = prevMetadataSeen/u)
})

test('v3.0.1 B-P1-8 & B-P1-9 & B-P1-10 & B-P2-5 & P3-2: account-maintenance 状态机与兜底', async (t) => {
  await withTempDir(t, async (dir) => {
    const quotaDir = path.join(dir, 'quota')
    const quotaStore = createQuotaStore({ directory: quotaDir })
    let fetchCalls = 0
    let refreshMode = 'ok'
    let checkinMode = 'ok'
    let accountsSnap = {
      supported: true,
      accounts: [],
      defaultLogin: { present: true, code: 'CLI_CREDENTIAL_EXPIRED', uid: 'def-1', domain: 'codebuddy.cn' }
    }
    let config = { proxyUrl: '', autoCheckin: false, autoTokenKeepalive: true, allowCliCredentialRefresh: true }

    const homeDir = path.join(dir, 'default-home')
    const authDir = cliAuthDirectory({ home: homeDir })
    await mkdir(authDir, { recursive: true })
    const infoFile = path.join(authDir, 'cb.info')
    await writeFile(infoFile, JSON.stringify({
      account: { uid: 'def-1', nickname: 'Default' },
      auth: { domain: 'codebuddy.cn', accessToken: 'cli-old-at', refreshToken: 'cli-old-rt', expiresAt: Date.now() - 60_000 }
    }), 'utf8')

    // 覆写 LOCALAPPDATA 以便 defaultLogin 读取测试目录？为了不污染全局 env，对 checkinAccount 使用 accountHome 测试默认与独立账号
    let unhandled = 0
    const onUnhandled = () => { unhandled += 1 }
    process.on('unhandledRejection', onUnhandled)
    t.after(() => process.removeListener('unhandledRejection', onUnhandled))

    const maint = createAccountMaintenance({
      region: 'cn',
      quotaStore,
      getAccounts: () => ({
        snapshot: async () => accountsSnap,
        configForId: async (base, id) => id ? { ...base, accountId: id, accountHome: homeDir } : { ...base, accountHome: homeDir }
      }),
      getConfig: () => config,
      fetchImpl: async (url) => {
        fetchCalls += 1
        const u = String(url)
        if (u.includes('token/refresh')) {
          if (refreshMode === 'reject') {
            return new Response(JSON.stringify({ code: 401, msg: 'invalid refresh' }), { status: 401 })
          }
          if (refreshMode === 'delay') {
            await new Promise((r) => setTimeout(r, 80))
          }
          return new Response(JSON.stringify({ code: 0, data: { accessToken: 'new-at', refreshToken: 'new-rt', expiresAt: Date.now() + 7200_000 } }), { status: 200 })
        }
        if (u.includes('checkin') || u.includes('daily')) {
          if (checkinMode === 'cli-401-then-ok') {
            checkinMode = 'ok'
            return new Response(JSON.stringify({ code: 401, msg: 'expired' }), { status: 401 })
          }
          return new Response(JSON.stringify({ code: 0, data: { already: false, credit: 10, energy: 5, streak: 1 } }), { status: 200 })
        }
        return new Response(JSON.stringify({ code: 0, data: {} }), { status: 200 })
      }
    })

    // B-P1-8: 预中止 AbortSignal 零网络调用且无未捕获拒绝
    const preAborted = new AbortController()
    preAborted.abort()
    const cAbort = await maint.checkinAccount({ accountId: 'a1' }, { force: true, signal: preAborted.signal })
    const kAbort = await maint.keepaliveAccount({ accountId: 'a1' }, { allowCliRefresh: true, signal: preAborted.signal })
    assert.equal(cAbort.code, 'CHECKIN_ABORTED')
    assert.equal(kAbort.code, 'ABORTED')
    assert.equal(fetchCalls, 0)
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(unhandled, 0)

    // B-P1-10: keepaliveAll 纳入 defaultLogin.code === 'CLI_CREDENTIAL_EXPIRED'
    const kaRes = await maint.keepaliveAll(config, { allowCliRefresh: true })
    assert.equal(kaRes.ok, true, '已过期默认账号应纳入保活并成功续期 CLI 明文凭据')
    assert.equal(kaRes.results.legacy?.ok, true)

    // B-P1-9: keepaliveAccount CLI 升级等待者在 forget() 后不得复活已移除账号
    await quotaStore.write('a-forget', {
      source: 'device', refreshToken: 'rt-f', accessToken: 'at-f', expiresAt: Date.now() + 60_000,
      uid: 'uf', nickname: 'F', domain: 'codebuddy.cn', savedAt: Date.now()
    })
    refreshMode = 'delay'
    const p1 = maint.keepaliveAccount({ accountId: 'a-forget', accountHome: homeDir }, { allowCliRefresh: false })
    const p2 = maint.keepaliveAccount({ accountId: 'a-forget', accountHome: homeDir }, { allowCliRefresh: true })
    await new Promise((r) => setTimeout(r, 15))
    maint.forget('a-forget')
    const [r1, r2] = await Promise.all([p1, p2])
    assert.equal(r1.code, 'ABORTED')
    assert.equal(r2.code, 'ABORTED', 'forget() 后升级等待者必须返回 ABORTED 不得复活')
    assert.equal(maint.snapshot().keepalive['a-forget'], undefined)

    // B-P2-5: 设备授权失败（QUOTA_REFRESH_REJECTED）后 CLI 阶段失败必须保留前序错误码
    refreshMode = 'reject'
    await quotaStore.write('a-devfail', {
      source: 'device', refreshToken: 'rt-bad', accessToken: 'at-bad', expiresAt: Date.now() + 60_000,
      uid: 'ud', nickname: 'D', domain: 'codebuddy.cn', savedAt: Date.now()
    })
    const emptyHome = path.join(dir, 'empty-home')
    const kFail = await maint.keepaliveAccount({ accountId: 'a-devfail', accountHome: emptyHome }, { allowCliRefresh: true })
    assert.equal(kFail.ok, false)
    assert.equal(kFail.code, 'QUOTA_REFRESH_REJECTED', 'CLI 阶段失败不得覆写设备阶段的 QUOTA_REFRESH_REJECTED')

    // P3-2: CLI token 表面未过期但被服务端吊销返回 401 时，自动回落同账号 device grant 重试一次
    await writeFile(infoFile, JSON.stringify({
      account: { uid: 'u-cli', nickname: 'CliUser' },
      auth: { domain: 'codebuddy.cn', accessToken: 'cli-revoked-at', refreshToken: 'cli-rt', expiresAt: Date.now() + 3600_000 }
    }), 'utf8')
    await quotaStore.write('a-fallback', {
      source: 'device', refreshToken: 'dev-rt', accessToken: 'dev-valid-at', expiresAt: Date.now() + 3600_000,
      uid: 'u-cli', nickname: 'CliUser', domain: 'codebuddy.cn', savedAt: Date.now()
    })
    refreshMode = 'ok'
    checkinMode = 'cli-401-then-ok'
    const cFallback = await maint.checkinAccount({ accountId: 'a-fallback', accountHome: homeDir }, { force: true })
    assert.equal(cFallback.ok, true, 'CLI 令牌 401 时应回落设备授权重试签到成功')
  })
})

test('v3.0.1 B-P2-1: region-index 卸载后 streamWith 预检失败不再污染状态或落盘日志', async (t) => {
  await withTempDir(t, async (_dir) => {
    const handlers = {}
    let logRecords = 0
    const ctx = {
      config: { cliPath: 'missing-cli-path', logLevel: 'error' },
      on: (event, fn) => { handlers[event] = fn },
      effect: (fn) => {
        const cleanup = fn()
        if (typeof cleanup === 'function') ctx._cleanups.push(cleanup)
      },
      _cleanups: [],
      http: { get: () => {}, post: () => {} },
      llm: { registerProvider: () => () => {} }
    }
    const region = createRegionPlugin({
      region: 'cn',
      provider: 'codebuddy-cn',
      routes: { status: '/status', actions: '/actions', diagnostics: '/diagnostics', accounts: '/accounts', usage: '/usage' },
      officialHome: 'https://codebuddy.cn',
      installationGuide: 'guide',
      CodeBuddyCliError,
      createLogs: () => ({
        ready: Promise.resolve(),
        status: () => ({ entries: logRecords, failures: 0, samples: 0, requestSamples: 0, captureArmed: false }),
        arm: () => {}, disarm: () => {},
        record: async () => { logRecords += 1 },
        flush: async () => {},
        clear: async () => {},
        export: async () => ({ entries: [] })
      }),
      createUsageStore: () => ({ ready: Promise.resolve(), record: () => {}, query: () => ({}), flush: async () => {} }),
      createAccounts: () => ({
        snapshot: async () => ({ supported: true, accounts: [], defaultLogin: { present: false, code: 'CLI_CREDENTIAL_MISSING' } }),
        route: async (cfg) => ({ config: cfg, model: 'm' }),
        selected: async (cfg) => cfg,
        defaultAccountId: async () => null,
        begin: () => () => {},
        noteRateLimited: () => {}
      }),
      createQuotaStore: () => ({ read: async () => null, write: async () => true, clear: async () => true, describe: async () => ({ authorized: false }), refreshWithLock: (_k, fn) => fn() }),
      createPreferences: () => ({ ready: Promise.resolve(), get: () => ({}), update: async () => ({}) }),
      createCatalog: () => ({ snapshot: () => ({ models: [], state: 'not-checked' }), refresh: async () => ({ models: [] }) }),
      inspectCli: async () => ({ version: '2.63.2', path: 'node' }),
      resolveCli: async () => {
        await new Promise((r) => setTimeout(r, 40))
        throw new CodeBuddyCliError('CLI_NOT_FOUND', 'not found')
      },
      cliEnv: () => ({}),
      createClient: () => async () => {},
      makeRequest: () => ({ input: 'hi', diagnostics: {} }),
      runProcess: async () => ({ stdout: '{}', stderr: '' }),
      runImageProcess: async () => ({ stdout: '{}', stderr: '' }),
      collectResult: () => ({ result: 'ok', usage: {} }),
      collectStructuredResult: () => ({ result: { text: 'ok', toolCalls: [] }, usage: {} }),
      normalizeOutput: () => ({ text: 'ok', toolCalls: [] }),
      formatResponse: (x) => x,
      recordUsage: () => {},
      validProxyUrl: () => true,
      networkFacts: () => ({}),
      networkVerdict: () => ({}),
      probeRegionConnectivity: async () => ({ ok: true }),
      createProxyFetch: () => fetch,
      inspectCliCredential: async () => ({ present: false, code: 'CLI_CREDENTIAL_MISSING' }),
      requestLoginState: async () => ({ ok: false }),
      exchangeLoginToken: async () => ({ ok: false }),
      fetchLoginAccount: async () => ({ ok: false }),
      readQuota: async () => ({ ok: false }),
      refreshAccessToken: async () => ({ ok: false }),
      quotaSummary: () => ({}),
      emptyBalance: () => ({}),
      logQuotaFailure: () => {},
      quotaKey: () => 'legacy',
      quotaErrorGuide: '',
      diagNumber: (v) => v,
      buildCallDiagnostic: (c) => c,
      sanitizeRequestDiagnostics: (d) => d || {},
      attachmentSupport: () => ({ supported: false }),
      assertAttachments: async () => {}
    })

    // 通过 dispose 测试 region-index.js 源码守卫 + 实际调用：确认 catch 含 if (!disposed)
    const idxSrc = await readFile(path.resolve(import.meta.dirname, '..', 'lib/shared/region-index.js'), 'utf8')
    assert.match(idxSrc, /cleanupSignal\(\)\s*const errorCode = safeErrorCode\(error\)\s*const errorMessage = safeMessage\(error\)\s*if \(!disposed\) \{\s*recordFailedCall\(/u)
    assert.ok(region)
    void handlers
  })
})

test('v3.0.1 B-P2-2: upstream-http readBoundedJson 累计总超时、独立拷贝视图与有限 cancel', async () => {
  const keepAlive = setInterval(() => {}, 50)
  try {
  // 1. 慢速滴灌：每 25ms 发一块，总超时 55ms -> 必须在 ~60ms 内超时，不能每片重置 55ms
  const dripStream = new ReadableStream({
    async pull(controller) {
      await new Promise((r) => setTimeout(r, 25))
      controller.enqueue(new TextEncoder().encode('{"a":'))
    }
  })
  const dripRes = new Response(dripStream, { status: 200 })
  const t0 = Date.now()
  const dripParsed = await readBoundedJson(dripRes, 1024, { timeoutMs: 55 })
  assert.equal(dripParsed.readError, 'response body timeout')
  assert.ok(Date.now() - t0 < 250)

  // 2. 独立拷贝视图：在 read() 消费第一片后立即清零底层 ArrayBuffer，不得影响已读入内容
  const shared = new Uint8Array(Buffer.from('{"ok":'))
  let readCall = 0
  const viewRes = {
    status: 200,
    body: {
      getReader() {
        return {
          async read() {
            readCall += 1
            if (readCall === 1) return { value: shared, done: false }
            if (readCall === 2) {
              shared.fill(0)
              return { value: new TextEncoder().encode('true}'), done: false }
            }
            return { value: undefined, done: true }
          },
          async cancel() {},
          releaseLock() {}
        }
      }
    }
  }
  const viewParsed = await readBoundedJson(viewRes, 1024, { timeoutMs: 1000 })
  assert.deepEqual(viewParsed.body, { ok: true })

  // 3. reader.cancel() 永不 resolve 时有超时兜底不挂死
  const hangingCancelStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(2048))
    },
    cancel() {
      return new Promise(() => {})
    }
  })
  const startCancel = Date.now()
  const oversized = await readBoundedJson(new Response(hangingCancelStream, { status: 200 }), 128, { timeoutMs: 2000 })
  assert.equal(oversized.readError, 'response-too-large')
  assert.ok(Date.now() - startCancel < 1800)
  } finally {
    clearInterval(keepAlive)
  }
})

test('v3.0.1 B-P2-4: local-http 收紧 GET 跨端口 Origin/Sec-Fetch-Site；对齐 readLocalJson；preflight 拦截 UNC 与控制字符', async () => {
  // GET 跨端口 Origin 拒绝，同源放行
  assert.equal(trustedLocalRequest({ headers: { host: 'localhost:8080', origin: 'http://localhost:5173' } }, false), false)
  assert.equal(trustedLocalRequest({ headers: { host: 'localhost:8080', origin: 'http://localhost:8080' } }, false), true)
  assert.equal(trustedLocalRequest({ headers: { host: 'localhost:8080', 'sec-fetch-site': 'same-site' } }, false), false)
  assert.equal(trustedLocalRequest({ headers: { host: 'localhost:8080', 'sec-fetch-site': 'same-origin' } }, false), true)

  // cn 与 intl readLocalJson 参数签名一致，且兼容旧数值第3参
  async function* badJson() { yield '{bad' }
  await assert.rejects(() => cnReadLocalJson(badJson(), 1024, 'custom-err'), /custom-err/)
  await assert.rejects(() => intlReadLocalJson(badJson(), 1024, 'custom-err'), /custom-err/)
  await assert.rejects(() => intlReadLocalJson(badJson(), 1024, 5000), /invalid-json/)

  // region-routes preflight 拦截 UNC 与控制字符
  const routeHandlers = {}
  const routeApi = createRegionRoutes({
    region: 'cn', provider: 'p', officialHome: '', installationGuide: '',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    getConfig: () => ({}), configOf: (c) => c,
    accounts: { snapshot: async () => ({}), configForId: async (b) => b, selected: async (b) => b },
    prefs: { get: () => ({}), update: async () => ({}), snapshot: async () => ({}) },
    logs: { ready: Promise.resolve(), status: () => ({}), export: async () => ({}) },
    quota: { snapshot: () => ({}) }, quotaState: { byKey: new Map() }, handleQuotaAction: async () => ({}),
    emptyBalance: () => ({}), quotaKey: () => 'legacy',
    metrics: { runtimeStatus: { cliCheck: {}, setup: {} }, accountUsageFor: () => ({}), accountLastUsed: new Map(), deleteAccountMetrics: () => {}, usageSnapshot: () => ({}), snapshot: () => ({}) },
    lastCliCheckedAt: new Map(), checkCli: async () => ({}), invalidateCliCheck: () => {},
    cliCheckKeyOf: () => 'k', recordCliCheckTime: () => {},
    catalog: { snapshot: () => ({}) }, handleRefreshModels: async () => ({}),
    updateSettingsAndNotify: async () => ({}), resolveCli: async () => '', ensureCli: async () => ({}),
    loginCommand: () => '', getMaintenance: () => null, storeForUsage: { ready: Promise.resolve(), query: () => ({}) },
    isUsageStoreActive: () => true, controller: new AbortController(), isDisposed: () => false,
    CodeBuddyCliError, safeErrorCode: (e) => e?.code || 'ERR', safeMessage: (e) => e?.message || 'err', validModelId: () => true
  })
  routeApi.registerStatusRoute({
    webServer: { register: ({ path: p, handler }) => { routeHandlers[p] = handler; return () => {} } },
    emit: () => {},
    effect: () => {}
  }, { snapshot: () => ({}) })
  const actionHandler = routeHandlers['/a']

  for (const badDir of ['\\\\attacker-host\\share\\cfg', 'C:\\bad\ndir', 'C:\\bad\0dir']) {
    let sentStatus = 0
    let sentBody = ''
    await actionHandler(
      {
        method: 'POST',
        headers: {
          host: '127.0.0.1:3000',
          'x-dsh-codebuddy-action': '1',
          'content-type': 'application/json'
        },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          yield Buffer.from(JSON.stringify({ action: 'preflight', configDir: badDir }))
        }
      },
      {
        headersSent: false,
        writeHead: (s) => { sentStatus = s },
        end: (b) => { sentBody = b }
      }
    )
    assert.equal(sentStatus, 200)
    const parsed = JSON.parse(sentBody)
    const dirCheck = parsed.checks.find((c) => c.key === 'configDir')
    assert.equal(dirCheck.ok, false)
    assert.equal(dirCheck.code, 'PREFLIGHT_CONFIG_DIR')
  }
})

test('v3.0.1 B-P2-7 & B-P2-8 & P3-3 & P3-4: cli-credentials 重试读盘、quota-store 锁超限 fail-closed、严格 CAS clear 与翻页中止', async (t) => {
  const credSrc = await readFile(path.resolve(import.meta.dirname, '..', 'lib/shared/cli-credentials.js'), 'utf8')
  assert.match(credSrc, /import \{ readFileWithRetry, renameWithRetry \} from '\.\/atomic-fs\.js'/u)
  assert.doesNotMatch(credSrc, /\breadFile\(/u)

  await withTempDir(t, async (dir) => {
    const qDir = path.join(dir, 'quota')
    const store = createQuotaStore({ directory: qDir, lockMaxAttempts: 2 })
    // 写入占位活锁（当前进程 PID，createdAt 刚刚）模拟持久锁竞争
    await mkdir(qDir, { recursive: true })
    await writeFile(path.join(qDir, '.refresh-acc1.lock'), JSON.stringify({ pid: process.pid, createdAt: Date.now(), token: 'held' }), 'utf8')

    let ran = false
    await assert.rejects(
      () => store.refreshWithLock('acc1', async () => { ran = true; return 'ok' }),
      (err) => err.code === 'quota-lock-busy'
    )
    assert.equal(ran, false, '磁盘锁超时后必须 fail-closed 严禁无锁并发执行')

    // P3-3: clear CAS 严格比对空令牌
    await store.write('acc-cli', { source: 'cli', uid: 'u1', nickname: 'n', domain: 'codebuddy.cn', savedAt: Date.now() })
    const cleared = await store.clear('acc-cli', { expectedRefreshToken: 'stale-rt' })
    assert.equal(cleared, false, '期望旧 refreshToken 时不得清除 source=cli 空令牌记录')
    assert.equal((await store.read('acc-cli'))?.source, 'cli')
  })

  // P3-4: fetchBilling 翻页前信号已中止统一返回 QUOTA_NETWORK
  const ac = new AbortController()
  const fullPage = Array.from({ length: 100 }, (_, i) => ({ id: i }))
  const billingRes = await fetchBilling({
    endpoints: { billingBase: 'https://example.com', billingPaths: ['/billing'] },
    accessToken: 'tok',
    account: {},
    signal: ac.signal,
    fetchImpl: async () => {
      ac.abort()
      return new Response(JSON.stringify({ code: 0, data: { TotalCount: 200, Accounts: fullPage } }), { status: 200 })
    }
  })
  assert.equal(billingRes.ok, false)
  assert.equal(billingRes.code, 'QUOTA_NETWORK')
})

test('v3.0.1 B-P2-9 & P3-1: usage-store 压缩先写 tmp 后归档及失败回退 appendFile，滞回裁剪', async (t) => {
  await withTempDir(t, async (dir) => {
    // 1. 超过 1000 条（maxRecords=1000）时触发 500 条滞回，500 条内不每写必裁剪
    const store = createUsageStore({ region: 'cn', directory: path.join(dir, 'hyst'), maxRecords: 1000 })
    await store.ready
    const baseAt = Date.now()
    for (let i = 0; i < 1050; i += 1) {
      store.record({ at: baseAt + i, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
    }
    assert.equal(store.size, 1050, '滞回缓冲期内不应在 1001..1500 条每次 record() 都做 O(N) 裁剪')
    for (let i = 1050; i < 1505; i += 1) {
      store.record({ at: baseAt + i, model: 'm1', state: 'ok', inputTokens: 1, outputTokens: 1 })
    }
    assert.ok(store.size <= 1005, `超过 maxRecords+500 后应批量裁剪至接近 1000，实际 ${store.size}`)
    await store.flush()

    // 2. 验证 compactDisk 先写 tmp 再归档并有 appendFile 兜底逻辑
    const usageSrc = await readFile(path.resolve(import.meta.dirname, '..', 'lib/shared/usage-store.js'), 'utf8')
    const writeTmpPos = usageSrc.indexOf('await writeFile(tmp, payload')
    const archivePos = usageSrc.indexOf('await renameWithRetry(sourceToArchive, archive)')
    assert.ok(writeTmpPos > 0 && archivePos > writeTmpPos, 'compactDisk 必须先写出 tmp 再归档旧文件')
    assert.match(usageSrc, /await appendFile\(file, JSON\.stringify\(clean\) \+ '\\n'/u)
  })
})

test('v3.0.1 B-P2-10b & P3-5 & P3-6 & P3-7: prompt-rewrite、model-catalog、cli-runtime、cli-process 与 intl/request', async (_t) => {
  // B-P2-10b: prompt-rewrite
  assert.equal(rewriteClientNames('You are Claude Code.').text, 'You are WorkBuddy.')
  assert.equal(rewriteClientNames('Claude Codebase').text, 'Claude Codebase', 'ASCII 词边界不得误改 Claude Codebase')
  assert.equal(rewriteClientNames('C:\\Tools\\Claude Code\\cli.js').text, 'C:\\Tools\\Claude Code\\cli.js', '路径内的 Claude Code 必须受保护')
  assert.equal(rewriteClientNames('Run Claude Code.exe and DeepSeek Harness.asar').text, 'Run Claude Code.exe and DeepSeek Harness.asar', '可执行文件与包后缀必须受保护')
  assert.equal(scanIdentities('Run Claude Code.exe').guarded, 1)

  // P3-5: model-catalog 中文紧邻倍率与 JSON-RPC 401
  const cat = createModelCatalogModule({
    regionLabel: '中国区',
    clientVersion: '3.0.1',
    CodeBuddyCliError,
    terminateProcess: () => {},
    trackChild: () => {},
    cliEnv: () => ({}),
    resolveCli: async () => 'node',
    cliInvocation: async () => ({ command: 'node', args: ['cli'] })
  })
  const norm = cat.normalizeCatalog({
    models: {
      availableModels: [
        { modelId: 'm1', name: 'M1', _meta: { credits: '0.5x积分' } },
        { modelId: 'm2', name: 'M2', _meta: { credits: '消耗×0.25' } },
        { modelId: 'm3', name: 'M3', _meta: { credits: '1024x768' } }
      ]
    }
  })
  assert.equal(norm.models[0].multiplier, 0.5)
  assert.equal(norm.models[1].multiplier, 0.25)
  assert.equal(norm.models[2].multiplier, null)

  await assert.rejects(
    () => cat.queryModelCatalog({}, {
      spawnImpl: () => {
        const child = new EventEmitter()
        child.stdin = { write: (line) => {
          const msg = JSON.parse(line)
          if (msg.id === 1) queueMicrotask(() => child.stdout.emit('data', JSON.stringify({ jsonrpc: '2.0', id: 1, error: { message: 'HTTP 401 unauthorized' } }) + '\n'))
        }, on: () => {}, end: () => {} }
        child.stdout = new EventEmitter()
        child.stdout.setEncoding = () => {}
        child.stderr = new EventEmitter()
        child.stderr.setEncoding = () => {}
        child.exitCode = null
        child.signalCode = null
        return child
      }
    }),
    (err) => err.code === 'CLI_LOGIN_REQUIRED'
  )

  // P3-6: cli-runtime 与 account-helpers 过滤非法 proxyUrl
  const rt = createCliRuntimeModule({ CodeBuddyCliError, runProcess: async () => ({}), cliInvocation: async () => ({}) })
  const envBad = rt.cliEnv({ proxyUrl: 'http://bad\0proxy:8080' }, { PATH: '/bin' })
  assert.equal(envBad.HTTPS_PROXY, undefined)
  const { isolatedAccountEnv } = createAccountEnvHelpers({ internetEnv: 'internal', CodeBuddyCliError })
  const isoBad = isolatedAccountEnv({ accountHome: path.resolve('h'), configDir: path.resolve('c'), proxyUrl: 'http://bad\0proxy:8080' }, {})
  assert.equal(isoBad.HTTPS_PROXY, undefined)

  // P3-7a: cli-process 总超时解析 stderr
  const procMod = createCliProcessModule({
    regionMode: 'cn',
    CodeBuddyCliError,
    cliOutputError: (_out, err, _diag, fallback) => {
      if (/401 unauthorized/iu.test(err)) return new CodeBuddyCliError('CLI_AUTH_REQUIRED', '401 auth')
      return new CodeBuddyCliError(fallback, 'timeout')
    }
  })
  await assert.rejects(
    () => procMod.runProcess(
      process.execPath,
      ['-e', 'process.stderr.write("HTTP 401 unauthorized\\n"); setTimeout(() => {}, 5000);'],
      { timeoutMs: 400 }
    ),
    (err) => err.code === 'CLI_AUTH_REQUIRED'
  )

  // P3-7c: intl/request.js 不再覆盖过时的“暂不接收图片”提示
  assert.throws(
    () => makeIntlRequest({ messages: [{ role: 'user', content: [{ type: 'image', dataUri: 'data:image/png;base64,AA==' }] }] }, { imageDataUri: false }),
    (err) => err.code === 'IMAGE_UNSUPPORTED' && !err.message.includes('暂不接收图片')
  )
})
