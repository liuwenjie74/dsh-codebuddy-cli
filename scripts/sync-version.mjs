#!/usr/bin/env node
// 版本号单一来源同步器。
//
// 权威源只有一个：package.json 的 version 字段。
// 本脚本负责把它同步到两处运行时/客户端常量，以及 README 与两份迁移文档；
// 并在 --check 模式下做「全仓不得残留与当前版本不同的三段式版本字面量」硬校验。
//
// 用法：
//   node scripts/sync-version.mjs          写入
//   node scripts/sync-version.mjs --check  只校验，不一致 exit 1（CI 与发布脚本调用）
//
// 说明：CHANGELOG.md 的历史小节按约定保留旧版本号，故排除在扫描之外。

import { readFile, writeFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ACCOUNT_CLI_VERIFIED_VERSIONS } from '../lib/shared/cli-version.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isCliMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
const checkOnly = process.argv.includes('--check')
const errors = []

const rel = (p) => path.join(root, p)
const read = (p) => readFile(rel(p), 'utf8')
const write = (p, t) => writeFile(rel(p), t, 'utf8')

const pkg = JSON.parse(await read('package.json'))
const version = pkg.version
if (isCliMain && !/^\d+\.\d+\.\d+$/u.test(version)) {
  console.error(`package.json 的 version 非法：${version}`)
  process.exit(1)
}

// 依赖/引擎区间（^4.0.5、>=22.19.0 之类）不是插件版本，判据是紧邻的运算符。
const precededByComparator = (prefix) => /[~^><=]$/u.test(prefix.trimEnd())

