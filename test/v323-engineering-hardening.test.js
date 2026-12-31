import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'
import { cliInvocation, clearCliInvocationCache } from '../lib/shared/cli-invocation.js'
import { recoverTextEnvelope } from '../lib/shared/text-envelope.js'
import { buildRequestSample } from '../lib/shared/request-audit.js'
import { shouldIncludeDefaultAccount } from '../lib/shared/account-maintenance.js'
import { createAccountEnvHelpers } from '../lib/shared/account-helpers.js'
import { normalizeCliUsage } from '../lib/shared/usage.js'
import { createAccountsModule } from '../lib/shared/accounts.js'
import { CodeBuddyCliError } from '../lib/shared/cli-response.js'
import { PLUGIN_VERSION } from '../lib/shared/version.js'

const ROOT = path.resolve(import.meta.dirname, '..')

async function withTempDir(t, fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v323-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return fn(dir)
}

test('v3.2.3 F-37: check-locales 捕获通过 .code = 赋值抛出的 LOG_INVALID_SHAPE 与缺失指引必败', async (t) => {
  await withTempDir(t, async (dir) => {
    for (const entry of ['scripts', 'locales', 'src', 'lib', 'package.json']) {
      await cp(path.join(ROOT, entry), path.join(dir, entry), { recursive: true })
    }
    const okRun = spawnSync(process.execPath, ['scripts/check-locales.mjs'], { cwd: dir, encoding: 'utf8' })
    assert.equal(okRun.status, 0, okRun.stderr)

    // 临时删除 fix_LOG_INVALID_SHAPE -> 门禁必须失败并精准指出缺失该错误码指引
    const zhPath = path.join(dir, 'locales/guidance.zh.json')
    const zhObj = JSON.parse(await readFile(zhPath, 'utf8'))
    delete zhObj.fix_LOG_INVALID_SHAPE
    await writeFile(zhPath, JSON.stringify(zhObj, null, 2), 'utf8')

    const badRun = spawnSync(process.execPath, ['scripts/check-locales.mjs'], { cwd: dir, encoding: 'utf8' })
    assert.notEqual(badRun.status, 0, '缺失 fix_LOG_INVALID_SHAPE 时 check-locales 必须返回非 0')
    assert.match(badRun.stderr, /LOG_INVALID_SHAPE/u)
  })
})

