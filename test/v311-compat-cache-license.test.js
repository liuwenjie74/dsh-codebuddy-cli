import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'

import { createAccountsModule } from '../lib/shared/accounts.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { CodeBuddyCliError } from '../lib/shared/cli-response.js'
import { cliAuthDirectory } from '../lib/shared/cli-credentials.js'
import { redactCommonSecrets } from '../lib/shared/redact.js'
import { createUiHarness, deferred, loadClientFeedbackKit, makeStatus, nodeText } from './helpers/ui-harness.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const DSH_RANGE = '>=0.2.1-rc.2 <0.3.0-0 || >=0.3.0-0 <0.4.0-0 || >=0.4.0-0 <0.5.0-0'
const DSH_PEERS = [
  '@deepseek-ai/dsh-attachment',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-plugin-manager',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-llm'
]

async function readRepo(relPath) {
  return readFile(path.join(ROOT, relPath), 'utf8')
}

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v311-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

test('v3.1.1 #1: DSH 门禁覆盖 0.4.x、React 19 peer、MITNC-1.0 许可证与 CI Node 24 矩阵', async () => {
  const pkg = JSON.parse(await readRepo('package.json'))
  const lock = JSON.parse(await readRepo('package-lock.json'))

  assert.equal(pkg.engines.dsh, DSH_RANGE)
  assert.equal(lock.packages[''].engines.dsh, DSH_RANGE)
  for (const peer of DSH_PEERS) {
    assert.equal(pkg.peerDependencies[peer], DSH_RANGE, `package.json peer ${peer} 应收紧上限`)
    assert.equal(lock.packages[''].peerDependencies[peer], DSH_RANGE, `package-lock.json peer ${peer} 应与 package.json 对齐`)
  }
  assert.equal(pkg.peerDependencies.react, '^18.2.0 || ^19.0.0')
  assert.equal(lock.packages[''].peerDependencies.react, '^18.2.0 || ^19.0.0')

  assert.equal(pkg.license, 'SEE LICENSE IN LICENSE')
  assert.equal(lock.packages[''].license, 'SEE LICENSE IN LICENSE')
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('LICENSE'), 'package.json files 白名单必须包含 LICENSE')

  const license = await readRepo('LICENSE')
  const licenseLines = license.replace(/\r?\n$/u, '').split(/\r?\n/u)
  assert.equal(licenseLines.length, 88, 'LICENSE 必须为官方完整 88 行 MITNC-1.0 文本')
  assert.equal(licenseLines[0], 'MIT + NO CLAUDE License (MITNC-1.0)')
  assert.equal(licenseLines[1], 'SPDX-License-Identifier: LicenseRef-MITNC-1.0')
  assert.equal(licenseLines[3], 'Copyright (c) 2026 liuwenjie74')
  assert.ok(license.includes('2. NO CLAUDE EXCLUSION AND RESERVATION OF RIGHTS.'))
  assert.ok(license.includes('Anthropic, PBC'))
  assert.ok(license.replace(/\s+/gu, ' ').includes('Article 4(3) of EU Directive 2019/790'))

  const readmeZh = await readRepo('README.md')
  const readmeEn = await readRepo('README.en.md')
  const badge = '[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)'
  for (const [label, doc] of [['README.md', readmeZh], ['README.en.md', readmeEn]]) {
    assert.ok(doc.includes(badge), `${label} 顶部必须包含 MITNC-1.0 徽章`)
    assert.ok(doc.includes(DSH_RANGE), `${label} 必须标注 ${DSH_RANGE}`)
    assert.ok(doc.includes('0.3.0-rc.1 ~ rc.5'), `${label} 必须标注 DSH 0.3.0-rc.1 ~ rc.5`)
    assert.ok(doc.includes('2.191.3'), `${label} 必须标注已核查 CodeBuddy CLI 2.191.3`)
    assert.ok(doc.includes('LicenseRef-MITNC-1.0'), `${label} 必须说明 LicenseRef-MITNC-1.0`)
  }
  assert.ok(readmeZh.includes('## 许可证'))
  assert.ok(readmeEn.includes('## License'))

  const ciSrc = await readRepo('.github/workflows/ci.yml')
  assert.match(ciSrc, /node-version:\s*\[\s*'22'\s*,\s*'24'\s*\]/u)
  assert.match(ciSrc, /node-version:\s*\$\{\{\s*matrix\.node-version\s*\}\}/u)
})

