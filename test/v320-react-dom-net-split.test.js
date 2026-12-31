import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

import * as netFacade from '../lib/shared/net.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')

test('v3.2.0 CB-13: lib/shared/net.js 门面导出完整且拆分模块存在', async () => {
  const expectedExports = [
    'redactProxyUrl',
    'hasProxyCredentials',
    'validProxyUrl',
    'parseIpv6Bytes',
    'isPrivateOrDnsReboundHost',
    'networkFacts',
    'networkVerdict',
    'probeRegionConnectivity',
    'createProxyFetch'
  ]
  for (const name of expectedExports) {
    assert.equal(typeof netFacade[name], 'function', `net.js 门面应导出函数 ${name}`)
  }
  const facadeSrc = await readFile(path.join(REPO_ROOT, 'lib/shared/net.js'), 'utf8')
  assert.ok(facadeSrc.split(/\r?\n/u).length < 30, 'net.js 应保持为轻量门面文件')
  for (const file of ['net-ssrf.js', 'net-tunnel.js', 'net-proxy-fetch.js']) {
    const content = await readFile(path.join(REPO_ROOT, 'lib/shared', file), 'utf8')
    assert.ok(content.length > 500, `拆分模块 ${file} 应包含实际实现`)
  }
})

test('v3.2.0 CB-11: 已移除 react-test-renderer 与 _fiber 依赖并启用 React 19 CI 验证任务', async () => {
  const pkg = JSON.parse(await readFile(path.join(REPO_ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.devDependencies?.['react-test-renderer'], undefined, 'devDependencies 不得保留已废弃的 react-test-renderer')

  const ci = await readFile(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')
  assert.match(ci, /verify-react19:/u)
  assert.match(ci, /react@19\s+react-dom@19/u)

  const testFiles = (await readdir(path.join(REPO_ROOT, 'test'), { recursive: true }))
    .filter((f) => /\.(?:[mc]?js)$/u.test(f) && !f.endsWith('v320-react-dom-net-split.test.js'))
  for (const rel of testFiles) {
    const text = await readFile(path.join(REPO_ROOT, 'test', rel), 'utf8')
    assert.equal(text.includes('react-test-renderer'), false, `test/${rel} 不得继续引用 react-test-renderer`)
    assert.equal(text.includes('._fiber'), false, `test/${rel} 不得依赖内部 _fiber 字段`)
  }
})
