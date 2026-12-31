// Per-region account maintenance orchestrator:
//   - Manual & scheduled daily check-in (CN daily-checkin / INTL daily bonus beacon)
//   - Manual & scheduled token keepalive (device grant + opt-in atomic CLI .info refresh)
//
// Guarantees:
//   - Single-flight per account key (no concurrent duplicate check-ins or refreshes)
//   - Serial multi-account execution with 1050ms gap to respect upstream rate limits
//   - UTC+8 natural-day idempotency
//   - Active-call avoidance before touching CLI .info files
//   - Clean timer & AbortSignal teardown via caller's signal
import { inspectCliCredential, refreshCliCredentialFile } from './cli-credentials.js'
import { refreshAccessToken } from './quota-client.js'
import { createProxyFetch, validProxyUrl } from './net.js'
import { cstDateString, cstHour, runRegionCheckin } from './checkin-client.js'

const SCHEDULER_TICK_MS = 15 * 60 * 1000
const REPORT_GAP_MS = 1050
const EXPIRY_SKEW_MS = 60 * 1000
const CN_CHECKIN_HOURS = new Set([9, 21])
const INTL_CHECKIN_HOURS = new Set([8, 12, 16, 20])
const KEEPALIVE_HOUR = 22
const INVALID_PROXY_MESSAGE = '代理地址格式不合法，请填写 http://、https://、socks5:// 或 socks5h:// 地址。'

/**
 * 统一判定批量维护目标是否应纳入默认账号：CN 始终纳入，INTL 在非 Windows 单账号模式或无独立账号时纳入。
 */
export function shouldIncludeDefaultAccount({ region = 'cn', supported = true, accountCount = 0 } = {}) {
  return region !== 'intl' || supported === false || accountCount === 0
}