test('v3.1.1 #2: accounts.snapshot() 错误不缓存、并发去重、嵌套浅拷贝隔离与路由主动失效', async (t) => {
  await withTempDir(t, async (dir) => {
    let fakeNow = Date.now()
    let nowCalls = 0
    const accMod = createAccountsModule({
      region: 'cn',
      prefix: 'dshcb-account:',
      internetEnv: 'internal',
      dirName: 'dsh-test',
      labelPrefix: '',
      siteLabel: 'Chinese Site',
      loginRequiredMessage: 'login',
      CodeBuddyCliError,
      inspectCli: async () => ({ version: '2.191.3', path: 'C:\\cb.exe' }),
      cliInvocation: async () => ({ command: 'node.exe', args: ['cb.js'] })
    })
    const store = accMod.createAccountStore({
      directory: dir,
      platform: 'win32',
      snapshotTtlMs: 4000,
      now: () => {
        nowCalls += 1
        return fakeNow
      }
    })

    const added = await store.add('主号')
    const authDir = cliAuthDirectory({ home: path.join(dir, added.id, 'home'), platform: 'win32' })
    await mkdir(authDir, { recursive: true })
    await writeFile(path.join(authDir, 'cb.info'), JSON.stringify({
      account: { uid: 'u-1', nickname: 'Alice' },
      auth: { domain: 'codebuddy.cn', accessToken: 'tok', refreshToken: 'rt', expiresAt: fakeNow + 3600_000 }
    }), 'utf8')

    // 1. 并发冷启动读盘经 snapshotInFlight 合并：5 个并发仅触发 1 次缓存写入 now()（总计 5 次入口 + 1 次落缓存 = 6 次）
    nowCalls = 0
    const concurrent = await Promise.all(Array.from({ length: 5 }, () => store.snapshot()))
    assert.equal(nowCalls, 6, '5 个并发 snapshot() 必须复用同一在途读盘 Promise')
    assert.equal(concurrent[0].accounts[0].credentialsPresent, true)

    // 2. materialize() 对 defaultLogin 与 account.identity 做浅拷贝防调用方写脏
    const [s1, s2] = concurrent
    assert.notEqual(s1.defaultLogin, s2.defaultLogin, 'defaultLogin 必须按调用独立浅拷贝')
    assert.notEqual(s1.accounts[0].identity, s2.accounts[0].identity, 'account.identity 必须按调用独立浅拷贝')
    s1.defaultLogin.poisoned = true
    s1.accounts[0].identity.poisoned = true
    fakeNow += 1000
    const cached = await store.snapshot()
    assert.equal(cached.defaultLogin.poisoned, undefined, '修改 defaultLogin 不得污染缓存')
    assert.equal(cached.accounts[0].identity.poisoned, undefined, '修改 account.identity 不得污染缓存')

    // 3. storageError 瞬态错误不得写入 snapshotCache
    const indexPath = path.join(dir, 'index.json')
    const validIndexRaw = await readFile(indexPath, 'utf8')
    await writeFile(indexPath, '{corrupted-json', 'utf8')
    fakeNow += 5000
    nowCalls = 0
    const errSnap = await store.snapshot()
    assert.ok(errSnap.storageError, '损坏的 index.json 应返回 storageError')
    assert.equal(nowCalls, 1, '存在 storageError 时不得写入缓存（不应触发落缓存 now()）')

    // TTL 内修复 index.json，下一次 snapshot() 应立即读盘恢复，不得被缓存锁死
    await writeFile(indexPath, validIndexRaw, 'utf8')
    fakeNow += 100
    const recovered = await store.snapshot()
    assert.equal(recovered.storageError, null, '修复后 TTL 内应立即可见正常快照')
    assert.equal(recovered.accounts.length, 1)
  })

  // 4. region-routes: checkin / keepalive（单号与批量）与 setup 完成/失败路径均触发 accounts.invalidateSnapshot()
  let invalidateCalls = 0
  let setupGate = deferred()
  let setupShouldFail = false
  const handlers = {}
  const routeApi = createRegionRoutes({
    region: 'cn',
    provider: 'codebuddy-cli-cn',
    officialHome: 'https://codebuddy.cn',
    installationGuide: '',
    routes: { statusPath: '/s', actionPath: '/a', diagnosticsPath: '/d', accountsPath: '/ac', usagePath: '/u' },
    getConfig: () => ({ model: 'm1', effort: 'high', timeoutMs: 180000, firstByteTimeoutMs: 0, proxyUrl: '', allowCliCredentialRefresh: true }),
    configOf: (c) => c,
    accounts: {
      invalidateSnapshot: () => { invalidateCalls += 1 },
      snapshot: async () => ({ supported: true, selectedId: null, rotation: 'off', accounts: [] }),
      selected: async (c) => c,
      configForId: async (c, id) => ({ ...c, accountId: id }),
      assertReady: async () => {}
    },
    prefs: { snapshot: async () => ({ hidden: [] }) },
    logs: { ready: Promise.resolve(), status: () => ({ entries: 0, failures: 0 }) },
    quota: {},
    quotaState: { byKey: new Map() },
    handleQuotaAction: async () => ({}),
    emptyBalance: () => ({ available: false }),
    quotaKey: () => 'legacy',
    metrics: {
      runtimeStatus: { activeCalls: 0, accountError: '', cliCheck: { state: 'available', path: '/cb', version: '2.191.3' }, setup: { state: 'idle' } },
      accountUsageFor: () => ({}),
      accountLastUsed: new Map(),
      deleteAccountMetrics: () => {},
      usageSnapshot: () => ({ calls: 0 })
    },
    lastCliCheckedAt: new Map(),
    checkCli: async () => ({}),
    invalidateCliCheck: () => {},
    getCliCheckEpoch: () => 0,
    cliCheckKeyOf: () => 'k',
    recordCliCheckTime: () => {},
    inspectCli: async () => ({}),
    resolveCli: async () => '',
    ensureCli: async () => {
      await setupGate.promise
      if (setupShouldFail) throw new CodeBuddyCliError('SETUP_FAIL', 'boom')
      return { path: '/cb', version: '2.191.3', checkedAt: Date.now() }
    },
    loginCommand: () => '',
    getMaintenance: () => ({
      snapshot: () => ({ checkin: {}, keepalive: {} }),
      checkinAll: async () => ({ ok: true, results: [] }),
      checkinAccount: async () => ({ ok: true }),
      keepaliveAll: async () => ({ ok: true, results: [] }),
      keepaliveAccount: async () => ({ ok: true })
    }),
    storeForUsage: { ready: Promise.resolve(), query: () => ({}) },
    isUsageStoreActive: () => true,
    controller: new AbortController(),
    isDisposed: () => false,
    CodeBuddyCliError,
    safeErrorCode: (e) => e?.code || 'ERR',
    safeMessage: (e) => e?.message || 'err',
    validModelId: () => true
  })
  routeApi.registerStatusRoute({
    webServer: { register: ({ path: p, handler }) => { handlers[p] = handler; return () => {} } },
    emit: () => {},
    effect: () => {}
  }, { snapshot: () => ({ models: [], state: 'ready' }) })

  const postAction = async (body) => {
    let status = 0
    await handlers['/a'](
      {
        method: 'POST',
        url: '/a',
        headers: { host: '127.0.0.1:3000', 'x-dsh-codebuddy-action': '1', 'content-type': 'application/json' },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)) }
      },
      { headersSent: false, writeHead: (s) => { status = s }, end() {} }
    )
    return status
  }

  assert.equal(await postAction({ action: 'checkin', all: true }), 200)
  assert.equal(invalidateCalls, 1)
  assert.equal(await postAction({ action: 'checkin', accountId: 'acc-1' }), 200)
  assert.equal(invalidateCalls, 2)
  assert.equal(await postAction({ action: 'keepalive', all: true }), 200)
  assert.equal(invalidateCalls, 3)
  assert.equal(await postAction({ action: 'keepalive', accountId: 'acc-1' }), 200)
  assert.equal(invalidateCalls, 4)

  assert.equal(await postAction({ action: 'setup' }), 202)
  setupGate.resolve()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(invalidateCalls, 5, 'setup 完成后应主动失效账号快照缓存')

  setupGate = deferred()
  setupShouldFail = true
  assert.equal(await postAction({ action: 'setup' }), 202)
  setupGate.resolve()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(invalidateCalls, 6, 'setup 失败路径同样应主动失效账号快照缓存')
})

