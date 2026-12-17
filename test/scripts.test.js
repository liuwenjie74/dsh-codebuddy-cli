import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { changelogSection } from '../scripts/changelog-section.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')

test('scripts: changelogSection 精确匹配目标版本且支持 v 前缀，不误匹配子串版本', async () => {
  const sec300 = await changelogSection('3.0.0')
  assert.ok(sec300 && sec300.includes('前端视觉体系与信息架构全面重设计'))
  const secV300 = await changelogSection('v3.0.0')
  assert.equal(secV300, sec300)
  const sec241 = await changelogSection('2.4.1', path.join(ROOT, 'docs/CHANGELOG-archive.md'))
  assert.ok(sec241 && sec241.includes('前端 UI/UX 全面升级'))
  const missing = await changelogSection('99.99.99')
  assert.equal(missing, '')
})

test('scripts: release.mjs --dry-run 在缺失 CHANGELOG 小节时前置失败退出', () => {
  const res = spawnSync(process.execPath, ['scripts/release.mjs', '99.99.99', '--dry-run'], {
    cwd: ROOT,
    encoding: 'utf8'
  })
  assert.notEqual(res.status, 0)
  assert.match(`${res.stdout}${res.stderr}`, /CHANGELOG\.md 中没有 99\.99\.99 的小节/u)
})

test('scripts: sync-version.mjs --check 校验通过', () => {
  const res = spawnSync(process.execPath, ['scripts/sync-version.mjs', '--check'], {
    cwd: ROOT,
    encoding: 'utf8'
  })
  assert.equal(res.status, 0, res.stderr || res.stdout)
})
