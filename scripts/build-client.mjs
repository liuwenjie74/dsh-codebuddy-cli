#!/usr/bin/env node
// 前端单文件产物构建器：从 src/client/* 模块树 + locales/*.json 组装自包含的 lib/client.js。
//
// 背景：DSH 桌面插件前端要求单一自包含的 window.__ModuleLoader__.load({ id, factory }) 文件，
// 不依赖运行时 import；通过将源码拆分为 src/client/ 模块树并由本脚本零依赖拼接，
// 既保证开发可维护性，又维持产物与所有浏览器/vm 沙箱单测 100% 兼容。
//
// 用法：
//   node scripts/build-client.mjs          生成 lib/client.js（原子写盘）
//   node scripts/build-client.mjs --check  只校验 lib/client.js 与 src/client/* + locales/*.json 一致

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CLIENT_PARTS,
  CLIENT_STYLE_PARTS,
  LOCALE_GROUPS,
  rel,
  renderLocaleGroup,
  renderRedactBlock,
  renderStyleBlock,
  writeFileAtomic
} from './client-build-shared.mjs'
import { ACCOUNT_CLI_VERSION } from '../lib/shared/cli-version.js'

export { CLIENT_PARTS, CLIENT_STYLE_PARTS }

const checkOnly = process.argv.includes('--check')

export async function assembleClientBundle() {
  const renderedParts = []
  for (const partPath of CLIENT_PARTS) {
    let text = (await readFile(rel(partPath), 'utf8')).replace(/\r\n/gu, '\n')
    // 去掉文件末尾单个换行，避免拼接时产生多余空行
    if (text.endsWith('\n')) text = text.slice(0, -1)
    const styleToken = '    // @styles-block'
    if (text.includes(styleToken)) {
      const renderedStyle = await renderStyleBlock()
      text = text.replace(styleToken, () => renderedStyle)
    }
    const cliVersionToken = '    // @cli-version-block'
    if (text.includes(cliVersionToken)) {
      // 由 lib/shared/cli-version.js 单源派生，避免重复注释增大产物与漂移
      text = text.replace(cliVersionToken, () => `    const ACCOUNT_CLI_VERSION = ${JSON.stringify(ACCOUNT_CLI_VERSION)}`)
    }
    const redactToken = '      // @redact-block'
    if (text.includes(redactToken)) {
      const renderedRedact = await renderRedactBlock()
      text = text.replace(redactToken, () => renderedRedact)
    }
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
