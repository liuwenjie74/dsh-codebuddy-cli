import { validProxyUrl } from './net.js'

export const QUOTA_ACTIONS = ['quotaStart', 'quotaPoll', 'quotaRefresh', 'quotaDisconnect', 'quotaRead']

const QUOTA_PENDING_TTL = 14 * 60 * 1000
const QUOTA_CACHE_TTL = 5 * 60 * 1000
const QUOTA_LOG_COOLDOWN = 5 * 60 * 1000
const QUOTA_EXPIRY_SKEW = 60 * 1000
const QUOTA_REJECT_LIMIT = 3
const INVALID_PROXY_MESSAGE = '代理地址格式不合法，请填写 http://、https://、socks5:// 或 socks5h:// 地址。'

/**
 * 双区共享的并发槽位门控：支持 maxConcurrency 排队、取消接力唤醒及卸载排空。
 */
export function createConcurrencyGate({ CodeBuddyCliError, getActiveCalls, setActiveCalls, getLimit }) {
  const slotWaiters = []
  let pendingSlots = 0
  let generation = 0

  const resolveCurrentLimit = (fallbackLimit) => {
    const raw = typeof getLimit === 'function' ? getLimit() : fallbackLimit
    return Number.isSafeInteger(raw) && raw > 0 ? raw : 0
  }

  const giveSlotToNext = (slotGen = generation) => {
    if (slotGen !== generation) return false
    while (slotWaiters.length > 0) {
      const next = slotWaiters.shift()
      if (next(false, true)) return true
    }
    return false
  }

  const drainWaiters = (fallbackLimit = 0, slotGen = generation) => {
    if (slotGen !== generation || slotWaiters.length === 0) return
    const curLimit = resolveCurrentLimit(fallbackLimit)
    if (curLimit <= 0) {
      // 运行时热改回无限制（0）时，直接放行全部排队等待者
      while (slotWaiters.length > 0) {
        const next = slotWaiters.shift()
        next(false, false)
      }
      return
    }
    while (slotWaiters.length > 0 && getActiveCalls() + pendingSlots < curLimit) {
      if (giveSlotToNext(slotGen)) pendingSlots += 1
      else break
    }
  }

  function notifyLimitChanged() {
    drainWaiters(resolveCurrentLimit(0), generation)
  }

  async function acquireCallSlot(limit, signal) {
    const slotGen = generation
    if (slotWaiters.length > 0) drainWaiters(limit, slotGen)
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      let releasedUnlimited = false
      return {
        isCurrent: () => slotGen === generation,
        promote: () => {},
        release() {
          if (releasedUnlimited) return
          releasedUnlimited = true
          // 若运行中途 maxConcurrency 从 0 热改为正数，释放无限制请求时必须按最新上限唤醒排队者，防止永久死锁
          drainWaiters(0, slotGen)
        }
      }
    }
    let handedOff = false
    if (getActiveCalls() + pendingSlots >= limit || slotWaiters.length > 0) {
      while (true) {
        if (signal?.aborted) throw new CodeBuddyCliError('ABORTED', '请求已取消。')
        handedOff = await new Promise((resolve, reject) => {
          let settled = false
          const wake = (disposed = false, handoff = false) => {
            if (settled) return false
            settled = true
            signal?.removeEventListener('abort', onAbort)
            if (disposed || signal?.aborted || slotGen !== generation) {
              reject(new CodeBuddyCliError('ABORTED', '请求已取消。'))
              return false
            }
            resolve(handoff)
            return true
          }
          const onAbort = () => {
            if (settled) return
            settled = true
            const idx = slotWaiters.indexOf(wake)
            if (idx >= 0) slotWaiters.splice(idx, 1)
            reject(new CodeBuddyCliError('ABORTED', '请求已取消。'))
          }
          slotWaiters.push(wake)
          signal?.addEventListener('abort', onAbort, { once: true })
        })
        const curLimit = resolveCurrentLimit(limit)
        if (handedOff || curLimit <= 0 || (getActiveCalls() + pendingSlots < curLimit && slotWaiters.length === 0)) break
      }
    }
    if (signal?.aborted || slotGen !== generation) {
      if (slotGen === generation) {
        if (handedOff) {
          if (!giveSlotToNext(slotGen)) pendingSlots = Math.max(0, pendingSlots - 1)
        } else {
          drainWaiters(limit, slotGen)
        }
      }
      throw new CodeBuddyCliError('ABORTED', '请求已取消。')
    }
    // 仅非 handoff 场景增加 pendingSlots；handoff 场景槽位所有权已直接由释放者移交，杜绝高并发插队饥饿
    if (!handedOff) pendingSlots += 1
    let promoted = false
    let released = false
    return {
      isCurrent: () => slotGen === generation,
      promote() {
        if (promoted || slotGen !== generation) return
        promoted = true
        pendingSlots = Math.max(0, pendingSlots - 1)
      },
      release() {
        if (released) return
        released = true
        // 仅在当前生命周期内释放槽位并按当前最新上限移交给队首 waiter，防止热重载错乱与热改上限饥饿
        if (slotGen !== generation) return
        if (promoted) {
          drainWaiters(limit, slotGen)
        } else {
          pendingSlots = Math.max(0, pendingSlots - 1)
          drainWaiters(limit, slotGen)
        }
      }
    }
  }

  function resetConcurrencyGate() {
    generation += 1
    pendingSlots = 0
    setActiveCalls(0)
    while (slotWaiters.length > 0) {
      const wake = slotWaiters.shift()
      wake(true)
    }
  }

  return { acquireCallSlot, notifyLimitChanged, resetConcurrencyGate }
}

