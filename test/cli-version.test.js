import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import React from 'react'
import renderer, { act } from './helpers/react-test-dom.js'
import {
  ACCOUNT_CLI_VERSION,
  ACCOUNT_CLI_VERIFIED_VERSIONS,
  cliVersionVerdict,
  compareCliVersions,
  parseCliVersion
} from '../lib/shared/cli-version.js'
import { createUiHarness, makeStatus, nodeText } from './helpers/ui-harness.js'

// The gate used to be an exact allow-list, so a plain CLI upgrade (2.178.1) made the
// whole account page refuse to work. These assertions pin the replacement rule: shape
// plus a floor, where anything above the verified range is usable but reported as
// unverified, and anything below the floor stays blocked.

test('every verified build is reported as verified', () => {
  assert.equal(cliVersionVerdict('2.191.3'), 'verified')
  for (const version of ACCOUNT_CLI_VERIFIED_VERSIONS) assert.equal(cliVersionVerdict(version), 'verified')
})

test('a build newer than the verified range is allowed but flagged', () => {
  for (const version of ['2.178.0', '2.178.1', '2.175.0', '3.0.0', '10.0.0']) {
    assert.equal(cliVersionVerdict(version), 'unverified', `${version} must be usable`)
  }
})

test('an unparsable or too old build stays unsupported', () => {
  for (const version of ['2.173.9', '2.100.0', '1.999.0', '2.177.0-beta.1', '2.174', 'v2.174.0', '', '   ', 'abc', null, undefined]) {
    assert.equal(cliVersionVerdict(version), 'unsupported', `${String(version)} must be refused`)
  }
})

test('versions compare numerically, not as strings', () => {
  assert.deepEqual(parseCliVersion('2.178.1'), [2, 178, 1])
  assert.equal(parseCliVersion('2.178.1-beta'), null)
  assert.equal(compareCliVersions('2.9.0', '2.10.0'), -1)
  assert.equal(compareCliVersions('2.174.0', '2.174.0'), 0)
  assert.equal(compareCliVersions('3.0.0', '2.999.999'), 1)
  assert.equal(compareCliVersions('nope', '2.174.0'), null, 'a bad input yields no verdict rather than a guess')
  assert.equal(compareCliVersions('2.174.0', undefined), null)
})

test('accountValidation derives verified CLI versions from ACCOUNT_CLI_VERSION single source', async () => {
  for (const localeFile of ['../locales/cn.zh.json', '../locales/cn.en.json']) {
    const dict = JSON.parse(await readFile(new URL(localeFile, import.meta.url), 'utf8'))
    assert.ok(dict.accountValidation.includes('{versions}'), `${localeFile} must use {versions} placeholder`)
    assert.equal(dict.accountValidation.includes(ACCOUNT_CLI_VERSION), false, `${localeFile} must not hardcode ACCOUNT_CLI_VERSION`)
  }

  // 同时覆盖中英文渲染与 requiredCliVersion 缺失时的构建期常量回退
  for (const locale of ['zh', 'en']) {
    const harness = createUiHarness(async (url) => {
      const region = String(url).includes('-intl/') ? 'intl' : 'cn'
      return {
        ok: true,
        status: 200,
        json: async () => makeStatus(region, {
          accounts: { supported: true, selectedId: null, defaultLogin: { present: true, code: '' }, accounts: [] }
        })
      }
    }, { locale })
    let tree
    await act(async () => { tree = renderer.create(React.createElement(harness.page, harness.props)) })
    await act(async () => {})
    const tabBtn = tree.root.findByProps({ id: 'cb-tab-cn-accounts' })
    await act(async () => { tabBtn.props.onClick() })
    await act(async () => {})
    const panel = tree.root.findByProps({ id: 'cb-panel-cn-accounts' })
    const hintBtn = panel.findAllByType('button').find((b) => b.props['aria-expanded'] === 'false')
    assert.ok(hintBtn, 'accounts heading must render accountValidation Hint')
    await act(async () => { hintBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }) })
    await act(async () => {})
    const rendered = nodeText(panel)
    assert.ok(rendered.includes(ACCOUNT_CLI_VERSION), `${locale} rendered hint must include ${ACCOUNT_CLI_VERSION}`)
    assert.equal(rendered.includes('{versions}'), false, `${locale} rendered hint must not leak raw {versions}`)
    await act(async () => { tree.unmount() })
  }

  // 服务端下发 requiredCliVersion 时应优先展示运行时版本串
  const overrideVersions = '2.174.0 / 2.999.0'
  const harnessOverride = createUiHarness(async (url) => {
    const region = String(url).includes('-intl/') ? 'intl' : 'cn'
    return {
      ok: true,
      status: 200,
      json: async () => makeStatus(region, {
        accounts: { supported: true, selectedId: null, requiredCliVersion: overrideVersions, defaultLogin: { present: true, code: '' }, accounts: [] }
      })
    }
  })
  let overrideTree
  await act(async () => { overrideTree = renderer.create(React.createElement(harnessOverride.page, harnessOverride.props)) })
  await act(async () => {})
  await act(async () => { overrideTree.root.findByProps({ id: 'cb-tab-cn-accounts' }).props.onClick() })
  await act(async () => {})
  const panelOverride = overrideTree.root.findByProps({ id: 'cb-panel-cn-accounts' })
  const hintOverride = panelOverride.findAllByType('button').find((b) => b.props['aria-expanded'] === 'false')
  await act(async () => { hintOverride.props.onClick({ preventDefault() {}, stopPropagation() {} }) })
  await act(async () => {})
  assert.ok(nodeText(panelOverride).includes(overrideVersions))
  await act(async () => { overrideTree.unmount() })
})
