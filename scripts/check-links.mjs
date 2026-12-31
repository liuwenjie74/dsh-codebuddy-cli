#!/usr/bin/env node
// 链接可达性检查。
//
//   1) Markdown 里的仓库内相对链接，目标文件必须存在（硬失败）；
//   2) 代码里指向本仓库的 GitHub blob/tree 链接，其路径必须存在于仓库（硬失败）；
//   3) 外部 http(s) 链接只记录不判失败——离线或网络抖动不该让 CI 变红。
//
// 动机：清理他人痕迹那一版发现 8 条死键（guideFull/guideFullUrl）与 2 份孤儿文档，
// 且国际侧会把 /docs/cn/ 改写成不存在的 /docs/intl/ 而无人察觉。这类问题会再长出来。
// 注：本文件说明文字刻意不携带版本号字面量——它自身在 scripts/ 扫描范围内，
// 写了就会被 scripts/sync-version.mjs 的残留扫描判成「旧版本字面量」（已经咬过一次）。

import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rel = (p) => path.join(root, p)
const errors = []
const external = new Set()

async function exists(target) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

async function walk(dir, acc = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return acc
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'releases') continue
    const target = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(target, acc)
    else if (entry.name.endsWith('.md')) acc.push(target)
  }
  return acc
}

// 剥离 Markdown 围栏代码块与行内代码片段，避免代码示例中的假链接触发误报
function stripMarkdownCode(markdownText) {
  const lines = markdownText.replace(/\r\n/gu, '\n').split('\n')
  const out = []
  let fence = null
  for (const line of lines) {
    const m = /^\s*(`{3,}|~{3,})/u.exec(line)
    if (m) {
      if (!fence) fence = m[1][0]
      else if (line.trimStart().startsWith(fence.repeat(3))) fence = null
      out.push('')
      continue
    }
    if (fence) {
      out.push('')
      continue
    }
    out.push(line.replace(/`[^`\n]+`/gu, ''))
  }
  return out.join('\n')
}

// 从 package.json 动态派生仓库 HTTPS 前缀，避免硬编码用户名与仓库名
async function deriveRepoMarker() {
  const pkg = JSON.parse(await readFile(rel('package.json'), 'utf8'))
  const raw = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || pkg.homepage || ''
  const normalized = String(raw)
    .trim()
    .replace(/^git\+/u, '')
    .replace(/#.*$/u, '')
    .replace(/\.git$/u, '')
    .replace(/\/+$/u, '')
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+$/u.test(normalized)) {
    throw new Error(`无法从 package.json 派生有效的 GitHub 仓库地址：${raw}`)
  }
  return `${normalized}/`
}

const markdown = [rel('README.md'), rel('README.en.md'), rel('CHANGELOG.md'), ...(await walk(rel('docs')))]
const marker = await deriveRepoMarker()

async function checkRepoUrlTail(sourceLabel, tail) {
  const parsed = /^(?:blob|tree)\/[^/]+\/(.+)$/u.exec(tail)
  if (!parsed) return false
  let clean
  try {
    clean = decodeURIComponent(parsed[1].split('#')[0].split('?')[0])
  } catch {
    errors.push(sourceLabel + ': 仓库内链接无法解码 -> ' + tail)
    return true
  }
  if (clean && !(await exists(rel(clean)))) errors.push(sourceLabel + ': 仓库内链接目标不存在 -> ' + tail)
  return true
}

for (const file of markdown) {
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch {
    errors.push(path.relative(root, file) + ': 文件不存在')
    continue
  }
  const scannable = stripMarkdownCode(text)
  for (const match of scannable.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu)) {
    const target = match[1]
    if (/^(?:https?:|mailto:|tel:|#)/u.test(target)) {
      // 匹配本仓库绝对 GitHub blob/tree URL 时同样校验本地文件存在性，不再作为普通外链跳过
      if (target.startsWith(marker)) {
        const checked = await checkRepoUrlTail(path.relative(root, file), target.slice(marker.length))
        if (checked) continue
      }
      if (/^https?:/u.test(target)) external.add(target)
      continue
    }
    let clean
    try {
      clean = decodeURIComponent(target.split('#')[0].split('?')[0])
    } catch {
      errors.push(path.relative(root, file) + ': 链接无法解码 -> ' + target)
      continue
    }
    if (!clean) continue
    if (!(await exists(path.resolve(path.dirname(file), clean)))) {
      errors.push(path.relative(root, file) + ': 相对链接目标不存在 -> ' + target)
    }
  }
}

async function walkExt(dir, exts, acc = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return acc
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'releases') continue
    const target = path.join(dir, entry.name)
    if (entry.isDirectory()) await walkExt(target, exts, acc)
    else if (exts.some((ext) => entry.name.endsWith(ext))) acc.push(target)
  }
  return acc
}

// 代码与语言包内指向本仓库的文档链接（覆盖 lib/client.js、lib/{cn,intl,shared}/*.js 与 locales/*.json）
const codeAndLocaleFiles = [
  ...(await walkExt(rel('lib'), ['.js'])),
  ...(await walkExt(rel('locales'), ['.json']))
]
const stopChars = new Set(["'", '"', '`', ')', ' ', '\n', '\r', '\t', '>', ']'])
for (const filePath of codeAndLocaleFiles) {
  const source = await readFile(filePath, 'utf8')
  const label = path.relative(root, filePath).replace(/\\/gu, '/')
  let index = source.indexOf(marker)
  while (index >= 0) {
    let end = index + marker.length
    while (end < source.length && !stopChars.has(source[end])) end += 1
    const tail = source.slice(index + marker.length, end)
    await checkRepoUrlTail(label, tail)
    index = source.indexOf(marker, end)
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error('[fail] ' + error)
  process.exit(1)
}
console.log('[ok] ' + markdown.length + ' 个 Markdown 文件的内部链接全部可达；' + codeAndLocaleFiles.length + ' 个代码与词表文件的仓库链接全部可达；外链 ' + external.size + ' 条仅记录')