/**
 * 双区共享的账号额度控制器：封装 CLI/设备授权双源读取、缓存、旧授权迁移、
 * 连续拒绝清除、飞行中 epoch 竞态防护及诊断降噪日志。
 */
export function createQuotaController({
  region,
  officialHome,
  inspectCliCredential,
  createQuotaStore,
  createProxyFetch,
  requestLoginState,
  exchangeLoginToken,
  fetchLoginAccount,
  readQuota,
  refreshAccessToken,
  signal
}) {
  let activeQuotaStore = null
  const getQuotaStore = () => (activeQuotaStore ??= createQuotaStore())
  const quotaState = { pending: new Map(), byKey: new Map() }
  let quotaLogSink = null
  let accountsRef = null
  const quotaLoggedAt = new Map()
  const legacyAdopted = new Set()
  const legacyAdoptInFlight = new Map()
  const quotaFailures = new Map()
  const quotaInFlight = new Map()
  const quotaEpoch = new Map()
  let epochSeq = 0
  let generation = 0
  const MAX_TRACKED_KEYS = 256

  const pruneOldMapEntries = (map, ttlMs, maxSize = MAX_TRACKED_KEYS) => {
    const now = Date.now()
    for (const [k, v] of map) {
      const ts = typeof v === 'number' ? v : (v?.at || 0)
      if (ttlMs > 0 && now - ts > ttlMs) map.delete(k)
    }
    while (map.size > maxSize) map.delete(map.keys().next().value)
  }

  const currentQuotaEpoch = (key) => `${generation}:${quotaEpoch.get(key) || 0}`
  const bumpQuotaEpoch = (key) => {
    // 使用单调递增全局序列，确保同一 key 永不因删除后归零而与历史在途请求撞车
    epochSeq += 1
    quotaEpoch.set(key, epochSeq)
    if (quotaEpoch.size > 1024) quotaEpoch.delete(quotaEpoch.keys().next().value)
  }
  const quotaKey = (config) => String(config?.accountId || 'legacy')
  const emptyBalance = () => ({ available: false, officialHome })
  const quotaRejected = (result) => !!result && (result.code === 'QUOTA_REFRESH_REJECTED'
    || (result.code === 'QUOTA_BILLING_FAILED' && (result.status === 401 || result.status === 403)))

  const resolveProxyFetch = (proxyUrl) => {
    const raw = String(proxyUrl ?? '').trim()
    if (raw && !validProxyUrl(raw)) {
      return { ok: false, code: 'PROXY_URL_INVALID', message: INVALID_PROXY_MESSAGE }
    }
    try {
      return { ok: true, fetchImpl: createProxyFetch(proxyUrl) }
    } catch (error) {
      if (error?.code === 'PROXY_URL_INVALID' || /invalid proxyUrl/iu.test(String(error?.message || ''))) {
        return { ok: false, code: 'PROXY_URL_INVALID', message: INVALID_PROXY_MESSAGE }
      }
      throw error
    }
  }

  const resetQuotaRejections = (key) => {
    quotaFailures.delete(key)
  }

  async function recordQuotaRejection(key, { expectedRefreshToken = '', limit = QUOTA_REJECT_LIMIT } = {}) {
    const effectiveLimit = Number.isSafeInteger(limit) && limit > 0 ? limit : QUOTA_REJECT_LIMIT
    const attempts = (quotaFailures.get(key) || 0) + 1
    quotaFailures.set(key, attempts)
    quotaState.byKey.delete(key)
    if (attempts >= effectiveLimit) {
      quotaFailures.delete(key)
      await getQuotaStore().clear(key, expectedRefreshToken ? { expectedRefreshToken } : undefined).catch(() => {})
      return { cleared: true, attempts, limit: effectiveLimit }
    }
    return { cleared: false, attempts, limit: effectiveLimit }
  }

  function logQuotaFailure(code, key = 'legacy') {
    if (!quotaLogSink || !code) return
    const slot = String(key) + '|' + String(code)
    if (Date.now() - (quotaLoggedAt.get(slot) || 0) < QUOTA_LOG_COOLDOWN) return
    pruneOldMapEntries(quotaLoggedAt, QUOTA_LOG_COOLDOWN * 2)
    quotaLoggedAt.set(slot, Date.now())
    try {
      void quotaLogSink.record({
        at: Date.now(),
        state: 'error',
        model: 'quota',
        ...(key !== 'legacy' ? { accountId: String(key) } : {}),
        errorCode: code
      })
    } catch { /* logging must never break a read */ }
  }

  async function adoptLegacyGrant(key) {
    if (key === 'legacy' || !accountsRef || legacyAdopted.has(key)) return
    if (legacyAdoptInFlight.has(key)) return legacyAdoptInFlight.get(key)
    const epoch = currentQuotaEpoch(key)
    const task = (async () => {
      try {
        if (await accountsRef.defaultAccountId() !== key) return
        const store = getQuotaStore()
        const stored = await (typeof store.readStrict === 'function' ? store.readStrict('legacy') : store.read('legacy'))
        if (!stored) {
          legacyAdopted.add(key)
          return
        }
        const existing = await (typeof store.readStrict === 'function' ? store.readStrict(key) : store.read(key))
        if (currentQuotaEpoch(key) !== epoch) return
        if (!existing) {
          await store.write(key, { ...stored, savedAt: Date.now() })
          await store.clear('legacy')
        }
        legacyAdopted.add(key)
      } catch { /* a failed read/move must never block quota reads or prematurely mark adopted */ }
    })().finally(() => { legacyAdoptInFlight.delete(key) })
    legacyAdoptInFlight.set(key, task)
    return task
  }

  function quotaSummary(quota, account, source = 'device') {
    return {
      available: true,
      officialHome,
      source,
      remain: quota.remain,
      total: quota.total,
      used: quota.used,
      packages: quota.packages.map(item => ({ name: item.name, remain: item.remain, total: item.total, used: item.used, expireAt: item.expireAt })),
      nickname: account?.nickname ?? '',
      emptyAccounts: quota.emptyAccounts === true,
      updatedAt: quota.fetchedAt
    }
  }

  async function readAccountQuotaInner(config, key, { force = false } = {}) {
    const epoch = currentQuotaEpoch(key)
    const stale = () => currentQuotaEpoch(key) !== epoch
    await adoptLegacyGrant(key)
    if (stale()) return { ok: false, code: 'QUOTA_NOT_AUTHORIZED', message: '账号授权状态已变更，请重试。' }
    const cached = quotaState.byKey.get(key)
    if (!force && cached && Date.now() - cached.updatedAt < QUOTA_CACHE_TTL) return { ok: true, balance: cached, cached: true }
    const cli = await inspectCliCredential({ home: config?.accountHome || '', region, localOnly: !config?.accountId })
    let cliFailure = null
    if (cli.present && cli.code === '') {
      const account = { uid: cli.uid, domain: cli.domain, nickname: cli.nickname, enterpriseId: '' }
      const resolvedProxy = resolveProxyFetch(config?.proxyUrl)
      if (!resolvedProxy.ok) return resolvedProxy
      const quota = await readQuota({ region, accessToken: cli.accessToken, account, fetchImpl: resolvedProxy.fetchImpl, signal })
      if (quota.ok) {
        resetQuotaRejections(key)
        const balance = { ...quotaSummary(quota, account, 'cli'), credentialExpiresAt: cli.expiresAt }
        if (!stale()) quotaState.byKey.set(key, balance)
        return { ok: true, balance }
      }
      if (quota.code === 'QUOTA_NETWORK' || quota.code === 'PROXY_URL_INVALID') return quota
      cliFailure = quota
    }
    const quotaStore = getQuotaStore()
    const withLock = typeof quotaStore.refreshWithLock === 'function'
      ? async (work) => {
        try { return await quotaStore.refreshWithLock(key, work) }
        catch (err) {
          if (err?.code === 'quota-lock-busy') return { ok: false, code: 'QUOTA_NETWORK', message: '另一进程正在刷新授权令牌，请稍后重试。' }
          throw err
        }
      }
      : (work) => work()
    const stored = await quotaStore.read(key)
    if (stored && stored.source === 'device' && stored.refreshToken) {
      const resolvedDeviceProxy = resolveProxyFetch(config?.proxyUrl)
      if (!resolvedDeviceProxy.ok) return resolvedDeviceProxy
      const deviceFetch = resolvedDeviceProxy.fetchImpl
      const account = { uid: stored.uid, domain: stored.domain, nickname: stored.nickname || '', enterpriseId: '' }
      const reusable = !!stored.accessToken && stored.expiresAt > Date.now() + QUOTA_EXPIRY_SKEW
      let accessToken = reusable ? stored.accessToken : ''
      let expiresAt = reusable ? stored.expiresAt : 0
      let rotated = ''
      let persisted = false
      let activeRefreshToken = stored.refreshToken
      if (!accessToken) {
        const refreshOutcome = await withLock(async () => {
          // 锁内重读最新磁盘记录：若并发流程已刷新出有效新 accessToken，直接复用避免二次消耗旋转令牌
          const latest = await quotaStore.read(key)
          if (!latest || !latest.refreshToken) return { ok: false, code: 'QUOTA_NOT_AUTHORIZED', message: '账号授权状态已变更，请重试。' }
          if (latest.accessToken && latest.expiresAt > Date.now() + QUOTA_EXPIRY_SKEW) {
            return { ok: true, reused: true, accessToken: latest.accessToken, expiresAt: latest.expiresAt, refreshToken: latest.refreshToken }
          }
          activeRefreshToken = latest.refreshToken
          const token = await refreshAccessToken({ region, refreshToken: latest.refreshToken, fetchImpl: deviceFetch, signal })
          if (!token.ok) return { ...token, failedRefreshToken: latest.refreshToken }
          if (stale()) return { ok: false, code: 'QUOTA_NOT_AUTHORIZED', message: '账号授权状态已变更，请重试。' }
          const nextRefresh = token.refreshToken || latest.refreshToken
          const saved = await quotaStore.write(key, {
            source: 'device', refreshToken: nextRefresh, accessToken: token.accessToken, expiresAt: token.expiresAt || 0,
            uid: latest.uid, nickname: latest.nickname || '', domain: latest.domain, savedAt: Date.now()
          }).then(() => true, () => false)
          return { ok: true, reused: false, persisted: saved, accessToken: token.accessToken, expiresAt: token.expiresAt || 0, refreshToken: token.refreshToken || '' }
        })
        if (!refreshOutcome.ok) {
          if (!quotaRejected(refreshOutcome)) return refreshOutcome
          if (stale()) return refreshOutcome
          const rejection = await recordQuotaRejection(key, {
            expectedRefreshToken: refreshOutcome.failedRefreshToken || activeRefreshToken
          })
          if (rejection.cleared) {
            return { ...refreshOutcome, cleared: true, attempts: rejection.attempts, message: '授权连续 ' + rejection.attempts + ' 次被拒绝，本地记录已清除，请重新授权。' }
          }
          return { ...refreshOutcome, attempts: rejection.attempts, limit: rejection.limit, message: '授权被上游拒绝，本地记录已保留（第 ' + rejection.attempts + '/' + rejection.limit + ' 次）。' }
        }
        resetQuotaRejections(key)
        accessToken = refreshOutcome.accessToken
        expiresAt = refreshOutcome.expiresAt || 0
        rotated = refreshOutcome.refreshToken || ''
        if (rotated) activeRefreshToken = rotated
        persisted = refreshOutcome.persisted === true || refreshOutcome.reused === true
      }
      let quota = await readQuota({ region, accessToken, account, fetchImpl: deviceFetch, signal })
      if (!quota.ok && quotaRejected(quota) && stored.refreshToken && reusable) {
        const retryOutcome = await withLock(async () => {
          const latest = await quotaStore.read(key)
          if (!latest || !latest.refreshToken) return { ok: false, code: 'QUOTA_NOT_AUTHORIZED' }
          activeRefreshToken = latest.refreshToken
          if (latest.accessToken && latest.accessToken !== accessToken && latest.expiresAt > Date.now() + QUOTA_EXPIRY_SKEW) {
            return { ok: true, reused: true, accessToken: latest.accessToken, expiresAt: latest.expiresAt, refreshToken: latest.refreshToken }
          }
          const retry = await refreshAccessToken({ region, refreshToken: latest.refreshToken, fetchImpl: deviceFetch, signal })
          if (!retry.ok) return { ...retry, failedRefreshToken: latest.refreshToken }
          if (stale()) return { ok: false, code: 'QUOTA_NOT_AUTHORIZED', message: '账号授权状态已变更，请重试。' }
          const nextRefresh = retry.refreshToken || latest.refreshToken
          const saved = await quotaStore.write(key, {
            source: 'device', refreshToken: nextRefresh, accessToken: retry.accessToken, expiresAt: retry.expiresAt || 0,
            uid: latest.uid, nickname: latest.nickname || '', domain: latest.domain, savedAt: Date.now()
          }).then(() => true, () => false)
          return { ok: true, reused: false, persisted: saved, accessToken: retry.accessToken, expiresAt: retry.expiresAt || 0, refreshToken: retry.refreshToken || '' }
        })
        if (retryOutcome.ok) {
          accessToken = retryOutcome.accessToken
          expiresAt = retryOutcome.expiresAt || 0
          rotated = retryOutcome.refreshToken || rotated
          if (rotated) activeRefreshToken = rotated
          persisted = retryOutcome.persisted === true || retryOutcome.reused === true
          quota = await readQuota({ region, accessToken, account, fetchImpl: deviceFetch, signal })
        } else if (quotaRejected(retryOutcome)) {
          quota = retryOutcome
        } else {
          return retryOutcome
        }
      }
      if (!quota.ok) {
        if (quotaRejected(quota)) {
          if (stale()) return quota
          const rejection = await recordQuotaRejection(key, { expectedRefreshToken: activeRefreshToken })
          if (rejection.cleared) {
            return { ...quota, cleared: true, attempts: rejection.attempts, message: '授权连续 ' + rejection.attempts + ' 次被拒绝，本地记录已清除，请重新授权。' }
          }
          return { ...quota, attempts: rejection.attempts, limit: rejection.limit, message: '授权被上游拒绝，本地记录已保留（第 ' + rejection.attempts + '/' + rejection.limit + ' 次）。' }
        }
        return quota
      }
      if (stale()) return { ok: false, code: 'QUOTA_NOT_AUTHORIZED', message: '账号授权状态已变更，请重试。' }
      resetQuotaRejections(key)
      if (!persisted && (rotated || accessToken !== stored.accessToken || expiresAt !== stored.expiresAt)) {
        await quotaStore.write(key, { source: 'device', refreshToken: activeRefreshToken, accessToken, expiresAt, uid: stored.uid, nickname: stored.nickname || '', domain: stored.domain, savedAt: Date.now() }).catch(() => {})
      }
      const balance = quotaSummary(quota, account, 'device')
      if (!stale()) quotaState.byKey.set(key, balance)
      return { ok: true, balance }
    }
    if (cliFailure) return cliFailure
    return { ok: false, code: cli.present ? (cli.code || 'QUOTA_NOT_AUTHORIZED') : 'QUOTA_NOT_AUTHORIZED', message: '此账号没有可用的登录凭据，无法读取额度。' }
  }

  async function readAccountQuota(config, { force = false } = {}) {
    const key = quotaKey(config)
    const epoch = currentQuotaEpoch(key)
    const existing = quotaInFlight.get(key)
    // 仅当在途请求与当前 epoch 一致且满足 force 要求时复用，避免 force: true 或重授权后拿到陈旧结果
    if (existing && existing.epoch === epoch && (!force || existing.force)) return existing.promise
    const entry = { epoch, force, promise: null }
    entry.promise = readAccountQuotaInner(config, key, { force }).finally(() => {
      if (quotaInFlight.get(key) === entry) quotaInFlight.delete(key)
    })
    quotaInFlight.set(key, entry)
    return entry.promise
  }

  async function handleQuotaAction(action, config) {
    const key = quotaKey(config)
    if (action === 'quotaStart') {
      const resolvedProxy = resolveProxyFetch(config?.proxyUrl)
      if (!resolvedProxy.ok) return resolvedProxy
      const started = await requestLoginState({ region, fetchImpl: resolvedProxy.fetchImpl, signal })
      if (!started.ok) return started
      pruneOldMapEntries(quotaState.pending, QUOTA_PENDING_TTL)
      quotaState.pending.set(key, { key, state: started.state, at: Date.now() })
      return { ok: true, url: started.url }
    }
    if (action === 'quotaPoll') {
      const pending = quotaState.pending.get(key)
      if (!pending || pending.key !== key || Date.now() - pending.at > QUOTA_PENDING_TTL) {
        if (pending && Date.now() - pending.at > QUOTA_PENDING_TTL) quotaState.pending.delete(key)
        return { ok: false, code: 'QUOTA_STATE_MISSING', message: '授权已过期，请重新发起授权。' }
      }
      const resolvedProxy = resolveProxyFetch(config?.proxyUrl)
      if (!resolvedProxy.ok) return resolvedProxy
      const epoch = currentQuotaEpoch(key)
      const fetchImpl = resolvedProxy.fetchImpl
      const token = await exchangeLoginToken({ region, state: pending.state, fetchImpl, signal })
      if (!token.ok) return token
      const account = await fetchLoginAccount({ region, state: pending.state, accessToken: token.accessToken, fetchImpl, signal })
      if (!account.ok) return account
      // 轮询期间若并发触发了断开授权或移除账号，阻断幽灵凭据写回磁盘与内存缓存
      if (currentQuotaEpoch(key) !== epoch) {
        return { ok: false, code: 'QUOTA_NOT_AUTHORIZED', message: '账号授权状态已变更，请重试。' }
      }
      // 先原子持久化新获取的 refreshToken 再查额度，防止 readQuota 瞬态失败导致已签发的一次性授权凭据丢失
      if (token.refreshToken) {
        const persisted = await getQuotaStore().write(key, { source: 'device', refreshToken: token.refreshToken, accessToken: token.accessToken, expiresAt: token.expiresAt || 0, uid: account.uid, nickname: account.nickname, domain: account.domain, savedAt: Date.now() }).then(() => true, () => false)
        if (!persisted) {
          return { ok: false, code: 'QUOTA_STORE_INVALID', message: '无法保存设备授权凭据，请检查本机目录权限或安全状态后重试。' }
        }
      }
      // 写盘 await 期间若并发断开授权或移除账号，清理刚写入记录并丢弃过时结果防止在 quotaState.byKey 复活幽灵缓存
      if (currentQuotaEpoch(key) !== epoch) {
        if (token.refreshToken) {
          await getQuotaStore().clear(key, { expectedRefreshToken: token.refreshToken }).catch(() => {})
        }
        return { ok: false, code: 'QUOTA_NOT_AUTHORIZED', message: '账号授权状态已变更，请重试。' }
      }
      if (quotaState.pending.get(key)?.state === pending.state) quotaState.pending.delete(key)
      bumpQuotaEpoch(key)
      resetQuotaRejections(key)
      const postPersistEpoch = currentQuotaEpoch(key)
      const quota = await readQuota({ region, accessToken: token.accessToken, account, fetchImpl, signal })
      if (!quota.ok) return quota
      if (currentQuotaEpoch(key) !== postPersistEpoch) {
        return { ok: false, code: 'QUOTA_NOT_AUTHORIZED', message: '账号授权状态已变更，请重试。' }
      }
      const balance = quotaSummary(quota, account, token.refreshToken ? 'device' : 'cli')
      quotaState.byKey.set(key, balance)
      return { ok: true, balance }
    }
    if (action === 'quotaRefresh' || action === 'quotaRead') {
      const result = await readAccountQuota(config, { force: action === 'quotaRefresh' })
      if (!result.ok) logQuotaFailure(result.code, key)
      return result
    }
    if (action === 'quotaDisconnect') {
      bumpQuotaEpoch(key)
      await getQuotaStore().clear(key).catch(() => {})
      quotaState.pending.delete(key)
      quotaFailures.delete(key)
      quotaState.byKey.delete(key)
      return { ok: true, balance: emptyBalance() }
    }
    return { ok: false, code: 'QUOTA_ACTION_UNKNOWN', message: 'unsupported quota action' }
  }

  async function removeAccount(id) {
    bumpQuotaEpoch(id)
    await getQuotaStore().clear(id).catch(() => {})
    quotaState.byKey.delete(id)
    quotaState.pending.delete(id)
    quotaFailures.delete(id)
    // quotaLoggedAt 的键格式为 `${key}|${code}`，同时清理精确键与前缀键彻底消除泄漏
    quotaLoggedAt.delete(id)
    const prefix = `${String(id)}|`
    for (const slot of quotaLoggedAt.keys()) {
      if (slot.startsWith(prefix)) quotaLoggedAt.delete(slot)
    }
    // 故意保留已递增的 quotaEpoch(id) 墓碑，防止在途读额/轮询请求把已删除账号的凭据幽灵复活写盘
    legacyAdopted.delete(id)
  }

  return {
    getQuotaStore,
    quotaState,
    attach(logs, accounts) {
      quotaLogSink = logs
      accountsRef = accounts
      return getQuotaStore()
    },
    detach(logs, accounts, storeForQuota) {
      if (quotaLogSink === logs) quotaLogSink = null
      if (accountsRef === accounts) accountsRef = null
      if (activeQuotaStore === storeForQuota) activeQuotaStore = null
      generation += 1
      quotaState.pending.clear()
      quotaState.byKey.clear()
      quotaInFlight.clear()
      legacyAdoptInFlight.clear()
      quotaFailures.clear()
      quotaLoggedAt.clear()
      quotaEpoch.clear()
      legacyAdopted.clear()
    },
    invalidateCache(key) {
      // 仅失效内存额度缓存，不清空跨模块共享的连续拒绝计数
      quotaState.byKey.delete(key)
    },
    recordQuotaRejection,
    resetQuotaRejections,
    readAccountQuota,
    handleQuotaAction,
    removeAccount
  }
}
