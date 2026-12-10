// Read-only reader for the official CLI's on-disk login record.
//
// The CLI keeps one plaintext JSON record per signed-in product under
// <home>/AppData/Local/CodeBuddyExtension/Data/Public/auth/*.info. This module only
// reads it: the access token is reused for a billing read while it is still valid,
// and the refresh token is never returned at all -- rotating it here could sign the
// user out of the CLI itself, so an expired access token means "sign in again".
//
// A file that carries an encrypted envelope ($wbEncrypted, written by the desktop
// app rather than the npm CLI) is reported as encrypted so the caller can fall back
// to the device authorisation instead of guessing.
import { readdir, lstat, writeFile, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { readFileWithRetry, renameWithRetry } from './atomic-fs.js'

const MAX_FILE = 262144
const MAX_TOKEN = 8192
const EXPIRY_SKEW_MS = 60 * 1000
const REGION_DOMAIN = {
  cn: /(?:^|\.)(?:codebuddy\.cn|workbuddy\.cn)$/u,
  intl: /(?:^|\.)(?:workbuddy\.ai|codebuddy\.ai)$/u
}

export function cliAuthDirectory({ home = '', platform = process.platform } = {}) {
  if (home) {
    const base = platform === 'win32' ? path.join(home, 'AppData', 'Local') : path.join(home, '.local', 'share')
    return path.join(base, 'CodeBuddyExtension', 'Data', 'Public', 'auth')
  }
  const base = platform === 'win32'
    ? (process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local'))
    : (process.env.XDG_DATA_HOME || path.join(homedir(), '.local', 'share'))
  return path.join(base, 'CodeBuddyExtension', 'Data', 'Public', 'auth')
}

function text(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}

// 统一解析 expiresAt（支持有限正数及纯数字字符串），兼容秒级（< 1e12）与毫秒级 epoch
function parseExpiresAtMs(raw) {
  let num = 0
  if (typeof raw === 'number') {
    num = Number.isFinite(raw) && raw > 0 ? raw : 0
  } else if (typeof raw === 'string' && /^\s*\d+(?:\.\d+)?\s*$/u.test(raw)) {
    const parsed = Number(raw)
    num = Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  }
  if (num <= 0) return 0
  return num < 1e12 ? Math.round(num * 1000) : Math.round(num)
}

// 检查 auth 目录及其全部 4 层归属父目录（auth/Public/Data/CodeBuddyExtension）是否存在符号链接
async function assertSafeAuthDirectory(directory) {
  const resolved = path.resolve(directory)
  const p1 = path.dirname(resolved)
  const p2 = path.dirname(p1)
  const p3 = path.dirname(p2)
  const checkPoints = [resolved, p1, p2, p3]
  for (const target of checkPoints) {
    if (!target || target === path.parse(target).root) continue
    try {
      const st = await lstat(target)
      if (st.isSymbolicLink()) return { ok: false, code: 'CLI_CREDENTIAL_UNSAFE' }
    } catch (err) {
      if (err?.code === 'ENOENT') continue
      return { ok: false, code: 'CLI_CREDENTIAL_UNREADABLE' }
    }
  }
  return { ok: true }
}

async function readCandidate(directory, name) {
  const file = path.join(directory, name)
  // The CLI drops a <file>.logged-out marker when the user signs out; the record
  // itself stays on disk, so the marker is the only reliable signal.
  try {
    await lstat(`${file}.logged-out`)
    return null
  } catch (error) { if (error.code !== 'ENOENT') return null }
  let stat
  try { stat = await lstat(file) } catch { return null }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_FILE) return null
  let parsed
  try { parsed = JSON.parse(await readFileWithRetry(file, 'utf8')) } catch { return null }
  const account = parsed && typeof parsed.account === 'object' && parsed.account ? parsed.account : {}
  const auth = parsed && typeof parsed.auth === 'object' && parsed.auth ? parsed.auth : {}
  const rawToken = auth.accessToken
  const encrypted = !!rawToken && typeof rawToken === 'object'
  const accessToken = typeof rawToken === 'string' ? rawToken.trim() : ''
  if (!encrypted && (!accessToken || accessToken.length > MAX_TOKEN)) return null
  const expiresAt = parseExpiresAtMs(auth.expiresAt)
  return {
    file: name,
    uid: text(account.uid, 128),
    nickname: text(account.nickname, 64),
    domain: text(auth.domain, 120).toLowerCase(),
    expiresAt,
    accessToken: encrypted ? '' : accessToken,
    encrypted
  }
}

// Returns the shape the UI needs. `present` means "a login record exists", which is
// independent of whether its token can still be used.
export async function inspectCliCredential({ home = '', region = 'cn', now = Date.now(), platform = process.platform, localOnly = false } = {}) {
  const directory = cliAuthDirectory({ home, platform })
  const dirCheck = await assertSafeAuthDirectory(directory)
  if (!dirCheck.ok) return { present: false, code: dirCheck.code }
  let entries
  try { entries = await readdir(directory, { withFileTypes: true }) }
  catch (error) {
    if (error.code === 'ENOENT') return { present: false, code: 'CLI_CREDENTIAL_MISSING' }
    return { present: false, code: 'CLI_CREDENTIAL_UNREADABLE' }
  }
  const candidates = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.info')) continue
    const item = await readCandidate(directory, entry.name)
    if (item) candidates.push(item)
  }
  if (candidates.length === 0) return { present: false, code: 'CLI_CREDENTIAL_MISSING' }
  // Usability first, then region. An unreadable record (an encrypted envelope written
  // by the desktop app) must never hide a readable one just because it sits in the
  // region being asked for -- that made the page claim "no sign-in record" while a
  // plaintext record sat next to it. A readable record belonging to the *other*
  // region is reported by name and its token withheld: one region's credit read must
  // never answer for the other account. A record without a domain is accepted for
  // either region because the international build has been seen to omit it.
  const matcher = REGION_DOMAIN[region] ?? REGION_DOMAIN.cn
  // The machine-wide default CLI login is a single record and either region can own
  // it, so a caller that speaks for exactly one region passes localOnly: a record
  // from the other region is then not even considered. Cross-region reporting used to
  // print the international account's nickname and domain inside the China panel,
  // which is the one thing localOnly exists to prevent.
  // 机器级共享默认目录（localOnly: true）绝不认领无 domain 的模糊记录，防止双区并存时跨区借用或外泄凭据
  const pool = localOnly ? candidates.filter(item => Boolean(item.domain) && matcher.test(item.domain)) : candidates
  if (pool.length === 0) return { present: false, code: 'CLI_CREDENTIAL_MISSING' }
  const isUnexpired = item => !(item.expiresAt > 0 && now >= item.expiresAt - EXPIRY_SKEW_MS)
  // 统一按有效期降序排列，避免同区多 .info 文件共存时依赖无序 readdir 结果
  const byNewest = (list) => [...list].sort((a, b) => (b.expiresAt || 0) - (a.expiresAt || 0))
  const sortedPool = byNewest(pool)
  const readable = sortedPool.filter(item => !item.encrypted && item.accessToken)
  // Freshness outranks region: an expired record in this region must not hide a
  // readable, still-valid record belonging to the other one. Region only decides
  // between records that are equally fresh, so a foreign token is still never used
  // for this region's credits -- it is merely reported as foreign.
  const freshReadable = readable.filter(isUnexpired)
  const isExactRegion = (item) => Boolean(item.domain) && matcher.test(item.domain)
  // 严格按「本区精确域名 > 无 domain 模糊记录 > 其他有效记录」排序，避免无 domain 旧文件抢占同区有效凭据
  const chosen = freshReadable.find(isExactRegion)
    ?? freshReadable.find(item => !item.domain)
    ?? freshReadable[0]
    ?? readable.find(isExactRegion)
    ?? readable.find(item => !item.domain)
    ?? readable[0]
    ?? sortedPool.find(isExactRegion)
    ?? sortedPool.find(item => !item.domain)
    ?? sortedPool[0]
  const foreign = !!chosen.domain && !matcher.test(chosen.domain)
  if (chosen.encrypted) {
    return { present: true, uid: chosen.uid, nickname: chosen.nickname, domain: chosen.domain, expiresAt: chosen.expiresAt, encrypted: true, file: chosen.file, foreignRegion: foreign, accessToken: '', code: 'CLI_CREDENTIAL_ENCRYPTED' }
  }
  const base = {
    present: true,
    uid: chosen.uid,
    nickname: chosen.nickname,
    domain: chosen.domain,
    expiresAt: chosen.expiresAt,
    encrypted: false,
    file: chosen.file,
    foreignRegion: foreign,
    // The access token is what a billing read needs; the refresh token is never part
    // of this shape, and a record from the other region yields no token at all.
    accessToken: foreign ? '' : chosen.accessToken
  }
  if (foreign) return { ...base, code: 'CLI_CREDENTIAL_FOREIGN_REGION' }
  if (!chosen.accessToken) return { ...base, code: 'CLI_CREDENTIAL_MISSING' }
  if (chosen.expiresAt > 0 && now >= chosen.expiresAt - EXPIRY_SKEW_MS) return { ...base, code: 'CLI_CREDENTIAL_EXPIRED' }
  return { ...base, code: '' }
}

