#!/usr/bin/env node
// 一条命令发版。CI 侧由 .github/workflows/release.yml 承担同等校验。
//
// 用法：
//   node scripts/release.mjs <X.Y.Z>                  正式发布（本地提交并推 tag，Release 由 CI 自动创建上传）
//   node scripts/release.mjs <X.Y.Z> --wait-ci        正式发布并轮询等待 GitHub Release 与双重资产就绪
//   node scripts/release.mjs <X.Y.Z> --local-release  强制由本机直传 GitHub Release（仅无 CI 应急场景）
//   node scripts/release.mjs <X.Y.Z> --dry-run        只演练：不写文件、不打包、不提交、不推送
//   node scripts/release.mjs <X.Y.Z> --yes            保留开关（本脚本不交互，默认即执行）
//
// 设计约束（每条都对应此前发布时真实踩过的坑）：
//   1. 版本只认 package.json；其余位置由 scripts/sync-version.mjs 派生并校验，
//      之所以需要它，是因为版本号曾散落在十几个文件里、漏改一处测试就红。
//   2. tag 一律用「显式 lease 值」推送，绝不 -f，也绝不先 fetch --tags --force
//      （先 fetch 会刷新本地追踪值，导致 --force-with-lease 报 stale info 而失败）。
//   3. 发布是否成功只以服务端资产的 size + digest 判定。releases/download/... 直连
//      成功与否只记录不阻塞，并明确标注「本机链路不可达 != 资产缺失」。
//   4. 凭据只在内存里用：从 git credential fill 临时读取，不落文件、不打印。

import { readFile, writeFile, readdir, mkdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import crossSpawn from 'cross-spawn'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { changelogSection } from './changelog-section.mjs'
import { discoverTestFiles } from './run-tests.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rel = (p) => path.join(root, p)
const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const localRelease = argv.includes('--local-release')
const waitCi = argv.includes('--wait-ci')
const target = argv.find((a) => !/^-/u.test(a))
const GITHUB_API_TIMEOUT_MS = 30000
const GITHUB_UPLOAD_TIMEOUT_MS = 120000
const GIT_CREDENTIAL_TIMEOUT_MS = 10000
const RELEASE_ALLOWED_PATHS = new Set([
  'package.json',
  'package-lock.json',
  'lib/client.js',
  'lib/shared/version.js',
  'releases/SHA256SUMS.txt',
  'CHANGELOG.md',
  'README.md',
  'README.en.md',
])
const RELEASE_ALLOWED_PREFIXES = ['docs/', 'src/client/']

function isAllowedReleasePath(filePath) {
  const normalized = filePath.replace(/\\/gu, '/').replace(/^"|"$/gu, '')
  return RELEASE_ALLOWED_PATHS.has(normalized) || RELEASE_ALLOWED_PREFIXES.some((prefix) => normalized.startsWith(prefix))
}

const log = (m) => console.log(m)
const warn = (m) => console.log(`[warn] ${m}`)
let index = 0
const step = (title) => { index += 1; log(`\n=== step ${index}: ${title}`) }
const fail = (m) => { console.error(`\n[fail] ${m}`); process.exit(1) }

function run(cmd, args, opts = {}) {
  const { useCrossSpawn = false, input = undefined, allowFail = false } = opts
  const runner = useCrossSpawn ? crossSpawn.sync : spawnSync
  const res = runner(cmd, args, { cwd: root, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 })
  const out = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim()
  if (res.status !== 0 && !allowFail) {
    if (out) console.error(out)
    fail(`${cmd} ${args.join(' ')} 失败（exit=${res.status}）\n复现：cd "${root}" && ${cmd} ${args.join(' ')}`)
  }
  return { status: res.status, out }
}

// 关闭 quotePath 避免含中文的文件路径（如 docs/安装与迁移.md）被 git 输出八进制转义
const git = (args, opts) => run('git', ['-c', 'core.quotePath=false', ...args], opts)
const node = (args, opts) => run(process.execPath, args, opts)

function readToken({ optional = false } = {}) {
  const res = spawnSync('git', ['credential', 'fill'], {
    cwd: root,
    encoding: 'utf8',
    timeout: GIT_CREDENTIAL_TIMEOUT_MS,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    input: 'protocol=https\nhost=github.com\n\n',
  })
  const line = (res.stdout ?? '').split(/\r?\n/u).find((l) => l.startsWith('password='))
  const token = line ? line.slice('password='.length).trim() : ''
  if (!token && !optional) fail('未能从 git credential 取到 GitHub 凭据（或读取超时）；请先确认本机已登录 GitHub（不打印凭据）')
  return token
}

async function walkFiles(dir, acc = []) {
  let entries
  try { entries = await readdir(dir, { withFileTypes: true }) } catch { return acc }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'releases') continue
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) await walkFiles(p, acc)
    else acc.push(p)
  }
  return acc
}

