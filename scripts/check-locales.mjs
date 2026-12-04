#!/usr/bin/env node
// 词表一致性检查。
//
//   1) client.js 里每一个 t('key') 的 key，必须在中英两份词表里都存在（硬失败）；
//   2) 中英成对的词表键集合必须完全一致，不得出现单侧死键（硬失败）；
//   3) 词表里定义了但没有任何 t() 字面量引用的键，只报告不失败。
//
// 第 3 条之所以只提示：动态键（如 t(region.id)）无法静态解析；第 1 批的教训是护栏写得太宽会误报。
// 这条检查的直接动机：删掉 modelVisibilityNote 词条后，t('feedbackGroup') 的渲染还留着，
// 会在「运行配置未就绪」状态露出空串——词表与渲染之间缺一致性约束。

import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rel = (p) => path.join(root, p)

const PAIRS = [
  ['国内版', 'locales/cn.zh.json', 'locales/cn.en.json'],
  ['国际版', 'locales/intl.zh.json', 'locales/intl.en.json'],
  ['反馈面板', 'locales/feedback.zh.json', 'locales/feedback.en.json'],
]

// apply() 里运行时合并出来的键，不来自 locales JSON
const DERIVED = ['sidebarEntry', 'pageEntryHint', 'channelUnavailable', 'regionPicker', 'cn', 'intl', 'regionNote']

const errors = []
const readKeys = async (file) => new Set(Object.keys(JSON.parse(await readFile(rel(file), 'utf8'))))

const cnZhKeys = await readKeys('locales/cn.zh.json')
const cnEnKeys = await readKeys('locales/cn.en.json')
const intlZhKeys = await readKeys('locales/intl.zh.json')
const intlEnKeys = await readKeys('locales/intl.en.json')
const fbZhKeys = await readKeys('locales/feedback.zh.json')
const fbEnKeys = await readKeys('locales/feedback.en.json')

const checkPair = (label, zhFile, enFile, zhKeys, enKeys) => {
  const onlyZh = [...zhKeys].filter((key) => !enKeys.has(key))
  const onlyEn = [...enKeys].filter((key) => !zhKeys.has(key))
  if (onlyZh.length > 0) errors.push(label + '：' + zhFile + ' 有 ' + enFile + ' 缺少的键 -> ' + onlyZh.join(', '))
  if (onlyEn.length > 0) errors.push(label + '：' + enFile + ' 有 ' + zhFile + ' 缺少的键 -> ' + onlyEn.join(', '))
}
checkPair('国内版', 'locales/cn.zh.json', 'locales/cn.en.json', cnZhKeys, cnEnKeys)
checkPair('国际版', 'locales/intl.zh.json', 'locales/intl.en.json', intlZhKeys, intlEnKeys)
checkPair('反馈面板', 'locales/feedback.zh.json', 'locales/feedback.en.json', fbZhKeys, fbEnKeys)

const cnZh = new Set([...DERIVED, ...cnZhKeys, ...fbZhKeys])
const cnEn = new Set([...DERIVED, ...cnEnKeys, ...fbEnKeys])
const intlZh = new Set([...cnZh, ...intlZhKeys])
const intlEn = new Set([...cnEn, ...intlEnKeys])

const client = await readFile(rel('lib/client.js'), 'utf8')
const used = new Set()
for (const match of client.matchAll(/\bt\(\s*(['"])([A-Za-z0-9_]+)\1\s*\)/gu)) used.add(match[2])

for (const key of used) {
  if (!cnZh.has(key)) errors.push("t('" + key + "') 在国内版中文词表里不存在")
  if (!cnEn.has(key)) errors.push("t('" + key + "') 在国内版英文词表里不存在")
  if (!intlZh.has(key)) errors.push("t('" + key + "') 在国际版中文词表里不存在")
  if (!intlEn.has(key)) errors.push("t('" + key + "') 在国际版英文词表里不存在")
}

const unused = [...intlZh].filter((key) => !used.has(key) && !DERIVED.includes(key))
if (unused.length > 0) {
  console.log('[info] 未被 t() 字面量引用的键 ' + unused.length + ' 个（可能含动态键，仅提示）：' + unused.join(', '))
}

// ⑫ 错误码处置指引：cn/intl 共用一张 fix_<CODE> 表。lib 里每一个以错误码形式
// 抛出或返回的 CODE，都必须在中英两份指引里各有一条 fix_CODE，否则用户看到
// 裸码却无处可查。指引键由 t('fix_' + code) 动态引用，不走上面的字面量检查。
const guidanceZhKeys = await readKeys('locales/guidance.zh.json')
const guidanceEnKeys = await readKeys('locales/guidance.en.json')
for (const key of guidanceZhKeys) if (!guidanceEnKeys.has(key)) errors.push('guidance：locales/guidance.en.json 缺少键 ' + key)
for (const key of guidanceEnKeys) if (!guidanceZhKeys.has(key)) errors.push('guidance：locales/guidance.zh.json 缺少键 ' + key)
const codeRe = /(?:CodeBuddyCliError\(\s*|fail\(\s*|failure\(\s*|error:\s*|code:\s*|errorCode:\s*)['"]([A-Z][A-Z0-9_]+)['"]|[,[\n]\s*'(CLI_[A-Z0-9_]+)'/g
const thrownCodes = new Set()
async function scanCodes(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) { await scanCodes(full); continue }
    if (!entry.name.endsWith('.js')) continue
    for (const match of (await readFile(full, 'utf8')).matchAll(codeRe)) thrownCodes.add(match[1] || match[2])
  }
}
await scanCodes(rel('lib'))
for (const code of thrownCodes) {
  const key = 'fix_' + code
  if (!guidanceZhKeys.has(key)) errors.push('错误码 ' + code + ' 缺少中文处置指引 ' + key)
  if (!guidanceEnKeys.has(key)) errors.push('错误码 ' + code + ' 缺少英文处置指引 ' + key)
}

if (errors.length > 0) {
  for (const error of errors) console.error('[fail] ' + error)
  process.exit(1)
}
console.log('[ok] ' + used.size + ' 个 t() 键在中英词表中都存在；各对词表键集合一致；' + thrownCodes.size + ' 个错误码处置指引齐全')