export const CLI_CREDENTIAL_CODES = Object.freeze(['CLI_CREDENTIAL_MISSING', 'CLI_CREDENTIAL_UNREADABLE', 'CLI_CREDENTIAL_UNSAFE', 'CLI_CREDENTIAL_ENCRYPTED', 'CLI_CREDENTIAL_FOREIGN_REGION', 'CLI_CREDENTIAL_EXPIRED'])

// Opt-in atomic refresh for plaintext CLI .info files.
// Never touches encrypted ($wbEncrypted) desktop records, symlinks, logged-out files,
// or records belonging to the other region. Uses two-phase snapshot comparison so a
// concurrent refresh by the official CLI is never overwritten by a stale response,
// and preserves the original expiresAt unit (epoch ms vs epoch s).
const IN_FLIGHT_REFRESH = new Map()

export async function refreshCliCredentialFile({
  home = '',
  region = 'cn',
  platform = process.platform,
  localOnly = false,
  refreshFn,
  now = Date.now()
} = {}) {
  if (typeof refreshFn !== 'function') return { ok: false, code: 'CLI_REFRESH_INVALID', message: 'refreshFn is required' }
  const directory = cliAuthDirectory({ home, platform })
  const dirCheck = await assertSafeAuthDirectory(directory)
  if (!dirCheck.ok) return { ok: false, code: dirCheck.code, message: 'unsafe credential directory' }
  let entries
  try { entries = await readdir(directory, { withFileTypes: true }) }
  catch (error) {
    return { ok: false, code: error?.code === 'ENOENT' ? 'CLI_CREDENTIAL_MISSING' : 'CLI_CREDENTIAL_UNREADABLE' }
  }
  const matcher = REGION_DOMAIN[region] ?? REGION_DOMAIN.cn
  const candidates = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.info')) continue
    const file = path.join(directory, entry.name)
    try { await lstat(`${file}.logged-out`); continue } catch (e) { if (e.code !== 'ENOENT') continue }
    let stat
    try { stat = await lstat(file) } catch { continue }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_FILE) continue
    let parsed
    try { parsed = JSON.parse(await readFileWithRetry(file, 'utf8')) } catch { continue }
    const auth = parsed && typeof parsed.auth === 'object' && parsed.auth ? parsed.auth : null
    if (!auth) continue
    const rawAccess = auth.accessToken
    const rawRefresh = auth.refreshToken
    if (typeof rawAccess !== 'string' || typeof rawRefresh !== 'string') continue
    const accessToken = rawAccess.trim()
    const refreshToken = rawRefresh.trim()
    if (!accessToken || !refreshToken || accessToken.length > MAX_TOKEN || refreshToken.length > MAX_TOKEN) continue
    const domain = text(auth.domain, 120).toLowerCase()
    if (domain && !matcher.test(domain)) continue
    const rawExp = Number(auth.expiresAt) || 0
    const expMs = parseExpiresAtMs(auth.expiresAt)
    candidates.push({
      file,
      name: entry.name,
      stat,
      parsed,
      accessToken,
      refreshToken,
      domain,
      domainMatched: Boolean(domain && matcher.test(domain)),
      unexpired: !(expMs > 0 && now >= expMs - EXPIRY_SKEW_MS),
      expiresAt: rawExp,
      expMs
    })
  }
  // localOnly 默认目录仅接受明确匹配当前区域域名的凭据，防止把未知归属的 refreshToken 发往错误区域端点
  const pool = localOnly
    ? candidates.filter((c) => c.domainMatched)
    : candidates
  pool.sort((a, b) => {
    if (a.domainMatched !== b.domainMatched) return a.domainMatched ? -1 : 1
    if (a.unexpired !== b.unexpired) return a.unexpired ? -1 : 1
    return (b.expMs || 0) - (a.expMs || 0)
  })
  const target = pool[0] ?? null
  if (!target) return { ok: false, code: 'CLI_CREDENTIAL_NOT_REFRESHABLE', message: 'no plaintext refreshable CLI credential found for region' }

  // 进程内按规范化文件路径合并并发续期（Windows 下忽略大小写差异），避免重复消费旋转 refreshToken 或后写覆盖前写
  const refreshKey = platform === 'win32' ? path.resolve(target.file).toLowerCase() : path.resolve(target.file)
  const existingRefresh = IN_FLIGHT_REFRESH.get(refreshKey)
  if (existingRefresh) return existingRefresh

  const work = (async () => {
  let refreshed
  try {
    refreshed = await refreshFn({ region, refreshToken: target.refreshToken })
  } catch (err) {
    return { ok: false, code: 'CLI_REFRESH_FAILED', message: err?.message ? String(err.message).slice(0, 120) : 'refresh failed' }
  }
  const nextAccessToken = typeof refreshed?.accessToken === 'string' ? refreshed.accessToken.trim() : ''
  const nextRefreshToken = typeof refreshed?.refreshToken === 'string' ? refreshed.refreshToken.trim() : ''
  if (!refreshed || !refreshed.ok || !nextAccessToken || nextAccessToken.length > MAX_TOKEN) {
    return { ok: false, code: refreshed?.code || 'CLI_REFRESH_FAILED', message: refreshed?.message || 'refresh failed', status: refreshed?.status }
  }
  if (refreshed.refreshToken !== undefined && refreshed.refreshToken !== '' && (!nextRefreshToken || nextRefreshToken.length > MAX_TOKEN)) {
    return { ok: false, code: 'CLI_REFRESH_FAILED', message: 'invalid refreshToken returned by upstream' }
  }

  // Two-phase check: 网络续期返回后复检目录与目标文件均未被替换为符号链接，阻断 TOCTOU 窗口
  const preWriteDirCheck = await assertSafeAuthDirectory(directory)
  if (!preWriteDirCheck.ok) return { ok: false, code: preWriteDirCheck.code, message: 'unsafe credential directory before write' }
  try {
    const loggedOutStat = await lstat(`${target.file}.logged-out`)
    if (loggedOutStat) return { ok: true, skipped: true, reason: 'logged_out', file: target.name }
  } catch (err) {
    if (err?.code !== 'ENOENT') return { ok: false, code: 'CLI_CREDENTIAL_UNSAFE', message: 'failed to verify logged-out marker' }
  }
  let latestRaw
  try {
    const latestStat = await lstat(target.file)
    if (!latestStat.isFile() || latestStat.isSymbolicLink() || latestStat.size > MAX_FILE) {
      return { ok: false, code: 'CLI_CREDENTIAL_UNSAFE', message: 'credential file changed unsafely' }
    }
    latestRaw = JSON.parse(await readFileWithRetry(target.file, 'utf8'))
  } catch {
    return { ok: false, code: 'CLI_CREDENTIAL_UNREADABLE', message: 'failed to re-read credential file' }
  }
  const latestAuth = latestRaw && typeof latestRaw.auth === 'object' && latestRaw.auth ? latestRaw.auth : null
  if (!latestAuth || String(latestAuth.accessToken ?? '').trim() !== target.accessToken || String(latestAuth.refreshToken ?? '').trim() !== target.refreshToken) {
    return { ok: true, skipped: true, reason: 'concurrently_updated', file: target.name }
  }

  // 磁盘保留原文件时间戳单位（秒 < 1e12 / 毫秒 >= 1e12），返回值统一使用毫秒级以符合上层展示契约
  const origExp = Number(latestAuth.expiresAt) || 0
  let nextExpiresAt = origExp
  let returnExpiresAtMs = parseExpiresAtMs(latestAuth.expiresAt)
  const refreshedExpMs = parseExpiresAtMs(refreshed.expiresAt)
  if (refreshedExpMs > 0) {
    returnExpiresAtMs = refreshedExpMs
    nextExpiresAt = origExp > 0 && origExp < 1e12 ? Math.round(refreshedExpMs / 1000) : refreshedExpMs
  }
  const merged = {
    ...latestRaw,
    auth: {
      ...latestAuth,
      accessToken: nextAccessToken,
      ...(nextRefreshToken ? { refreshToken: nextRefreshToken } : {}),
      ...(nextExpiresAt > 0 ? { expiresAt: nextExpiresAt } : {})
    }
  }
  const tmpFile = `${target.file}.${randomUUID()}.tmp`
  try {
    await writeFile(tmpFile, JSON.stringify(merged, null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await renameWithRetry(tmpFile, target.file, { attempts: 4, baseDelayMs: 40 })
  } catch (err) {
    try { await unlink(tmpFile) } catch { /* ignore */ }
    // 脱敏写盘错误，避免向外透出包含用户目录完整路径的底层异常消息
    return { ok: false, code: 'CLI_CREDENTIAL_WRITE_FAILED', message: err?.code ? `write failed (${err.code})` : 'write failed' }
  }
  return { ok: true, skipped: false, file: target.name, expiresAt: returnExpiresAtMs, rotated: Boolean(nextRefreshToken && nextRefreshToken !== target.refreshToken), at: now }
  })()
  IN_FLIGHT_REFRESH.set(refreshKey, work)
  try {
    return await work
  } finally {
    if (IN_FLIGHT_REFRESH.get(refreshKey) === work) IN_FLIGHT_REFRESH.delete(refreshKey)
  }
}