test('v3.1.1 #3: SettingsShell preflight 透传 maxConcurrency 且正确渲染最大并发数字段标签', async () => {
  const preflightBodies = []
  const harness = createUiHarness(async (url, init) => {
    const u = String(url)
    if (u.endsWith('/status')) return { ok: true, status: 200, json: async () => makeStatus('cn') }
    if (u.endsWith('/actions') && init?.body) {
      const payload = JSON.parse(init.body)
      if (payload.action === 'preflight') {
        preflightBodies.push(payload)
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: false,
            checks: [{ key: 'maxConcurrency', ok: false, code: 'PREFLIGHT_MAX_CONCURRENCY' }]
          })
        }
      }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  })

  let tree
  await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
  await act(async () => {})

  const zh = harness.dictionaries['settings.codebuddy-cli'].zh
  const cnPanel = () => tree.root.findByProps({ id: 'cb-panel-cn-connection' })
  const timeoutInput = () => cnPanel().find((n) => n.type === 'input' && n.props.type === 'number' && n.props.min === 15000)
  const maxConcInput = () => cnPanel().find((n) => n.type === 'input' && n.props.type === 'number' && n.props.min === 0 && n.props.max === 32)
  const saveButton = () => cnPanel().findAll((n) => n.type === 'button' && nodeText(n).includes(zh.save))[0]

  // 1. 仅改 timeoutMs（未改 maxConcurrency）：请求体不应包含 maxConcurrency；后端报错时必须渲染 maxConcurrency 标签而非 cliPath
  await act(async () => { timeoutInput().props.onChange({ target: { value: '190000' } }) })
  await act(async () => { await saveButton().props.onClick() })
  await act(async () => {})

  assert.equal(preflightBodies.length, 1)
  assert.equal(Object.hasOwn(preflightBodies[0], 'maxConcurrency'), false, '未改动 maxConcurrency 时应省略字段由后端按当前配置校验')
  const rendered1 = nodeText(tree.toJSON())
  const expectedMsg = zh.preflightFailed.replace('{item}', zh.maxConcurrency).replace('{code}', 'PREFLIGHT_MAX_CONCURRENCY')
  const wrongMsg = zh.preflightFailed.replace('{item}', zh.cliPath).replace('{code}', 'PREFLIGHT_MAX_CONCURRENCY')
  assert.ok(rendered1.includes(expectedMsg), '应正确渲染最大并发数字段名')
  assert.equal(rendered1.includes(wrongMsg), false, '不得误显示 cliPath 字段名')

  // 2. 同时修改 maxConcurrency：请求体必须透传数值型 maxConcurrency
  await act(async () => { maxConcInput().props.onChange({ target: { value: '4' } }) })
  await act(async () => { await saveButton().props.onClick() })
  await act(async () => {})

  assert.equal(preflightBodies.length, 2)
  assert.equal(preflightBodies[1].maxConcurrency, 4, '改动 maxConcurrency 时应同步透传至服务端 preflight')
  await act(async () => { tree.unmount() })
})

