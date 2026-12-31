import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'

import { createProxyFetch, networkFacts, networkVerdict, probeRegionConnectivity } from '../lib/shared/net.js'
import { createCliRuntimeModule } from '../lib/shared/cli-runtime.js'
import { CodeBuddyCliError } from '../lib/intl/cli-response.js'
import { createUiHarness, makeStatus, nodeText } from './helpers/ui-harness.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')

function startMockHttpProxy(t, onTunnelData) {
  const sockets = new Set()
  const connects = []
  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    let buffer = ''
    let tunneled = false
    socket.on('data', (chunk) => {
      if (tunneled) {
        onTunnelData(socket, chunk.toString('utf8'))
        return
      }
      buffer += chunk.toString('utf8')
      const sep = buffer.indexOf('\r\n\r\n')
      if (sep < 0) return
      const head = buffer.slice(0, sep)
      const rest = buffer.slice(sep + 4)
      const m = /^CONNECT\s+(\S+)\s+HTTP\/1\.[01]/iu.exec(head)
      if (!m) {
        socket.end('HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n')
        return
      }
      connects.push(m[1])
      tunneled = true
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (rest) onTunnelData(socket, rest)
    })
  })
  t.after(() => new Promise((resolve) => {
    for (const s of sockets) s.destroy()
    server.close(() => resolve())
  }))
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ proxyUrl: `http://127.0.0.1:${addr.port}`, connects })
    })
  })
}

async function flushUi(times = 6) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => { await Promise.resolve() })
  }
}

test('v3.1.6 CB-04: networkFacts 透出 nodeMinor，networkVerdict 修正显式代理与 Node 22.18+ 判定', () => {
  const facts = networkFacts({})
  assert.equal(Number.isInteger(facts.nodeMinor), true)

  assert.equal(networkVerdict({ proxy: 'http://127.0.0.1:7890', nodeMajor: 22, nodeMinor: 10, envProxyEnabled: false }, { explicitProxy: true }), 'proxy-active')
  assert.equal(networkVerdict({ proxy: '', nodeMajor: 22, nodeMinor: 10, envProxyEnabled: false }, { explicitProxy: true }), 'proxy-active')
  assert.equal(networkVerdict({ proxy: 'http://127.0.0.1:7890', nodeMajor: 22, nodeMinor: 18, envProxyEnabled: true }), 'proxy-active')
  assert.equal(networkVerdict({ proxy: 'http://127.0.0.1:7890', nodeMajor: 22, nodeMinor: 17, envProxyEnabled: true }), 'proxy-inert')
  assert.equal(networkVerdict({ proxy: 'http://127.0.0.1:7890', nodeMajor: 22, nodeMinor: 18, envProxyEnabled: false }), 'proxy-inert')
  assert.equal(networkVerdict({ proxy: 'http://127.0.0.1:7890', nodeMajor: 24, nodeMinor: 0, envProxyEnabled: true }), 'proxy-active')
  assert.equal(networkVerdict({ proxy: '', caFile: '/tmp/ca.pem', nodeMajor: 22, nodeMinor: 19, envProxyEnabled: false }), 'ca-only')
  assert.equal(networkVerdict({ proxy: '', caFile: '', nodeMajor: 22, nodeMinor: 19, envProxyEnabled: false }), 'direct')
})

test('v3.1.6 CB-04: probeRegionConnectivity 在插件 proxyUrl 留空时回退探测系统环境变量代理', async (t) => {
  const { proxyUrl, connects } = await startMockHttpProxy(t, (socket) => {
    socket.end('HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n')
  })
  const result = await probeRegionConnectivity({
    region: 'intl',
    proxyUrl: '',
    targetUrl: 'http://93.184.216.34/ping',
    env: { HTTPS_PROXY: proxyUrl },
    timeoutMs: 3000
  })
  assert.equal(result.ok, true)
  assert.equal(result.status, 204)
  assert.equal(result.viaProxy, proxyUrl)
  assert.deepEqual(connects, ['93.184.216.34:80'])

  const invalid = await probeRegionConnectivity({
    region: 'cn',
    proxyUrl: 'ftp://127.0.0.1:7890',
    env: {},
    timeoutMs: 3000
  })
  assert.equal(invalid.ok, false)
  assert.notEqual(invalid.network.verdict, 'proxy-active')
})

test('v3.1.6 CB-09: singleProxiedRequest 对公网 IPv6 字面量目标保留 Host 方括号', async (t) => {
  let rawReq = ''
  const { proxyUrl, connects } = await startMockHttpProxy(t, (socket, data) => {
    rawReq += data
    if (rawReq.includes('\r\n\r\n')) {
      socket.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok')
    }
  })
  const proxiedFetch = createProxyFetch(proxyUrl)
  const res = await proxiedFetch('http://[2606:4700:4700::1111]/test', { method: 'GET' })
  assert.equal(res.status, 200)
  assert.equal(await res.text(), 'ok')
  assert.deepEqual(connects, ['[2606:4700:4700::1111]:80'])
  assert.match(rawReq, /\r\nHost: \[2606:4700:4700::1111\]\r\n/iu)
})

