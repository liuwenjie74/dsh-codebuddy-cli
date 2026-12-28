// 前端单文件产物与词表同步共享模块。
//
// 由 scripts/build-client.mjs 与 scripts/build-client-locales.mjs 共同复用，
// 消除双脚本中重复的区块映射、边界标记、解析序列化和原子写入逻辑。

import { readFile, writeFile, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renameWithRetry } from '../lib/shared/atomic-fs.js'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const rel = (p) => path.join(root, p)

// 模块拼接顺序（与工厂闭包内作用域依赖关系严格一致）
export const CLIENT_PARTS = [
  'src/client/00-header.js',
  'src/client/10-helpers.js',
  'src/client/20-primitives.js',
  'src/client/25-feedback-kit.js',
  'src/client/30-feedback.js',
  'src/client/41-tab-connection.js',
  'src/client/42-tab-models.js',
  'src/client/43-tab-accounts.js',
  'src/client/43b-usage-charts.js',
  'src/client/44-tab-usage.js',
  'src/client/45-tab-logs.js',
  'src/client/40-settings-shell.js',
  'src/client/50-entry.js'
]

// 样式模块拼接顺序（按 CSS @layer 级联层依次加载并安全内联为 CB_CSS）
export const CLIENT_STYLE_PARTS = [
  'src/client/styles/00-tokens.css',
  'src/client/styles/10-base.css',
  'src/client/styles/20-components.css',
  'src/client/styles/30-tabs.css'
]

/**
 * 对 CSS 执行安全的空白与注释压缩：仅裁剪注释、缩进、空行与重复连续空白，
 * 原样保留引号字符串、calc(...) 运算符空格、:is(...)、@media/@container 语法及规则顺序。
 */
export function compactCss(raw) {
  const input = String(raw ?? '').replace(/\r\n/gu, '\n')
  const lines = []
  let line = ''
  let i = 0
  const appendCode = (text) => {
    const collapsed = text.replace(/[ \t]{2,}/gu, ' ')
    line += (line && /[ \t]$/u.test(line)) ? collapsed.replace(/^[ \t]+/u, '') : collapsed
  }
  const pushLine = () => {
    const trimmed = line.trim()
    if (trimmed) lines.push(trimmed)
    line = ''
  }
  while (i < input.length) {
    const ch = input[i]
    if (ch === '"' || ch === "'") {
      let j = i + 1
      while (j < input.length) {
        if (input[j] === '\\') { j += 2; continue }
        if (input[j] === ch) { j += 1; break }
        j += 1
      }
      line += input.slice(i, j)
      i = j
      continue
    }
    if (ch === '/' && input[i + 1] === '*') {
      const end = input.indexOf('*/', i + 2)
      // 补入单个分隔空格，防止行内块注释移除后相邻 CSS token 粘连（如 1px/*c*/solid）
      if (line && !/[ \t]$/u.test(line)) line += ' '
      i = end === -1 ? input.length : end + 2
      continue
    }
    if (ch === '\n') {
      pushLine()
      i += 1
      continue
    }
    let next = i + 1
    while (next < input.length) {
      const c = input[next]
      if (c === '"' || c === "'" || c === '\n' || (c === '/' && input[next + 1] === '*')) break
      next += 1
    }
    appendCode(input.slice(i, next))
    i = next
  }
  pushLine()
  return lines.join('\n')
}

/**
 * 读取并拼接全部模块化 CSS，执行安全空白与注释压缩并序列化为 JS 字符串常量，供 build-client 注入 @styles-block 插槽。
 */
export async function renderStyleBlock() {
  const parts = []
  for (const stylePath of CLIENT_STYLE_PARTS) {
    const raw = await readFile(rel(stylePath), 'utf8')
    const cleaned = compactCss(raw)
    if (cleaned) parts.push(cleaned)
  }
  const combined = parts.join('\n')
  return `    // 由 src/client/styles/*.css 生成，请勿手改；改样式请编辑样式模块后运行 npm run build:client\n    const CB_CSS = ${JSON.stringify(combined)}`
}