if (!target || !/^\d+\.\d+\.\d+$/u.test(target)) {
  fail('用法：node scripts/release.mjs <X.Y.Z> [--dry-run] [--wait-ci] [--local-release] [--yes]')
}

const pkgPath = rel('package.json')
const pkgText = await readFile(pkgPath, 'utf8')
const pkg = JSON.parse(pkgText)
const previous = pkg.version
log(`当前版本 ${previous} -> 目标版本 ${target}${dryRun ? '（dry-run：不产生任何副作用）' : ''}`)
if (previous === target) warn(`package.json 已经是 ${target}，本次不发 bump，只重跑打包与发布`)

// 在任何写文件/提交/推送前先校验 CHANGELOG 小节，避免漏写导致半途失败留下脏 tag
const releaseBody = await changelogSection(target)
if (!releaseBody) fail(`CHANGELOG.md 中没有 ${target} 的小节，Release 正文无法生成`)

if (!dryRun) {
  const status = git(['status', '--porcelain']).out
  if (status) fail(`工作区不干净，先提交或清理后再发布：\n${status}`)
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).out.trim()
  if (branch !== 'main') fail(`当前分支是 ${branch}，请切到 main 再发布`)
}

// ---- 0. 只读前置门禁（不修改工作区，避免失败后遗留脏 package.json） ----
step('只读前置门禁（语法检查 / 构建与词表一致性 / Lint / 打包演练）')
const preCheckFiles = [
  ...(await walkFiles(rel('lib'))),
  ...(await walkFiles(rel('scripts'))),
  ...(await walkFiles(rel('test'))),
].filter((f) => /\.(?:[mc]?js)$/u.test(f))
for (const file of preCheckFiles) node(['--check', file])
node(['scripts/build-client.mjs', '--check'])
node(['scripts/build-client-locales.mjs', '--check'])
node(['scripts/check-locales.mjs'])
node(['scripts/check-links.mjs'])
run('npm', ['run', 'lint'], { useCrossSpawn: true })
run('npm', ['pack', '--dry-run'], { useCrossSpawn: true })
log(`[ok] 只读前置门禁通过（${preCheckFiles.length} 个源码文件）`)