test('v3.1.6 CB-05: AccountsTab 在 prepareLogin 失败时回滚孤儿账号，ConnectionTab 区分独立账号未生成登录命令', async () => {
  const accountCalls = []
  let accountsList = []
  const harness = createUiHarness(async (url, init) => {
    const u = String(url)
    if (u.endsWith('/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => makeStatus('cn', {
          cliCheck: { state: 'available', version: '2.190.0', path: '/usr/local/bin/codebuddy', checkedAt: Date.now() },
          loginCommand: '',
          accounts: { supported: true, selectedId: 'acc-existing', defaultLogin: { present: true }, accounts: accountsList }
        })
      }
    }
    if (u.endsWith('/accounts') && init?.body) {
      const body = JSON.parse(init.body)
      accountCalls.push(body)
      if (body.action === 'add') {
        const created = { id: 'acc-temp', label: body.label, credentialsPresent: false, loginCommand: '' }
        accountsList = [created]
        return {
          ok: true,
          status: 200,
          json: async () => makeStatus('cn', {
            addedAccountId: 'acc-temp',
            accounts: { supported: true, selectedId: 'acc-existing', defaultLogin: { present: true }, accounts: accountsList }
          })
        }
      }
      if (body.action === 'prepareLogin') {
        return { ok: false, status: 500, json: async () => ({ ok: false, message: 'CLI 未就绪' }) }
      }
      if (body.action === 'remove') {
        accountsList = accountsList.filter((item) => item.id !== body.id)
        return {
          ok: true,
          status: 200,
          json: async () => makeStatus('cn', {
            accounts: { supported: true, selectedId: 'acc-existing', defaultLogin: { present: true }, accounts: accountsList }
          })
        }
      }
    }
    if (u.endsWith('/usage')) return { ok: true, status: 200, json: async () => ({ totals: { calls: 0 }, perModel: [], buckets: [], failures: [], recentCalls: [], availableModels: [] }) }
    return { ok: true, status: 200, json: async () => ({}) }
  })

  let tree
  await act(async () => {
    tree = renderer.create(React.createElement(harness.page, harness.props))
  })
  await flushUi()

  // 验证 ConnectionTab 在 CLI 可用且选中独立账号但无 loginCommand 时显示专属提示
  const connText = nodeText(tree.root)
  assert.match(connText, /当前选中的独立账号尚未生成登录命令/u)
  assert.doesNotMatch(connText, /先完成 CLI 自动配置，再获取登录命令/u)

  // 切到账号管理页签并触发新增账号
  const accountsTabBtn = tree.root.findAllByType('button').find((btn) => nodeText(btn).includes('账号管理'))
  assert.ok(accountsTabBtn, '应找到账号管理页签按钮')
  await act(async () => { accountsTabBtn.props.onClick() })
  await flushUi()

  const addBtn = tree.root.findAllByType('button').find((btn) => nodeText(btn).includes('新增账号'))
  assert.ok(addBtn, '应找到新增账号按钮')
  await act(async () => { await addBtn.props.onClick() })
  await flushUi()

  assert.deepEqual(accountCalls.map((c) => c.action), ['add', 'prepareLogin', 'remove'])
  assert.equal(accountCalls[2].id, 'acc-temp')
  assert.equal(accountsList.length, 0)
  await act(async () => { tree.unmount() })
})

test('v3.1.6 CB-06: intl trustedInstallHosts 放行同系官方 HTTPS 重定向并拒绝非官方域与 HTTP 降级', async () => {
  const runtime = createCliRuntimeModule({
    internetEnv: 'external',
    regionDirName: 'dsh-codebuddy-cli-intl',
    labelPrefix: '国际版',
    defaultIntlConfigDir: true,
    installBaseUrl: 'https://copilot.tencent.com',
    trustedInstallHosts: ['copilot.tencent.com', 'codebuddy.cn', 'codebuddy.ai'],
    CodeBuddyCliError,
    runProcess: async () => { throw new Error('SENTINEL_RUN_REACHED') },
    cliInvocation: (p) => ({ command: p, args: [] })
  })
  const runCase = async (redirectUrl) => {
    let called = 0
    try {
      await runtime.ensureCli({}, {
        findNpm: async () => null,
        allowRemoteScript: true,
        inspect: async () => { throw new Error('not installed') },
        fetchImpl: async () => ({
          ok: true,
          url: redirectUrl,
          text: async () => 'echo install'
        }),
        run: async () => { called += 1; throw new Error('SENTINEL_RUN_REACHED') }
      })
      return { called, scriptErrorCode: '' }
    } catch (err) {
      return { called, scriptErrorCode: err?.installDiagnostics?.scriptErrorCode || '' }
    }
  }

  for (const okUrl of [
    'https://copilot.tencent.com/cli/install.ps1',
    'https://www.codebuddy.cn/cli/install.ps1',
    'https://www.codebuddy.ai/cli/install.sh'
  ]) {
    const out = await runCase(okUrl)
    assert.equal(out.scriptErrorCode, 'SENTINEL_RUN_REACHED', `应放行官方 HTTPS 目标: ${okUrl}`)
    assert.equal(out.called, 1)
  }

  for (const badUrl of [
    'http://www.codebuddy.cn/cli/install.ps1',
    'https://evil.example/cli/install.ps1',
    'https://codebuddy.ai.evil.example/cli/install.sh'
  ]) {
    const out = await runCase(badUrl)
    assert.equal(out.scriptErrorCode, 'installer redirected to untrusted origin', `应拒绝非官方或降级目标: ${badUrl}`)
    assert.equal(out.called, 0)
  }
})

test('v3.1.6 CB-12: setupNote 双语文案准确反映 npm 优先与 Windows x64/arm64 支持', async () => {
  const zh = JSON.parse(await readFile(path.join(REPO_ROOT, 'locales/cn.zh.json'), 'utf8'))
  const en = JSON.parse(await readFile(path.join(REPO_ROOT, 'locales/cn.en.json'), 'utf8'))
  assert.match(zh.setupNote, /npm/u)
  assert.match(zh.setupNote, /x64\/arm64/u)
  assert.match(zh.setupNote, /仅限 x64/u)
  assert.match(en.setupNote, /npm/u)
  assert.match(en.setupNote, /x64\/arm64/u)
  assert.match(en.setupNote, /x64 only/u)
})