// 严格 Markdown 围栏状态机：区分 ``` 与 ~~~，仅允许同字符且长度不少于开启长度的闭合行关闭围栏
export function isInsideMarkdownFence(text, index) {
  const before = text.slice(0, index).replace(/\r\n/gu, '\n')
  const lines = before.split('\n')
  // 最后一行是 index 所在行的前缀，若该行本身是围栏开头行也视作围栏语境
  let openChar = ''
  let openLen = 0
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!openChar) {
      const open = /^\s{0,3}(`{3,}|~{3,})/u.exec(line)
      if (open) {
        const marker = open[1]
        // 反引号围栏的 info string 不能包含反引号
        const rest = line.slice(open[0].length)
        if (marker[0] === '`' && rest.includes('`')) continue
        openChar = marker[0]
        openLen = marker.length
      }
    } else if (i < lines.length - 1) {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/u.exec(line)
      if (close && close[1][0] === openChar && close[1].length >= openLen) {
        openChar = ''
        openLen = 0
      }
    }
  }
  return openChar !== ''
}

// 判定文档中的三段式版本号是否属于插件自身上下文，避免误改示例命令、第三方软件或围栏代码块内容
export function isPluginDocContext(text, index, token) {
  const beforeAll = text.slice(0, index)
  // 使用严格围栏状态机跳过 Markdown 围栏代码块内部的文本（兼容 ``` 与 ~~~ 嵌套混用）
  if (isInsideMarkdownFence(text, index)) return false
  if (precededByComparator(beforeAll)) return false
  const lineStart = text.lastIndexOf('\n', index) + 1
  const lineEndRaw = text.indexOf('\n', index)
  const lineEnd = lineEndRaw >= 0 ? lineEndRaw : text.length
  const line = text.slice(lineStart, lineEnd)
  const localPrefix = text.slice(Math.max(lineStart, index - 48), index)
  if (/dsh-codebuddy-cli-$/u.test(localPrefix) || /\/releases\/(?:download|tag)\/v?$/u.test(localPrefix)) return true
  if (/(?:dsh-codebuddy-cli|@)v?$/u.test(localPrefix)) return true
  if (/\b(?:dsh-codebuddy-cli|supports DSH|show runtime|\[Download\b)\b/u.test(line)) return true
  if (/(?:安装与迁移|运行版本均为|\[下载|支持 DSH|Install and migrate)/u.test(line)) return true
  // 标题或首行显式带包版本号占位时同样同步
  if (/^#\s+.*$/u.test(line) && token) return true
  return false
}

async function main() {
// ---- 1. 版本常量：服务端（shared）与客户端源码/产物 ----
const constTargets = [
  ['lib/shared/version.js', /(export const PLUGIN_VERSION = ')([^']+)(')/u],
  ['src/client/00-header.js', /(\bconst PLUGIN_VERSION = ')([^']+)(')/u],
  ['lib/client.js', /(\bconst PLUGIN_VERSION = ')([^']+)(')/u],
]

for (const [file, pattern] of constTargets) {
  let text
  try {
    text = await read(file)
  } catch {
    errors.push(`${file}: 文件不存在`)
    continue
  }
  const found = text.match(pattern)
  if (!found) {
    errors.push(`${file}: 找不到版本常量声明`)
    continue
  }
  if (found[2] === version) continue
  if (checkOnly) {
    errors.push(`${file}: 常量 ${found[2]} 与 package.json 的 ${version} 不一致`)
    continue
  }
  await write(file, text.replace(pattern, `$1${version}$3`))
  console.log(`[sync] ${file}: ${found[2]} -> ${version}`)
}

// ---- 1b. package-lock.json 根包版本同步 ----
try {
  const lockRaw = await read('package-lock.json')
  const lockJson = JSON.parse(lockRaw)
  const lockChanged = lockJson.version !== version || (lockJson.packages?.[''] && lockJson.packages[''].version !== version)
  if (lockChanged) {
    if (checkOnly) {
      errors.push(`package-lock.json: 根版本 (${lockJson.version}) 与 package.json (${version}) 不一致`)
    } else {
      lockJson.version = version
      if (lockJson.packages?.['']) lockJson.packages[''].version = version
      await write('package-lock.json', `${JSON.stringify(lockJson, null, 2)}\n`)
      console.log(`[sync] package-lock.json: -> ${version}`)
    }
  }
} catch (error) {
  // 仅允许无 lockfile（ENOENT）场景跳过，JSON 损坏或写入权限异常必须显式报错
  if (error?.code !== 'ENOENT') {
    errors.push(`package-lock.json: 读取、解析或写入失败（${error?.message || String(error)}）`)
  }
}

// ---- 2. 文档里的版本与下载链接 ----
const docTargets = ['README.md', 'README.en.md', 'docs/安装与迁移.md', 'docs/MIGRATION.en.md']
// 从公共常量动态导入官方 CLI 核查版本，避免手工同步漂移；并保留上游协议 UA 版本白名单。
const UNRELATED_VERSIONS = new Set([
  ...ACCOUNT_CLI_VERIFIED_VERSIONS,
  // 显式保留已核查官方 CLI 2.191.3 版本号，防止发版扫描误报残留
  '2.191.3',
  // shared/quota-client.js 的设备授权 UA：这是冒充的官方客户端版本号，属协议数据；
  // 改掉会让授权与计费请求的指纹偏离官方客户端，可能直接被上游拒绝。
  '2.63.2'
])
const anyVersion = () => /(?<![A-Za-z0-9_.])v?[0-9]+[.][0-9]+[.][0-9]+(?=(?:\.tgz)?(?![A-Za-z0-9_.-]))/gu
const isPluginVersion = (token) => !UNRELATED_VERSIONS.has(token.replace(/^v/u, ''))

for (const file of docTargets) {
  let text
  try {
    text = await read(file)
  } catch {
    continue
  }
  // 只替换插件版本语境下的版本号；CLI 版本、ACP 版本与依赖区间原样保留。
  let replaced = ''
  let cursor = 0
  for (const found of text.matchAll(anyVersion())) {
    const token = found[0]
    if (!isPluginVersion(token)) continue
    if (!isPluginDocContext(text, found.index, token)) continue
    const next = token.startsWith('v') ? `v${version}` : version
    if (next === token) continue
    replaced += text.slice(cursor, found.index) + next
    cursor = found.index + token.length
  }
  replaced += text.slice(cursor)
  if (replaced === text) continue
  if (checkOnly) {
    errors.push(`${file}: 仍包含非当前版本号（应为 ${version}）`)
    continue
  }
  await write(file, replaced)
  console.log(`[sync] ${file}: 版本号已对齐 ${version}`)
}

// ---- 3. 残留旧版本字面量扫描 ----
// 逐字扫描只覆盖真正承载插件版本的位置。
// test/ 不在其列：测试里合法地存在与插件版本无关的夹具版本（伪 CLI 版本号、
// 版本解析用例里的伪造版本号等），逐字扫必然误报。测试侧的等价约束见下面 3b 的定向检查。
// 本脚本自身也不参与扫描（它含说明性文字与正则片段，见下方 self 判断），
// 否则会用自己的注释把自己判成残留。
const scanDirs = ['lib', 'src', 'scripts']
const scanFiles = ['README.md', 'README.en.md', 'package.json', 'cordis.patch.yml']
const skipNames = new Set(['CHANGELOG.md', 'package-lock.json'])
const textFile = /\.(?:m?js|cjs|json|md|ya?ml)$/u

async function walk(dir, out) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'releases') continue
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(p, out)
    else if (textFile.test(entry.name)) out.push(p)
  }
  return out
}

const candidates = []
for (const dir of scanDirs) await walk(rel(dir), candidates)
for (const file of scanFiles) candidates.push(rel(file))

const residual = []
const selfPath = path.resolve(fileURLToPath(import.meta.url))
for (const file of candidates) {
  if (skipNames.has(path.basename(file))) continue
  if (path.resolve(file) === selfPath) continue
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch {
    continue
  }
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    for (const found of line.matchAll(anyVersion())) {
      const token = found[0]
      const plain = token.replace(/^v/u, '')
      if (plain === version) continue
      if (UNRELATED_VERSIONS.has(plain)) continue
      // 依赖/引擎版本（^4.0.5、>=22.19.0 之类）不是插件版本。
      if (precededByComparator(line.slice(0, found.index))) continue
      residual.push(`${path.relative(root, file)}:${i + 1}: ${token}`)
    }
  }
}

if (residual.length > 0) {
  for (const line of residual) errors.push(`残留旧版本字面量 ${line}`)
}

// ---- 3b. 测试侧定向检查 ----
// 测试里可以出现与插件版本无关的夹具版本，但不允许把插件版本写死：
// 一切断言/夹具中的 pluginVersion 都必须引用 PLUGIN_VERSION 常量。
const literalPluginVersion = /pluginVersion\s*[:,]\s*(['"])(\d+\.\d+\.\d+)\1/gu
for (const file of await walk(rel('test'), [])) {
  if (!/\.(?:m?js)$/u.test(file)) continue
  const text = await readFile(file, 'utf8')
  for (const hit of text.matchAll(literalPluginVersion)) {
    const line = text.slice(0, hit.index).split('\n').length
    errors.push(`${path.relative(root, file)}:${line}: pluginVersion 写死为 '${hit[2]}'，请改用 PLUGIN_VERSION 常量`)
  }
}

if (errors.length > 0) {
  for (const e of errors) console.error(`[fail] ${e}`)
  process.exit(1)
}

console.log(checkOnly ? `[ok] 版本一致：${version}` : `[ok] 已同步到 ${version}`)
}

if (isCliMain) await main()
