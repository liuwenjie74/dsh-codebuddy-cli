import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'
import { createUiHarness, makeStatus, nodeText } from './helpers/ui-harness.js'
import { isPrivateOrDnsReboundHost } from '../lib/shared/net.js'
import { makeRequest as makeCnRequest, MAX_INLINE_IMAGE_DATA_URI_CHARS as CN_MAX_DATA_URI } from '../lib/cn/request.js'
import { makeRequest as makeIntlRequest, MAX_INLINE_IMAGE_DATA_URI_CHARS as INTL_MAX_DATA_URI } from '../lib/intl/request.js'
import { createAccountEnvHelpers } from '../lib/shared/account-helpers.js'
import { createAccountsModule } from '../lib/shared/accounts.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

test('v3.2.4 R-01: remoteProxy=true 且 failClosed=true 拦截裸公网 IP 字面量，并与 remoteProxy=false 形成可测差异', async () => {
  // 远程代理跨源重定向（failClosed=true）必须拦截非官方裸公网 IPv4 / IPv6 字面量
  assert.equal(await isPrivateOrDnsReboundHost('93.184.216.34', { remoteProxy: true, failClosed: true }), true)
  assert.equal(await isPrivateOrDnsReboundHost('[2606:4700:4700::1111]', { remoteProxy: true, failClosed: true }), true)

  // 直连模式（remoteProxy=false）或源站检查（failClosed=false）仍放行公网 IP 字面量
  assert.equal(await isPrivateOrDnsReboundHost('93.184.216.34', { remoteProxy: false, failClosed: true }), false)
  assert.equal(await isPrivateOrDnsReboundHost('93.184.216.34', { remoteProxy: true, failClosed: false }), false)

  // 私有/回环/元数据地址无论 remoteProxy 取值一律同步拦截
  assert.equal(await isPrivateOrDnsReboundHost('169.254.169.254', { remoteProxy: false, failClosed: false }), true)
  assert.equal(await isPrivateOrDnsReboundHost('127.0.0.1', { remoteProxy: true, failClosed: false }), true)

  // 远程代理下域名目标：官方白名单即使本地 ENOTFOUND 仍放行；非官方域名解析到公网放行、解析失败或私网拦截
  const enotfound = async () => { throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }) }
  assert.equal(await isPrivateOrDnsReboundHost('www.codebuddy.cn', { remoteProxy: true, failClosed: true, lookup: enotfound }), false)
  assert.equal(await isPrivateOrDnsReboundHost('unknown.evil.invalid', { remoteProxy: true, failClosed: true, lookup: enotfound }), true)
  assert.equal(await isPrivateOrDnsReboundHost('public.example', {
    remoteProxy: true,
    failClosed: true,
    lookup: async () => [{ address: '93.184.216.34' }]
  }), false)
  assert.equal(await isPrivateOrDnsReboundHost('rebound.example', {
    remoteProxy: true,
    failClosed: true,
    lookup: async () => [{ address: '10.0.0.8' }]
  }), true)
})

test('v3.2.4 R-02: CN 与 INTL 的 makeRequest 对齐内联 Data URI 预算拦截，并保留各自的 envelope 溢出诊断契约', () => {
  assert.equal(CN_MAX_DATA_URI, INTL_MAX_DATA_URI)
  const prefix = 'data:image/png;base64,'
  const exactUri = `${prefix}${'A'.repeat(CN_MAX_DATA_URI - prefix.length)}`
  const overUri = `${exactUri}A`

  // 恰好到达预算上限时双端均通过
  const cnOk = makeCnRequest({ messages: [{ role: 'user', content: exactUri }] }, [])
  const intlOk = makeIntlRequest({ messages: [{ role: 'user', content: exactUri }] }, [])
  assert.equal(cnOk.diagnostics.inlineImageDataUriChars, CN_MAX_DATA_URI)
  assert.equal(intlOk.diagnostics.inlineImageDataUriChars, INTL_MAX_DATA_URI)

  // 超过预算上限时双端 makeRequest 均直接抛出 IMAGE_DATA_URI_TOO_LARGE
  for (const fn of [makeCnRequest, makeIntlRequest]) {
    assert.throws(() => fn({ messages: [{ role: 'user', content: overUri }] }, []), (err) => err?.code === 'IMAGE_DATA_URI_TOO_LARGE')
  }

  // envelope 溢出诊断契约：CN 不伪造 cliInputBytes，INTL 附带 cliInputBytes
  const huge = 'X'.repeat(12 * 1024 * 1024 + 16)
  assert.throws(() => makeCnRequest({ messages: [{ role: 'user', content: huge }] }, []), (err) => {
    assert.equal(err?.code, 'REQUEST_TOO_LARGE')
    assert.equal(err.requestDiagnostics?.requestLimitStage, 'envelope')
    assert.equal(err.requestDiagnostics?.cliInputBytes, undefined)
    return true
  })
  assert.throws(() => makeIntlRequest({ messages: [{ role: 'user', content: huge }] }, []), (err) => {
    assert.equal(err?.code, 'REQUEST_TOO_LARGE')
    assert.equal(err.requestDiagnostics?.requestLimitStage, 'envelope')
    assert.equal(err.requestDiagnostics?.cliInputBytes, err.requestDiagnostics?.requestBytes)
    return true
  })
})

