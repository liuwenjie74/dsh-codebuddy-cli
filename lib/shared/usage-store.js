// Local persistent usage history store (per region, metadata-only, zero prompt/response text).
// Appends one compact JSON line per completed/failed CLI call to usage-history.jsonl,
// rolls off entries older than RETENTION_DAYS (90 days) or beyond MAX_RECORDS (50000),
// and serves multi-dimensional queries (today / 24h / 7d / 30d / custom + model filter).
import { appendFile, lstat, mkdir, unlink, writeFile } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { RETRYABLE_FS_CODES, renameWithRetry } from './atomic-fs.js'

const RETENTION_DAYS = 90
const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000
const MAX_RECORDS = 50000
const MAX_FILE_BYTES = 16 * 1024 * 1024
const COMPACT_MAX_BYTES = 14 * 1024 * 1024
const COMPACT_AFTER_APPENDS = 500
const RECENT_LIMIT = 50

const VALID_RANGES = new Set(['today', '24h', '7d', '30d', 'custom', 'all'])

function baseDataDir() {
  return process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local'))
    : process.platform === 'darwin'
      ? path.join(homedir(), 'Library', 'Application Support')
      : (process.env.XDG_STATE_HOME || path.join(homedir(), '.local', 'state'))
}

export function usageDirectory(region = 'cn') {
  const folder = region === 'intl' ? 'dsh-codebuddy-cli-intl' : 'dsh-codebuddy-cli-cn'
  return path.join(baseDataDir(), folder, 'usage')
}

function legacyCnUsageFile() {
  return path.join(baseDataDir(), 'dsh-codebuddy-cli', 'usage', 'usage-history.jsonl')
}

function lowerBoundAt(list, targetAt) {
  let lo = 0, hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid].at < targetAt) lo = mid + 1
    else hi = mid
  }
  return lo
}

function upperBoundAt(list, targetAt) {
  let lo = 0, hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid].at <= targetAt) lo = mid + 1
    else hi = mid
  }
  return lo
}

