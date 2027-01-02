import { mkdir, readFile, writeFile, open, unlink, lstat, readdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { inspectCliCredential } from './cli-credentials.js'
import { EXHAUSTED_TTL_MS, pickCandidate } from './rotation.js'
import { ACCOUNT_CLI_MIN_VERSION, ACCOUNT_CLI_VERIFIED_VERSIONS, ACCOUNT_CLI_VERSION, cliVersionVerdict } from './cli-version.js'
import { hasProxyCredentials } from './net.js'
import { readFileWithRetry, renameWithRetry } from './atomic-fs.js'
import { createAccountEnvHelpers } from './account-helpers.js'

export { ACCOUNT_CLI_MIN_VERSION, ACCOUNT_CLI_VERIFIED_VERSIONS, ACCOUNT_CLI_VERSION }
export const ACCOUNT_CLI_VERSIONS = ACCOUNT_CLI_VERIFIED_VERSIONS

export function createAccountsModule({ region, prefix, internetEnv, dirName, labelPrefix, siteLabel, loginRequiredMessage, checkInvocationInAssertReady = false, CodeBuddyCliError, inspectCli, cliInvocation }) {
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u
const PREFIX = prefix
const fail = (code, message) => new CodeBuddyCliError(code, message)
const { accountInvocationForm, assertAccountInvocation, isolatedAccountEnv } = createAccountEnvHelpers({ internetEnv, labelPrefix, CodeBuddyCliError })
const PS_UNSAFE_CHARS = /[\u2018\u2019\u201A\u201B\r\n\u2028\u2029]/u
// PowerShell 5.1 会把 Unicode 智能单引号识别为字符串结束符；含此类字符或换行时改用 Base64 运行时解码，杜绝词法逃逸
const quotePs = (value) => {
  const text = String(value)
  if (text.includes('\0')) throw fail('ACCOUNT_PATH_INVALID', '登录脚本参数包含非法空字符，已停止。')
  if (PS_UNSAFE_CHARS.test(text)) {
    return `([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(text, 'utf8').toString('base64')}')))`
  }
  return `'${text.replaceAll("'", "''")}'`
}
const quoteWindowsArg = value => '"' + String(value).replace(/(\\*)"/gu, '$1$1\\"').replace(/\\+$/u, '$&$&') + '"'
  function accountDirectory() {
  const base = process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local')
  return path.join(base, dirName, 'accounts')
}
  function accountModelId(id, model) {
  if (!UUID.test(id) || typeof model !== 'string' || !model || model.length > 256) throw fail('ACCOUNT_MODEL_INVALID', '账号模型标识无效，请重新选择模型。')
  return `${PREFIX}${id}:${encodeURIComponent(model)}`
}
  function parseAccountModel(value) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return null
  const tail = value.slice(PREFIX.length), colon = tail.indexOf(':')
  const id = tail.slice(0, colon)
  let model
  try { model = decodeURIComponent(tail.slice(colon + 1)) } catch {}
  if (colon < 0 || !UUID.test(id) || typeof model !== 'string' || !model || model.length > 256 || /[\x00-\x1f\x7f]/u.test(model)) throw fail('ACCOUNT_MODEL_INVALID', '账号模型标识无效，请重新选择模型。')
  return { id, model }
}

  const VERIFIED_AT = Symbol('verifiedAt')
  function createAccountStore({ directory = accountDirectory(), platform = process.platform, resolveInvocation = cliInvocation, snapshotTtlMs = 15000, now = () => Date.now() } = {}) {
  const root = path.resolve(directory), file = path.join(root, 'index.json')
  let state = { version: 1, selectedId: null, defaultAccountId: null, accounts: [], rotation: 'off' }, queue = Promise.resolve(), storageError = null, metadataSeen = false
  let lastMtimeMs = -1, lastSize = -1
  // 短周期只读快照缓存：减轻 10s /status 轮询重复扫盘，任何写操作或显式失效立即递增 epoch 清缓存
  const effectiveSnapshotTtlMs = Number.isFinite(snapshotTtlMs) && snapshotTtlMs > 0 ? snapshotTtlMs : 0
  let snapshotCache = null
  let snapshotInFlight = null
  let snapshotEpoch = 0
  const invalidateSnapshot = () => {
    snapshotEpoch += 1
    snapshotCache = null
    snapshotInFlight = null
  }
  // 将最近一次 CLI 版本判定移入 store 实例，避免跨实例/测试间状态污染
  let lastCliVerdict = null
  function assertCliVersion(cli) {
    const verdict = cliVersionVerdict(cli?.version)
    lastCliVerdict = { version: String(cli?.version ?? '').slice(0, 40), verdict }
    if (verdict === 'unsupported') {
      throw fail('ACCOUNT_CLI_UNVERIFIED', `${labelPrefix}多账号隔离要求官方 CLI ${ACCOUNT_CLI_MIN_VERSION} 及以上（已核查 ${ACCOUNT_CLI_VERSION}）；当前检测到 ${lastCliVerdict.version || 'unknown'}，已阻止调用。默认单账号模式仍可照常使用。`)
    }
    return verdict
  }
  const calls = new Map()
  // In-memory only: an exhausted account is a fact about the last few minutes, not
  // something worth writing to disk and replaying after a restart.
  const exhausted = new Map()
  const rotationValue = () => (state.rotation === 'quota' ? 'quota' : 'off')
  const liveExhausted = (currentNow = now()) => {
    const set = new Set()
    for (const [id, until] of exhausted) { if (until <= currentNow) exhausted.delete(id); else set.add(id) }
    return set
  }
  // Keeps the model the host asked for and only changes the account serving it.
  // 在串行队列外并发检查候选账号目录安全与凭据，防止最多 20 次扫盘阻塞全区 route/mutate/snapshot
  async function failover(preferredId, rows = state.accounts) {
    const set = liveExhausted()
    if (!set.has(preferredId)) return preferredId
    const checks = await Promise.all(rows.map(async (account) => {
      if (set.has(account.id)) return null
      try {
        const profile = paths(account.id)
        // 预检备选账号目录非符号链接，防止坏账号被选中后在 configFor 抛错中断整个故障转移链
        await noLinks(profile.accountRoot)
        await noLinks(profile.accountHome)
        await noLinks(profile.configDir)
        const cred = await inspectCliCredential({ home: profile.accountHome, region, platform })
        // 优先选择本区有效凭据；若全部备用号均长期闲置过期（CLI_CREDENTIAL_EXPIRED），允许降级回落由 CLI 运行时自动刷新
        if (!cred.present || cred.foreignRegion) return null
        if (!cred.code) return { id: account.id, fresh: true }
        if (cred.code === 'CLI_CREDENTIAL_EXPIRED') return { id: account.id, fresh: false }
        return null
      } catch {
        return null
      }
    }))
    const freshCandidates = checks.filter((item) => item?.fresh).map((item) => item.id)
    const expiredCandidates = checks.filter((item) => item && !item.fresh).map((item) => item.id)
    return pickCandidate(freshCandidates, null, set) ?? pickCandidate(expiredCandidates, null, set) ?? preferredId
  }
  function supported() { if (platform !== 'win32') throw fail('ACCOUNT_PLATFORM_UNVERIFIED', `${labelPrefix}多账号隔离目前仅支持已核查的 Windows 环境；其他系统请继续使用默认 CLI 登录。`) }
  async function load(forceRead = false) {
    try {
      await noLinks(root)
      const stat = await lstat(file)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) throw Error('invalid-file')
      if (!forceRead && metadataSeen && !storageError && stat.mtimeMs === lastMtimeMs && stat.size === lastSize) return
      // 使用带退避重试的 readFileWithRetry 抵抗 Windows 杀软短锁瞬态错误，避免误置 ACCOUNT_STORE_INVALID
      const value = JSON.parse(await readFileWithRetry(file, 'utf8'))
      if (value.version !== 1 || !Array.isArray(value.accounts) || value.accounts.length > 20 || ![null, ...value.accounts.map(x => x.id)].includes(value.selectedId)) throw Error('invalid-state')
      const ids = new Set()
      for (const item of value.accounts) {
        if (!UUID.test(item.id) || ids.has(item.id) || typeof item.label !== 'string' || !item.label.trim() || item.label.length > 40 || /[\x00-\x1f\x7f]/u.test(item.label) || !Number.isSafeInteger(item.createdAt) || item.createdAt < 0) throw Error('invalid-entry')
        ids.add(item.id)
      }
      // An index written before this field existed has no default account; that must not
      // block the page, and neither must an id that is no longer in the list.
      const wantedDefault = value.defaultAccountId
      const defaultAccountId = typeof wantedDefault === 'string' && ids.has(wantedDefault) ? wantedDefault : null
      state = { version: 1, selectedId: value.selectedId, defaultAccountId, accounts: value.accounts.map(x => ({ id: x.id, label: x.label, createdAt: x.createdAt })), rotation: value.rotation === 'quota' ? 'quota' : 'off' }
      lastMtimeMs = stat.mtimeMs
      lastSize = stat.size
      metadataSeen = true
      storageError = null
    } catch (error) {
      lastMtimeMs = -1
      lastSize = -1
      if (error.code === 'ENOENT') {
        let existingProfiles = false
        try { existingProfiles = (await readdir(root)).some(name => UUID.test(name)) } catch (listError) { if (listError.code !== 'ENOENT') existingProfiles = true }
        if (metadataSeen || existingProfiles) { storageError = 'ACCOUNT_STORE_INVALID'; throw fail(storageError, '已有账号环境的管理列表缺失，已阻止回落到默认账号。请保留本机数据并反馈。') }
        state = { version: 1, selectedId: null, defaultAccountId: null, accounts: [], rotation: 'off' }; storageError = null
      }
      else { storageError = 'ACCOUNT_STORE_INVALID'; throw fail(storageError, '账号列表无法读取，已阻止回落到默认账号。请保留本机数据并查看使用指南。') }
    }
  }
  async function noLinks(target) {
    const relative = path.relative(root, target)
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw fail('ACCOUNT_PATH_INVALID', '账号目录超出隔离范围。')
    let current = root
    for (const part of ['', ...relative.split(path.sep).filter(Boolean)]) {
      if (part) current = path.join(current, part)
      try { const stat = await lstat(current); if (!stat.isDirectory() || stat.isSymbolicLink()) throw fail('ACCOUNT_PATH_INVALID', '账号目录包含链接或异常文件，已阻止调用。') }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }
  }
  const paths = id => ({ accountRoot: path.join(root, id), accountHome: path.join(root, id, 'home'), configDir: path.join(root, id, 'config') })
  const authDir = config => path.join(config.accountHome, 'AppData', 'Local', 'CodeBuddyExtension', 'Data', 'Public', 'auth')
  async function credentialPresent(config) {
    const directory = authDir(config)
    await noLinks(directory)
    try {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.info')) continue
        const target = path.join(directory, entry.name)
        try { await lstat(`${target}.logged-out`); continue } catch (error) { if (error.code !== 'ENOENT') throw error }
        if ((await lstat(target)).size > 0) return true
      }
      return false
    } catch (error) { if (error.code === 'ENOENT') return false; throw error }
  }
  // Identity facts only. The access token stays inside the quota reader, so a
  // snapshot can be shown without ever carrying a credential.
  async function identityOf(home, { localOnly = false } = {}) {
    const found = await inspectCliCredential({ home, region, localOnly, platform })
    return {
      present: found.present === true,
      uid: found.uid ?? '',
      nickname: found.nickname ?? '',
      domain: found.domain ?? '',
      expiresAt: found.expiresAt ?? 0,
      encrypted: found.encrypted === true,
      code: found.code ?? ''
    }
  }
  async function configFor(base, id) {
    if (!id) return { ...base }
    supported()
    const account = state.accounts.find(x => x.id === id)
    if (!account) throw fail('ACCOUNT_NOT_FOUND', '此会话绑定的账号已移出列表；请重新选择账号模型，插件不会改用其他账号。')
    const result = { ...base, ...paths(id), accountId: id, accountLabel: account.label }
    await noLinks(result.accountHome); await noLinks(result.configDir)
    Object.defineProperty(result, VERIFIED_AT, { value: now(), enumerable: false })
    return Object.freeze(result)
  }
  function isStaleLock(raw, stat) {
    const STALE_MS = 30000
    // 文件系统 mtimeMs 与跨进程锁 createdAt 依赖操作系统墙钟，与业务注入时钟分离
    if (stat && Date.now() - stat.mtimeMs > STALE_MS) return true
    try {
      const info = JSON.parse(raw)
      if (Number.isInteger(info?.createdAt) && Date.now() - info.createdAt > STALE_MS) return true
      if (Number.isInteger(info?.pid) && info.pid > 0 && info.pid !== process.pid) {
        try { process.kill(info.pid, 0) } catch (err) { if (err?.code === 'ESRCH') return true }
      }
    } catch {}
    return false
  }
  async function acquireLock(lockFile) {
    const token = randomUUID()
    let staleTaken = false
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const handle = await open(lockFile, 'wx', 0o600)
        let lockIno = 0
        try {
          await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now(), token }))
          const st = await handle.stat().catch(() => null)
          lockIno = Number(st?.ino) || 0
        } catch (writeErr) {
          await handle.close().catch(() => {})
          await unlink(lockFile).catch(() => {})
          throw writeErr
        }
        await handle.close().catch(() => {})
        return {
          token,
          async release() {
            try {
              const st = await lstat(lockFile)
              if (st.isSymbolicLink() || !st.isFile()) return
              // 校验 inode（非零时）与 token，降低跨进程锁抢占时的路径级误删风险
              if (lockIno && st.ino && st.ino !== lockIno) return
              const raw = await readFile(lockFile, 'utf8')
              const parsed = JSON.parse(raw)
              if (parsed?.token === token) await unlink(lockFile).catch(() => {})
            } catch {}
          }
        }
      } catch (error) {
        if (error?.code !== 'EEXIST') throw fail('ACCOUNT_STORE_BUSY', '账号列表正在由另一操作更新，请稍后重试。')
        try {
          const [stat, raw] = await Promise.all([lstat(lockFile), readFile(lockFile, 'utf8').catch(() => '')])
          if (!staleTaken && !stat.isSymbolicLink() && isStaleLock(raw, stat)) {
            // 先原子改名抢占过期锁再删除，避免多进程并发 unlink 误删刚建立的新锁
            const stale = `${lockFile}.stale-${randomUUID()}`
            try {
              await renameWithRetry(lockFile, stale)
              await unlink(stale).catch(() => {})
              staleTaken = true
              continue
            } catch { /* 已被其他进程抢占，按忙退避 */ }
          }
        } catch {}
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1) + Math.floor(Math.random() * 20)))
          continue
        }
        throw fail('ACCOUNT_STORE_BUSY', '账号列表正在由另一操作更新，请稍后重试。')
      }
    }
    throw fail('ACCOUNT_STORE_BUSY', '账号列表正在由另一操作更新，请稍后重试。')
  }
  // A read joins the same queue as a write, so it never observes a half-written
  // index. The wait for a slot is bounded: a stuck mutation must not hold the request
  // path (route() runs on every call) for ever. The queue itself still tracks the
  // real work, so serialisation is unchanged -- only the caller gives up early.
  function serializedRead(work, { waitMs = 5000 } = {}) {
    let timedOut = false
    const started = queue.then(async () => {
      // 调用方已超时放弃等待时直接跳过执行，避免解锁后仍产生无消费方的幽灵读盘
      if (timedOut) return undefined
      return work()
    })
    let timer = null
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        reject(fail('ACCOUNT_STORE_BUSY', '账号列表正在由另一操作更新，请稍后重试。'))
      }, waitMs)
      if (typeof timer?.unref === 'function') timer.unref()
    })
    const task = Promise.race([started, guard]).finally(() => { if (timer) clearTimeout(timer) })
    queue = started.then(() => {}, () => {})
    return task
  }
  async function mutate(work) {
    const task = queue.then(async () => {
      supported(); await mkdir(root, { recursive: true, mode: 0o700 }); await noLinks(root)
      const lockFile = path.join(root, '.lock')
      const lock = await acquireLock(lockFile)
      try {
        await load(true)
        const prevMetadataSeen = metadataSeen
        const prevState = {
          version: state.version,
          selectedId: state.selectedId,
          defaultAccountId: state.defaultAccountId,
          rotation: state.rotation,
          accounts: state.accounts.map((item) => ({ ...item }))
        }
        let prevIndexRaw = null
        // 仅允许首次建库时 index.json 不存在；若发生 EBUSY/EPERM/EACCES 等读异常则中止，防止后续回滚误删既有索引
        try { prevIndexRaw = await readFileWithRetry(file, 'utf8') } catch (e) { if (e?.code !== 'ENOENT') throw e }
        // 在独立草稿上执行变更，待磁盘原子重命名成功后再提交内存状态与副作用，失败时自动补偿回滚 index.json
        const draft = {
          version: state.version,
          selectedId: state.selectedId,
          defaultAccountId: state.defaultAccountId,
          rotation: state.rotation,
          accounts: state.accounts.map((item) => ({ ...item }))
        }
        const commitHooks = []
        const rollbackHooks = []
        const result = await work(draft, {
          onCommit: (fn) => commitHooks.push(fn),
          onRollback: (fn) => rollbackHooks.push(fn)
        })
        const temporary = path.join(root, `index-${randomUUID()}.tmp`)
        let indexWritten = false
        try {
          await writeFile(temporary, JSON.stringify(draft), { mode: 0o600, flag: 'wx' })
          await renameWithRetry(temporary, file)
          indexWritten = true
          state = draft
          metadataSeen = true
          invalidateSnapshot()
          for (const fn of commitHooks) await fn()
          try { const st = await lstat(file); lastMtimeMs = st.mtimeMs; lastSize = st.size } catch { lastMtimeMs = -1; lastSize = -1 }
        } catch (writeError) {
          for (const fn of rollbackHooks) { try { await fn() } catch {} }
          if (indexWritten) {
            state = prevState
            metadataSeen = prevMetadataSeen
            try {
              const restorePayload = prevIndexRaw !== null ? prevIndexRaw : (prevMetadataSeen ? JSON.stringify(prevState) : null)
              if (restorePayload !== null) {
                const restoreTmp = path.join(root, `index-restore-${randomUUID()}.tmp`)
                try {
                  await writeFile(restoreTmp, restorePayload, { mode: 0o600, flag: 'wx' })
                  await renameWithRetry(restoreTmp, file)
                } finally { await unlink(restoreTmp).catch(() => {}) }
              } else {
                await unlink(file).catch(() => {})
              }
            } catch {}
          }
          // 写盘失败后使内存缓存失效，避免后续 load() 命中旧 stat 持续返回未落盘的脏状态
          lastMtimeMs = -1
          lastSize = -1
          invalidateSnapshot()
          throw writeError
        }
        finally { await unlink(temporary).catch(() => {}) }
        return result
      } finally {
        await lock.release().catch(() => {})
      }
    })
    queue = task.catch(() => {})
    return task
  }
  return {
    selected(base) { return serializedRead(async () => { await load(); return configFor(base, state.selectedId) }) },
    async route(base, model) {
      const snap = await serializedRead(async () => {
        await load()
        const target = parseAccountModel(model)
        const preferredId = target ? target.id : (state.selectedId ?? state.defaultAccountId ?? null)
        const effectiveModel = target ? target.model : model
        // 须先确认目标账号仍存在于索引中再触发故障转移，避免已删账号绕过存在性校验被静默切到其他账号
        const preferredExists = Boolean(preferredId && state.accounts.some((a) => a.id === preferredId))
        const needFailover = Boolean(preferredExists && rotationValue() === 'quota' && liveExhausted().has(preferredId))
        if (!needFailover) {
          return { done: true, result: { config: await configFor(base, preferredId), model: effectiveModel } }
        }
        return { done: false, preferredId, effectiveModel, rows: state.accounts.map((a) => ({ ...a })) }
      })
      if (snap.done) return snap.result
      // 在串行队列之外并发探测健康备选账号，避免阻塞并发读/写
      const servingId = await failover(snap.preferredId, snap.rows)
      return serializedRead(async () => {
        await load()
        return { config: await configFor(base, servingId), model: snap.effectiveModel }
      })
    },
    rotationMode() { return rotationValue() },
    // Called after a quota failure: the account steps aside for a while instead of
    // being tried again on every request.
    markExhausted(id) { if (id && state.accounts.some((a) => a.id === id)) exhausted.set(id, now() + EXHAUSTED_TTL_MS); return true },
    async setRotation(mode) {
      const value = mode === 'quota' ? 'quota' : 'off'
      return mutate(async (draft, { onCommit }) => {
        draft.rotation = value
        onCommit(() => exhausted.clear())
        return value
      })
    },
    async assertReady(config, inspect = inspectCli, { signal } = {}) {
      if (!config.accountId) return
      const recentlyVerified = Number.isFinite(config[VERIFIED_AT]) && now() - config[VERIFIED_AT] >= 0 && now() - config[VERIFIED_AT] < 1500
      if (!recentlyVerified) {
        await serializedRead(async () => { await load(); await configFor(config, config.accountId) })
      }
      if (!await credentialPresent(config)) throw fail('ACCOUNT_LOGIN_REQUIRED', loginRequiredMessage)
      const cli = await inspect(config, { signal })
      assertCliVersion(cli)
      if (checkInvocationInAssertReady) assertAccountInvocation(await resolveInvocation(cli.path))
      return cli
    },
    begin(config) {
      if (config.accountId) calls.set(config.accountId, (calls.get(config.accountId) || 0) + 1)
      let released = false
      return () => { if (!released && config.accountId) { calls.set(config.accountId, Math.max(0, (calls.get(config.accountId) || 0) - 1)); released = true } }
    },
    activeCalls(id) {
      return id ? (calls.get(id) || 0) : [...calls.values()].reduce((sum, n) => sum + n, 0)
    },
    invalidateSnapshot,
    async snapshot({ force = false } = {}) {
      if (force) invalidateSnapshot()
      const currentNow = now()
      const materialize = (base) => {
        const liveExhaustedSet = liveExhausted(currentNow)
        return {
          ...base,
          defaultLogin: base.defaultLogin && typeof base.defaultLogin === 'object' ? { ...base.defaultLogin } : base.defaultLogin,
          verifiedCliVersions: [...base.verifiedCliVersions],
          // 每次返回浅拷贝并叠加实时并发/冷却/版本判定，避免调用方写 usage/lastUsedAt/identity 污染缓存
          accounts: base.accounts.map((account) => ({
            ...account,
            identity: account.identity && typeof account.identity === 'object' ? { ...account.identity } : account.identity,
            activeCalls: calls.get(account.id) || 0,
            exhaustedUntil: liveExhaustedSet.has(account.id) ? (exhausted.get(account.id) || 0) : 0
          })),
          cliVerdict: lastCliVerdict
        }
      }
      if (!force && snapshotCache && snapshotCache.epoch === snapshotEpoch && currentNow < snapshotCache.expiresAt) {
        return materialize(snapshotCache.value)
      }
      if (!force && snapshotInFlight && snapshotInFlight.epoch === snapshotEpoch) {
        return materialize(await snapshotInFlight.promise)
      }
      const startEpoch = snapshotEpoch
      const readPromise = (async () => {
        const snap = await serializedRead(async () => {
          try { await load() } catch {}
          return {
            storageError,
            selectedId: state.selectedId,
            defaultAccountId: state.defaultAccountId ?? state.selectedId ?? null,
            rotation: rotationValue(),
            rows: storageError ? [] : state.accounts.map((a) => ({ ...a }))
          }
        })
        const [accounts, defaultLogin] = await Promise.all([
          Promise.all(snap.rows.map(async (account) => {
            const profile = paths(account.id)
            let credentialsPresent = false, pathError = false, credential = null
            try {
              await noLinks(authDir(profile))
              // 优先通过一次 identityOf 读取目录并判断可读凭据，仅在未解析到 JSON 凭据时再检查是否存在非空占位 .info
              credential = await identityOf(profile.accountHome)
              if (credential.present) {
                credentialsPresent = true
              } else {
                credentialsPresent = await credentialPresent(profile)
                if (!credentialsPresent) credential = null
              }
            } catch { pathError = true }
            let loginPrepared = false
            try { loginPrepared = (await lstat(path.join(root, account.id, 'login.ps1'))).isFile() } catch {}
            return { ...account, selected: snap.selectedId === account.id, credentialsPresent, pathError, activeCalls: 0,
              identity: credentialsPresent ? credential : null, identityCode: credentialsPresent && credential ? credential.code : '',
              exhaustedUntil: 0,
              // 使用 Windows 双引号转义确保复制到 cmd.exe 与 PowerShell 时均能正确解析含空格路径
              loginCommand: loginPrepared ? `powershell.exe -NoProfile -ExecutionPolicy Bypass -File ${quoteWindowsArg(path.join(root, account.id, 'login.ps1'))}` : '' }
          })),
          identityOf('', { localOnly: true })
        ])
        const baseValue = { supported: platform === 'win32', requiredCliVersion: ACCOUNT_CLI_VERSION, minCliVersion: ACCOUNT_CLI_MIN_VERSION, verifiedCliVersions: [...ACCOUNT_CLI_VERIFIED_VERSIONS],
          selectedId: snap.storageError ? undefined : snap.selectedId, defaultAccountId: snap.storageError ? undefined : snap.defaultAccountId, accounts, storageError: snap.storageError, rotation: snap.rotation,
          defaultLogin, cliVerdict: lastCliVerdict,
          validation: 'login-refresh-billing-unverified' }
        // 仅在无存储错误且 epoch 未变化时写入缓存，避免瞬态读盘错误被短 TTL 锁死
        if (effectiveSnapshotTtlMs > 0 && !baseValue.storageError && snapshotEpoch === startEpoch) {
          snapshotCache = { value: baseValue, epoch: startEpoch, expiresAt: now() + effectiveSnapshotTtlMs }
        }
        return baseValue
      })()
      const inFlightEntry = { epoch: startEpoch, promise: readPromise }
      snapshotInFlight = inFlightEntry
      try {
        return materialize(await readPromise)
      } finally {
        if (snapshotInFlight === inFlightEntry) snapshotInFlight = null
      }
    },
    // Config for one account id, used by per-row quota reads and rotation.
    configForId(base, id) { return serializedRead(async () => { await load(); return configFor(base, id ?? null) }) },
    // The account this region answers with when no account-scoped model is asked for.
    // Cheap on purpose: callers must not pay a full snapshot to learn one id.
    defaultAccountId() { return serializedRead(async () => { await load(); return state.defaultAccountId ?? state.selectedId ?? null }) },
    async add(label) {
      if (typeof label !== 'string' || !label.trim() || label.trim().length > 40 || /[\x00-\x1f\x7f]/u.test(label)) throw fail('ACCOUNT_LABEL_INVALID', '账号备注需为 1–40 个字符，不能包含控制字符。')
      return mutate(async (draft, { onCommit, onRollback }) => {
        if (draft.accounts.length >= 20) throw fail('ACCOUNT_LIMIT', '最多保存 20 个独立账号环境。')
        const item = { id: randomUUID(), label: label.trim(), createdAt: now() }, profile = paths(item.id)
        const staging = path.join(root, `.staging-${item.id}`)
        for (const directory of [
          path.join(staging, 'home'),
          path.join(staging, 'config'),
          path.join(staging, 'home', 'AppData', 'Local'),
          path.join(staging, 'home', 'AppData', 'Roaming')
        ]) await mkdir(directory, { recursive: true, mode: 0o700 })
        // 首次写 index.json 若失败或崩溃，staging 目录不匹配 UUID，防止下次 load() 误判孤儿目录永久锁死存储
        onRollback(async () => {
          await rm(staging, { recursive: true, force: true }).catch(() => {})
          await rm(profile.accountRoot, { recursive: true, force: true }).catch(() => {})
        })
        onCommit(async () => { await renameWithRetry(staging, profile.accountRoot) })
        draft.accounts.push(item)
        return item
      })
    },
    async select(id) {
      return mutate(async (draft) => {
        if (id !== null && !draft.accounts.some(x => x.id === id)) throw fail('ACCOUNT_NOT_FOUND', '账号不存在，请刷新列表。')
        draft.selectedId = id
        // The account chosen here is also what this region answers with when no
        // account-scoped model is asked for: one notion, stored twice only so an older
        // index written before the field existed still reads back sensibly.
        draft.defaultAccountId = id
      })
    },
    async rename(id, label) {
      if (typeof label !== 'string' || !label.trim() || label.trim().length > 40 || /[\x00-\x1f\x7f]/u.test(label)) throw fail('ACCOUNT_LABEL_INVALID', '账号备注需为 1–40 个字符，不能包含控制字符。')
      return mutate(async (draft) => {
        const item = draft.accounts.find(x => x.id === id)
        if (!item) throw fail('ACCOUNT_NOT_FOUND', '账号不存在，请刷新列表。')
        item.label = label.trim()
        return { ...item }
      })
    },
    async remove(id) {
      return mutate(async (draft, { onCommit }) => {
        if (!draft.accounts.some(x => x.id === id)) throw fail('ACCOUNT_NOT_FOUND', '账号不存在，请刷新列表。')
        if (draft.selectedId === id || (calls.get(id) || 0) > 0) throw fail('ACCOUNT_IN_USE', '请先切换到默认登录，并等待此账号调用结束，再移出列表。')
        draft.accounts = draft.accounts.filter(x => x.id !== id)
        if (draft.defaultAccountId === id) draft.defaultAccountId = null
        onCommit(() => {
          exhausted.delete(id)
          calls.delete(id)
        })
        // Deliberately retain the isolated official login files. No recursive
        // deletion of a directory that may contain user-created CLI data.
      })
    },
    async prepareLogin(base, id) {
      const config = await serializedRead(async () => { await load(); return configFor(base, id) })
      if (!config.accountId) throw fail('ACCOUNT_NOT_FOUND', '请选择一个独立账号。')
      const cli = await inspectCli(config)
      assertCliVersion(cli)
      const invocation = await resolveInvocation(cli.path)
      assertAccountInvocation(invocation)
      // Never write embedded proxy credentials (username:password) into login.ps1 on disk.
      const proxyHasAuth = hasProxyCredentials(config.proxyUrl)
      const diskSafeConfig = proxyHasAuth ? { ...config, proxyUrl: '' } : config
      const env = isolatedAccountEnv(diskSafeConfig, {})
      const settings = Object.entries(env).map(([key, value]) => `[Environment]::SetEnvironmentVariable(${quotePs(key)}, ${quotePs(value)}, 'Process')`).join('\r\n')
      // ProcessStartInfo preserves empty argv on Windows PowerShell 5.1;
      // invoking `& cli --tools ''` there silently drops the empty argument.
      const argumentsText = [...invocation.args, '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}'].map(quoteWindowsArg).join(' ')
      const expectedVersionPattern = String(cli.version ?? '').trim().replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
      const versionArguments = [...invocation.args, '--version'].map(quoteWindowsArg).join(' ')
      const authProxyNotice = proxyHasAuth
        ? "Write-Host 'Note: Authenticated proxy credentials are never written to disk; set $env:HTTPS_PROXY in this PowerShell window before login if needed.'\r\n"
        : ''
      const wildcardNoProxyCleanup = diskSafeConfig.proxyUrl
        ? "if($env:NO_PROXY -and (($env:NO_PROXY -split ',') | Where-Object { $_.Trim() -in @('*','.','0.0.0.0/0') })){ [Environment]::SetEnvironmentVariable('NO_PROXY', $null, 'Process'); [Environment]::SetEnvironmentVariable('no_proxy', $null, 'Process') }\r\n"
        : ''
      const script = `# Local official CLI sign-in. No credentials in this script.\r\n$ErrorActionPreference='Stop'\r\n${settings}\r\nGet-ChildItem Env: | Where-Object { $_.Name -match '^(CODEBUDDY|WORKBUDDY|ACC_PRODUCT_CONFIG|ANTHROPIC_|OPENAI_API_KEY$|DEEPSEEK_API_KEY$|GITHUB_TOKEN$|GH_TOKEN$|NPM_TOKEN$|AWS_ACCESS_KEY_ID$|AWS_SECRET_ACCESS_KEY$|AWS_SESSION_TOKEN$|GOOGLE_APPLICATION_CREDENTIALS$|HOMEDRIVE$|HOMEPATH$)' -and $_.Name -notin @(${Object.keys(env).map(quotePs).join(',')}) } | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process') }\r\n[Environment]::SetEnvironmentVariable('NODE_OPTIONS', $null, 'Process')\r\n[Environment]::SetEnvironmentVariable('NODE_TLS_REJECT_UNAUTHORIZED', $null, 'Process')\r\n${wildcardNoProxyCleanup}Set-Location -LiteralPath ${quotePs(config.accountRoot)}\r\n${authProxyNotice}Write-Host 'Complete official ${siteLabel} login, then /exit. This environment stores one login.'\r\n$start=New-Object System.Diagnostics.ProcessStartInfo\r\n$start.UseShellExecute=$false\r\n$start.FileName=${quotePs(invocation.command)}\r\n$start.Arguments=${quotePs(argumentsText)}\r\n$start.WorkingDirectory=${quotePs(config.accountRoot)}\r\n$child=[System.Diagnostics.Process]::Start($start)\r\n$child.WaitForExit()\r\nexit $child.ExitCode\r\n`
      // 在 WaitForExit 之前启动 ReadToEndAsync 异步排空标准输出/错误管道，彻底避免超过 4 KiB 管道缓冲区时触发 .NET 死锁
      const versionGuard = `$check=New-Object System.Diagnostics.ProcessStartInfo\r\n$check.UseShellExecute=$false\r\n$check.CreateNoWindow=$true\r\n$check.RedirectStandardOutput=$true\r\n$check.RedirectStandardError=$true\r\n$check.FileName=${quotePs(invocation.command)}\r\n$check.Arguments=${quotePs(versionArguments)}\r\n$checkProcess=[System.Diagnostics.Process]::Start($check)\r\n$outTask=$checkProcess.StandardOutput.ReadToEndAsync()\r\n$errTask=$checkProcess.StandardError.ReadToEndAsync()\r\nif(-not $checkProcess.WaitForExit(10000)){ $checkProcess.Kill(); throw 'CLI version check timed out; sign-in was not started.' }\r\n$versionText=$outTask.GetAwaiter().GetResult()\r\n$null=$errTask.GetAwaiter().GetResult()\r\nif($checkProcess.ExitCode -ne 0 -or $versionText.Trim() -notmatch '^(?:CodeBuddy CLI\\s+)?${expectedVersionPattern}$'){ throw 'CLI version changed since this script was generated; regenerate the login command. Sign-in was not started.' }\r\n`
      const guardedScript = script.replace("Write-Host 'Complete official", () => versionGuard + "Write-Host 'Complete official")
      await noLinks(config.accountRoot)
      const scriptPath = path.join(config.accountRoot, 'login.ps1')
      try { const stat = await lstat(scriptPath); if (!stat.isFile() || stat.isSymbolicLink()) throw fail('ACCOUNT_PATH_INVALID', '登录脚本路径异常，已停止。') } catch (error) { if (error.code !== 'ENOENT') throw error }
      // 使用独占临时文件 + 原子重命名写入，避免 TOCTOU 符号链接替换与半截脚本残留
      const tmpScriptPath = path.join(config.accountRoot, `.login.${randomUUID()}.tmp`)
      try {
        await writeFile(tmpScriptPath, '\ufeff' + guardedScript, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
        await renameWithRetry(tmpScriptPath, scriptPath)
        invalidateSnapshot()
      } catch (error) {
        await unlink(tmpScriptPath).catch(() => {})
        throw error
      }
      return config
    }
  }
}
  return { ACCOUNT_CLI_MIN_VERSION, ACCOUNT_CLI_VERIFIED_VERSIONS, ACCOUNT_CLI_VERSION, ACCOUNT_CLI_VERSIONS, accountInvocationForm, assertAccountInvocation, accountDirectory, accountModelId, parseAccountModel, isolatedAccountEnv, createAccountStore }
}
