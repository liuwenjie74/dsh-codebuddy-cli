import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile, readdir, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { createUsageStore } from '../lib/shared/usage-store.js'
import { createAccountStore } from '../lib/cn/accounts.js'
import { createQuotaStore } from '../lib/shared/quota-store.js'
import { runRegionCheckin } from '../lib/shared/checkin-client.js'
import { refreshCliCredentialFile, cliAuthDirectory } from '../lib/shared/cli-credentials.js'
import { redactText } from '../lib/shared/request-audit.js'
import { cliOutputError as cnCliOutputError } from '../lib/cn/cli-response.js'
import { cliOutputError as intlCliOutputError } from '../lib/intl/cli-response.js'

const ROOT = path.resolve(import.meta.dirname, '..')

test('v2.4.2 #1/#7/#11: net.js 禁用 globalAgent、保留 CONNECT head 字节并拦截扩展 IPv6 私网段', async () => {
  const src = [
    await readFile(path.join(ROOT, 'lib/shared/net-tunnel.js'), 'utf8'),
    await readFile(path.join(ROOT, 'lib/shared/net-ssrf.js'), 'utf8')
  ].join('\n')
  assert.ok(src.includes('agent: false,'), 'singleProxiedRequest 必须显式设置 agent: false')
  assert.ok(src.includes("req.once('connect', (res, socket, head) =>"), 'openHttpConnectTunnel 必须接收第 3 参数 head')
  assert.ok(src.includes('if (head && head.length) socket.unshift(head)'), 'openHttpConnectTunnel 必须 unshift head 字节')
  assert.ok(src.includes('bytes.subarray(0, 12).every((v) => v === 0)'), '必须拦截 ::/96 IPv4-compatible IPv6')
  assert.ok(src.includes('(bytes[1] & 0xc0) === 0xc0'), '必须拦截 fec0::/10 site-local IPv6')
  assert.ok(src.includes('bytes[0] === 0xff'), '必须拦截 ff00::/8 多播 IPv6')
})

