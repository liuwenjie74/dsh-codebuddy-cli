#!/usr/bin/env node
// 前端单文件产物构建器：从 src/client/* 模块树 + locales/*.json 组装自包含的 lib/client.js。
//
// 背景：DSH 桌面插件前端要求单一自包含的 window.__ModuleLoader__.load({ id, factory }) 文件，
// 不依赖运行时 import；通过将 4,300+ 行源码拆分为 src/client/ 模块树并由本脚本零依赖拼接，
// 既保证开发可维护性，又维持产物与所有浏览器/vm 沙箱单测 100% 兼容。
//
// 用法：
//   node scripts/build-client.mjs          生成 lib/client.js（原子写盘）
//   node scripts/build-client.mjs --check  只校验 lib/client.js 与 src/client/* + locales/*.json 一致

import { readFile, writeFile, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renameWithRetry } from '../lib/shared/atomic-fs.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rel = (p) => path.join(root, p)
const checkOnly = process.argv.includes('--check')

// 模块拼接顺序（与工厂闭包内依赖关系一致）
export const CLIENT_PARTS = [
  'src/client/00-header.js',
  'src/client/10-helpers.js',
  'src/client/20-primitives.js',
  'src/client/30-feedback.js',
  'src/client/40-settings-page.js',
  'src/client/50-entry.js'
]

const LOCALE_GROUPS = {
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

const banner = (file) => '      // 由 ' + file + ' 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs'
const startMarker = (name) => `    // @locales-start:${name}`
const endMarker = (name) => `    // @locales-end:${name}`

function renderLocaleBlock(name, value, file) {
  const body = JSON.stringify(value, null, 2).split('\n').slice(1, -1).map((line) => '    ' + line)
  return [startMarker(name), '    const ' + name + ' = {', banner(file), ...body, '    }', endMarker(name)].join('\n')
}

async function renderLocaleGroup(groupName) {
  const entries = LOCALE_GROUPS[groupName]
  if (!entries) throw new Error(`未知词表插槽组：${groupName}`)
  const blocks = []
  for (const [name, file] of entries) {
    const value = JSON.parse(await readFile(rel(file), 'utf8'))
    blocks.push(renderLocaleBlock(name, value, file))
  }
  return blocks.join('\n')
}

export async function assembleClientBundle() {
  const renderedParts = []
  for (const partPath of CLIENT_PARTS) {
    let text = (await readFile(rel(partPath), 'utf8')).replace(/\r\n/gu, '\n')
    // 去掉文件末尾单个换行，避免拼接时产生多余空行
    if (text.endsWith('\n')) text = text.slice(0, -1)
    for (const groupName of Object.keys(LOCALE_GROUPS)) {
      const token = `    // @locales-blocks:${groupName}`
      if (text.includes(token)) {
        const rendered = await renderLocaleGroup(groupName)
        text = text.replace(token, () => rendered)
      }
    }
    renderedParts.push(text)
  }
  return renderedParts.join('\n') + '\n'
}

async function writeFileAtomic(filePath, content) {
  const tempPath = `${filePath}.${randomUUID().slice(0, 8)}.tmp`
  try {
    await writeFile(tempPath, content, { encoding: 'utf8', flag: 'wx' })
    await renameWithRetry(tempPath, filePath)
  } finally {
    await unlink(tempPath).catch(() => {})
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
if (isMain) {
  const assembled = await assembleClientBundle()
  const targetPath = rel('lib/client.js')
  let current = ''
  let eol = '\n'
  try {
    current = await readFile(targetPath, 'utf8')
    if (current.includes('\r\n')) eol = '\r\n'
  } catch { /* target may not exist yet */ }
  const normalizedTarget = eol === '\r\n' ? assembled.replace(/\n/gu, '\r\n') : assembled

  if (checkOnly) {
    if (current.replace(/\r\n/gu, '\n') !== assembled) {
      console.error('[fail] lib/client.js 与 src/client/* + locales/*.json 产物不一致，请运行 npm run build:client 后提交')
      process.exit(1)
    }
    console.log('[ok] lib/client.js 与 src/client/* 模块树产物完全一致')
  } else if (current === normalizedTarget) {
    console.log('[ok] lib/client.js 已是最新产物')
  } else {
    await writeFileAtomic(targetPath, normalizedTarget)
    console.log('[ok] 已从 src/client/* 模块树重建 lib/client.js')
  }
}