// ---- 1. bump ----
step('bump package.json')
if (previous === target) log('[skip] 版本未变化')
else if (dryRun) log(`[dry-run] 会把 package.json 的 version 改为 ${target}`)
else {
  // 仅精确替换 package.json 顶层缩进（2 空格）的 "version" 字段，防止误伤嵌套字段
  const nextPkgText = pkgText.replace(/^(\s{2}"version"\s*:\s*")[^"]+(")/mu, `$1${target}$2`)
  if (nextPkgText === pkgText || JSON.parse(nextPkgText).version !== target) {
    fail('未能精确定位 package.json 顶层 version 字段，已中止 bump')
  }
  await writeFile(pkgPath, nextPkgText, 'utf8')
  log(`[ok] package.json -> ${target}`)
}

// ---- 2. 版本同步与校验 ----
step('同步派生版本号并校验')
if (dryRun) {
  if (previous === target) node(['scripts/sync-version.mjs', '--check'])
  else warn('[dry-run] 跳过版本校验：package.json 尚未 bump，派生常量仍是旧值')
  log('[dry-run] 实际发布时会执行 sync-version + sync-version --check')
} else {
  node(['scripts/sync-version.mjs'])
  node(['scripts/sync-version.mjs', '--check'])
  log('[ok] 版本号一致')
}

// ---- 3. 语法复核（仅针对 bump 与 sync-version 修改的 JS 文件，避免重复扫描全仓） ----
step('node --check 变更文件语法复核')
const changedJsFiles = ['lib/shared/version.js', 'lib/client.js'].map((f) => rel(f))
for (const file of changedJsFiles) node(['--check', file])
log(`[ok] ${changedJsFiles.length} 个同步派生 JS 文件语法复核通过`)

// ---- 4. 全量回归（统一复用 run-tests.mjs 的递归发现规则） ----
step('全量回归（cn / intl / root）')
const testFiles = (await discoverTestFiles()).map((f) => rel(f))
if (testFiles.length === 0) fail('test/ 下没有找到任何 *.test.js')
node(['--test', '--test-timeout=60000', ...testFiles])
log(`[ok] ${testFiles.length} 个测试文件通过`)

// ---- 4b. 版本同步后前端产物与链接复核 ----
step('前端产物与链接复核（模块化构建、生成块、仓库内链接）')
node(['scripts/build-client.mjs', '--check'])
node(['scripts/build-client-locales.mjs', '--check'])
node(['scripts/check-links.mjs'])
log('[ok] 前端产物与链接复核通过')

// ---- 5. 打包 ----
const tgzName = `${pkg.name}-${target}.tgz`
const tgzPath = rel(`releases/${tgzName}`)
step('npm pack')
if (dryRun) log(`[dry-run] 会产出 releases/${tgzName}`)
else {
  await mkdir(rel('releases'), { recursive: true })
  // 使用 --pack-destination 直接输出到 releases/，避免根目录残留与跨分区 rename 失败
  run('npm', ['pack', '--pack-destination', 'releases'], { useCrossSpawn: true })
  log(`[ok] releases/${tgzName}`)
  // 友好提示清理本地堆积的旧版本 .tgz 安装包（已被 .gitignore 忽略，不影响仓库体积）
  try {
    const oldPackages = (await readdir(rel('releases'))).filter((f) => f.endsWith('.tgz') && f !== tgzName)
    if (oldPackages.length > 5) {
      log(`[hint] 本地 releases/ 目录已保留 ${oldPackages.length} 个旧版本 .tgz 安装包，可按需手动清理节省磁盘空间`)
    }
  } catch {}
}

// ---- 6. 校验值与清单 ----
step('计算 SHA-256 并更新 releases/SHA256SUMS.txt')
let localSha = ''
if (dryRun) {
  try {
    const bytes = await readFile(tgzPath)
    log(`[dry-run] 现有包 ${bytes.length} bytes sha256=${createHash('sha256').update(bytes).digest('hex')}`)
  } catch {
    log('[dry-run] 现有包不存在，跳过校验值计算')
  }
} else {
  const bytes = await readFile(tgzPath)
  const info = await stat(tgzPath)
  localSha = createHash('sha256').update(bytes).digest('hex')
  const sumsPath = rel('releases/SHA256SUMS.txt')
  let sums = ''
  try { sums = await readFile(sumsPath, 'utf8') } catch { sums = '' }
  // 按第二列文件名精确去重，避免 includes() 误删包含子串的其他版本条目
  const kept = sums.split(/\r?\n/u).filter((line) => {
    const trimmed = line.trim()
    if (!trimmed) return false
    const parts = trimmed.split(/\s+/u)
    return parts[parts.length - 1] !== tgzName
  })
  kept.push(`${localSha}  ${tgzName}`)
  await writeFile(sumsPath, `${kept.join('\n')}\n`, 'utf8')
  log(`[ok] ${tgzName} ${info.size} bytes sha256=${localSha}`)
}

// ---- 7. 提交与推送 ----
step('提交并推送 main')
if (dryRun) log(`[dry-run] 会按白名单暂存发布文件，做单次提交「release: ${target}」并推送 origin/main`)
else {
  const changedLines = git(['status', '--porcelain']).out.split(/\r?\n/u).filter(Boolean)
  // 兼容 run() 对首行 .trim() 去除前导空格，按状态码前缀正则提取真实路径
  const changedPaths = changedLines
    .map((line) => line.replace(/^\s*[MARCUD?!]{1,2}\s+/u, '').trim())
    .map((entry) => (entry.includes(' -> ') ? entry.split(' -> ').at(-1).trim() : entry))
    .filter(Boolean)
  const unexpected = changedPaths.filter((p) => !isAllowedReleasePath(p))
  if (unexpected.length > 0) {
    fail(`检测到发布白名单之外的未预期改动，已拒绝提交：\n${unexpected.join('\n')}`)
  }
  if (changedPaths.length > 0) {
    git(['add', '--', ...changedPaths])
    git(['commit', '-m', `release: ${target}`, '-m', '由 scripts/release.mjs 生成：版本同步、打包、校验值与 Release 资产一致。'])
  } else {
    warn('没有需要提交的改动（工作区已被前面步骤覆盖）')
  }
  git(['push', 'origin', 'main'])
  log('[ok] main 已推送')
}

// ---- 8. tag（显式 lease） ----
const tag = `v${target}`
const tagPushStartedAt = Date.now()
step(`打 tag ${tag} 并推送（显式 lease，不使用 -f）`)
if (dryRun) log(`[dry-run] 会把 ${tag} 指向 HEAD 并推送`)
else {
  // 注解 tag 的 ref 指向 tag 对象，peel（^{}）后才是指向的提交。
  // ls-remote 对注解 tag 会同时给出两行，必须分别用：
  //   ref 原值  -> 用作 --force-with-lease 的期望值（lease 比的是 ref 本身）
  //   peel 值   -> 用作「是否已指向 HEAD」的判定依据
  // 早先只用 ref 原值判定，导致 tag 明明推成功了却报「仍不同步」并中断发布。
  const remoteTag = () => {
    const ls = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`], { allowFail: true })
    const shas = new Map()
    for (const line of ls.out.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean)) {
      const [sha, ref] = line.split(/\s+/u)
      if (sha && ref) shas.set(ref, sha)
    }
    const raw = shas.get(`refs/tags/${tag}`) ?? ''
    const peeled = shas.get(`refs/tags/${tag}^{}`) ?? ''
    return { raw, peeled, commit: peeled || raw }
  }

  const head = git(['rev-parse', 'HEAD']).out.trim()
  const before = remoteTag()
  git(['tag', '-f', tag, '-m', `release ${target}`])
  if (!before.raw) {
    git(['push', 'origin', `refs/tags/${tag}`])
  } else if (before.commit === head) {
    log(`[ok] 远端 ${tag} 已指向 HEAD（${head}），跳过重复推送`)
  } else {
    log(`[info] 远端 ${tag} 当前 tag 对象 ${before.raw}，指向提交 ${before.commit || '(未知)'}`)
    git(['push', `--force-with-lease=refs/tags/${tag}:${before.raw}`, 'origin', `refs/tags/${tag}`])
  }
  const after = remoteTag()
  const localCommit = git(['rev-parse', `${tag}^{commit}`], { allowFail: true }).out.trim()
  log(`[info] 远端 ${tag}: tag 对象 ${after.raw || '(空)'} / 指向提交 ${after.commit || '(空)'}；本地 ${tag} -> ${localCommit || '(空)'}；本地 HEAD ${head}`)
  if (!after.raw) fail(`tag ${tag} 推送后远端仍不存在`)
  if (after.commit !== head) fail(`tag 推送后仍不同步：远端指向 ${after.commit || '(未知)'}，期望 ${head}`)
  if (localCommit && localCommit !== head) fail(`本地 ${tag} 指向 ${localCommit}，与 HEAD ${head} 不一致`)
  log(`[ok] ${tag} -> ${head}（已用 peel 值校验）`)
}

// ---- 9. Release 与资产 ----
const repoMatch = /github\.com[/:]([^/]+)\/([^/.]+)/u.exec(pkg.repository?.url ?? '')
if (!repoMatch) fail('package.json 的 repository.url 解析不出 owner/repo')
const [, owner, repo] = repoMatch

async function api(url, init = {}, token = '') {
  const res = await fetch(url, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(GITHUB_API_TIMEOUT_MS),
    headers: {
      accept: 'application/vnd.github+json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'user-agent': 'dsh-release-script',
      'x-github-api-version': '2022-11-28',
      ...(init.headers ?? {}),
    },
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { json = null }
  return { status: res.status, json, text }
}

const sumsName = `SHA256SUMS-${target}.txt`
step('创建 GitHub Release 并上传资产')
if (dryRun) {
  log(localRelease
    ? `[dry-run] --local-release 模式：会以 CHANGELOG 的 ${target} 小节创建 Release 并由本机上传资产`
    : waitCi
      ? `[dry-run] --wait-ci 模式：推送 tag ${tag} 后由 release.yml 创建 Release，并轮询等待 ${tgzName} 与 ${sumsName} 就绪`
      : `[dry-run] 默认模式：推送 tag ${tag} 后交由 .github/workflows/release.yml 自动创建 Release 并上传 ${tgzName}`)
} else if (!localRelease) {
  log(`[ok] tag ${tag} 已推送；GitHub Release 与 ${tgzName} 资产上传交由 CI (.github/workflows/release.yml) 单一链路执行，避免双端竞态。`)
  log(`查看流水线：https://github.com/${owner}/${repo}/actions`)
} else {
  const token = readToken()
  const body = releaseBody
  const existing = await api(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${tag}`, {}, token)
  let release = existing.status === 200 ? existing.json : null
  if (!release) {
    const created = await api(`https://api.github.com/repos/${owner}/${repo}/releases`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tag_name: tag, name: tag, body, draft: false, prerelease: false }),
    }, token)
    if (created.status !== 201) fail(`创建 Release 失败：${created.status} ${created.text.slice(0, 400)}`)
    release = created.json
    log(`[ok] Release ${release.id} 已创建（正文 ${body.length} 字节）`)
  } else {
    const updated = await api(`https://api.github.com/repos/${owner}/${repo}/releases/${release.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: tag, body }),
    }, token)
    if (updated.status !== 200) fail(`更新已有 Release ${release.id} 正文失败：${updated.status} ${updated.text.slice(0, 400)}`)
    release = updated.json
    log(`[ok] 复用已有 Release ${release.id} 并同步更新正文（${body.length} 字节）`)
  }

  // 逐个资产带重试上传：避免先批量删除全部旧资产导致网络抖动后留下缺资产半成品 Release
  const uploadAsset = async (assetName, contentType, payload) => {
    const existing = (release.assets ?? []).find((a) => a.name === assetName)
    let lastErr = ''
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (existing && attempt === 1) {
        const del = await api(`https://api.github.com/repos/${owner}/${repo}/releases/assets/${existing.id}`, { method: 'DELETE' }, token)
        if (del.status !== 204 && del.status !== 404) {
          fail(`删除同名旧资产 ${existing.id}（${assetName}）失败：${del.status} ${del.text.slice(0, 200)}`)
        }
        log(`[ok] 替换同名旧资产 ${existing.id}（${assetName}）`)
      }
      try {
        const res = await fetch(`https://uploads.github.com/repos/${owner}/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(assetName)}`, {
          method: 'POST',
          signal: AbortSignal.timeout(GITHUB_UPLOAD_TIMEOUT_MS),
          headers: { authorization: `Bearer ${token}`, 'content-type': contentType, 'user-agent': 'dsh-release-script' },
          body: payload,
        })
        const resText = await res.text()
        if (res.status === 201) return
        lastErr = `${res.status} ${resText.slice(0, 400)}`
        if (res.status === 422 && attempt < 3) {
          const ref = await api(`https://api.github.com/repos/${owner}/${repo}/releases/${release.id}`, {}, token)
          const dup = (ref.json?.assets ?? []).find((a) => a.name === assetName)
          if (dup) await api(`https://api.github.com/repos/${owner}/${repo}/releases/assets/${dup.id}`, { method: 'DELETE' }, token)
        } else if (res.status < 500 && res.status !== 429) {
          break
        }
      } catch (err) {
        lastErr = String(err?.message || err)
      }
      if (attempt < 3) {
        warn(`上传 ${assetName} 第 ${attempt} 次失败（${lastErr}），${attempt * 2}s 后重试…`)
        await new Promise((r) => setTimeout(r, attempt * 2000))
      }
    }
    fail(`上传资产 ${assetName} 失败：${lastErr}`)
  }

  const bytes = await readFile(tgzPath)
  await uploadAsset(tgzName, 'application/octet-stream', bytes)
  log(`[ok] 资产已上传（${bytes.length} bytes）`)

  const sha = localSha || createHash('sha256').update(bytes).digest('hex')
  const sumsBody = Buffer.from(`${sha}  ${tgzName}\n`, 'utf8')
  await uploadAsset(sumsName, 'text/plain; charset=utf-8', sumsBody)
  log(`[ok] 校验清单已上传（${sumsName}）`)
}

