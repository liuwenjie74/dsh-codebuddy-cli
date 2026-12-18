import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

import { cliVersionVerdict } from '../lib/shared/cli-version.js'
import { cliEnv as cnCliEnv } from '../lib/cn/cli-runtime.js'
import { cliEnv as intlCliEnv, loginCommand as intlLoginCommand } from '../lib/intl/cli-runtime.js'
import { isolatedAccountEnv as intlIsolatedEnv } from '../lib/intl/accounts.js'
import { normalizeCatalog as cnNormalizeCatalog } from '../lib/cn/model-catalog.js'
import { normalizeCatalog as intlNormalizeCatalog } from '../lib/intl/model-catalog.js'
import { runImageProcess as runCnImageProcess } from '../lib/cn/cli-image-process.js'
import { runImageProcess as runIntlImageProcess } from '../lib/intl/cli-image-process.js'

function mockStreamChild(stdoutLines, exitCode = 0) {
  const child = new EventEmitter()
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.exitCode = null
  child.signalCode = null
  child.pid = 424242
  child.kill = () => {
    child.exitCode = exitCode
    child.emit('close', exitCode, null)
  }
  child.stdin.on('finish', () => {
    queueMicrotask(() => {
      for (const line of stdoutLines) child.stdout.write(`${line}\n`)
      child.stdout.end()
      child.stderr.end()
      child.exitCode = exitCode
      child.emit('close', exitCode, null)
    })
  })
  return child
}

test('CLI 2.191.3 兼容：版本校验为 verified 且国际版注入 external 覆盖残留环境', () => {
  assert.equal(cliVersionVerdict('2.191.3'), 'verified')

  const staleCn = { CODEBUDDY_INTERNET_ENVIRONMENT: 'internal', CODEBUDDY_CONFIG_DIR: 'C:\\stale-cn' }
  assert.equal(intlCliEnv({}, staleCn).CODEBUDDY_INTERNET_ENVIRONMENT, 'external')
  assert.equal(cnCliEnv({}, { CODEBUDDY_INTERNET_ENVIRONMENT: 'external' }).CODEBUDDY_INTERNET_ENVIRONMENT, 'internal')

  const isolated = intlIsolatedEnv({ accountHome: 'C:\\acc-home', configDir: 'C:\\acc-cfg' }, staleCn)
  assert.equal(isolated.CODEBUDDY_INTERNET_ENVIRONMENT, 'external')
  assert.equal(isolated.CODEBUDDY_CONFIG_DIR, 'C:\\acc-cfg')

  const winCmd = intlLoginCommand({}, 'C:\\codebuddy.exe', 'win32')
  const posixCmd = intlLoginCommand({}, '/usr/local/bin/codebuddy', 'linux')
  assert.match(winCmd, /\$env:CODEBUDDY_INTERNET_ENVIRONMENT='external'/u)
  assert.match(posixCmd, /\bCODEBUDDY_INTERNET_ENVIRONMENT=external\b/u)
})

test('CLI 2.191.3 兼容：model-catalog 正确解析 x0.00 / 0 credits / 新模型倍率与扩充 effortOptions', () => {
  const sample = {
    models: {
      currentModelId: 'default-model',
      availableModels: [
        { modelId: 'default-model', name: 'Auto', _meta: { credits: null, supportsImages: true, supportsReasoning: false, maxInputTokens: 176000, effortOptions: [] } },
        { modelId: 'hy4flash-free', name: 'Hy4 Flash Free', _meta: { credits: '0 credits', supportsImages: false, supportsReasoning: true, maxInputTokens: 1000000, effortOptions: [{ value: 'minimal', name: 'Minimal' }, { value: 'high', name: 'High' }] } },
        { modelId: 'hy3', name: 'Hy3', _meta: { credits: 'x0.00 credits', supportsImages: false, supportsReasoning: true, maxInputTokens: 192000, effortOptions: [{ value: 'low', name: 'Low' }] } },
        { modelId: 'gpt-6-astra', name: 'GPT-6-Astra', _meta: { credits: 'x6.67 credits', supportsImages: true, supportsReasoning: true, maxInputTokens: 1000000, effortOptions: [{ value: 'xhigh', name: 'XHigh' }, { value: 'max', name: 'Max' }] } },
        { modelId: 'glm-5.4', name: 'GLM-5.4', _meta: { credits: '0.79x', supportsImages: true, supportsReasoning: true, maxInputTokens: 1000000, effortOptions: [{ value: 'medium', name: 'Medium' }] } },
        { modelId: 'hy4std', name: 'Hy4 Std', _meta: { credits: 'Mix 10 credits' } }
      ]
    }
  }

  for (const normalize of [cnNormalizeCatalog, intlNormalizeCatalog]) {
    const res = normalize(sample)
    assert.equal(res.currentModelId, 'default-model')
    assert.equal(res.models.find((m) => m.id === 'default-model')?.multiplier, null)
    assert.equal(res.models.find((m) => m.id === 'hy4flash-free')?.multiplier, 0)
    assert.equal(res.models.find((m) => m.id === 'hy3')?.multiplier, 0)
    assert.equal(res.models.find((m) => m.id === 'gpt-6-astra')?.multiplier, 6.67)
    assert.deepEqual(res.models.find((m) => m.id === 'gpt-6-astra')?.efforts.map((e) => e.id), ['xhigh', 'max'])
    assert.equal(res.models.find((m) => m.id === 'glm-5.4')?.multiplier, 0.79)
    assert.equal(res.models.find((m) => m.id === 'hy4std')?.multiplier, null)
  }
})

test('CLI 2.191.3 兼容：双区图片流式通道兼容新增 system/status 元数据帧', async () => {
  const frames = [
    JSON.stringify({ type: 'system', subtype: 'init', session_id: 's-1', model: 'default-model' }),
    JSON.stringify({ type: 'system', subtype: 'status', status: null, session_id: 's-1' }),
    JSON.stringify({ type: 'result', subtype: 'success', structured_output: { text: 'ok', toolCalls: [] } })
  ]

  const cnOut = await runCnImageProcess('codebuddy', ['--print'], {
    input: '{}\n',
    spawnImpl: () => mockStreamChild(frames, 0)
  })
  const intlOut = await runIntlImageProcess('codebuddy', ['--print'], {
    input: '{}\n',
    spawnImpl: () => mockStreamChild(frames, 0)
  })

  assert.equal(JSON.parse(cnOut.stdout)[0].structured_output.text, 'ok')
  assert.equal(JSON.parse(intlOut.stdout)[0].structured_output.text, 'ok')
  assert.equal(intlOut.processDiagnostics.initCount, 1)
  assert.equal(intlOut.processDiagnostics.resultCount, 1)
})