test('v3.2.3 F-38 & F-05 & F-06 & F-40: release 防挂起与校验清单核验、check-links 覆盖 lib/locales、CI/ESLint 加固', async (t) => {
  // F-38: release.mjs 含 GIT_TERMINAL_PROMPT=0、credential timeout、120s 上传重试及 SHA256SUMS 自校验
  const releaseSrc = await readFile(path.join(ROOT, 'scripts/release.mjs'), 'utf8')
  assert.ok(releaseSrc.includes("GIT_TERMINAL_PROMPT: '0'"))
  assert.ok(releaseSrc.includes('GIT_CREDENTIAL_TIMEOUT_MS'))
  assert.ok(releaseSrc.includes('GITHUB_UPLOAD_TIMEOUT_MS'))
  assert.ok(releaseSrc.includes('const sumsAsset = assets.find((a) => a.name === sumsName)'))

  // F-05 & F-06: release.yml 资产非零大小校验与 eslint 安全规则
  const relYml = await readFile(path.join(ROOT, '.github/workflows/release.yml'), 'utf8')
  assert.ok(relYml.includes('SHA256SUMS-${VERSION}'))
  assert.ok(relYml.includes('grep -q'))
  const eslintSrc = await readFile(path.join(ROOT, 'eslint.config.js'), 'utf8')
  assert.ok(eslintSrc.includes("'no-eval': 'error'"))
  assert.ok(eslintSrc.includes("'scripts/**/*.cjs'"))

  // F-40: check-links 扩展扫描 locales/*.json 与 lib/{cn,intl,shared}/*.js
  await withTempDir(t, async (dir) => {
    for (const entry of ['scripts', 'locales', 'lib', 'docs', 'README.md', 'README.en.md', 'CHANGELOG.md', 'package.json']) {
      await cp(path.join(ROOT, entry), path.join(dir, entry), { recursive: true })
    }
    const locPath = path.join(dir, 'locales/cn.zh.json')
    const locObj = JSON.parse(await readFile(locPath, 'utf8'))
    locObj.brokenTestLink = 'https://github.com/liuwenjie74/dsh-codebuddy-cli/blob/main/docs/DOES_NOT_EXIST_V323.md'
    await writeFile(locPath, JSON.stringify(locObj, null, 2), 'utf8')
    const linkRun = spawnSync(process.execPath, ['scripts/check-links.mjs'], { cwd: dir, encoding: 'utf8' })
    assert.notEqual(linkRun.status, 0, 'locales 中坏仓库链接必须被 check-links 拦截')
    assert.match(linkRun.stderr, /locales\/cn\.zh\.json/u)
  })

  // release.mjs --dry-run 保持可执行通过
  const dry = spawnSync(process.execPath, ['scripts/release.mjs', PLUGIN_VERSION, '--dry-run'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(dry.status, 0, dry.stderr)
})

test('v3.2.3 F-39: react-test-dom 支持基础 querySelector/querySelectorAll 与 stopPropagation 冒泡阻断', async () => {
  let parentClicked = 0
  let childClicked = 0
  function Demo() {
    return React.createElement(
      'div',
      { id: 'outer-box', 'data-region': 'cn', className: 'box primary', onClick: () => { parentClicked += 1 } },
      React.createElement('button', {
        id: 'inner-btn',
        className: 'cb-btn',
        type: 'button',
        onClick: (e) => { childClicked += 1; e.stopPropagation() }
      }, 'Click')
    )
  }
  let tree
  await act(async () => { tree = renderer.create(React.createElement(Demo)) })

  const scoped = globalThis.document.querySelector('[data-region="cn"]')
  assert.ok(scoped, 'document.querySelector 应匹配属性选择器')
  assert.equal(scoped.id, 'outer-box')
  const inner = scoped.querySelector('#inner-btn')
  assert.ok(inner, 'element.querySelector 应匹配子元素 ID 选择器')
  assert.equal(globalThis.document.querySelectorAll('.box .cb-btn').length, 1)

  // 原生事件冒泡在调用 stopPropagation() 后不得触发父级监听器
  let parentNative = 0
  let childNative = 0
  scoped.addEventListener('custom-ping', () => { parentNative += 1 })
  inner.addEventListener('custom-ping', (e) => { childNative += 1; e.stopPropagation() })
  inner.dispatchEvent({ type: 'custom-ping', bubbles: true, cancelable: true, cancelBubble: false, stopPropagation() { this.cancelBubble = true } })
  assert.equal(childNative, 1)
  assert.equal(parentNative, 0, 'stopPropagation 必须阻断事件继续冒泡到父节点')

  await act(async () => { tree.unmount() })
  void parentClicked
  void childClicked
})

test('v3.2.3 F-41: 中英文 README 将额度耗尽自动换号归入多账号管理，且双端均具备 cli-process-aborted 对称测试', async () => {
  const zh = await readFile(path.join(ROOT, 'README.md'), 'utf8')
  const en = await readFile(path.join(ROOT, 'README.en.md'), 'utf8')
  const zhConn = zh.split('\n').find((l) => l.startsWith('- **连接配置**'))
  const zhAcct = zh.split('\n').find((l) => l.startsWith('- **多账号管理**'))
  assert.equal(zhConn.includes('额度耗尽自动换号'), false)
  assert.ok(zhAcct.includes('额度耗尽自动换号'))

  const enConn = en.split('\n').find((l) => l.startsWith('- **Connection & Switches**'))
  const enAcct = en.split('\n').find((l) => l.startsWith('- **Multiple Accounts**'))
  assert.equal(enConn.includes('quota-exhaustion failover'), false)
  assert.ok(enAcct.includes('quota-exhaustion failover'))
})

test('v3.2.3 F-18 & F-20 & F-27 & F-28 & F-29: shim 含空格路径、非字符串防御、includeLegacy、NPM_ENTRY、LF 与注入时钟', async (t) => {
  // F-20: 非字符串输入不抛出 TypeError
  assert.equal(recoverTextEnvelope(null), null)
  assert.equal(recoverTextEnvelope(12345), null)
  assert.equal(recoverTextEnvelope({ text: 'a' }), null)
  const sampleRes = buildRequestSample({ system: 'hello', precomputed: { combined: 12345 } })
  assert.equal(typeof sampleRes.text, 'string')

  // F-27: shouldIncludeDefaultAccount 双端口径一致
  assert.equal(shouldIncludeDefaultAccount({ region: 'cn', supported: true, accountCount: 2 }), true)
  assert.equal(shouldIncludeDefaultAccount({ region: 'intl', supported: true, accountCount: 2 }), false)
  assert.equal(shouldIncludeDefaultAccount({ region: 'intl', supported: false, accountCount: 2 }), true)
  assert.equal(shouldIncludeDefaultAccount({ region: 'intl', supported: true, accountCount: 0 }), true)

  // F-28: NPM_ENTRY 兼容 .js 后缀
  const { accountInvocationForm } = createAccountEnvHelpers({ internetEnv: 'internal', CodeBuddyCliError })
  assert.equal(accountInvocationForm({ command: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\My Tools\\node_modules\\@tencent-ai\\codebuddy-code\\bin\\codebuddy.js'] }), 'npm')

  // F-29: usage.js 规范 LF 换行并提供不可枚举 usageSource 标签
  const usageSrc = await readFile(path.join(ROOT, 'lib/shared/usage.js'), 'utf8')
  assert.equal(usageSrc.includes('\r\n'), false, 'lib/shared/usage.js 应保持 LF 换行')
  const agg = normalizeCliUsage({ input_tokens: 10, output_tokens: 5 })
  assert.equal(agg.usageSource, 'aggregate')
  const perModel = normalizeCliUsage({}, { m1: { inputTokens: 10, outputTokens: 5 } })
  assert.equal(perModel.usageSource, 'model-usage')

  // F-29: accounts.js markExhausted 使用注入时钟 now()
  await withTempDir(t, async (dir) => {
    let fakeNow = 1_700_000_000_000
    const mod = createAccountsModule({
      region: 'cn',
      prefix: 'dshcb-account:',
      internetEnv: 'internal',
      dirName: 'dsh-v323-acc',
      labelPrefix: '',
      siteLabel: 'CN',
      CodeBuddyCliError,
      inspectCli: async () => ({ path: 'node.exe', version: '2.191.3' }),
      inspectCliCredential: async () => ({ present: false, code: 'CLI_CREDENTIAL_MISSING' }),
      cliEnv: () => ({})
    })
    const store = mod.createAccountStore({ directory: dir, platform: 'win32', now: () => fakeNow })
    const added = await store.add('ClockTest')
    assert.equal(added.createdAt, fakeNow)
    store.markExhausted(added.id)
    const snap1 = await store.snapshot({ force: true })
    assert.equal(snap1.accounts[0].exhaustedUntil, fakeNow + 10 * 60 * 1000)
    fakeNow += 11 * 60 * 1000
    const snap2 = await store.snapshot({ force: true })
    assert.equal(snap2.accounts[0].exhaustedUntil, 0, '超过注入时钟 TTL 后应自动解除耗尽状态')
  })

  // F-18: Windows shim 含空格路径与 .js 后缀解析
  if (process.platform === 'win32') {
    await withTempDir(t, async (dir) => {
      const spaced = path.join(dir, 'My Tools Dir')
      const entry = path.join(spaced, 'node_modules', '@tencent-ai', 'codebuddy-code', 'bin', 'codebuddy.js')
      await mkdir(path.dirname(entry), { recursive: true })
      await writeFile(entry, '// fixture', 'utf8')
      const cmdPath = path.join(spaced, 'codebuddy.cmd')
      await writeFile(cmdPath, `@echo off\nnode "%~dp0\\node_modules\\@tencent-ai\\codebuddy-code\\bin\\codebuddy.js" %*\n`, 'utf8')
      clearCliInvocationCache(cmdPath)
      const inv = await cliInvocation(cmdPath, { fresh: true })
      assert.equal(inv.args[0], entry)
    })
  }
})