// ---- 10. 自校验 ----
step('自校验：以服务端 size + digest 为判定依据')
if (dryRun) {
  log('[dry-run] 跳过远端校验')
} else if (!localRelease && !waitCi) {
  log('[skip] Release 由 CI 异步构建上传；如需等待并校验资产，可追加 --wait-ci 参数')
} else if (!localRelease && waitCi) {
  const token = readToken({ optional: true }) || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || ''
  const waitStartedAt = tagPushStartedAt || Date.now()
  const deadline = Date.now() + 300_000
  const bytes = await readFile(tgzPath)
  const expectedSha = localSha || createHash('sha256').update(bytes).digest('hex')
  const expectedSumsBytes = Buffer.from(`${expectedSha}  ${tgzName}\n`, 'utf8')
  const expectedSumsSha = createHash('sha256').update(expectedSumsBytes).digest('hex')
  const expectedSumsSize = expectedSumsBytes.length
  let readyRelease = null
  let tgzAsset = null
  let sumsAsset = null
  log(`[wait] 正在轮询 GitHub Release ${tag}（最多等待 300s）…`)
  while (Date.now() < deadline) {
    const detail = await api(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${tag}`, {}, token).catch(() => ({ status: 0, json: null }))
    if (detail.status === 200 && detail.json) {
      const assets = detail.json.assets ?? []
      tgzAsset = assets.find((a) => {
        if (a.name !== tgzName || a.state !== 'uploaded') return false
        if (typeof a.digest === 'string') return a.digest === `sha256:${expectedSha}`
        const updatedAt = Date.parse(a.updated_at || '')
        // GitHub API updated_at 仅精确到秒，向下取整避免同秒资产被毫秒位误拒
        return Number.isFinite(updatedAt) && updatedAt >= Math.floor(waitStartedAt / 1000) * 1000
      })
      sumsAsset = assets.find((a) => {
        if (a.name !== sumsName || a.state !== 'uploaded') return false
        if (typeof a.digest === 'string') return a.digest === `sha256:${expectedSumsSha}`
        const updatedAt = Date.parse(a.updated_at || '')
        return Number.isFinite(updatedAt) && updatedAt >= Math.floor(waitStartedAt / 1000) * 1000
      })
      if (tgzAsset && sumsAsset) {
        readyRelease = detail.json
        break
      }
    }
    await new Promise((r) => setTimeout(r, 5000))
  }
  if (!readyRelease || !tgzAsset || !sumsAsset) {
    fail(`等待 CI Release ${tag} 超时（300s 内未同时检测到 ${tgzName} 与 ${sumsName}）`)
  }
  log(`[ok] Release 就绪：${readyRelease.html_url || `https://github.com/${owner}/${repo}/releases/tag/${tag}`}`)
  log(`服务端 tgz:  size=${tgzAsset.size} digest=${tgzAsset.digest ?? '(none)'}`)
  log(`服务端 sums: size=${sumsAsset.size} digest=${sumsAsset.digest ?? '(none)'}`)
  if (tgzAsset.size !== bytes.length) fail(`服务端 ${tgzName} 大小（${tgzAsset.size}）与本地（${bytes.length}）不一致`)
  if (typeof tgzAsset.digest === 'string' && tgzAsset.digest !== `sha256:${expectedSha}`) {
    fail(`服务端 ${tgzName} digest（${tgzAsset.digest}）与本地 SHA-256（sha256:${expectedSha}）不一致`)
  }
  if (sumsAsset.size !== expectedSumsSize) {
    fail(`服务端 ${sumsName} 大小（${sumsAsset.size}）与预期（${expectedSumsSize}）不一致`)
  }
  if (typeof sumsAsset.digest === 'string' && sumsAsset.digest !== `sha256:${expectedSumsSha}`) {
    fail(`服务端 ${sumsName} digest（${sumsAsset.digest}）与预期 SHA-256（sha256:${expectedSumsSha}）不一致`)
  }
  log('[ok] CI Release 双资产大小与 SHA-256 校验通过')
} else {
  const token = readToken()
  const detail = await api(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${tag}`, {}, token)
  if (detail.status !== 200) fail(`读取 Release 失败：${detail.status}`)
  const assets = detail.json.assets ?? []
  const asset = assets.find((a) => a.name === tgzName)
  if (!asset) fail(`Release 中找不到刚上传的资产 ${tgzName}`)
  const sumsAsset = assets.find((a) => a.name === sumsName)
  if (!sumsAsset) fail(`Release 中找不到校验清单资产 ${sumsName}`)
  const bytes = await readFile(tgzPath)
  const sha = createHash('sha256').update(bytes).digest('hex')
  const expectedSumsBytes = Buffer.from(`${sha}  ${tgzName}\n`, 'utf8')
  const expectedSumsSha = createHash('sha256').update(expectedSumsBytes).digest('hex')
  log(`服务端 tgz:  size=${asset.size} digest=${asset.digest ?? '(none)'}`)
  log(`服务端 sums: size=${sumsAsset.size} digest=${sumsAsset.digest ?? '(none)'}`)
  log(`本地包:      size=${bytes.length} sha256=${sha}`)
  if (asset.size !== bytes.length) fail(`服务端 ${tgzName} 大小与本地不一致`)
  if (typeof asset.digest === 'string') {
    if (asset.digest !== `sha256:${sha}`) fail(`服务端 ${tgzName} digest 与本地 SHA-256 不一致`)
    log(`[ok] ${tgzName} digest 与本地 SHA-256 完全一致`)
  } else {
    warn('服务端未返回 digest，仅按大小判定（请用浏览器打开 Release 页再确认一次）')
  }
  if (sumsAsset.size !== expectedSumsBytes.length) fail(`服务端 ${sumsName} 大小（${sumsAsset.size}）与预期（${expectedSumsBytes.length}）不一致`)
  if (typeof sumsAsset.digest === 'string' && sumsAsset.digest !== `sha256:${expectedSumsSha}`) {
    fail(`服务端 ${sumsName} digest（${sumsAsset.digest}）与预期 SHA-256（sha256:${expectedSumsSha}）不一致`)
  }
  log(`[ok] ${sumsName} 核验通过`)

  const url = `https://github.com/${owner}/${repo}/releases/download/${tag}/${tgzName}`
  const probe = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) })
    .then((r) => ({ ok: r.ok, status: r.status }))
    .catch((e) => ({ ok: false, status: 0, error: e.message }))
  if (probe.ok) log(`[ok] 下载链接 200：${url}`)
  else {
    warn(`下载链接在本机不可达（status=${probe.status}${probe.error ? `, ${probe.error}` : ''}）：${url}`)
    warn('这只说明本机到 github.com 下载域的链路问题，不等于资产缺失；资产正确性已由上面的 digest 判定。')
  }
}

log(`\n=== done: ${tag}${dryRun ? '（dry-run，未做真实发布）' : ' 已发布'}`)
log(`安装：dsh plugin --profile desktop add "https://github.com/${owner}/${repo}/releases/download/${tag}/${tgzName}"`)