test('v3.2.4 R-03: isolatedAccountEnv 仅对 NO_PROXY 执行通配清理；loginCommand 使用双引号转义兼容 cmd.exe 与 PowerShell', async (t) => {
  const { isolatedAccountEnv } = createAccountEnvHelpers({ internetEnv: 'internal', CodeBuddyCliError })
  const baseCfg = { accountHome: 'C:\\tmp\\acct-home', configDir: 'C:\\tmp\\acct-cfg' }

  // 非法 rawProxy 时仅剥离通配 NO_PROXY，不误伤非通配 NO_PROXY 或未覆盖的 HTTP_PROXY
  const envWildcard = isolatedAccountEnv(
    { ...baseCfg, proxyUrl: 'ftp://bad-proxy:8080' },
    { NO_PROXY: '*', HTTP_PROXY: 'http://corp.local:8080' }
  )
  assert.equal(envWildcard.NO_PROXY, undefined)
  assert.equal(envWildcard.HTTP_PROXY, 'http://corp.local:8080')

  const envScoped = isolatedAccountEnv(
    { ...baseCfg, proxyUrl: 'ftp://bad-proxy:8080' },
    { NO_PROXY: 'localhost,127.0.0.1' }
  )
  assert.equal(envScoped.NO_PROXY, 'localhost,127.0.0.1')

  // 合法 proxyUrl 时剥离通配 NO_PROXY、保留局部豁免并写入新代理变量
  const envValid = isolatedAccountEnv(
    { ...baseCfg, proxyUrl: 'http://127.0.0.1:7890' },
    { no_proxy: 'localhost,127.0.0.1', NO_PROXY: '0.0.0.0/0', HTTP_PROXY: 'http://old:8080' }
  )
  assert.equal(envValid.NO_PROXY, undefined)
  assert.equal(envValid.no_proxy, 'localhost,127.0.0.1')
  assert.equal(envValid.HTTP_PROXY, 'http://127.0.0.1:7890')

  // accounts.js loginCommand 在含空格目录使用双引号 quoteWindowsArg，同时兼容 cmd.exe 与 PowerShell
  const rootDir = await mkdtemp(path.join(tmpdir(), 'dsh r03 space '))
  t.after(() => rm(rootDir, { recursive: true, force: true }))

  const acc = createAccountsModule({
    region: 'cn',
    prefix: 'dshcb-account:',
    internetEnv: 'internal',
    dirName: 'dsh-test-r03',
    labelPrefix: '',
    siteLabel: 'Chinese Site',
    loginRequiredMessage: 'login',
    CodeBuddyCliError,
    inspectCli: async () => ({ version: '2.185.0', path: 'C:\\Program Files\\nodejs\\node.exe' }),
    cliInvocation: async () => ({ command: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\npm\\node_modules\\@tencent-ai\\codebuddy-code\\bin\\codebuddy'] })
  })
  const store = acc.createAccountStore({ directory: rootDir, platform: 'win32' })
  const item = await store.add('空格路径测试')
  await store.prepareLogin({}, item.id)
  const snap = await store.snapshot({ force: true })
  const expectedScriptPath = path.join(rootDir, item.id, 'login.ps1')
  assert.equal(
    snap.accounts[0].loginCommand,
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${expectedScriptPath}"`
  )

  // Windows 实测：含空格路径的双引号 -File 命令在 cmd.exe 与 PowerShell 中均可正确执行
  if (process.platform === 'win32') {
    const probeScript = path.join(rootDir, 'probe with space.ps1')
    await writeFile(probeScript, 'Write-Output "CMD_AND_PS_OK"\r\n', 'utf8')
    const quotedCmd = `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${probeScript}"`
    // 使用 shell: 'cmd.exe' 模拟用户在 cmd.exe 提示符直接粘贴执行（避免 spawnSync 参数数组对双引号二次转义）
    const viaCmd = spawnSync(quotedCmd, { shell: 'cmd.exe', encoding: 'utf8', timeout: 10000 })
    assert.equal(viaCmd.status, 0, `cmd.exe 执行双引号 -File 应成功，stderr=${viaCmd.stderr}`)
    assert.match(viaCmd.stdout, /CMD_AND_PS_OK/u)

    const viaPs = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `& ${quotedCmd}`], { encoding: 'utf8', timeout: 10000 })
    assert.equal(viaPs.status, 0, `PowerShell 执行双引号 -File 应成功，stderr=${viaPs.stderr}`)
    assert.match(viaPs.stdout, /CMD_AND_PS_OK/u)
  }
})

