#!/usr/bin/env node
// locales/*.json 与 lib/client.js 内联词表区块的同步器。
//
// 背景：lib/client.js 是 window.__ModuleLoader__.load({ factory }) 的自包含单文件，运行时不能 import JSON；
// 测试也直接把它当源码字符串跑（vm.runInContext(readFile(...))）。
// 因此词表以 locales/*.json 为唯一手写来源，由本脚本生成内联区块，产物仍是单文件、零 import。
//
// 用法：
//   node scripts/build-client-locales.mjs --from-client  把 client.js 现有区块导出成 JSON（迁移用，通常只跑一次）
//   node scripts/build-client-locales.mjs                由 JSON 重建 client.js 的词表区块
//   node scripts/build-client-locales.mjs --check        只校验区块与 JSON 是否一致（CI 与发布脚本用）

import { readFile, mkdir } from 'node:fs/promises'
import {
  LOCALE_BLOCKS,
  rel,
  startMarker,
  endMarker,
  valueOfLocaleText,
  renderLocaleBlock,
  writeFileAtomic
} from './client-build-shared.mjs'

const CLIENT = 'lib/client.js'
const args = process.argv.slice(2)
const mode = args.includes('--from-client') ? 'from' : args.includes('--check') ? 'check' : 'write'
const errors = []

function locate(lines, name) {
  // 优先匹配显式起止边界标记，彻底消除对 4 空格缩进的脆弱假设
  const markedStart = lines.findIndex((line) => line.trim() === startMarker(name).trim())
  if (markedStart >= 0) {
    const markedEnd = lines.findIndex((line, idx) => idx > markedStart && line.trim() === endMarker(name).trim())
    if (markedEnd > markedStart) {
      try {
        const value = valueOfLocaleText(lines.slice(markedStart + 1, markedEnd).join('\n'))
        if (value && typeof value === 'object' && !Array.isArray(value)) return { start: markedStart, end: markedEnd, value }
      } catch {
        return null
      }
    }
    return null
  }
  // 兼容尚未写入显式边界标记的旧版文件，按声明行回退定位
  const startText = '    const ' + name + ' = {'
  const start = lines.findIndex((line) => line.trimEnd() === startText)
  if (start < 0) return null
  for (let end = start + 1; end < lines.length; end += 1) {
    if (lines[end].trimEnd() !== '    }') continue
    try {
      const value = valueOfLocaleText(lines.slice(start, end + 1).join('\n'))
      if (value && typeof value === 'object' && !Array.isArray(value)) return { start, end, value }
    } catch {
      // 该候选行不是对象结尾（例如字符串里出现的花括号），继续向后找
    }
  }
  return null
}

const clientText = await readFile(rel(CLIENT), 'utf8')
const eol = clientText.includes('\r\n') ? '\r\n' : '\n'
const lines = clientText.replace(/\r\n/gu, '\n').split('\n')

if (mode === 'from') {
  await mkdir(rel('locales'), { recursive: true })
  for (const [name, file] of LOCALE_BLOCKS) {
    const found = locate(lines, name)
    if (!found) {
      errors.push(CLIENT + ': 找不到 ' + name + ' 区块')
      continue
    }
    await writeFileAtomic(rel(file), JSON.stringify(found.value, null, 2) + '\n')
    console.log('[ok] ' + name + ' -> ' + file + '（' + Object.keys(found.value).length + ' 个键）')
  }
} else {
  const edits = []
  for (const [name, file] of LOCALE_BLOCKS) {
    const found = locate(lines, name)
    if (!found) {
      errors.push(CLIENT + ': 找不到 ' + name + ' 区块')
      continue
    }
    let value
    try {
      value = JSON.parse(await readFile(rel(file), 'utf8'))
    } catch (error) {
      errors.push(file + ': 读取或解析失败（' + error.message + '）')
      continue
    }
    const rendered = renderLocaleBlock(name, value, file)
    let roundTrip
    try {
      roundTrip = valueOfLocaleText(rendered.join('\n'))
    } catch (error) {
      errors.push(name + ': 生成结果无法被解析（' + error.message + '）')
      continue
    }
    if (JSON.stringify(roundTrip) !== JSON.stringify(value)) errors.push(name + ': 生成结果与 ' + file + ' 不一致（键序或转义被改变）')
    edits.push({ name, start: found.start, end: found.end, rendered })
  }

  if (errors.length === 0) {
    if (mode === 'check') {
      for (const edit of edits) {
        const current = lines.slice(edit.start, edit.end + 1).join('\n')
        if (current !== edit.rendered.join('\n')) {
          errors.push(CLIENT + ': ' + edit.name + ' 区块与 locales JSON 不一致，请运行 node scripts/build-client-locales.mjs 后提交')
        }
      }
    } else {
      const out = [...lines]
      for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
        out.splice(edit.start, edit.end - edit.start + 1, ...edit.rendered)
      }
      const next = out.join(eol)
      if (next === clientText) {
        console.log('[ok] ' + CLIENT + ' 的词表区块已是最新')
      } else {
        await writeFileAtomic(rel(CLIENT), next)
        console.log('[ok] ' + CLIENT + ' 的词表区块已按 locales/*.json 重建')
      }
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error('[fail] ' + error)
  process.exit(1)
}
console.log('[ok] 词表区块与 locales/*.json 一致')
