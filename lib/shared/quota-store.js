// Persistent storage for the quota binding of one account.
//
// Two kinds of record exist:
//   - source 'device': a refresh token obtained through the browser device
//     authorisation, plus the access token that came back with it and that token's
//     expiry. The access token is reused only while it is still valid, so opening the
//     page does not mint a new one (and ask for a new authorisation) every time; once
//     it expires the refresh token mints a replacement. The file stays owner-only
//     (0o600) and holds nothing the account itself did not already grant.
//   - source 'cli': the account's own CLI login already carries an access token, so
//     nothing secret is stored here at all -- only who the account is, which is
//     enough to show "this row was read from its own CLI login".
//
// Storage lives beside the account isolation root and uses the same hardening:
// directory 0o700, file 0o600, atomic tmp-then-rename write.
import { mkdir, readFile, lstat, writeFile, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { renameWithRetry } from './atomic-fs.js'

// 进程级按 (storeRoot, key) 维护设备授权令牌刷新互斥队列，防止签到/保活/查配额并发消费同一旋转 refreshToken
const REFRESH_LOCKS = new Map()

const KEY_SHAPE = /^[A-Za-z0-9._-]{1,80}$/u
const MAX_TOKEN = 8192
const MAX_FILE = 65536
const SOURCES = new Set(['cli', 'device'])

export function quotaDirectory(region = 'cn') {
  const base = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local'))
    : process.platform === 'darwin'
      ? path.join(homedir(), 'Library', 'Application Support')
      : (process.env.XDG_STATE_HOME || path.join(homedir(), '.local', 'state'))
  return path.join(base, 'dsh-codebuddy-cli-' + (region === 'intl' ? 'intl' : 'cn'), 'quota')
}

function sanitize(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = SOURCES.has(value.source) ? value.source : 'device'
  const refreshToken = typeof value.refreshToken === 'string' ? value.refreshToken.trim() : ''
  const accessToken = typeof value.accessToken === 'string' ? value.accessToken.trim() : ''
  if (refreshToken.length > MAX_TOKEN || accessToken.length > MAX_TOKEN) return null
  // A device authorisation without a refresh token is worthless; a CLI binding must
  // never carry a token, otherwise the file would hold a secret it does not need.
  if (source === 'device' && !refreshToken) return null
  if (source === 'cli' && (refreshToken || accessToken)) return null
  return {
    source,
    refreshToken: source === 'device' ? refreshToken : '',
    // The access token is kept only alongside a device grant, and only with its own
    // expiry: past that stamp it is ignored and the refresh token takes over. A CLI
    // binding stores no token at all.
    accessToken: source === 'device' ? accessToken : '',
    expiresAt: source === 'device' && Number.isSafeInteger(value.expiresAt) ? value.expiresAt : 0,
    uid: typeof value.uid === 'string' ? value.uid.trim().slice(0, 128) : '',
    nickname: typeof value.nickname === 'string' ? value.nickname.trim().slice(0, 64) : '',
    domain: typeof value.domain === 'string' ? value.domain.trim().slice(0, 120) : '',
    savedAt: Number.isSafeInteger(value.savedAt) ? value.savedAt : Date.now()
  }
}

async function rejectLinks(target) {
  try {
    const stat = await lstat(target)
    if (stat.isSymbolicLink()) throw new Error('symlink-not-allowed')
    return stat
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

export function createQuotaStore({ directory = quotaDirectory() } = {}) {
  const root = path.resolve(directory)
  // 按 key 串行化磁盘写/删，防止并发令牌刷新产生 Lost Update
  const writeQueues = new Map()
  const serializeKey = (key, work) => {
    const prev = writeQueues.get(key) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(work)
    writeQueues.set(key, next)
    next.finally(() => { if (writeQueues.get(key) === next) writeQueues.delete(key) })
    return next
  }
  const fileFor = key => {
    const name = String(key ?? '')
    if (!KEY_SHAPE.test(name) || name.includes('..')) throw new Error('QUOTA_STORE_INVALID_KEY')
    const resolved = path.join(root, name + '.json')
    if (path.dirname(resolved) !== root) throw new Error('QUOTA_STORE_INVALID_KEY')
    return resolved
  }

  async function read(key) {
    const file = fileFor(key)
    try {
      await rejectLinks(root)
      const stat = await rejectLinks(file)
      if (!stat || !stat.isFile() || stat.size > MAX_FILE) return null
      const parsed = JSON.parse(await readFile(file, 'utf8'))
      return sanitize(parsed)
    } catch (error) {
      if (error?.code === 'ENOENT' || error instanceof SyntaxError) return null
      return null
    }
  }

  async function write(key, value) {
    const record = sanitize(value)
    if (!record) throw new Error('QUOTA_STORE_INVALID')
    const file = fileFor(key)
    return serializeKey(String(key), async () => {
      await mkdir(root, { recursive: true, mode: 0o700 })
      await rejectLinks(root)
      const temporary = path.join(root, 'quota-' + randomUUID() + '.tmp')
      try {
        await writeFile(temporary, JSON.stringify(record), { mode: 0o600, flag: 'wx' })
        await renameWithRetry(temporary, file)
      } finally { await unlink(temporary).catch(() => {}) }
      return true
    })
  }

  // 支持可选 CAS 校验（expectedRefreshToken）：仅当磁盘仍是触发 401 的旧 refreshToken 时才清除，防止误删并发刚写盘的新令牌
  async function clear(key, { expectedRefreshToken = '' } = {}) {
    const name = String(key ?? '')
    return serializeKey(name, async () => {
      await rejectLinks(root)
      const file = fileFor(key)
      if (expectedRefreshToken) {
        const current = await read(key)
        if (!current) return true
        if (current.refreshToken && current.refreshToken !== expectedRefreshToken) {
          return false
        }
      }
      try {
        await unlink(file)
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
      return true
    })
  }

  // 跨流程串行化同账号设备授权令牌刷新，避免签到、保活与配额读取并发请求重复消费旋转 refreshToken
  function refreshWithLock(key, work) {
    const lockKey = `${process.platform === 'win32' ? root.toLowerCase() : root}|${String(key ?? '')}`
    const prev = REFRESH_LOCKS.get(lockKey) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(work)
    REFRESH_LOCKS.set(lockKey, next)
    next.finally(() => { if (REFRESH_LOCKS.get(lockKey) === next) REFRESH_LOCKS.delete(lockKey) })
    return next
  }

  async function describe(key) {
    const record = await read(key)
    // The token itself never leaves this module: callers only learn that a binding
    // exists, where it came from, for which account and when it was stored.
    return record
      ? { authorized: true, source: record.source, uid: record.uid, nickname: record.nickname, domain: record.domain, savedAt: record.savedAt }
      : { authorized: false }
  }

  return { directory: root, read, write, clear, describe, refreshWithLock }
}
