#!/usr/bin/env node
// 统一递归测试发现与运行器：与 scripts/release.mjs 发现规则保持一致，
// 自动涵盖 test/ 下任意层级目录的 *.test.js（防止新建 test/shared/*.test.js 等子目录用例被漏跑）。

import { readdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKIP_DIRS = new Set(['node_modules', '.git', 'fixtures'])

export async function discoverTestFiles(dir = path.join(root, 'test'), acc = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return acc
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await discoverTestFiles(full, acc)
    } else if (entry.isFile() && entry.name.endsWith('.test.js')) {
      acc.push(path.relative(root, full).replace(/\\/gu, '/'))
    }
  }
  return acc
}

const isCliMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
if (isCliMain) {
  const args = process.argv.slice(2)
  const files = await discoverTestFiles()
  if (files.length === 0) {
    console.error('[fail] test/ 目录下未发现任何 *.test.js 文件')
    process.exit(1)
  }
  if (args.includes('--list')) {
    console.log(files.join('\n'))
    process.exit(0)
  }
  const res = spawnSync(process.execPath, ['--test', '--test-timeout=60000', ...args, ...files], {
    cwd: root,
    stdio: 'inherit'
  })
  if (res.error) {
    console.error(`[fail] 启动测试运行器失败：${res.error.message}`)
    process.exit(1)
  }
  process.exit(res.status ?? 1)
}
