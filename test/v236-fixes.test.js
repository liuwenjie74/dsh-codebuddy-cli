import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createUsageStore } from '../lib/shared/usage-store.js'
import { inspectCliCredential } from '../lib/shared/cli-credentials.js'
import { createQuotaStore } from '../lib/shared/quota-store.js'
import { trustedLocalRequest } from '../lib/shared/local-http.js'
import { createProxyFetch } from '../lib/shared/net.js'
import { collectStructuredResult } from '../lib/intl/cli-response.js'

test('H1: usage-store 超大历史文件触发压缩时先归档备份而不直接覆盖清空', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v236-usage-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'usage-history.jsonl')
  // 写入超过 16 MiB 的历史文件，触发 ready 阶段跳过加载
  await writeFile(file, Buffer.alloc(16 * 1024 * 1024 + 64, 0x20))

  const store = createUsageStore({ region: 'cn', directory: dir })
  await store.ready
  assert.equal(store.storageError, 'USAGE_FILE_TOO_LARGE')

  // 追加 500 条记录触发 compactDisk()
  const baseAt = Date.now()
  for (let i = 0; i < 500; i += 1) {
    store.record({ id: `call-${i}`, at: baseAt + i, model: 'm1', state: 'ok', inputTokens: 10, outputTokens: 5 })
  }
  await store.flush()

  const files = await readdir(dir)
  assert.ok(files.some((f) => f.startsWith('usage-history.jsonl.oversized-') && f.endsWith('.bak')), '超大旧文件应先被归档备份')
  assert.equal(store.storageError, null)
  assert.equal(store.size, 500)
})

test('H2: 国际版未归类 CLI 失败不再误匹配 cliOutputError 兜底文案', async () => {
  const payload = JSON.stringify({
    type: 'result',
    is_error: true,
    subtype: 'error_during_execution',
    error_code: 'err_unknown_42',
    error: { message: 'some unclassified upstream failure text' }
  })
  assert.throws(
    () => collectStructuredResult(payload),
    (err) => err.code === 'CLI_REQUEST_FAILED'
      && err.message.includes('subtype=error_during_execution')
      && err.message.includes('error_code=err_unknown_42')
  )
})

test('H3: inspectCliCredential 兼容秒级 expiresAt 时间戳，不误判为过期', async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), 'dsh-v236-cred-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const authDir = path.join(home, 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
  await import('node:fs/promises').then((fs) => fs.mkdir(authDir, { recursive: true }))

  const futureSeconds = Math.floor((Date.now() + 3600_000) / 1000)
  await writeFile(path.join(authDir, 'sec.info'), JSON.stringify({
    account: { uid: 'u-sec', nickname: 'SecUser' },
    auth: { accessToken: 'tok-sec', domain: 'www.codebuddy.ai', expiresAt: futureSeconds }
  }))

  const res = await inspectCliCredential({ home, region: 'intl', platform: 'win32' })
  assert.equal(res.present, true)
  assert.equal(res.code, '', '秒级未来过期时间不应被误判为 CLI_CREDENTIAL_EXPIRED')
  assert.equal(res.expiresAt, futureSeconds * 1000)
})

test('M1 & M4: HTTP 代理非 CONNECT 响应快速失败、SSRF 拦截 CGNAT、quotaStore 拒绝 .. 键与 local-http 大小写兼容', async (t) => {
  // 模拟返回 HTTP 407 响应的代理（不建立 CONNECT 隧道）
  const server = net.createServer((socket) => {
    socket.once('data', () => {
      socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n')
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const { port } = server.address()

  const proxiedFetch = createProxyFetch(`http://127.0.0.1:${port}`, fetch, { timeoutMs: 10000 })
  const started = Date.now()
  await assert.rejects(
    () => proxiedFetch('https://example.com/test'),
    /proxy CONNECT (HTTP 407|closed)|socket hang up/
  )
  assert.ok(Date.now() - started < 3000, '代理拒绝 CONNECT 应立即失败而不干等超时')

  // quotaStore 拒绝含 .. 的 key
  const qDir = await mkdtemp(path.join(tmpdir(), 'dsh-v236-quota-'))
  t.after(() => rm(qDir, { recursive: true, force: true }))
  const qs = createQuotaStore({ directory: qDir })
  await assert.rejects(() => qs.write('..', { source: 'cli' }), /QUOTA_STORE_INVALID_KEY/)

  // local-http 接受大小写混合的 Content-Type
  assert.equal(trustedLocalRequest({
    headers: {
      host: '127.0.0.1:3000',
      'x-dsh-codebuddy-action': '1',
      'content-type': 'Application/JSON; charset=utf-8'
    }
  }, true), true)

  // net-ssrf.js CGNAT 网段保护源码检查
  const netSrc = await readFile('lib/shared/net-ssrf.js', 'utf8')
  assert.match(netSrc, /a === 100 && b >= 64 && b <= 127/u)
})

test('H4 & M2 & M3 & F1: 双区路由异常兜底、localOnly 额度隔离、intl 预检诊断与指南文案修复', async () => {
  const sharedCtrl = await readFile('lib/shared/region-controllers.js', 'utf8')
  assert.match(sharedCtrl, /inspectCliCredential\(\{ home: config\?\.accountHome \|\| '', region, localOnly: !config\?\.accountId \}\)/u)
  const regionSrc = await readFile('lib/shared/region-index.js', 'utf8')
  const routesSrc = await readFile('lib/shared/region-routes.js', 'utf8')
  assert.match(regionSrc, /createQuotaController\(/u)
  assert.match(routesSrc, /if \(!res\.headersSent\) jsonResponse\(res, 500/u)
  assert.match(routesSrc, /lstat\(candidate\.configDir\)/u)
  assert.match(regionSrc, /const logNeeded = errorCode === 'ABORTED' \? 'info' : 'error'/u)
  assert.match(regionSrc, /new CodeBuddyCliError\(errorCode, errorMessage, \{ requestId: callId/u)
  for (const file of ['lib/cn/index.js', 'lib/intl/index.js']) {
    const src = await readFile(file, 'utf8')
    assert.match(src, /createRegionPlugin\(/u)
  }

  const clientSrc = await readFile('lib/client.js', 'utf8')
  const guideStart = clientSrc.indexOf("t('accountGuide'),")
  assert.ok(guideStart >= 0, '应能定位账号指南折叠区起点')
  const guideLinkIdx = clientSrc.indexOf("t('accountGuideLink')", guideStart)
  assert.ok(guideLinkIdx > guideStart, '账号指南折叠区应包含指南链接')
  const guideEnd = clientSrc.indexOf('))', guideLinkIdx)
  const guideBlock = clientSrc.slice(guideStart, guideEnd + 2)
  assert.equal(guideBlock.includes("t('accountRemoved')"), false, '账号指南折叠区不应误渲染 accountRemoved')
})