test('v2.4.2 #2: usage-store 超大文件在首次写入即原子归档，且不会被写错覆写标志', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v242-usage-'))
  try {
    const file = path.join(dir, 'usage-history.jsonl')
    // 写入 >16 MiB 的占位历史文件
    const line = JSON.stringify({ at: Date.now() - 1000, model: 'glm-4', ok: true }) + '\n'
    const repeatCount = Math.ceil((16 * 1024 * 1024 + 1024) / Buffer.byteLength(line))
    await writeFile(file, line.repeat(repeatCount), 'utf8')

    const store = createUsageStore({ directory: dir, region: 'intl' })
    store.record({ at: Date.now(), model: 'claude-4', ok: true, inputTokens: 10, outputTokens: 20 })
    await store.flush()

    const names = await readdir(dir)
    const backups = names.filter((n) => n.startsWith('usage-history.jsonl.oversized-') && n.endsWith('.bak'))
    assert.equal(backups.length, 1, '首次写入即应将超大历史文件归档为 .bak')
    const st = await stat(file)
    assert.ok(st.size < 4096, '归档后新写入文件应仅包含新记录')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('v2.4.2 #3: 双区 cliOutputError 正确分类带 HTTP 前缀的 401/403/429 错误', () => {
  for (const [name, fn] of [['cn', cnCliOutputError], ['intl', intlCliOutputError]]) {
    assert.equal(fn('HTTP 401 unauthorized', '').code, 'CLI_AUTH_REQUIRED', `${name} HTTP 401`)
    assert.equal(fn('HTTP 403 forbidden', '').code, 'CLI_ACCESS_DENIED', `${name} HTTP 403`)
    assert.equal(fn('HTTP 429 too many requests', '').code, 'CLI_RATE_LIMITED', `${name} HTTP 429`)
    assert.equal(fn('API Error: HTTP 429 rate limit exceeded', '').code, 'CLI_RATE_LIMITED', `${name} API Error HTTP 429`)
  }
})

test('v2.4.2 #4/#5/#6: 双区并发槽位取消接力、账号移除清理令牌与 epoch 防护、国际版首帧超时原因', async () => {
  const ctrlSrc = await readFile(path.join(ROOT, 'lib/shared/region-controllers.js'), 'utf8')
  const routesSrc = await readFile(path.join(ROOT, 'lib/shared/region-routes.js'), 'utf8')
  const cnSrc = await readFile(path.join(ROOT, 'lib/cn/index.js'), 'utf8')
  const intlSrc = await readFile(path.join(ROOT, 'lib/intl/index.js'), 'utf8')
  const intlImgSrc = await readFile(path.join(ROOT, 'lib/intl/cli-image-process.js'), 'utf8')

  assert.match(ctrlSrc, /giveSlotToNext\(/u, 'acquireCallSlot 须在取消时接力唤醒')
  assert.ok(ctrlSrc.includes('const quotaEpoch = new Map()'), '须维护 quotaEpoch 防止飞行中额度读复活写回')
  assert.ok(ctrlSrc.includes('await getQuotaStore().clear(id)'), 'removeAccount 须清理磁盘令牌')
  assert.ok(ctrlSrc.includes('quotaLoggedAt.delete(id)'), 'removeAccount 须清理 quotaLoggedAt')
  assert.ok(ctrlSrc.includes('legacyAdopted.delete(id)'), 'removeAccount 须清理 legacyAdopted')
  assert.ok(routesSrc.includes('await quota.removeAccount(body.id)'), 'shared region-routes remove 分支须调用 quota.removeAccount')
  for (const [name, src] of [['cn', cnSrc], ['intl', intlSrc]]) {
    assert.ok(src.includes('createRegionPlugin('), `${name} 须使用共享 createRegionPlugin`)
  }
  assert.ok(
    intlImgSrc.includes("{ reason: 'first-byte-timeout', initiator: 'deadline' }"),
    '国际版 firstByteTimer 须传 reason: first-byte-timeout'
  )
})

test('v2.4.2 #8: accounts 文件锁写入 token 并在释放前校验持有者', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v242-acct-'))
  try {
    const store = createAccountStore({ directory: dir, region: 'cn', platform: 'win32' })
    const added = await store.add('测试账号')
    assert.ok(added.id)
    const snap = await store.snapshot()
    assert.equal(snap.accounts.length, 1)
    const src = await readFile(path.join(ROOT, 'lib/shared/accounts.js'), 'utf8')
    assert.ok(src.includes('parsed?.token === token'), '释放锁前必须比对 token')
    assert.ok(src.includes('lastMtimeMs = -1\n          lastSize = -1'), '写盘失败必须重置缓存时间戳')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('v2.4.2 #9: cli-credentials 并发续期单飞互斥并在写回前复检 .logged-out', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'dsh-v242-cred-'))
  try {
    const authDir = cliAuthDirectory({ home, platform: 'win32' })
    await (await import('node:fs/promises')).mkdir(authDir, { recursive: true })
    const credFile = path.join(authDir, 'cn.info')
    await writeFile(credFile, JSON.stringify({
      auth: {
        accessToken: 'old-access',
        refreshToken: 'old-refresh',
        domain: 'copilot.codebuddy.cn',
        expiresAt: Date.now() + 60_000
      }
    }), 'utf8')

    let calls = 0
    const refreshFn = async () => {
      calls += 1
      await new Promise((r) => setTimeout(r, 40))
      return { ok: true, accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: Date.now() + 3600_000 }
    }
    const [r1, r2] = await Promise.all([
      refreshCliCredentialFile({ home, region: 'cn', platform: 'win32', refreshFn }),
      refreshCliCredentialFile({ home, region: 'cn', platform: 'win32', refreshFn })
    ])
    assert.equal(calls, 1, '同文件并发续期应合并为一次上游请求')
    assert.equal(r1.ok, true)
    assert.equal(r2.ok, true)

    // 模拟 refreshFn 执行期间出现 .logged-out 标记，应跳过写回
    const loggedOutRes = await refreshCliCredentialFile({
      home,
      region: 'cn',
      platform: 'win32',
      refreshFn: async () => {
        await writeFile(`${credFile}.logged-out`, '1', 'utf8')
        return { ok: true, accessToken: 'should-not-write', refreshToken: 'r3', expiresAt: Date.now() + 3600_000 }
      }
    })
    assert.equal(loggedOutRes.ok, true)
    assert.equal(loggedOutRes.skipped, true)
    assert.equal(loggedOutRes.reason, 'logged_out')
    const disk = JSON.parse(await readFile(credFile, 'utf8'))
    assert.equal(disk.auth.accessToken, 'new-access', '登出后不应覆盖凭据文件')

    const runtimeSrc = await readFile(path.join(ROOT, 'lib/shared/cli-runtime.js'), 'utf8')
    assert.ok(runtimeSrc.includes('Boolean(config.accountId)'), 'inspectCli cacheKey 须包含 accountId 标志')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('v2.4.2 #10: checkin-client 严格校验业务码与 HTTP 2xx，quota-store 串行化同 key 写删', async () => {
  // CN: { code: null } 不应被 Number(null) === 0 误判成功
  const nullCodeFetch = async (url) => {
    if (String(url).includes('status')) return new Response(JSON.stringify({ code: 0, data: { checked_in: false } }), { status: 200 })
    return new Response(JSON.stringify({ code: null, msg: 'empty code' }), { status: 200 })
  }
  const rNull = await runRegionCheckin({ region: 'cn', accessToken: 'tok', fetchImpl: nullCodeFetch })
  assert.equal(rNull.ok, false)
  assert.equal(rNull.code, 'CHECKIN_FAILED')

  // INTL: HTTP 200 但 report 响应 body.code !== 0 应判失败
  const intlBadBizFetch = async (url) => {
    if (String(url).includes('/heatmap')) {
      return new Response(JSON.stringify({ code: 0, data: { cells: [{ date: '2026-01-01', score: 1 }] } }), { status: 200 })
    }
    return new Response(JSON.stringify({ code: 50001, msg: 'biz error' }), { status: 200 })
  }
  const rIntl = await runRegionCheckin({ region: 'intl', accessToken: 'tok', account: { uid: 'u1' }, fetchImpl: intlBadBizFetch })
  assert.equal(rIntl.ok, false)
  assert.equal(rIntl.code, 'CHECKIN_REPORT_FAILED')

  // quota-store 同 key 并发写后删应保持顺序一致
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v242-quota-'))
  try {
    const qs = createQuotaStore({ directory: dir })
    await Promise.all([
      qs.write('acc1', { source: 'device', refreshToken: 'rt1', accessToken: 'at1', expiresAt: Date.now() + 1000, uid: 'u1', domain: 'd' }),
      qs.write('acc1', { source: 'device', refreshToken: 'rt2', accessToken: 'at2', expiresAt: Date.now() + 2000, uid: 'u1', domain: 'd' }),
      qs.clear('acc1')
    ])
    assert.equal(await qs.read('acc1'), null, '最后排队的 clear 应生效')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('v2.4.2 #11: request-audit 脱敏含 + / = 的 Bearer Token 与三段式 JWT', () => {
  const bearer = redactText('Authorization: Bearer abcdefgh+1234/5678== tail')
  assert.equal(bearer.includes('5678'), false, 'Bearer 含 Base64 符号后半段不得泄露')
  assert.ok(bearer.includes('Bearer [REDACTED]'))

  const jwt = redactText('token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c')
  assert.equal(jwt.includes('SflKxwRJSMe'), false, '三段式 JWT 应被完整脱敏')
  assert.ok(jwt.includes('[REDACTED_JWT]'))
})
