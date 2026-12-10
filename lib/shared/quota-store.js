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
import { mkdir, open, readFile, lstat, writeFile, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFileWithRetry, renameWithRetry } from './atomic-fs.js'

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
  // 拒绝包含控制字符（如 CR/LF）的异常令牌，防止破坏上游 HTTP 请求头边界
  if (/[\x00-\x1f\x7f]/u.test(refreshToken) || /[\x00-\x1f\x7f]/u.test(accessToken)) return null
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

export function createQuotaStore({ directory = quotaDirectory(), lockMaxAttempts = 60 } = {}) {
  const root = path.resolve(directory)
  // 按 key 串行化磁盘写/删，防止并发令牌刷新产生 Lost Update（Windows 归一化大小写避免同名文件不互斥）
  const writeQueues = new Map()
  const normalizeKey = (key) => (process.platform === 'win32' ? String(key ?? '').toLowerCase() : String(key ?? ''))
  const serializeKey = (key, work) => {
    const queueKey = normalizeKey(key)
    const prev = writeQueues.get(queueKey) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(work)
    writeQueues.set(queueKey, next)
    next.finally(() => { if (writeQueues.get(queueKey) === next) writeQueues.delete(queueKey) }).catch(() => {})
    return next
  }
  const fileFor = key => {
    const name = String(key ?? '')
    if (!KEY_SHAPE.test(name) || name.includes('..')) throw new Error('QUOTA_STORE_INVALID_KEY')
    const resolved = path.join(root, name + '.json')
    if (path.dirname(resolved) !== root) throw new Error('QUOTA_STORE_INVALID_KEY')
    return resolved
  }

  async function readInternal(key, { strict = false } = {}) {
    const file = fileFor(key)
    try {
      await rejectLinks(root)
      const stat = await rejectLinks(file)
      if (!stat || !stat.isFile() || stat.size > MAX_FILE) return null
      const parsed = JSON.parse(await readFileWithRetry(file, 'utf8'))
      return sanitize(parsed)
    } catch (error) {
      if (error?.code === 'ENOENT' || error instanceof SyntaxError) return null
      if (strict) throw error
      return null
    }
  }

  async function read(key) {
    return readInternal(key, { strict: false })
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
        const current = await readInternal(key, { strict: true })
        if (!current) return true
        if (current.refreshToken !== expectedRefreshToken) {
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

  async function acquireRefreshLock(lockFile) {
    const token = randomUUID()
    const STALE_MS = 30000
    const MAX_ATTEMPTS = Number.isInteger(lockMaxAttempts) && lockMaxAttempts > 0 ? lockMaxAttempts : 60
    let delayMs = 40
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      try {
        const handle = await open(lockFile, 'wx', 0o600)
        try {
          await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now(), token }))
        } catch (writeErr) {
          await handle.close().catch(() => {})
          await unlink(lockFile).catch(() => {})
          throw writeErr
        }
        await handle.close().catch(() => {})
        return async () => {
          try {
            const st = await lstat(lockFile)
            if (st.isSymbolicLink() || !st.isFile()) return
            const parsed = JSON.parse(await readFile(lockFile, 'utf8'))
            if (parsed?.token === token) await unlink(lockFile).catch(() => {})
          } catch {}
        }
      } catch (err) {
        if (err?.code !== 'EEXIST') return null
        try {
          const [st, raw] = await Promise.all([lstat(lockFile), readFile(lockFile, 'utf8').catch(() => '')])
          let isStale = Date.now() - st.mtimeMs > STALE_MS
          if (!isStale && raw) {
            try {
              const info = JSON.parse(raw)
              if (Number.isInteger(info?.createdAt) && Date.now() - info.createdAt > STALE_MS) isStale = true
              if (Number.isInteger(info?.pid) && info.pid > 0 && info.pid !== process.pid) {
                try { process.kill(info.pid, 0) } catch (e) { if (e?.code === 'ESRCH') isStale = true }
              }
            } catch {}
          }
          if (!st.isSymbolicLink() && isStale) {
            const stale = `${lockFile}.stale-${randomUUID()}`
            await renameWithRetry(lockFile, stale)
            await unlink(stale).catch(() => {})
            continue
          }
        } catch {}
        // 指数退避封顶 500ms（累计约 8–10 秒），覆盖慢网令牌刷新避免超时降级并发双花
        const waitMs = Math.min(500, delayMs) + Math.floor(Math.random() * 40)
        delayMs = Math.min(500, Math.round(delayMs * 1.4))
        await new Promise((resolve) => setTimeout(resolve, waitMs))
      }
    }
    return null
  }

  // 跨流程串行化同账号设备授权令牌刷新，避免签到、保活与配额读取并发请求重复消费旋转 refreshToken
  function refreshWithLock(key, work) {
    const normKey = normalizeKey(key)
    const safeName = normKey.replace(/[^A-Za-z0-9._-]/gu, '_') || 'default'
    const lockKey = `${process.platform === 'win32' ? root.toLowerCase() : root}|${normKey}`
    const prev = REFRESH_LOCKS.get(lockKey) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(async () => {
      let releaseDiskLock = null
      try {
        await mkdir(root, { recursive: true, mode: 0o700 })
        await rejectLinks(root)
        releaseDiskLock = await acquireRefreshLock(path.join(root, `.refresh-${safeName}.lock`))
      } catch (err) {
        // 符号链接安全异常不得静默吞掉，必须直接中断刷新
        if (err?.message === 'symlink-not-allowed') throw err
      }
      if (!releaseDiskLock) {
        const err = new Error('quota-lock-busy')
        err.code = 'quota-lock-busy'
        throw err
      }
      try {
        return await work()
      } finally {
        await releaseDiskLock()
      }
    })
    REFRESH_LOCKS.set(lockKey, next)
    next.finally(() => { if (REFRESH_LOCKS.get(lockKey) === next) REFRESH_LOCKS.delete(lockKey) }).catch(() => {})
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

  return { directory: root, read, readStrict: (key) => readInternal(key, { strict: true }), write, clear, describe, refreshWithLock }
}