function nonNegInt(v) {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

function cleanStr(v, max = 128) {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function sanitizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null
  const at = Number(raw.at)
  if (!Number.isFinite(at) || at <= 0) return null
  const state = raw.state === 'error' ? 'error' : 'ok'
  const uncached = nonNegInt(raw.uncachedInputTokens)
  const cacheRead = nonNegInt(raw.cacheReadTokens)
  const cacheWrite = nonNegInt(raw.cacheWriteTokens)
  const inputTokens = nonNegInt(raw.inputTokens) || (uncached + cacheRead + cacheWrite)
  return {
    id: cleanStr(raw.id, 64),
    at: Math.round(at),
    model: cleanStr(raw.model, 128),
    accountId: cleanStr(raw.accountId, 64),
    state,
    ...(raw.errorCode ? { errorCode: cleanStr(raw.errorCode, 64) } : {}),
    ...(raw.controlClass ? { controlClass: cleanStr(raw.controlClass, 32) } : {}),
    durationMs: nonNegInt(raw.durationMs),
    inputTokens,
    uncachedInputTokens: uncached,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    outputTokens: nonNegInt(raw.outputTokens),
    toolCalls: nonNegInt(raw.toolCalls)
  }
}

function startOfLocalDay(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function formatDayKey(ts) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function startOfLocalHour(ts) {
  const d = new Date(ts)
  d.setMinutes(0, 0, 0)
  return d.getTime()
}

function formatHourKey(ts) {
  const d = new Date(ts)
  // 附带本地时区偏移，避免夏令时（DST）秋季回拨日同一本地小时覆盖撞名
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const absOff = Math.abs(off)
  const offStr = `${sign}${pad2(Math.floor(absOff / 60))}${pad2(absOff % 60)}`
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:00${offStr}`
}

function formatHourLabel(ts, multiDay) {
  const d = new Date(ts)
  const hh = `${pad2(d.getHours())}:00`
  return multiDay ? `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hh}` : hh
}

function parseBoundary(value, { endOfDay = false } = {}) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.round(value)
  const s = String(value).trim()
  if (!s) return null
  if (/^\d{10,13}$/u.test(s)) {
    const n = Number(s)
    const ms = s.length <= 10 ? n * 1000 : n
    // 限制在合理纪元范围内（2000-01-01 ~ 2100-01-01），过滤异常位数时间戳
    return ms >= 946684800000 && ms <= 4102444800000 ? ms : null
  }
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(s)
  if (dateOnly) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    const d = new Date(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0)
    // 严格回验年月日，防止如 2026-02-31 被 Date 静默滚动成 3 月
    if (Number.isNaN(d.getTime()) || d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
      return null
    }
    return d.getTime()
  }
  const parsed = Date.parse(s)
  return Number.isNaN(parsed) ? null : parsed
}

function resolveWindow({ range = 'today', from, to, now = Date.now() }) {
  const r = VALID_RANGES.has(range) ? range : 'today'
  const todayStart = startOfLocalDay(now)
  const shiftDaysStart = (days) => {
    const d = new Date(todayStart)
    d.setDate(d.getDate() + days)
    return d.getTime()
  }
  if (r === 'today') return { range: 'today', from: todayStart, to: now, bucketUnit: 'hour' }
  if (r === '24h') return { range: '24h', from: now - 24 * 60 * 60 * 1000, to: now, bucketUnit: 'hour' }
  if (r === '7d') return { range: '7d', from: shiftDaysStart(-6), to: now, bucketUnit: 'day' }
  if (r === '30d') return { range: '30d', from: shiftDaysStart(-29), to: now, bucketUnit: 'day' }
  if (r === 'all') return { range: 'all', from: 0, to: now, bucketUnit: 'day' }
  // custom：若用户反序填写日期（如 from='2026-03-10', to='2026-03-05'），互换原始输入后重算首尾边界避免丢天
  let start = parseBoundary(from, { endOfDay: false })
  let end = parseBoundary(to, { endOfDay: true })
  if (start !== null && end !== null && start > end) {
    const swappedStart = parseBoundary(to, { endOfDay: false })
    const swappedEnd = parseBoundary(from, { endOfDay: true })
    if (swappedStart !== null && swappedEnd !== null && swappedStart <= swappedEnd) {
      start = swappedStart
      end = swappedEnd
    } else {
      const tmp = start
      start = end
      end = tmp
    }
  }
  if (start === null && end === null) {
    start = shiftDaysStart(-6)
    end = now
  } else if (start === null) {
    start = Math.max(0, end - 7 * 24 * 60 * 60 * 1000)
  } else if (end === null) {
    end = now
  }
  if (start > end) { const tmp = start; start = end; end = tmp }
  const spanMs = end - start
  return { range: 'custom', from: start, to: end, bucketUnit: spanMs <= 48 * 60 * 60 * 1000 ? 'hour' : 'day' }
}

function buildEmptyBuckets(from, to, unit) {
  const buckets = new Map()
  if (from <= 0 || to < from) return buckets
  const maxSlots = unit === 'hour' ? 72 : 120
  if (unit === 'hour') {
    const multiDay = formatDayKey(from) !== formatDayKey(to)
    let ts = startOfLocalHour(from)
    let count = 0
    while (ts <= to && count < maxSlots) {
      const key = formatHourKey(ts)
      const label = formatHourLabel(ts, multiDay)
      buckets.set(key, { key, label, start: ts, calls: 0, errorCalls: 0, inputTokens: 0, outputTokens: 0, totalDurationMs: 0, avgDurationMs: 0 })
      // 按绝对整小时推进，天然覆盖 DST 跳变而不重复或跳过真实小时
      ts += 60 * 60 * 1000
      count += 1
    }
  } else {
    const cursor = new Date(startOfLocalDay(from))
    let count = 0
    while (cursor.getTime() <= to && count < maxSlots) {
      const ts = cursor.getTime()
      const key = formatDayKey(ts)
      const label = `${pad2(cursor.getMonth() + 1)}-${pad2(cursor.getDate())}`
      buckets.set(key, { key, label, start: ts, calls: 0, errorCalls: 0, inputTokens: 0, outputTokens: 0, totalDurationMs: 0, avgDurationMs: 0 })
      cursor.setDate(cursor.getDate() + 1)
      count += 1
    }
  }
  return buckets
}

export function createUsageStore({ region = 'cn', directory = usageDirectory(region), retentionMs = RETENTION_MS, maxRecords = MAX_RECORDS } = {}) {
  const defaultCnDir = region === 'cn' && path.resolve(directory) === path.resolve(usageDirectory('cn'))
  const file = path.join(directory, 'usage-history.jsonl')
  let records = []
  let modelCounts = new Map()
  let appendsSinceCompact = 0
  let writeSeq = 0
  let compactedSeq = 0
  let queue = Promise.resolve()
  let storageError = null
  let pendingOversizedArchive = false
  let pendingCorruptArchive = false
  let readBlocked = false
  let oversizedSourceFile = null
  let needsCompact = false
  let mustCompactBeforeAppend = false
  let compactCooldown = 0
  let dirReady = false
  let migratedFromLegacy = false

  const assertSafePath = async (target, expectDir = false) => {
    try {
      const st = await lstat(target)
      if (st.isSymbolicLink() || (expectDir && !st.isDirectory()) || (!expectDir && !st.isFile())) {
        const err = new Error('USAGE_UNSAFE_PATH')
        err.code = 'USAGE_UNSAFE_PATH'
        throw err
      }
      return st
    } catch (err) {
      if (err?.code === 'ENOENT') return null
      throw err
    }
  }

  const rebuildModelCounts = () => {
    const next = new Map()
    for (const r of records) {
      if (r.model) next.set(r.model, (next.get(r.model) || 0) + 1)
    }
    modelCounts = next
  }

  const pruneInMemory = (now = Date.now()) => {
    const cutoff = now - retentionMs
    let pruned = false
    if (records.length > 0 && records[0].at < cutoff) {
      const firstValid = lowerBoundAt(records, cutoff)
      if (firstValid > 0) {
        records = records.slice(firstValid)
        pruned = true
      }
    }
    const slack = maxRecords >= 1000 ? 500 : 0
    if (records.length > maxRecords + slack) {
      records = records.slice(-maxRecords)
      pruned = true
    }
    if (pruned) rebuildModelCounts()
  }

  // 流式逐行解析 JSONL 历史文件，避免启动期将最大 16 MiB 文件一次性读入字符串并 split 翻倍占内存；遇到 Windows 瞬态读锁按退避重试
  const loadJsonlStream = async (filePath) => {
    let lastError = null
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const loaded = []
      const stream = createReadStream(filePath, { encoding: 'utf8' })
      const rl = createInterface({ input: stream, crlfDelay: Infinity })
      try {
        for await (const line of rl) {
          const trimmed = line.trim()
          if (!trimmed) continue
          try {
            const parsed = sanitizeRecord(JSON.parse(trimmed))
            if (parsed) loaded.push(parsed)
          } catch { /* skip corrupt line */ }
        }
        return loaded
      } catch (err) {
        lastError = err
        if (!RETRYABLE_FS_CODES.has(err?.code) || attempt >= 3) throw err
        await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)))
      } finally {
        rl.close()
        stream.destroy()
      }
    }
    throw lastError
  }

  const loadFromDisk = async () => {
    await assertSafePath(directory, true)
    let st = await assertSafePath(file, false)
    let sourceFile = file
    if (!st && defaultCnDir) {
      const legacyFile = legacyCnUsageFile()
      const legacySt = await assertSafePath(legacyFile, false).catch(() => null)
      if (legacySt) {
        st = legacySt
        sourceFile = legacyFile
        migratedFromLegacy = true
      }
    }
    if (!st) return false
    if (st.size > MAX_FILE_BYTES) {
      storageError = 'USAGE_FILE_TOO_LARGE'
      pendingOversizedArchive = true
      oversizedSourceFile = sourceFile
      return true
    }
    const loaded = await loadJsonlStream(sourceFile)
    const loadedCount = loaded.length
    // Merge any records appended during the async read window instead of overwriting them.
    const combined = records.length > 0 ? loaded.concat(records) : loaded
    combined.sort((a, b) => a.at - b.at)
    records = combined
    rebuildModelCounts()
    pruneInMemory()
    // 桌面端高频重启会清零内存 appendsSinceCompact；当磁盘接近上限或过期裁剪落差显著时，下次写盘主动压缩
    if (st.size >= Math.floor(COMPACT_MAX_BYTES * 0.75) || (loadedCount - records.length) >= 200) {
      needsCompact = true
    }
    return true
  }

  const tryRecoverRead = async () => {
    try {
      const loadedFile = await loadFromDisk()
      readBlocked = false
      if (storageError === 'USAGE_READ_FAILED') storageError = null
      if (loadedFile || records.length > 0) {
        needsCompact = true
        compactCooldown = 0
      }
      return true
    } catch (err) {
      if (err?.code === 'USAGE_UNSAFE_PATH') {
        storageError = 'USAGE_UNSAFE_PATH'
        readBlocked = false
        return false
      }
      if (err?.code === 'ENOENT') {
        readBlocked = false
        storageError = null
        needsCompact = true
        compactCooldown = 0
        return true
      }
      storageError = 'USAGE_READ_FAILED'
      return false
    }
  }

  const ready = (async () => {
    try {
      await loadFromDisk()
    } catch (err) {
      if (err?.code === 'USAGE_UNSAFE_PATH') {
        storageError = 'USAGE_UNSAFE_PATH'
      } else if (err?.code !== 'ENOENT') {
        // loadJsonlStream 已逐行跳过损坏 JSON；到达此处均为底层 IO/权限读错，严禁归档覆盖原历史
        storageError = 'USAGE_READ_FAILED'
        readBlocked = true
      }
    }
  })()

  const ensureDir = async () => {
    if (dirReady) return
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await assertSafePath(directory, true)
    dirReady = true
  }

  const compactDisk = async () => {
    pruneInMemory()
    if (records.length > maxRecords) {
      records = records.slice(-maxRecords)
      rebuildModelCounts()
    }
    await ensureDir().catch((err) => {
      needsCompact = true
      compactCooldown = 20
      appendsSinceCompact = 0
      throw err
    })
    await assertSafePath(file, false).catch((err) => {
      needsCompact = true
      compactCooldown = 20
      appendsSinceCompact = 0
      throw err
    })
    const tmp = `${file}.${randomUUID()}.tmp`
    // 在同步生成快照前锁定当前写入序号，确保落盘后仅跳过已被本次全量快照覆盖的并发记录
    const snapshotSeq = writeSeq
    let payload = records.length ? records.map((r) => JSON.stringify(r)).join('\n') + '\n' : ''
    let payloadBytes = Buffer.byteLength(payload)
    // 同步按字节上限（14 MiB）裁剪头部最老记录，避免长模型名记录在 5 万条内撑破 16 MiB 引发重启自锁
    while (records.length > 1 && payloadBytes > COMPACT_MAX_BYTES) {
      const drop = Math.max(1, Math.floor((records.length * (payloadBytes - COMPACT_MAX_BYTES)) / payloadBytes))
      records = records.slice(Math.min(drop, records.length - 1))
      rebuildModelCounts()
      payload = records.map((r) => JSON.stringify(r)).join('\n') + '\n'
      payloadBytes = Buffer.byteLength(payload)
    }
    let archivedSource = false
    try {
      await writeFile(tmp, payload, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      if (pendingOversizedArchive || pendingCorruptArchive) {
        // 先确认新全量临时文件写入就绪后再归档旧文件，避免归档后写盘失败导致窗口期丢失历史
        const tag = pendingOversizedArchive ? 'oversized' : 'corrupt'
        const sourceToArchive = (pendingOversizedArchive && oversizedSourceFile) ? oversizedSourceFile : file
        const archive = `${sourceToArchive}.${tag}-${Date.now()}.bak`
        try {
          await renameWithRetry(sourceToArchive, archive)
        } catch (err) {
          if (err?.code !== 'ENOENT') throw err
        }
        archivedSource = true
      }
      await renameWithRetry(tmp, file)
      pendingOversizedArchive = false
      pendingCorruptArchive = false
      oversizedSourceFile = null
      mustCompactBeforeAppend = false
      compactedSeq = Math.max(compactedSeq, snapshotSeq)
      appendsSinceCompact = 0
      needsCompact = false
      compactCooldown = 0
      migratedFromLegacy = false
      if (storageError === 'USAGE_FILE_TOO_LARGE' || storageError === 'USAGE_READ_FAILED' || storageError === 'USAGE_WRITE_FAILED') storageError = null
    } catch (err) {
      if (archivedSource) mustCompactBeforeAppend = true
      // 保留压缩需求标记，并通过显式退避计数器跳过后续 20 次写入的全量序列化，防止连续失败引发写放大
      needsCompact = true
      compactCooldown = 20
      appendsSinceCompact = 0
      try { await unlink(tmp) } catch { /* ignore */ }
      throw err
    }
  }

  function record(raw) {
    const clean = sanitizeRecord(raw)
    if (!clean) return
    if (records.length > 0 && records[records.length - 1].at > clean.at) {
      const idx = upperBoundAt(records, clean.at)
      records.splice(idx, 0, clean)
    } else {
      records.push(clean)
    }
    if (clean.model) modelCounts.set(clean.model, (modelCounts.get(clean.model) || 0) + 1)
    // 使用当前系统时间而非新记录自身时间戳裁剪，防止异常未来时间戳清空全部历史
    pruneInMemory(Date.now())
    appendsSinceCompact += 1
    const seq = ++writeSeq
    queue = queue.then(() => ready).then(async () => {
      if (seq <= compactedSeq) return
      if (readBlocked) {
        // 启动期因 IO 读锁未读入历史时，写入前先重试合并；仍失败则禁止覆写或追加破坏原文件
        if (!(await tryRecoverRead())) return
      }
      if (compactCooldown > 0) compactCooldown -= 1
      if (compactCooldown === 0 && (pendingOversizedArchive || pendingCorruptArchive || migratedFromLegacy || mustCompactBeforeAppend || appendsSinceCompact >= COMPACT_AFTER_APPENDS || needsCompact)) {
        try {
          await compactDisk()
          return
        } catch (err) {
          // 首次从旧路径迁移、待归档或旧文件已归档但尚未完成全量落盘时，禁止回退单条追加覆盖历史
          if (!pendingOversizedArchive && !pendingCorruptArchive && !migratedFromLegacy && !mustCompactBeforeAppend && err?.code !== 'USAGE_UNSAFE_PATH') {
            await appendFile(file, JSON.stringify(clean) + '\n', { encoding: 'utf8', mode: 0o600 })
            storageError = 'USAGE_WRITE_FAILED'
            return
          }
          throw err
        }
      }
      // 冷却期内若存在未完成的迁移/归档/必压缩状态，保持内存记录待下一轮全量落盘，不触发单条追加破坏文件语义
      if (pendingOversizedArchive || pendingCorruptArchive || migratedFromLegacy || mustCompactBeforeAppend) return
      await ensureDir()
      await assertSafePath(file, false)
      try {
        await appendFile(file, JSON.stringify(clean) + '\n', { encoding: 'utf8', mode: 0o600 })
      } catch (err) {
        if (err?.code === 'ENOENT') {
          dirReady = false
          await ensureDir()
          await appendFile(file, JSON.stringify(clean) + '\n', { encoding: 'utf8', mode: 0o600 })
        } else {
          throw err
        }
      }
      // 仅在无待压缩/必压缩阻断时，瞬态磁盘错误恢复后才自动清除 USAGE_WRITE_FAILED 状态
      if (!needsCompact && !mustCompactBeforeAppend && storageError === 'USAGE_WRITE_FAILED') storageError = null
    }).catch((err) => {
      storageError = err?.code === 'USAGE_UNSAFE_PATH' ? 'USAGE_UNSAFE_PATH' : 'USAGE_WRITE_FAILED'
    })
  }

  function query({ range = 'today', from, to, model = '', now = Date.now() } = {}) {
    // 只读查询绝不按入参 now 裁剪内存记录，避免传入未来时间基准导致永久清空 90 天历史
    const win = resolveWindow({ range, from, to, now })
    const modelFilter = cleanStr(model, 128)

    // 仅遍历窗口切片 inTime，结合增量 modelCounts 避免全表 5 万条扫描
    const windowCounts = new Map()
    for (const modelName of modelCounts.keys()) windowCounts.set(modelName, 0)
    const startIdx = lowerBoundAt(records, win.from)
    const endIdx = upperBoundAt(records, win.to)
    const inTime = records.slice(startIdx, endIdx)
    for (const r of inTime) {
      if (r.model) windowCounts.set(r.model, (windowCounts.get(r.model) || 0) + 1)
    }
    const availableModels = [...windowCounts.entries()]
      .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
      .map(([m]) => m)

    const matched = modelFilter ? inTime.filter((r) => r.model === modelFilter) : inTime

    const totals = {
      calls: 0,
      okCalls: 0,
      errorCalls: 0,
      cancelledCalls: 0,
      inputTokens: 0,
      uncachedInputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      toolCalls: 0
    }
    const perModelMap = new Map()
    const failureMap = new Map()
    const bucketMap = win.range === 'all' ? new Map() : buildEmptyBuckets(win.from, win.to, win.bucketUnit)

    const multiDayHour = win.bucketUnit === 'hour' && formatDayKey(win.from) !== formatDayKey(win.to)
    for (const r of matched) {
      totals.calls += 1
      if (r.controlClass === 'cancelled') totals.cancelledCalls += 1
      else if (r.state === 'error' && !r.controlClass) totals.errorCalls += 1
      else if (!r.controlClass) totals.okCalls += 1
      totals.inputTokens += r.inputTokens
      totals.uncachedInputTokens += r.uncachedInputTokens
      totals.cacheReadTokens += r.cacheReadTokens
      totals.cacheWriteTokens += r.cacheWriteTokens
      totals.outputTokens += r.outputTokens
      totals.toolCalls += r.toolCalls

      if (r.model) {
        const entry = perModelMap.get(r.model) || { model: r.model, calls: 0, inputTokens: 0, uncachedInputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
        entry.calls += 1
        entry.inputTokens += r.inputTokens
        entry.uncachedInputTokens += r.uncachedInputTokens
        entry.cacheReadTokens += r.cacheReadTokens
        entry.cacheWriteTokens += r.cacheWriteTokens
        entry.outputTokens += r.outputTokens
        perModelMap.set(r.model, entry)
      }

      // 与 diagnostics.js 口径一致：仅统计非控制类（排除 cancelled 与 image-offload）真实失败
      if (r.state === 'error' && !r.controlClass) {
        const code = r.errorCode || 'CLI_ERROR'
        failureMap.set(code, (failureMap.get(code) || 0) + 1)
      }

      const bKey = win.bucketUnit === 'hour' ? formatHourKey(r.at) : formatDayKey(r.at)
      let bucket = bucketMap.get(bKey)
      if (!bucket) {
        const d = new Date(r.at)
        const bucketStart = win.bucketUnit === 'hour' ? startOfLocalHour(r.at) : startOfLocalDay(r.at)
        const label = win.bucketUnit === 'hour' ? formatHourLabel(r.at, multiDayHour) : `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
        bucket = { key: bKey, label, start: bucketStart, calls: 0, errorCalls: 0, inputTokens: 0, outputTokens: 0, totalDurationMs: 0, avgDurationMs: 0 }
        bucketMap.set(bKey, bucket)
      }
      bucket.calls += 1
      if (r.state === 'error' && !r.controlClass) bucket.errorCalls += 1
      bucket.inputTokens += r.inputTokens
      bucket.outputTokens += r.outputTokens
      bucket.totalDurationMs += r.durationMs
    }

    const buckets = [...bucketMap.values()]
      .sort((a, b) => a.start - b.start)
      .map((b) => ({
        ...b,
        avgDurationMs: b.calls > 0 ? Math.round(b.totalDurationMs / b.calls) : 0
      }))

    const perModel = [...perModelMap.values()]
      .sort((a, b) => ((b.inputTokens + b.outputTokens) - (a.inputTokens + a.outputTokens)) || (b.calls - a.calls))

    const failures = [...failureMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([errorCode, count]) => ({ errorCode, count }))

    const recentCalls = matched.slice(-RECENT_LIMIT).reverse()

    return {
      range: win.range,
      from: win.from,
      to: win.to,
      model: modelFilter,
      bucketUnit: win.bucketUnit,
      retentionDays: RETENTION_DAYS,
      storageError,
      availableModels,
      totals,
      perModel,
      buckets,
      failures,
      recentCalls
    }
  }

  async function flush() {
    await ready
    await queue
  }

  return {
    ready,
    record,
    query,
    flush,
    get storageError() { return storageError },
    get size() { return records.length }
  }
}