/**
 * 读取 lib/shared/redact.js 单一脱敏真值源，剥离模块导出关键字并按客户端闭包缩进，供 build-client 注入 @redact-block 插槽。
 */
export async function renderRedactBlock() {
  const raw = (await readFile(rel('lib/shared/redact.js'), 'utf8')).replace(/\r\n/gu, '\n').trimEnd()
  // 与 renderStyleBlock() 一致：裁剪生成产物中的独立注释行（源码注释仍保留在 lib/shared/redact.js）
  const stripped = raw
    .split('\n')
    .filter((line) => !/^\s*(?:\/\/|\/\*|\*(?:\/|\s|$))/u.test(line))
    .join('\n')
    .replace(/\n{2,}/gu, '\n')
    .replace(/^export (?=(?:function|const|let|class)\b)/gmu, '')
  const indented = stripped
    .split('\n')
    .map((line) => (line ? `      ${line}` : ''))
    .join('\n')
  return `      // 由 lib/shared/redact.js 生成，请勿手改；改脱敏规则请编辑该模块后运行 npm run build:client\n${indented}`
}

// 词表插槽组 -> [客户端内联常量名, JSON 真值路径]
export const LOCALE_GROUPS = {
  main: [
    ['localeZh', 'locales/cn.zh.json'],
    ['localeEn', 'locales/cn.en.json'],
    ['intlLocaleZh', 'locales/intl.zh.json'],
    ['intlLocaleEn', 'locales/intl.en.json']
  ],
  feedback: [
    ['feedbackZh', 'locales/feedback.zh.json'],
    ['feedbackEn', 'locales/feedback.en.json']
  ],
  guidance: [
    ['guidanceZh', 'locales/guidance.zh.json'],
    ['guidanceEn', 'locales/guidance.en.json']
  ]
}

// 扁平化全部内联词表区块列表，供 build-client-locales.mjs 遍历校验与回写
export const LOCALE_BLOCKS = Object.values(LOCALE_GROUPS).flat()

export const banner = (file) => '      // 由 ' + file + ' 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs'
export const startMarker = (name) => `    // @locales-start:${name}`
export const endMarker = (name) => `    // @locales-end:${name}`

/**
 * 从客户端词表常量片段安全提取 JSON 对象，跳过注释行并执行 JSON.parse。
 */
export function valueOfLocaleText(text) {
  const jsonText = text
    .slice(text.indexOf('{'))
    .split('\n')
    .filter((line) => !/^\s*\/\//u.test(line))
    .join('\n')
  return JSON.parse(jsonText)
}

/**
 * 将单个词表 JSON 渲染为带显式起止边界注释的客户端常量代码块。
 */
export function renderLocaleBlock(name, value, file) {
  const body = JSON.stringify(value, null, 2).split('\n').slice(1, -1).map((line) => '    ' + line)
  return [startMarker(name), '    const ' + name + ' = {', banner(file), ...body, '    }', endMarker(name)]
}

/**
 * 读取指定词表组下的全部 JSON 并渲染为可直接插入 src/client/* 的文本。
 */
export async function renderLocaleGroup(groupName) {
  const entries = LOCALE_GROUPS[groupName]
  if (!entries) throw new Error(`未知词表插槽组：${groupName}`)
  const blocks = []
  for (const [name, file] of entries) {
    const value = JSON.parse(await readFile(rel(file), 'utf8'))
    blocks.push(renderLocaleBlock(name, value, file).join('\n'))
  }
  return blocks.join('\n')
}

/**
 * 同目录临时文件独占写入后原子替换，避免中断损坏单文件产物。
 */
export async function writeFileAtomic(filePath, content) {
  const tempPath = `${filePath}.${randomUUID().slice(0, 8)}.tmp`
  try {
    await writeFile(tempPath, content, { encoding: 'utf8', flag: 'wx' })
    await renameWithRetry(tempPath, filePath)
  } finally {
    await unlink(tempPath).catch(() => {})
  }
}
