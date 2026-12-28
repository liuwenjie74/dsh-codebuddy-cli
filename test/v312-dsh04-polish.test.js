import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { createAccountsModule } from '../lib/shared/accounts.js'
import { createRegionRoutes } from '../lib/shared/region-routes.js'
import { CodeBuddyCliError } from '../lib/shared/cli-response.js'
import { cliAuthDirectory } from '../lib/shared/cli-credentials.js'
import { compactCss } from '../scripts/client-build-shared.mjs'
import eslintConfig from '../eslint.config.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const EXPECTED_DSH_RANGE = '>=0.2.1-rc.2 <0.3.0-0 || >=0.3.0-0 <0.4.0-0 || >=0.4.0-0 <0.5.0-0'
const DSH_PEERS = [
  '@deepseek-ai/dsh-attachment',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-plugin-manager',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-llm'
]

function parseSemver(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u.exec(version)
  if (!m) throw new Error(`invalid semver: ${version}`)
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.').map((part) => (/^\d+$/u.test(part) ? Number(part) : part)) : []
  }
}

function compareSemver(a, b) {
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0
  if (a.prerelease.length === 0) return 1
  if (b.prerelease.length === 0) return -1
  const len = Math.max(a.prerelease.length, b.prerelease.length)
  for (let i = 0; i < len; i += 1) {
    const x = a.prerelease[i]
    const y = b.prerelease[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const xNum = typeof x === 'number'
    const yNum = typeof y === 'number'
    if (xNum && yNum) return x < y ? -1 : 1
    if (xNum !== yNum) return xNum ? -1 : 1
    return x < y ? -1 : 1
  }
  return 0
}

// 严格对齐 node-semver 默认语义（includePrerelease: false）与可选 includePrerelease: true
function satisfiesRange(versionStr, rangeStr, { includePrerelease = false } = {}) {
  const ver = parseSemver(versionStr)
  return rangeStr.split('||').some((part) => {
    const comps = part.trim().split(/\s+/u).map((token) => {
      const m = /^(>=|<=|>|<|=)(.+)$/u.exec(token)
      if (!m) throw new Error(`unsupported comparator: ${token}`)
      return { op: m[1], target: parseSemver(m[2]) }
    })
    const matchesAll = comps.every(({ op, target }) => {
      const cmp = compareSemver(ver, target)
      if (op === '>=') return cmp >= 0
      if (op === '<=') return cmp <= 0
      if (op === '>') return cmp > 0
      if (op === '<') return cmp < 0
      return cmp === 0
    })
    if (!matchesAll) return false
    if (ver.prerelease.length === 0 || includePrerelease) return true
    // 严格模式：预发布版本仅在存在同 [major, minor, patch] 且带 prerelease 的比较子时才放行
    return comps.some(({ target }) => (
      target.prerelease.length > 0 &&
      target.major === ver.major &&
      target.minor === ver.minor &&
      target.patch === ver.patch
    ))
  })
}

async function readRepo(relPath) {
  return readFile(path.join(ROOT, relPath), 'utf8')
}

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-v312-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

test('v3.1.2 #1: engines.dsh 与全部 7 个 dsh-* peerDependencies 兼容 0.4.0-rc.1 ~ 0.4.x 并拒绝 0.5.0-0+', async () => {
  const pkg = JSON.parse(await readRepo('package.json'))
  const lock = JSON.parse(await readRepo('package-lock.json'))

  assert.equal(pkg.engines.dsh, EXPECTED_DSH_RANGE)
  assert.equal(lock.packages[''].engines.dsh, EXPECTED_DSH_RANGE)
  for (const peer of DSH_PEERS) {
    assert.equal(pkg.peerDependencies[peer], EXPECTED_DSH_RANGE, `package.json ${peer} 应同步`)
    assert.equal(lock.packages[''].peerDependencies[peer], EXPECTED_DSH_RANGE, `package-lock.json ${peer} 应同步`)
  }

  const allowedStrict = ['0.2.1-rc.2', '0.3.0-rc.5', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0', '0.4.1', '0.4.99']
  const deniedStrict = ['0.2.1-rc.1', '0.5.0-0', '0.5.0-alpha.1', '0.5.0']
  for (const v of allowedStrict) {
    assert.equal(satisfiesRange(v, EXPECTED_DSH_RANGE, { includePrerelease: false }), true, `严格模式应放行 ${v}`)
    assert.equal(satisfiesRange(v, EXPECTED_DSH_RANGE, { includePrerelease: true }), true, `预发布模式应放行 ${v}`)
  }
  for (const v of deniedStrict) {
    assert.equal(satisfiesRange(v, EXPECTED_DSH_RANGE, { includePrerelease: false }), false, `严格模式应拒绝 ${v}`)
    assert.equal(satisfiesRange(v, EXPECTED_DSH_RANGE, { includePrerelease: true }), false, `预发布模式应拒绝 ${v}`)
  }
})

test('v3.1.2 #2: accounts.snapshot() 默认 TTL 为 15000ms，覆盖 10s 轮询命中与主动失效', async (t) => {
  await withTempDir(t, async (dir) => {
    const origDateNow = Date.now
    let fakeNow = origDateNow()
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
    // 不传 snapshotTtlMs，直接验证默认 15000ms 行为
    const store = accMod.createAccountStore({
      directory: dir,
      platform: 'win32',
      now: () => fakeNow
    })

    const added = await store.add('主号')
    const authDir = cliAuthDirectory({ home: path.join(dir, added.id, 'home'), platform: 'win32' })
    await mkdir(authDir, { recursive: true })

    // 1. 建立初始缓存（尚无凭据）
    assert.equal((await store.snapshot()).accounts[0].credentialsPresent, false)

    // 2. 写入新凭据，推进 10s 模拟前端稳态轮询：默认 15s TTL 内应命中缓存不重读
    await writeFile(path.join(authDir, 'cb.info'), JSON.stringify({
      account: { uid: 'u-1', nickname: 'Alice' },
      auth: { domain: 'codebuddy.cn', accessToken: 'tok', refreshToken: 'rt', expiresAt: fakeNow + 3600_000 }
    }), 'utf8')
    fakeNow += 10_000
    assert.equal((await store.snapshot()).accounts[0].credentialsPresent, false, '10s 轮询周期内应命中 15s 默认缓存')

    // 3. 推进到 15001ms 后应过期重新读盘
    fakeNow += 5_001
    assert.equal((await store.snapshot()).accounts[0].credentialsPresent, true, '超过 15s 默认 TTL 后应重新读盘')

    // 4. 写操作（rename）在 15s 内立即失效缓存
    const loginPs1 = path.join(dir, added.id, 'login.ps1')
    await writeFile(loginPs1, '# ps1\n', 'utf8')
    fakeNow += 5_000
    assert.equal((await store.snapshot()).accounts[0].loginCommand, '', '无写操作时仍命中缓存')
    await store.rename(added.id, '主号-新名称')
    assert.ok((await store.snapshot()).accounts[0].loginCommand.includes('login.ps1'), 'rename 应立即失效缓存')
  })

  // 5. region-routes: keepalive 与 ?checkCli=1 立即失效缓存
  let invalidateCalls = 0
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
    ensureCli: async () => ({}),
    loginCommand: () => '',
    getMaintenance: () => ({
      snapshot: () => ({ checkin: {}, keepalive: {} }),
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

  const call = async (handler, { method = 'GET', url = '/s', body = null } = {}) => {
    let status = 0
    await handler(
      {
        method,
        url,
        headers: {
          host: '127.0.0.1:3000',
          ...(method === 'POST' ? { 'x-dsh-codebuddy-action': '1', 'content-type': 'application/json' } : {})
        },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() { if (body !== null) yield Buffer.from(JSON.stringify(body)) }
      },
      { headersSent: false, writeHead: (s) => { status = s }, end() {} }
    )
    return status
  }

  assert.equal(await call(handlers['/a'], { method: 'POST', url: '/a', body: { action: 'keepalive', accountId: 'a1' } }), 200)
  assert.equal(invalidateCalls, 1)
  assert.equal(await call(handlers['/s'], { url: '/s?checkCli=1' }), 200)
  assert.equal(invalidateCalls, 2)
})

test('v3.1.2 #3: scripts/release.mjs 步骤 0 只读前置门禁已补齐 ESLint 校验', async () => {
  const src = await readRepo('scripts/release.mjs')
  const step0Start = src.indexOf('// ---- 0. 只读前置门禁')
  const step1Start = src.indexOf('// ---- 1. bump')
  assert.ok(step0Start > 0 && step1Start > step0Start, '应定位步骤 0 与步骤 1 边界')
  const step0 = src.slice(step0Start, step1Start)
  assert.match(step0, /run\('npm',\s*\['run',\s*'lint'\],\s*\{\s*useCrossSpawn:\s*true\s*\}\)/u, '步骤 0 应在改动版本前执行 npm run lint')
})

test('v3.1.2 #4: eslint.config.js 将 test/**/*.cjs 拆分为 sourceType: commonjs', () => {
  const esmEntry = eslintConfig.find((item) => Array.isArray(item.files) && item.files.includes('test/**/*.{js,mjs}'))
  const cjsEntry = eslintConfig.find((item) => Array.isArray(item.files) && item.files.includes('test/**/*.cjs'))
  assert.ok(esmEntry, '应保留 test/**/*.{js,mjs} 的 ESM 配置项')
  assert.equal(esmEntry.languageOptions?.sourceType, 'module')
  assert.equal(esmEntry.files.includes('test/**/*.{js,mjs,cjs}'), false, '原 ESM 配置不应再混入 .cjs')
  assert.ok(cjsEntry, '应为 test/**/*.cjs 单独配置')
  assert.equal(cjsEntry.languageOptions?.sourceType, 'commonjs')
  assert.equal(cjsEntry.languageOptions?.globals?.require, false)
  assert.equal(cjsEntry.languageOptions?.globals?.module, false)
  assert.equal(cjsEntry.languageOptions?.globals?.__dirname, false)
})

test('v3.1.2 #5: compactCss() 移除行内块注释时不粘连相邻 token 且保留关键空白与字符串', () => {
  assert.equal(compactCss('a{border:1px/*c*/solid red;}'), 'a{border:1px solid red;}')
  assert.equal(compactCss('a{border: 1px /*c*/ solid red;}'), 'a{border: 1px solid red;}')
  assert.equal(compactCss('a{border:1px/*c*/ solid red;}'), 'a{border:1px solid red;}')
  assert.equal(compactCss('a{width:calc(100% - 10px);content:"x  y /*keep*/";}'), 'a{width:calc(100% - 10px);content:"x  y /*keep*/";}')
  assert.equal(compactCss('a /*c1*/ /*c2*/ b { color: red; }'), 'a b { color: red; }')
})