test('v3.2.4 R-04: 非 Windows 账号页隐藏自动换号指标格；react-test-dom 选择器切分支持带空格与逗号的属性值', async () => {
  // 1) 非 Windows（supported=false）隐藏 accountSummaryRotation，Windows（supported=true）展示全部 4 格
  const renderAccountsStrip = async (supported) => {
    const harness = createUiHarness(async (url) => {
      const u = String(url)
      if (u.endsWith('/status')) {
        return {
          ok: true,
          status: 200,
          json: async () => makeStatus('cn', {
            accounts: {
              supported,
              selectedId: null,
              accounts: [],
              defaultLogin: { present: true, code: '', nickname: 'demo-user', uid: 'uid123456', expiresAt: Date.now() + 86400_000 }
            }
          })
        }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    })
    let tree
    await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
    await act(async () => {})
    await act(async () => {})
    const acctTab = tree.root.findByProps({ id: 'cb-tab-cn-accounts' })
    await act(async () => { acctTab.props.onClick() })
    await act(async () => {})
    const panel = tree.root.findByProps({ id: 'cb-panel-cn-accounts' })
    const items = panel.findAllByProps({ className: 'cb-metric-item' })
    const labels = items.map((el) => nodeText(el))
    await act(async () => { tree.unmount() })
    return labels
  }

  const nonWinLabels = await renderAccountsStrip(false)
  assert.equal(nonWinLabels.length, 3, '非 Windows 顶部指标条应仅包含 3 格')
  assert.equal(nonWinLabels.some((s) => s.includes('自动换号')), false, '非 Windows 不应渲染自动换号指标格')

  const winLabels = await renderAccountsStrip(true)
  assert.equal(winLabels.length, 4, 'Windows 顶部指标条应保留全部 4 格')
  assert.equal(winLabels.some((s) => s.includes('自动换号')), true, 'Windows 应展示自动换号指标格')

  // 2) react-test-dom 选择器支持属性值含空格与逗号
  function SelectorDemo() {
    return React.createElement('section', { 'data-group': 'top bar' },
      React.createElement('button', { id: 'btn-space', 'aria-label': 'foo bar' }, 'Space'),
      React.createElement('button', { id: 'btn-comma', 'aria-label': 'alpha, beta', 'data-note': 'hello world' }, 'Comma')
    )
  }
  let demoTree
  await act(async () => { demoTree = renderer.create(React.createElement(SelectorDemo)) })
  assert.equal(globalThis.document.querySelector('[aria-label="foo bar"]')?.id, 'btn-space')
  assert.equal(globalThis.document.querySelector('section[data-group="top bar"] button[aria-label="foo bar"]')?.id, 'btn-space')
  assert.equal(globalThis.document.querySelector('[aria-label="alpha, beta"]')?.id, 'btn-comma')
  assert.equal(globalThis.document.querySelector("button[data-note='hello world']")?.id, 'btn-comma')
  const multi = globalThis.document.querySelectorAll('[aria-label="foo bar"], [aria-label="alpha, beta"]')
  assert.deepEqual(multi.map((n) => n.id), ['btn-space', 'btn-comma'])
  await act(async () => { demoTree.unmount() })
})