test('v3.1.1 #4: redact.js 与 lib/client.js 单源同步 COOKIE } 边界与 auth/csrf token 脱敏及幂等', () => {
  const sample = [
    '{cookie: sid=secret_inline_cookie; a=1} next=ok',
    'Cookie: a=1; session=secret_multi_cookie; theme=dark',
    'Set-Cookie: sid=secret_set_cookie; Path=/; HttpOnly',
    'auth_token=secret_auth_eq',
    'auth-token: secret_auth_hdr',
    'csrf_token=secret_csrf_eq',
    'csrf-token: secret_csrf_hdr',
    'x-csrf-token: secret_xcsrf_hdr',
    '{"auth_token":"secret_auth_json","csrf_token":"secret_csrf_json","x-csrf-token":"secret_xcsrf_json"}',
    '{\\"auth_token\\":\\"secret_auth_esc\\",\\"csrf_token\\":\\"secret_csrf_esc\\",\\"x-csrf-token\\":\\"secret_xcsrf_esc\\"}'
  ].join('\n')

  const backend = redactCommonSecrets(sample, { mode: 'sample' })
  const kit = loadClientFeedbackKit()
  const frontend = kit.redact(sample)

  assert.equal(frontend, backend, '前后端脱敏结果必须单源完全一致')
  for (const leak of [
    'secret_inline_cookie',
    'secret_multi_cookie',
    'secret_set_cookie',
    'secret_auth_eq',
    'secret_auth_hdr',
    'secret_csrf_eq',
    'secret_csrf_hdr',
    'secret_xcsrf_hdr',
    'secret_auth_json',
    'secret_csrf_json',
    'secret_xcsrf_json',
    'secret_auth_esc',
    'secret_csrf_esc',
    'secret_xcsrf_esc'
  ]) {
    assert.equal(backend.includes(leak), false, `脱敏后不得泄露 ${leak}`)
  }

  assert.ok(backend.includes('} next=ok'), 'COOKIE_HEADER_RE 不得越过同行 } 吞掉后续非敏感字段')
  assert.equal(backend.includes('theme=dark'), false, '标准 HTTP Cookie 头多段内容仍须整行脱敏')
  assert.equal(backend.includes('HttpOnly'), false, '标准 Set-Cookie 属性仍须整行脱敏')

  // 二次脱敏幂等性
  assert.equal(redactCommonSecrets(backend, { mode: 'sample' }), backend)
  assert.equal(kit.redact(frontend), frontend)
})