function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(false)
    const timer = setTimeout(() => { cleanup(); resolve(true) }, ms)
    const onAbort = () => { clearTimeout(timer); cleanup(); resolve(false) }
    const cleanup = () => { signal?.removeEventListener('abort', onAbort) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function createAccountMaintenance({
  region = 'cn',
  quotaStore,
  getAccounts,
  getConfig,
  getActiveCalls = () => 0,
  onQuotaInvalidated = () => {},
  recordQuotaRejection = null,
  resetQuotaRejections = null,
  rejectLimit = 3,
  fetchImpl = fetch
} = {}) {
  const checkinByKey = new Map()
  const keepaliveByKey = new Map()
  const inFlightCheckin = new Map()
  const inFlightKeepalive = new Map()
  const quotaRejects = new Map()

  const keyOf = (config) => config?.accountId || 'legacy'
  const resolveFetch = (config) => {
    const rawProxy = String(config?.proxyUrl ?? '').trim()
    if (rawProxy && !validProxyUrl(rawProxy)) {
      return { ok: false, code: 'PROXY_URL_INVALID', message: INVALID_PROXY_MESSAGE }
    }
    try {
      return { ok: true, fetchImpl: createProxyFetch(config?.proxyUrl, fetchImpl) }
    } catch (error) {
      if (error?.code === 'PROXY_URL_INVALID' || /invalid proxyUrl/iu.test(String(error?.message || ''))) {
        return { ok: false, code: 'PROXY_URL_INVALID', message: INVALID_PROXY_MESSAGE }
      }
      throw error
    }
  }
  const resetRejectState = (key) => {
    quotaRejects.delete(key)
    if (typeof resetQuotaRejections === 'function') {
      try { resetQuotaRejections(key) } catch {}
    }
  }

  const withRefreshLock = (key, work) => typeof quotaStore?.refreshWithLock === 'function'
    ? Promise.resolve(quotaStore.refreshWithLock(key, work)).catch((err) => {
      if (err?.code === 'quota-lock-busy') return { ok: false, code: 'QUOTA_NETWORK', message: '另一进程正在刷新授权令牌，请稍后重试。' }
      throw err
    })
    : work()

  const accountEpochs = new Map()
  let epochSeq = 0
  const epochOf = (key) => accountEpochs.get(key) || 0
  const bumpEpoch = (key) => {
    epochSeq += 1
    accountEpochs.set(key, epochSeq)
    if (accountEpochs.size > 1024) accountEpochs.delete(accountEpochs.keys().next().value)
  }

  function attachSharedAbort(entry, signal, onAbortResult, onLastAbort) {
    if (signal?.aborted) return Promise.resolve(onAbortResult())
    entry.subscribers += 1
    let detached = false
    const detach = () => {
      if (detached) return
      detached = true
      entry.subscribers = Math.max(0, entry.subscribers - 1)
      if (entry.subscribers === 0 && entry.controller) {
        // 最后一个订阅者取消时同步移除飞行中条目，防止窗口期内新请求复用已中止的僵尸任务
        try { onLastAbort?.() } catch {}
        try { entry.controller.abort() } catch {}
      }
    }
    if (!signal) return entry.promise.finally(detach)
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        detach()
        resolve(onAbortResult())
      }
      signal.addEventListener('abort', onAbort, { once: true })
      entry.promise.then(
        (val) => { signal.removeEventListener('abort', onAbort); detach(); resolve(val) },
        (err) => { signal.removeEventListener('abort', onAbort); detach(); reject(err) }
      )
    })
  }

  async function handleRefreshRejection(key, expectedRefreshToken) {
    if (typeof recordQuotaRejection === 'function') {
      const outcome = await recordQuotaRejection(key, { expectedRefreshToken, limit: rejectLimit })
      try { onQuotaInvalidated(key) } catch {}
      return Boolean(outcome?.cleared)
    }
    const count = (quotaRejects.get(key) || 0) + 1
    quotaRejects.set(key, count)
    try { onQuotaInvalidated(key) } catch {}
    if (count >= rejectLimit && typeof quotaStore?.clear === 'function') {
      quotaRejects.delete(key)
      await quotaStore.clear(key, { expectedRefreshToken }).catch(() => {})
      return true
    }
    return false
  }

  async function refreshDeviceTokenForCheckin(config, key, cli, signal, expectedEpoch, staleAccessToken = '', resolvedFetchImpl = null) {
    return withRefreshLock(key, async () => {
      if (epochOf(key) !== expectedEpoch || signal?.aborted) {
        return { ok: false, code: 'CHECKIN_ABORTED', message: '签到请求已中止' }
      }
      // 锁内重读磁盘，避免与并发保活/配额读取重复消费旋转 refreshToken
      const latest = await quotaStore.read(key)
      if (!latest || !latest.refreshToken) {
        return { ok: false, code: cli.code || 'CHECKIN_NO_TOKEN', message: '未找到可用的登录凭据。' }
      }
      const lockedNow = Date.now()
      if (latest.accessToken && latest.accessToken !== staleAccessToken && latest.expiresAt > lockedNow + EXPIRY_SKEW_MS) {
        return {
          ok: true,
          source: 'device',
          fromCache: false,
          accessToken: latest.accessToken,
          account: { uid: latest.uid || cli.uid || '', nickname: latest.nickname || cli.nickname || '', domain: latest.domain || cli.domain || '' }
        }
      }
      let effectiveFetch = resolvedFetchImpl
      if (!effectiveFetch) {
        const fetched = resolveFetch(config)
        if (!fetched.ok) return fetched
        effectiveFetch = fetched.fetchImpl
      }
      const minted = await refreshAccessToken({ region, refreshToken: latest.refreshToken, fetchImpl: effectiveFetch, signal })
      if (epochOf(key) !== expectedEpoch || signal?.aborted) {
        return { ok: false, code: 'CHECKIN_ABORTED', message: '签到请求已中止' }
      }
      if (!minted.ok) {
        if (minted.code === 'QUOTA_REFRESH_REJECTED') {
          await handleRefreshRejection(key, latest.refreshToken)
        }
        return { ok: false, code: minted.code || 'CHECKIN_UNAUTHORIZED', message: minted.message || '令牌刷新失败。' }
      }
      resetRejectState(key)
      await quotaStore.write(key, {
        ...latest,
        accessToken: minted.accessToken,
        refreshToken: minted.refreshToken || latest.refreshToken,
        expiresAt: minted.expiresAt || latest.expiresAt || 0,
        savedAt: lockedNow
      }).catch(() => {})
      return {
        ok: true,
        source: 'device',
        fromCache: false,
        accessToken: minted.accessToken,
        account: { uid: latest.uid || cli.uid || '', nickname: latest.nickname || cli.nickname || '', domain: latest.domain || cli.domain || '' }
      }
    })
  }

  async function resolveTokenForCheckin(config, signal, expectedEpoch, resolvedFetchImpl = null) {
    const key = keyOf(config)
    const cli = await inspectCliCredential({
      home: config?.accountHome || config?.homeDir || '',
      region,
      localOnly: !config?.accountId
    })
    if (cli.present && !cli.code && cli.accessToken) {
      return {
        ok: true,
        source: 'cli',
        fromCache: false,
        cli,
        accessToken: cli.accessToken,
        account: { uid: cli.uid, nickname: cli.nickname, domain: cli.domain }
      }
    }
    const stored = await quotaStore.read(key)
    if (!stored || !stored.refreshToken) {
      return { ok: false, code: cli.code || 'CHECKIN_NO_TOKEN', message: '未找到可用的登录凭据。' }
    }
    const now = Date.now()
    if (stored.accessToken && stored.expiresAt > now + EXPIRY_SKEW_MS) {
      return {
        ok: true,
        source: 'device',
        fromCache: true,
        cli,
        accessToken: stored.accessToken,
        account: { uid: stored.uid || cli.uid || '', nickname: stored.nickname || cli.nickname || '', domain: stored.domain || cli.domain || '' }
      }
    }
    return refreshDeviceTokenForCheckin(config, key, cli, signal, expectedEpoch, '', resolvedFetchImpl)
  }

  async function checkinAccount(config, { force = false, signal } = {}) {
    const key = keyOf(config)
    const today = cstDateString()
    const cached = checkinByKey.get(key)
    const abortResult = () => ({ ok: false, code: 'CHECKIN_ABORTED', message: '签到请求已中止', checkin: checkinByKey.get(key) || null })
    if (signal?.aborted) return abortResult()
    if (!force && cached && cached.date === today && cached.ok && !cached.notRecorded) {
      return { ok: true, checkin: cached }
    }
    const resolvedFetch = resolveFetch(config)
    if (!resolvedFetch.ok) {
      const record = { at: Date.now(), date: today, ok: false, already: false, notRecorded: false, credit: 0, energy: 0, streak: cached?.streak || 0, code: resolvedFetch.code, message: resolvedFetch.message }
      checkinByKey.set(key, record)
      return { ok: false, code: record.code, message: record.message, checkin: record }
    }
    const effectiveFetch = resolvedFetch.fetchImpl
    const pending = inFlightCheckin.get(key)
    if (pending) return attachSharedAbort(pending, signal, abortResult, () => { if (inFlightCheckin.get(key) === pending) inFlightCheckin.delete(key) })

    const startEpoch = epochOf(key)
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    const sharedSignal = controller?.signal
    const work = (async () => {
      const resolved = await resolveTokenForCheckin(config, sharedSignal, startEpoch, effectiveFetch)
      if (sharedSignal?.aborted || epochOf(key) !== startEpoch || resolved.code === 'CHECKIN_ABORTED') {
        return abortResult()
      }
      if (!resolved.ok) {
        const record = { at: Date.now(), date: today, ok: false, already: false, notRecorded: false, credit: 0, energy: 0, streak: cached?.streak || 0, code: resolved.code, message: resolved.message }
        checkinByKey.set(key, record)
        return { ok: false, code: resolved.code, message: resolved.message, checkin: record }
      }
      let res = await runRegionCheckin({
        region,
        accessToken: resolved.accessToken,
        account: resolved.account,
        fetchImpl: effectiveFetch,
        signal: sharedSignal
      })
      // 复用缓存设备令牌或 CLI 凭据遇上游提前吊销返回 401 时，持锁通过设备授权重试签到一次
      if (!res.ok && res.code === 'CHECKIN_UNAUTHORIZED' && !sharedSignal?.aborted && epochOf(key) === startEpoch) {
        if (resolved.source === 'device' && resolved.fromCache === true) {
          const refreshed = await refreshDeviceTokenForCheckin(config, key, resolved.cli || {}, sharedSignal, startEpoch, resolved.accessToken, effectiveFetch)
          if (refreshed.ok && !sharedSignal?.aborted && epochOf(key) === startEpoch) {
            res = await runRegionCheckin({
              region,
              accessToken: refreshed.accessToken,
              account: refreshed.account,
              fetchImpl: effectiveFetch,
              signal: sharedSignal
            })
          } else if (!refreshed.ok && refreshed.code !== 'CHECKIN_ABORTED') {
            res = { ok: false, code: refreshed.code, message: refreshed.message }
          }
        } else if (resolved.source === 'cli' && typeof quotaStore?.read === 'function') {
          const stored = await quotaStore.read(key)
          if (stored && stored.refreshToken && !sharedSignal?.aborted && epochOf(key) === startEpoch) {
            const usedCachedDeviceToken = Boolean(stored.accessToken && stored.expiresAt > Date.now() + EXPIRY_SKEW_MS && stored.accessToken !== resolved.accessToken)
            const fallback = usedCachedDeviceToken
              ? {
                  ok: true,
                  accessToken: stored.accessToken,
                  account: { uid: stored.uid || resolved.account.uid || '', nickname: stored.nickname || resolved.account.nickname || '', domain: stored.domain || resolved.account.domain || '' }
                }
              : await refreshDeviceTokenForCheckin(config, key, resolved.cli || {}, sharedSignal, startEpoch, resolved.accessToken, effectiveFetch)
            if (fallback.ok && !sharedSignal?.aborted && epochOf(key) === startEpoch) {
              res = await runRegionCheckin({
                region,
                accessToken: fallback.accessToken,
                account: fallback.account,
                fetchImpl: effectiveFetch,
                signal: sharedSignal
              })
              // 若复用的缓存设备令牌同样返回 401，最多再持锁刷新一次，避免循环重试
              if (usedCachedDeviceToken && !res.ok && res.code === 'CHECKIN_UNAUTHORIZED' && !sharedSignal?.aborted && epochOf(key) === startEpoch) {
                const refreshed = await refreshDeviceTokenForCheckin(config, key, resolved.cli || {}, sharedSignal, startEpoch, fallback.accessToken, effectiveFetch)
                if (refreshed.ok && !sharedSignal?.aborted && epochOf(key) === startEpoch) {
                  res = await runRegionCheckin({
                    region,
                    accessToken: refreshed.accessToken,
                    account: refreshed.account,
                    fetchImpl: effectiveFetch,
                    signal: sharedSignal
                  })
                } else if (!refreshed.ok && refreshed.code !== 'CHECKIN_ABORTED') {
                  res = { ok: false, code: refreshed.code, message: refreshed.message }
                }
              }
            } else if (!fallback.ok && fallback.code !== 'CHECKIN_ABORTED') {
              res = { ok: false, code: fallback.code, message: fallback.message }
            }
          }
        }
      }
      // 请求被取消或账号已删除/断开授权时，严禁将中止态覆写到既有的当日成功签到缓存
      if (sharedSignal?.aborted || epochOf(key) !== startEpoch || res.code === 'CHECKIN_ABORTED') {
        return abortResult()
      }
      if (res.ok) resetRejectState(key)
      const record = res.ok
        ? {
            at: Date.now(),
            date: res.date || today,
            ok: true,
            already: res.already === true,
            notRecorded: res.notRecorded === true,
            credit: Number(res.credit) || 0,
            energy: Number(res.energy) || 0,
            streak: Number(res.streak) || (cached?.streak || 0),
            code: '',
            message: res.message || ''
          }
        : {
            at: Date.now(),
            date: today,
            ok: false,
            already: false,
            notRecorded: false,
            credit: 0,
            energy: 0,
            streak: cached?.streak || 0,
            code: res.code || 'CHECKIN_FAILED',
            message: res.message || '签到失败'
          }
      checkinByKey.set(key, record)
      return res.ok ? { ok: true, checkin: record } : { ok: false, code: record.code, message: record.message, checkin: record }
    })().finally(() => {
      if (inFlightCheckin.get(key)?.promise === work) inFlightCheckin.delete(key)
    })

    const entry = { promise: work, controller, subscribers: 0 }
    inFlightCheckin.set(key, entry)
    return attachSharedAbort(entry, signal, abortResult, () => { if (inFlightCheckin.get(key) === entry) inFlightCheckin.delete(key) })
  }

  async function keepaliveAccount(config, { allowCliRefresh = false, skipDevice = false, priorDeviceResult = null, signal } = {}) {
    const key = keyOf(config)
    const today = cstDateString()
    const abortResult = () => ({ ok: false, code: 'ABORTED', message: '续期请求已取消', keepalive: keepaliveByKey.get(key) || null })
    if (signal?.aborted) return abortResult()
    const resolvedFetch = resolveFetch(config)
    if (!resolvedFetch.ok) {
      const priorCliDate = keepaliveByKey.get(key)?.cliDate || ''
      const invalidRec = { at: Date.now(), date: today, ...(priorCliDate ? { cliDate: priorCliDate } : {}), ok: false, source: 'device', skipped: false, deferred: false, rotated: false, expiresAt: 0, code: resolvedFetch.code, message: resolvedFetch.message }
      keepaliveByKey.set(key, invalidRec)
      return { ok: false, code: invalidRec.code, message: invalidRec.message, keepalive: invalidRec }
    }
    const effectiveFetch = resolvedFetch.fetchImpl
    const pending = inFlightKeepalive.get(key)
    if (pending) {
      if (allowCliRefresh && !pending.allowCliRefresh) {
        const waitEpoch = epochOf(key)
        return attachSharedAbort(pending, signal, abortResult, () => { if (inFlightKeepalive.get(key) === pending) inFlightKeepalive.delete(key) }).then((prior) => {
          if (signal?.aborted || epochOf(key) !== waitEpoch || prior?.code === 'ABORTED') return abortResult()
          // 前序任务只要实际跑过设备阶段且未被中止（无论成败），升级执行 CLI 阶段时跳过重复设备刷新并继承其设备结果，防止双刷失败令牌
          const deviceTried = Boolean(prior && (prior?.keepalive?.source === 'device' || prior?.keepalive?.deviceDate === today || keepaliveByKey.get(key)?.deviceDate === today))
          return keepaliveAccount(config, {
            allowCliRefresh: true,
            skipDevice: deviceTried,
            priorDeviceResult: deviceTried && prior?.keepalive?.source === 'device' ? prior.keepalive : null,
            signal
          })
        })
      }
      return attachSharedAbort(pending, signal, abortResult, () => { if (inFlightKeepalive.get(key) === pending) inFlightKeepalive.delete(key) })
    }

    const startEpoch = epochOf(key)
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    const sharedSignal = controller?.signal
    const work = (async () => {
      let didAny = Boolean(priorDeviceResult)
      let lastResult = priorDeviceResult ? { ...priorDeviceResult } : null
      let deviceRefreshedToday = Boolean(priorDeviceResult?.ok || keepaliveByKey.get(key)?.deviceDate === today)
      const priorCliDate = keepaliveByKey.get(key)?.cliDate || ''

      // 1. Refresh plugin-owned device grant in quota-store if present
      if (!skipDevice) {
        const deviceOutcome = await withRefreshLock(key, async () => {
          if (epochOf(key) !== startEpoch || sharedSignal?.aborted) return { aborted: true }
          const stored = await quotaStore.read(key)
          if (!stored || !stored.refreshToken) return null
          const minted = await refreshAccessToken({ region, refreshToken: stored.refreshToken, fetchImpl: effectiveFetch, signal: sharedSignal })
          if (epochOf(key) !== startEpoch || sharedSignal?.aborted) return { aborted: true }
          if (minted.ok) {
            resetRejectState(key)
            await quotaStore.write(key, {
              ...stored,
              accessToken: minted.accessToken,
              refreshToken: minted.refreshToken || stored.refreshToken,
              expiresAt: minted.expiresAt || stored.expiresAt || 0,
              savedAt: Date.now()
            }).catch(() => {})
            return { at: Date.now(), date: today, deviceDate: today, ...(priorCliDate ? { cliDate: priorCliDate } : {}), ok: true, source: 'device', skipped: false, deferred: false, rotated: Boolean(minted.refreshToken && minted.refreshToken !== stored.refreshToken), expiresAt: minted.expiresAt || 0, code: '', message: '设备授权令牌已续期' }
          }
          if (minted.code === 'QUOTA_REFRESH_REJECTED') {
            await handleRefreshRejection(key, stored.refreshToken)
          }
          return { at: Date.now(), date: today, ...(priorCliDate ? { cliDate: priorCliDate } : {}), ok: false, source: 'device', skipped: false, deferred: false, rotated: false, expiresAt: 0, code: minted.code || 'KEEPALIVE_FAILED', message: minted.message || '设备授权续期失败' }
        })
        if (deviceOutcome?.aborted || sharedSignal?.aborted || epochOf(key) !== startEpoch) {
          return abortResult()
        }
        if (deviceOutcome) {
          didAny = true
          if (deviceOutcome.code === 'QUOTA_NETWORK' && !deviceOutcome.source) {
            lastResult = { at: Date.now(), date: today, ...(priorCliDate ? { cliDate: priorCliDate } : {}), ok: false, source: 'device', skipped: false, deferred: false, rotated: false, expiresAt: 0, code: deviceOutcome.code, message: deviceOutcome.message }
          } else {
            lastResult = deviceOutcome
            if (deviceOutcome.ok) deviceRefreshedToday = true
          }
        }
      }

      // 2. Opt-in atomic refresh of plaintext CLI .info credential
      if (allowCliRefresh) {
        if (Number(getActiveCalls(key)) > 0) {
          if (lastResult && !lastResult.ok) {
            const combined = { ...lastResult, deferred: true, message: `${lastResult.message}（当前有活跃调用，CLI 凭据续期已顺延）` }
            keepaliveByKey.set(key, combined)
            return { ok: false, code: combined.code, message: combined.message, keepalive: combined }
          }
          // 保留设备授权续期成功标记与过期时间，避免 CLI 顺延抹掉设备续期结果导致定时任务重复刷新设备令牌
          const deferred = lastResult && lastResult.ok
            ? { ...lastResult, deferred: true, deviceDate: today, message: `${lastResult.message}（当前有活跃调用，CLI 凭据续期已顺延）` }
            : { at: Date.now(), date: today, ...(deviceRefreshedToday ? { deviceDate: today } : {}), ...(priorCliDate ? { cliDate: priorCliDate } : {}), ok: true, source: 'cli', skipped: false, deferred: true, rotated: false, expiresAt: 0, code: '', message: '当前有活跃调用，已顺延 CLI 凭据续期' }
          keepaliveByKey.set(key, deferred)
          return { ok: true, keepalive: deferred }
        }
        didAny = true
        const cliRes = await refreshCliCredentialFile({
          home: config?.accountHome || config?.homeDir || '',
          region,
          localOnly: !config?.accountId,
          refreshFn: ({ region: r, refreshToken }) => refreshAccessToken({ region: r, refreshToken, fetchImpl: effectiveFetch, signal: sharedSignal })
        })
        if (cliRes.ok) {
          const cliMsg = cliRes.skipped ? 'CLI 已自行更新凭据，跳过写回' : 'CLI 明文凭据已续期并写回'
          if (lastResult && !lastResult.ok) {
            lastResult = {
              ...lastResult,
              cliDate: today,
              message: `${lastResult.message}（${cliMsg}）`
            }
          } else {
            lastResult = {
              at: Date.now(),
              date: today,
              ...(deviceRefreshedToday ? { deviceDate: today } : {}),
              cliDate: today,
              ok: true,
              source: 'cli',
              skipped: cliRes.skipped === true,
              deferred: false,
              rotated: cliRes.rotated === true,
              expiresAt: cliRes.expiresAt || 0,
              code: '',
              message: cliMsg
            }
          }
        } else {
          const cliErrMsg = cliRes.code === 'CLI_CREDENTIAL_NOT_REFRESHABLE' ? '未找到可续期的明文 CLI 凭据（可能已加密或缺少刷新令牌）' : (cliRes.message || 'CLI 凭据不可续期或已加密')
          if (lastResult && lastResult.ok) {
            lastResult = {
              ...lastResult,
              ok: false,
              code: cliRes.code || 'KEEPALIVE_FAILED',
              message: `${lastResult.message}；${cliErrMsg}`
            }
          } else if (lastResult && !lastResult.ok) {
            lastResult = {
              ...lastResult,
              message: `${lastResult.message}；${cliErrMsg}`
            }
          } else {
            lastResult = {
              at: Date.now(),
              date: today,
              ...(deviceRefreshedToday ? { deviceDate: today } : {}),
              ok: false,
              source: 'cli',
              skipped: false,
              deferred: false,
              rotated: false,
              expiresAt: 0,
              code: cliRes.code || 'KEEPALIVE_FAILED',
              message: cliErrMsg
            }
          }
        }
      }

      if (sharedSignal?.aborted || epochOf(key) !== startEpoch) {
        return abortResult()
      }
      if (!didAny) {
        const none = { at: Date.now(), date: today, ok: false, source: 'none', skipped: true, deferred: false, rotated: false, expiresAt: 0, code: 'KEEPALIVE_NO_SOURCE', message: '未找到设备授权（如需续期 CLI 凭据，请先开启「允许续期并写回明文 CLI 凭据」开关）' }
        keepaliveByKey.set(key, none)
        return { ok: false, code: none.code, message: none.message, keepalive: none }
      }
      if (lastResult?.code === 'ABORTED') return abortResult()
      keepaliveByKey.set(key, lastResult)
      return lastResult.ok ? { ok: true, keepalive: lastResult } : { ok: false, code: lastResult.code, message: lastResult.message, keepalive: lastResult }
    })().finally(() => {
      if (inFlightKeepalive.get(key)?.promise === work) inFlightKeepalive.delete(key)
    })

    const entry = { promise: work, controller, subscribers: 0, allowCliRefresh }
    inFlightKeepalive.set(key, entry)
    return attachSharedAbort(entry, signal, abortResult, () => { if (inFlightKeepalive.get(key) === entry) inFlightKeepalive.delete(key) })
  }

  async function hasDeviceGrant(key) {
    if (!quotaStore || typeof quotaStore.read !== 'function') return false
    try {
      const stored = await quotaStore.read(key)
      return Boolean(stored && stored.source === 'device' && stored.refreshToken)
    } catch { return false }
  }

  async function listTargetConfigs(baseConfig) {
    const accounts = getAccounts()
    const snap = await accounts.snapshot()
    const rows = snap?.accounts ?? []
    // 国际版在单账号模式（无独立账号）或非 Windows 平台下同样允许维护默认账号，避免定时签到/保活完全失效
    const includeLegacy = shouldIncludeDefaultAccount({ region, supported: snap?.supported, accountCount: rows.length })
    const defaultCliUsable = Boolean(snap?.defaultLogin?.present && (snap.defaultLogin.code === '' || snap.defaultLogin.code === 'CLI_CREDENTIAL_EXPIRED'))
    const [legacyGrant, ...rowGrants] = await Promise.all([
      includeLegacy && !defaultCliUsable
        ? hasDeviceGrant('legacy')
        : Promise.resolve(false),
      ...rows.map((row) => row.credentialsPresent === true ? Promise.resolve(true) : hasDeviceGrant(row.id))
    ])
    const targets = []
    // 同时纳入具有 CLI 登录或仅绑定设备授权的账号，确保批量签到与保活不遗漏纯设备授权账号（含 accessToken 已过期但可凭 refreshToken 续期的默认账号）
    if (includeLegacy && (defaultCliUsable || legacyGrant)) {
      try { targets.push(await accounts.configForId(baseConfig, null)) } catch { /* ignore */ }
    }
    for (let i = 0; i < rows.length; i += 1) {
      if (rowGrants[i]) {
        try { targets.push(await accounts.configForId(baseConfig, rows[i].id)) } catch { /* ignore */ }
      }
    }
    return targets
  }

  async function checkinAll(baseConfig, { force = false, signal } = {}) {
    const targets = await listTargetConfigs(baseConfig)
    const results = {}
    let first = true
    for (const cfg of targets) {
      if (signal?.aborted) break
      if (!first && !await sleep(REPORT_GAP_MS, signal)) break
      first = false
      if (signal?.aborted) break
      results[keyOf(cfg)] = await checkinAccount(cfg, { force, signal })
    }
    if (targets.length === 0) return { ok: false, code: 'CHECKIN_NO_TOKEN', message: '当前没有已登录的账号可执行签到', results }
    return { ok: Object.values(results).some((r) => r.ok), results }
  }

  async function keepaliveAll(baseConfig, { allowCliRefresh = false, signal } = {}) {
    const targets = await listTargetConfigs(baseConfig)
    const results = {}
    let first = true
    for (const cfg of targets) {
      if (signal?.aborted) break
      if (!first && !await sleep(REPORT_GAP_MS, signal)) break
      first = false
      if (signal?.aborted) break
      results[keyOf(cfg)] = await keepaliveAccount(cfg, { allowCliRefresh, signal })
    }
    if (targets.length === 0) return { ok: false, code: 'KEEPALIVE_NO_SOURCE', message: '当前没有已登录的账号可执行续期', results }
    return { ok: Object.values(results).some((r) => r.ok), results }
  }

  function startScheduler(signal) {
    if (signal?.aborted) return () => {}
    let ticking = false
    const tick = async () => {
      if (ticking || signal?.aborted) return
      ticking = true
      try {
        const cfg = getConfig()
        if (!cfg) return
        const now = Date.now()
        const hour = cstHour(now)
        const today = cstDateString(now)
        const checkinHours = region === 'intl' ? INTL_CHECKIN_HOURS : CN_CHECKIN_HOURS
        if (cfg.autoCheckin === true && checkinHours.has(hour)) {
          await checkinAll(cfg, { force: false, signal }).catch(() => {})
        }
        if (cfg.autoTokenKeepalive === true && hour === KEEPALIVE_HOUR) {
          const cliWanted = cfg.allowCliCredentialRefresh === true
          const targets = await listTargetConfigs(cfg).catch(() => [])
          let firstKeepalive = true
          for (const tCfg of targets) {
            if (signal?.aborted) break
            const last = keepaliveByKey.get(keyOf(tCfg))
            if (last && last.date === today && last.ok && !last.deferred && (!cliWanted || last.cliDate === today)) continue
            if (!firstKeepalive && !await sleep(REPORT_GAP_MS, signal)) break
            firstKeepalive = false
            const skipDevice = Boolean(last && last.deviceDate === today)
            const priorDeviceResult = skipDevice
              ? (last.ok ? last : { ...last, ok: true, code: '', message: '设备授权令牌已续期' })
              : null
            await keepaliveAccount(tCfg, { allowCliRefresh: cliWanted, skipDevice, priorDeviceResult, signal }).catch(() => {})
          }
        }
      } finally {
        ticking = false
      }
    }
    const timer = setInterval(() => { tick().catch(() => {}) }, SCHEDULER_TICK_MS)
    if (typeof timer.unref === 'function') timer.unref()
    const onAbort = () => clearInterval(timer)
    signal?.addEventListener('abort', onAbort, { once: true })
    return () => {
      clearInterval(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }

  function snapshot() {
    return {
      checkin: Object.fromEntries(checkinByKey),
      keepalive: Object.fromEntries(keepaliveByKey)
    }
  }

  function forget(accountId) {
    const key = accountId || 'legacy'
    bumpEpoch(key)
    const flyingCheckin = inFlightCheckin.get(key)
    if (flyingCheckin) {
      inFlightCheckin.delete(key)
      try { flyingCheckin.controller?.abort() } catch {}
    }
    const flyingKeepalive = inFlightKeepalive.get(key)
    if (flyingKeepalive) {
      inFlightKeepalive.delete(key)
      try { flyingKeepalive.controller?.abort() } catch {}
    }
    checkinByKey.delete(key)
    keepaliveByKey.delete(key)
    resetRejectState(key)
  }

  return { checkinAccount, checkinAll, keepaliveAccount, keepaliveAll, startScheduler, snapshot, forget }
}
