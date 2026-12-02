import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
}

test('F5: lib/client.js 已将高频 UI 文案迁移至双语词表，不再硬编码双语正则分支', () => {
  const clientSrc = readRepoFile('lib/client.js')
  const zh = JSON.parse(readRepoFile('locales/cn.zh.json'))
  const en = JSON.parse(readRepoFile('locales/cn.en.json'))

  // 确认新增的 28 个词表键在中英词表中均存在
  const expectedKeys = [
    'firstByteTimeoutLabel',
    'firstByteTimeoutField',
    'firstByteTimeoutHint',
    'firstByteTimeoutConflict',
    'proxyUrlLabel',
    'proxyUrlField',
    'proxyUrlHint',
    'maxConcurrencyHint',
    'probeNetworkBtn',
    'probeNetworkBusy',
    'probeNetworkFailed',
    'probeReachable',
    'probeTimeout',
    'probeUnreachable',
    'lastCheckedLabel',
    'accountErrorTitle',
    'validUntilLabel',
    'renameBtn',
    'renameSaveBtn',
    'renameCancelBtn',
    'autoSavedChip',
    'textStreamTitle',
    'textStreamToggle',
    'textStreamLabel',
    'discardChanges',
    'quotaDaysLeft',
    'quotaPctLeft',
    'maintBatchHead',
  ]

  for (const key of expectedKeys) {
    assert.ok(Object.hasOwn(zh, key), `locales/cn.zh.json 缺少键: ${key}`)
    assert.ok(Object.hasOwn(en, key), `locales/cn.en.json 缺少键: ${key}`)
    assert.ok(clientSrc.includes(`'${key}'`), `lib/client.js 应通过 t('${key}') 引用词表`)
  }

  // 确认已移除代表性的硬编码中文正则判断分支
  assert.equal(/quickSetup/.test(clientSrc) && /isZh\s*\?\s*['"][^'"]*快速接入/.test(clientSrc), false)
  assert.equal(/isZh\s*\?\s*['"]首字节超时/.test(clientSrc), false)
  assert.equal(/isZh\s*\?\s*['"]网络探测/.test(clientSrc), false)
  assert.equal(/isZh\s*\?\s*['"]保存['"]\s*:\s*['"]Save['"]/.test(clientSrc), false)
})

test('L1: 首批 4 对双区高频模块已下沉至 lib/shared 并由 cn/intl 薄封装导入', () => {
  const sharedPairs = [
    { name: 'cli-runtime.js', factory: 'createCliRuntimeModule' },
    { name: 'cli-process.js', factory: 'createCliProcessModule' },
    { name: 'images.js', factory: 'createImagesModule' },
    { name: 'request.js', factory: 'createRequestModule' },
  ]

  for (const { name, factory } of sharedPairs) {
    const sharedPath = path.join(ROOT, 'lib', 'shared', name)
    assert.ok(fs.existsSync(sharedPath), `缺少共享模块: lib/shared/${name}`)

    const sharedSrc = readRepoFile(`lib/shared/${name}`)
    assert.ok(sharedSrc.includes(factory), `lib/shared/${name} 应导出 ${factory}`)

    for (const region of ['cn', 'intl']) {
      const wrapperSrc = readRepoFile(`lib/${region}/${name}`)
      assert.ok(
        wrapperSrc.includes(`../shared/${name.replace('.js', '')}`),
        `lib/${region}/${name} 应引用 ../shared/${name.replace('.js', '')}`
      )
      assert.ok(
        wrapperSrc.includes(factory),
        `lib/${region}/${name} 应调用 ${factory}`
      )
      // 薄封装文件行数应显著精简（<= 80 行）
      const lineCount = wrapperSrc.split(/\r?\n/).length
      assert.ok(lineCount <= 80, `lib/${region}/${name} 应保持薄封装（当前 ${lineCount} 行）`)
    }
  }
})

test('L2: CI 工作流已启用严格测试 npm run test:strict 及 Windows 矩阵', () => {
  const ciSrc = readRepoFile('.github/workflows/ci.yml')
  assert.match(ciSrc, /ubuntu-latest/)
  assert.match(ciSrc, /windows-latest/)
  assert.match(ciSrc, /npm run test:strict/)
  assert.match(ciSrc, /npm run check:all/)
})
