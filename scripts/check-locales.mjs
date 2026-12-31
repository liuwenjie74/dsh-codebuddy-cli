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

// apply() 里运行时合并出来的键，不来自 locales JSON
const DERIVED = ['sidebarEntry', 'pageEntryHint', 'channelUnavailable', 'regionPicker', 'cn', 'intl', 'regionNote']

const errors = []
const readJson = async (file) => JSON.parse(await readFile(rel(file), 'utf8'))
const extractPlaceholders = (text) => new Set(
  typeof text === 'string' ? [...text.matchAll(/\{([A-Za-z0-9_]+)\}/gu)].map((m) => m[1]) : []
)

const cnZhObj = await readJson('locales/cn.zh.json')
const cnEnObj = await readJson('locales/cn.en.json')
const intlZhObj = await readJson('locales/intl.zh.json')
const intlEnObj = await readJson('locales/intl.en.json')
const fbZhObj = await readJson('locales/feedback.zh.json')
const fbEnObj = await readJson('locales/feedback.en.json')

const cnZhKeys = new Set(Object.keys(cnZhObj))
const cnEnKeys = new Set(Object.keys(cnEnObj))
const intlZhKeys = new Set(Object.keys(intlZhObj))
const intlEnKeys = new Set(Object.keys(intlEnObj))
const fbZhKeys = new Set(Object.keys(fbZhObj))
const fbEnKeys = new Set(Object.keys(fbEnObj))

const checkPair = (label, zhFile, enFile, zhObj, enObj) => {
  const zhKeys = new Set(Object.keys(zhObj))
  const enKeys = new Set(Object.keys(enObj))
  const onlyZh = [...zhKeys].filter((key) => !enKeys.has(key))
  const onlyEn = [...enKeys].filter((key) => !zhKeys.has(key))
  if (onlyZh.length > 0) errors.push(label + '：' + zhFile + ' 有 ' + enFile + ' 缺少的键 -> ' + onlyZh.join(', '))
  if (onlyEn.length > 0) errors.push(label + '：' + enFile + ' 有 ' + zhFile + ' 缺少的键 -> ' + onlyEn.join(', '))
  // 校验中英同键的 {placeholder} 占位符集合一致，避免翻译漏写或拼错插值变量
  for (const key of zhKeys) {
    if (!enKeys.has(key)) continue
    const zhPh = extractPlaceholders(zhObj[key])
    const enPh = extractPlaceholders(enObj[key])
    const missingInEn = [...zhPh].filter((p) => !enPh.has(p))
    const missingInZh = [...enPh].filter((p) => !zhPh.has(p))
    if (missingInEn.length > 0 || missingInZh.length > 0) {
      errors.push(
        `${label}：键 ${key} 的中英占位符不一致（中文 {${[...zhPh].sort().join(', ')}} vs 英文 {${[...enPh].sort().join(', ')}}）`
      )
    }
  }
}
checkPair('国内版', 'locales/cn.zh.json', 'locales/cn.en.json', cnZhObj, cnEnObj)
checkPair('国际版', 'locales/intl.zh.json', 'locales/intl.en.json', intlZhObj, intlEnObj)
checkPair('反馈面板', 'locales/feedback.zh.json', 'locales/feedback.en.json', fbZhObj, fbEnObj)

const cnZh = new Set([...DERIVED, ...cnZhKeys, ...fbZhKeys])
const cnEn = new Set([...DERIVED, ...cnEnKeys, ...fbEnKeys])
const intlZh = new Set([...cnZh, ...intlZhKeys])
const intlEn = new Set([...cnEn, ...intlEnKeys])

// 直接读取并拼接 src/client/*.js，彻底消除内联词表屏蔽死键检测的盲区
const srcClientEntries = (await readdir(rel('src/client'), { withFileTypes: true }))
  .filter((e) => e.isFile() && e.name.endsWith('.js'))
  .map((e) => e.name)
  .sort()
const clientCode = (await Promise.all(srcClientEntries.map((name) => readFile(rel(path.join('src/client', name)), 'utf8')))).join('\n')
const used = new Set()
const intlOnlyUsed = new Set()
// 1. 直接 t('key')
for (const match of clientCode.matchAll(/\bt\(\s*(['"])([A-Za-z0-9_]+)\1\s*\)/gu)) used.add(match[2])
// 2. translate(t, 'key', ...)
for (const match of clientCode.matchAll(/\btranslate\(\s*t\s*,\s*(['"])([A-Za-z0-9_]+)\1/gu)) used.add(match[2])
// 3. 三元键 t(cond ? 'keyA' : 'keyB') 与 translate(t, cond ? 'keyA' : 'keyB', ...)
for (const match of clientCode.matchAll(/\bt\(\s*[^()\n]+?\?\s*(['"])([A-Za-z0-9_]+)\1\s*:\s*(['"])([A-Za-z0-9_]+)\3\s*\)/gu)) {
  used.add(match[2])
  used.add(match[4])
}
for (const match of clientCode.matchAll(/\btranslate\(\s*t\s*,\s*[^()\n]+?\?\s*(['"])([A-Za-z0-9_]+)\1\s*:\s*(['"])([A-Za-z0-9_]+)\3/gu)) {
  used.add(match[2])
  used.add(match[4])
}
// 4. 校验通过 t(map[...]) 查表引用的对象字典（如 44-tab-usage.js 中的诊断原因/阶段/帧类型映射表），消除 ~90 个查表键校验盲区
const lookupMapNames = new Set()
for (const match of clientCode.matchAll(/\bt\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\[/gu)) lookupMapNames.add(match[1])
const intlStartMarker = '// @intl-lookup-start'
const intlEndMarker = '// @intl-lookup-end'
const intlScopeStart = clientCode.indexOf(intlStartMarker)
const intlScopeEnd = intlScopeStart >= 0 ? clientCode.indexOf(intlEndMarker, intlScopeStart + intlStartMarker.length) : -1
if (intlScopeStart < 0 || intlScopeEnd <= intlScopeStart) {
  console.error('[fail] src/client/44-tab-usage.js 中缺少成对的 // @intl-lookup-start 与 // @intl-lookup-end 边界标记')
  process.exit(1)
}
for (const mapName of lookupMapNames) {
  const declRe = new RegExp(`\\bconst\\s+${mapName}\\s*=\\s*\\{([^{}]+)\\}`, 'gu')
  for (const decl of clientCode.matchAll(declRe)) {
    const pos = decl.index ?? 0
    const isIntlOnly = intlScopeStart >= 0 && pos >= intlScopeStart && (intlScopeEnd < 0 || pos <= intlScopeEnd)
    for (const pair of decl[1].matchAll(/:\s*(['"])([A-Za-z0-9_]+)\1/gu)) {
      if (isIntlOnly) intlOnlyUsed.add(pair[2])
      else used.add(pair[2])
    }
  }
}
// 5. 反馈打包逻辑中直接通过 feedbackZh.<key> / feedbackEn.<key> / gapPair('<key>') 访问的键
const directFeedbackKeys = new Set()
for (const match of clientCode.matchAll(/\bfeedback(?:Zh|En)\.([A-Za-z0-9_]+)/gu)) directFeedbackKeys.add(match[1])
for (const match of clientCode.matchAll(/\bgapPair\(\s*(['"])([A-Za-z0-9_]+)\1/gu)) directFeedbackKeys.add(match[2])
// 6. 反馈报告所有 textKeys 对应的 feedbackHeading<key> 必选键
const requiredHeadingFields = [
  'title', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'missingReason',
  'steps', 'expected', 'actual', 'errorText', 'tool', 'context', 'frequency', 'network', 'workaround'
]
for (const field of requiredHeadingFields) directFeedbackKeys.add(`feedbackHeading${field}`)
for (const key of directFeedbackKeys) {
  used.add(key)
  if (!fbZhKeys.has(key)) errors.push(`反馈必选键 ${key} 在 locales/feedback.zh.json 中缺失`)
  if (!fbEnKeys.has(key)) errors.push(`反馈必选键 ${key} 在 locales/feedback.en.json 中缺失`)
}

for (const key of used) {
  if (!cnZh.has(key)) errors.push("t('" + key + "') 在国内版中文词表里不存在")
  if (!cnEn.has(key)) errors.push("t('" + key + "') 在国内版英文词表里不存在")
  if (!intlZh.has(key)) errors.push("t('" + key + "') 在国际版中文词表里不存在")
  if (!intlEn.has(key)) errors.push("t('" + key + "') 在国际版英文词表里不存在")
}
for (const key of intlOnlyUsed) {
  if (!intlZh.has(key)) errors.push("国际版查表键 '" + key + "' 在国际版中文词表里不存在")
  if (!intlEn.has(key)) errors.push("国际版查表键 '" + key + "' 在国际版英文词表里不存在")
}

// 识别静态可见的动态拼接前缀键（如 nav*, logLevel*, feedback*, accountIdentity*, label/textInput 字段键等），减少误报以暴露真实死键
const dynamicPatterns = [
  /^nav(?:connection|models|accounts|usage|logs)$/u,
  /^logLevel(?:Error|Info|Debug)$/u,
  /^feedback(?:Tier(?:required|recommended|optional)|title|actual|steps|expected|errorText|occurredAt|dshVersion|model|sessionId|diagnosticId|tool|context|frequency|missingReason|network|workaround)$/u,
  /^accountIdentity(?:ENCRYPTED|EXPIRED|FOREIGN_REGION|MISSING|UNREADABLE|UNSAFE)$/u,
  /^metric(?:Entries|Failures|Samples|SamplesRedacted)$/u
]
const dynamicUsed = new Set([...used, ...intlOnlyUsed])
for (const key of intlZh) {
  if (dynamicUsed.has(key)) continue
  if (dynamicPatterns.some((re) => re.test(key))) { dynamicUsed.add(key); continue }
  // 匹配作为字面量字符串键传入 label('key') / textInput('key') / 数组映射 ['key', ...] 的情况
  if (clientCode.includes(`'${key}'`) || clientCode.includes(`"${key}"`)) dynamicUsed.add(key)
}

const unused = [...intlZh].filter((key) => !dynamicUsed.has(key) && !DERIVED.includes(key))
if (unused.length > 0) {
  console.log('[info] 未被引用的候选死键 ' + unused.length + ' 个：' + unused.join(', '))
}

// ⑫ 错误码处置指引：cn/intl 共用一张 fix_<CODE> 表。lib 里每一个以错误码形式
// 抛出或返回的 CODE，都必须在中英两份指引里各有一条 fix_CODE，否则用户看到
// 裸码却无处可查。指引键由 t('fix_' + code) 动态引用，不走上面的字面量检查。
const guidanceZhObj = await readJson('locales/guidance.zh.json')
const guidanceEnObj = await readJson('locales/guidance.en.json')
const guidanceZhKeys = new Set(Object.keys(guidanceZhObj))
const guidanceEnKeys = new Set(Object.keys(guidanceEnObj))
checkPair('错误指引', 'locales/guidance.zh.json', 'locales/guidance.en.json', guidanceZhObj, guidanceEnObj)
// 支持识别多参数 fail()/CodeBuddyCliError()/failure()、对象 code/error/errorCode 字段、属性赋值 err.code = '...' 及领域码字面量与回退表达式，
// 避免因封装辅助函数或 `|| 'CODE'` 回退漏检真实缺失的 fix_* 引导键（含 LOG_INVALID_SHAPE 等）。
const domainPrefix = '(?:CLI|ACCOUNT|TOOL|KEEPALIVE|QUOTA|CHECKIN|MODEL|IMAGE|REQUEST|STRUCTURED|PREFLIGHT|PROBE|PROXY|MAINTENANCE|LOG|USAGE)'
const ignoredSystemCodes = new Set(['ENOENT', 'EACCES', 'EEXIST', 'EPERM', 'EISDIR', 'ENOTDIR', 'EBUSY', 'EMFILE', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'])
const codeRe = new RegExp(
  `(?:CodeBuddyCliError\\([^\\n;]{0,120}?|fail\\([^\\n;]{0,120}?|failure\\([^\\n;]{0,120}?|\\berror:\\s*|\\bcode:\\s*|\\berrorCode:\\s*|\\.code\\s*=\\s*)['"]([A-Z][A-Z0-9_]+)['"]` +
  `|(?:\\|\\||\\?\\?|new Error\\(|[,[\\n]|storageError\\s*=)\\s*['"](${domainPrefix}_[A-Z0-9_]+)['"]`,
  'gu'
)
const thrownCodes = new Set()
async function scanCodes(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) { await scanCodes(full); continue }
    if (!entry.name.endsWith('.js')) continue
    for (const match of (await readFile(full, 'utf8')).matchAll(codeRe)) {
      const code = match[1] || match[2]
      if (!ignoredSystemCodes.has(code)) thrownCodes.add(code)
    }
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
console.log('[ok] ' + used.size + ' 个通用键与 ' + intlOnlyUsed.size + ' 个国际版查表键在中英词表中都存在；各对词表键与占位符一致；' + thrownCodes.size + ' 个错误码处置指引齐全')
