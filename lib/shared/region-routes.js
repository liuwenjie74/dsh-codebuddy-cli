import { createHash } from 'node:crypto'
import { access, lstat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { trustedLocalRequest, readAction as sharedReadAction, readLocalJson as sharedReadLocalJson } from './local-http.js'
import { hasInheritedCliAuthEnv } from './account-helpers.js'
import { networkFacts, networkVerdict, probeRegionConnectivity, validProxyUrl, redactProxyUrl } from './net.js'
import { QUOTA_ACTIONS } from './region-controllers.js'
import { redactCommonSecrets } from './redact.js'
import { PLUGIN_VERSION } from './version.js'

const CHECK_CLI_THROTTLE_MS = 5000
const UNC_PATH_RE = /^(?:\\\\|\/\/)/u

function jsonResponse(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}

/**
 * 区域本地管理路由工厂：封装 /status、/actions、/diagnostics、/accounts、/usage
 * 五大受保护本地接口及其状态快照组装逻辑。
 */
export function createRegionRoutes({
  region,
  provider,
  officialHome,
  installationGuide,
  routes,
  getConfig,
  configOf,
  accounts,
  prefs,
  logs,
  quota,
  quotaState,
  handleQuotaAction,
  emptyBalance,
  quotaKey,
  metrics,
  lastCliCheckedAt,
  checkCli,
  invalidateCliCheck,
  getCliCheckEpoch,
  cliCheckKeyOf,
  recordCliCheckTime,
  inspectCli,
  resolveCli,
  ensureCli,
  loginCommand,
  getMaintenance,
  storeForUsage,
  isUsageStoreActive,
  controller,
  isDisposed,
  CodeBuddyCliError,
  safeErrorCode,
  safeMessage,
  validModelId
}) {
  const { runtimeStatus, accountUsageFor, accountLastUsed, deleteAccountMetrics, usageSnapshot } = metrics

  function logRouteFailure(routeLabel, error) {
    const rawCode = safeErrorCode(error)
    const safeCode = typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{1,47}$/u.test(rawCode)
      ? redactCommonSecrets(rawCode, { mode: 'sample' })
      : 'UNKNOWN'
    const errName = typeof error?.name === 'string' && /^[A-Z][A-Za-z]{0,31}Error$/u.test(error.name)
      ? error.name
      : 'Error'
    // 仅输出受控错误名与错误码，不打印 error.message/stack，避免泄露凭据或本机路径
    console.warn(`[dsh-codebuddy-cli-${region}] ${routeLabel} 500 (${errName}:${safeCode})`)
  }

  async function publicStatus(cfg, catalog, { forceAccounts = false } = {}) {
    if (forceAccounts) accounts.invalidateSnapshot?.()
    const accountState = await (forceAccounts ? accounts.snapshot({ force: true }) : accounts.snapshot())
    accountState.defaultUsage = accountUsageFor('legacy')
    for (const account of accountState.accounts) {
      account.usage = accountUsageFor(account.id)
      account.lastUsedAt = accountLastUsed.get(account.id) ?? null
    }
    const netFacts = networkFacts()
    const maintenance = getMaintenance()
    return {
      provider,
      model: cfg.model,
      effort: cfg.effort,
      pluginVersion: PLUGIN_VERSION,
      accounts: accountState,
      maintenance: maintenance ? maintenance.snapshot() : { checkin: {}, keepalive: {} },
      modelPreferences: await prefs.snapshot(),
      responseMode: 'native-json-schema',
      timeoutMs: cfg.timeoutMs,
      firstByteTimeoutMs: cfg.firstByteTimeoutMs || 0,
      maxContextWindow: cfg.maxContextWindow ?? 200000,
      historyTrimEnabled: cfg.historyTrimEnabled !== false,
      keepRecentTrim: cfg.keepRecentTrim ?? 12,
      maxToolResultChars: cfg.maxToolResultChars ?? 2000,
      textStreamMode: cfg.textStreamMode === true,
      proxyUrl: redactProxyUrl(cfg.proxyUrl),
      activeCalls: runtimeStatus.activeCalls,
      accountError: runtimeStatus.accountError || '',
      cliCheck: runtimeStatus.cliCheck,
      setup: runtimeStatus.setup,
      logs: logs.status(),
      catalog: catalog.snapshot(cfg),
      loginCommand: accountState.storageError ? '' : cfg.accountId
        ? accountState.accounts.find((x) => x.id === cfg.accountId)?.loginCommand || ''
        : loginCommand(cfg, runtimeStatus.cliCheck.path),
      installationGuide,
      usage: usageSnapshot(),
      network: {
        ...netFacts,
        verdict: networkVerdict(netFacts, { explicitProxy: Boolean(String(cfg.proxyUrl ?? '').trim()) && validProxyUrl(cfg.proxyUrl) })
      },
      inheritedCliAuthEnv: !cfg.accountId && hasInheritedCliAuthEnv(),
      balance: { ...(quotaState.byKey.get(quotaKey(cfg)) ?? emptyBalance()), officialHome },
      rotation: accountState.rotation ?? 'off',
      cliRuntime: /\.exe$/iu.test(String(runtimeStatus.cliCheck?.path ?? '')) ? 'native' : 'npm'
    }
  }

  function registerStatusRoute(webCtx, catalog) {
    let setupPromise
    const selected = () => accounts.selected(configOf(getConfig()))
    const status = async ({ forceAccounts = false } = {}) => {
      let current
      try { current = await selected() } catch { current = configOf(getConfig()) }
      await logs.ready
      return publicStatus(current, catalog, { forceAccounts })
    }

    const releaseStatus = webCtx.webServer.register({
      kind: 'exact',
      path: routes.statusPath,
      handler: async (req, res) => {
        if (req.method !== 'GET') return jsonResponse(res, 405, { error: 'method-not-allowed' })
        if (!trustedLocalRequest(req)) return jsonResponse(res, 403, { error: 'request-not-trusted' })
        try {
          let current
          try { current = await selected() } catch { current = configOf(getConfig()) }
          const url = new URL(req.url ?? routes.statusPath, 'http://localhost')
          const forceCliCheck = url.searchParams.get('checkCli') === '1'
          const checkKey = cliCheckKeyOf(current)
          const lastChecked = lastCliCheckedAt.get(checkKey)
          if (forceCliCheck
            && (lastChecked === undefined || Date.now() - lastChecked > CHECK_CLI_THROTTLE_MS)) {
            let prefetchedCli = null
            if (!current.accountId) runtimeStatus.accountError = ''
            if (current.accountId) {
              try {
                // 复用 accounts.assertReady 返回的 CLI 探测结果，避免单次 /status?checkCli=1 重复拉起 --version 子进程
                prefetchedCli = await accounts.assertReady(current, inspectCli, { signal: controller.signal }) || null
                runtimeStatus.accountError = ''
              } catch (error) { runtimeStatus.accountError = safeErrorCode(error) || 'ACCOUNT_UNKNOWN' }
            }
            await checkCli(current, controller.signal, prefetchedCli ? { prefetched: prefetchedCli } : undefined)
          }
          await logs.ready
          const payload = await publicStatus(current, catalog, { forceAccounts: forceCliCheck })
          const body = JSON.stringify(payload)
          const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`
          const ifNoneMatch = String(req.headers?.['if-none-match'] || '').trim()
          const etagMatched = !forceCliCheck && ifNoneMatch
            && ifNoneMatch.split(',').some((tag) => {
              const clean = tag.trim()
              return clean === etag || clean === `W/${etag}` || clean === '*'
            })
          if (etagMatched) {
            res.writeHead(304, {
              ETag: etag,
              'Cache-Control': 'no-store'
            })
            res.end()
            return
          }
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Length': Buffer.byteLength(body),
            ETag: etag
          })
          res.end(body)
        } catch (error) {
          logRouteFailure('GET /status', error)
          if (!res.headersSent) jsonResponse(res, 500, { error: 'status-unavailable' })
        }
      }
    })

    const releaseAction = webCtx.webServer.register({
      kind: 'exact',
      path: routes.actionPath,
      handler: async (req, res) => {
        if (req.method !== 'POST') return jsonResponse(res, 405, { error: 'method-not-allowed' })
        if (!trustedLocalRequest(req, true)) return jsonResponse(res, 403, { error: 'request-not-trusted' })
        try {
          let body
          try { body = await sharedReadLocalJson(req, 262144) } catch { return jsonResponse(res, 400, { error: 'invalid-action' }) }
          const action = body.action
          if (!['setup', 'refreshModels', 'setModelVisibility', 'probeNetwork', 'preflight', 'checkin', 'keepalive', ...QUOTA_ACTIONS].includes(action)) {
            return jsonResponse(res, 400, { error: 'invalid-action' })
          }
          let current
          try { current = await selected() } catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
          const maintenance = getMaintenance()
          if (action === 'refreshModels') {
            await catalog.get(current, { force: true })
          } else if (action === 'setModelVisibility') {
            const ids = Array.isArray(body.ids) ? body.ids : [body.id]
            if (ids.length === 0 || ids.length > 500 || ids.some((id) => !validModelId(id)) || typeof body.enabled !== 'boolean') {
              return jsonResponse(res, 400, { error: 'invalid-model-visibility' })
            }
            const models = Array.isArray(catalog.snapshot(current).models) ? catalog.snapshot(current).models : []
            try {
              // 在 prefs 串行写事务内原子校验至少保留一个可用模型，杜绝并发隐藏最后两个模型的 TOCTOU
              const saved = await prefs.setHiddenMany(ids, body.enabled, {
                validate: (nextHidden) => {
                  if (body.enabled === false && models.length > 0 && models.every((model) => nextHidden.has(model.id))) {
                    throw new CodeBuddyCliError('MODEL_VISIBILITY_LAST', '至少保留一个可用模型；请先启用其他模型，再停用这一个。')
                  }
                }
              })
              if (saved.changed) {
                webCtx.emit('llm/models-updated', provider)
                webCtx.emit('llm/adapters-updated')
              }
            } catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
          } else if (action === 'preflight') {
            const candidate = {
              ...current,
              cliPath: body.cliPath !== undefined ? String(body.cliPath).trim() : current.cliPath,
              configDir: body.configDir !== undefined ? String(body.configDir).trim() : current.configDir,
              timeoutMs: body.timeoutMs !== undefined ? body.timeoutMs : current.timeoutMs,
              firstByteTimeoutMs: body.firstByteTimeoutMs !== undefined ? body.firstByteTimeoutMs : current.firstByteTimeoutMs,
              maxConcurrency: body.maxConcurrency !== undefined ? body.maxConcurrency : (current.maxConcurrency ?? 0),
              maxContextWindow: body.maxContextWindow !== undefined ? body.maxContextWindow : (current.maxContextWindow ?? 200000),
              keepRecentTrim: body.keepRecentTrim !== undefined ? body.keepRecentTrim : (current.keepRecentTrim ?? 12),
              maxToolResultChars: body.maxToolResultChars !== undefined ? body.maxToolResultChars : (current.maxToolResultChars ?? 2000),
              proxyUrl: body.proxyUrl !== undefined ? String(body.proxyUrl).trim() : current.proxyUrl
            }
            // 统一严格安全整数解析（与 region-index configOf 保持一致，排除空串/布尔/数组/非整数被 Number() 隐式强转）
            const parseStrictInt = (raw) => {
              if (typeof raw === 'boolean' || raw === null || raw === undefined || Array.isArray(raw)) return Number.NaN
              if (typeof raw === 'string' && raw.trim() === '') return Number.NaN
              const n = Number(raw)
              return Number.isSafeInteger(n) ? n : Number.NaN
            }
            const checks = []
            const timeout = parseStrictInt(candidate.timeoutMs)
            checks.push(Number.isSafeInteger(timeout) && timeout >= 15000 && timeout <= 600000
              ? { key: 'timeoutMs', ok: true }
              : { key: 'timeoutMs', ok: false, code: 'PREFLIGHT_TIMEOUT_RANGE' })
            const firstByte = parseStrictInt(candidate.firstByteTimeoutMs ?? 0)
            const firstByteValid = Number.isSafeInteger(firstByte) && (firstByte === 0 || (firstByte >= 15000 && firstByte <= 600000 && (!Number.isSafeInteger(timeout) || timeout < 15000 || firstByte < timeout)))
            checks.push(firstByteValid
              ? { key: 'firstByteTimeoutMs', ok: true }
              : { key: 'firstByteTimeoutMs', ok: false, code: 'PREFLIGHT_FIRST_BYTE_TIMEOUT' })
            // 排除布尔、空串、null 等被 Number() 隐式转成 0/1 的非数值输入
            const maxConcurrency = parseStrictInt(candidate.maxConcurrency)
            checks.push(Number.isSafeInteger(maxConcurrency) && maxConcurrency >= 0 && maxConcurrency <= 32
              ? { key: 'maxConcurrency', ok: true }
              : { key: 'maxConcurrency', ok: false, code: 'PREFLIGHT_MAX_CONCURRENCY' })
            const maxContextWindow = parseStrictInt(candidate.maxContextWindow)
            checks.push(Number.isSafeInteger(maxContextWindow) && (maxContextWindow === 0 || (maxContextWindow >= 16000 && maxContextWindow <= 2000000))
              ? { key: 'maxContextWindow', ok: true }
              : { key: 'maxContextWindow', ok: false, code: 'PREFLIGHT_MAX_CONTEXT_WINDOW' })
            const keepRecentTrim = parseStrictInt(candidate.keepRecentTrim)
            checks.push(Number.isSafeInteger(keepRecentTrim) && keepRecentTrim >= 4 && keepRecentTrim <= 200
              ? { key: 'keepRecentTrim', ok: true }
              : { key: 'keepRecentTrim', ok: false, code: 'PREFLIGHT_KEEP_RECENT_TRIM' })
            const maxToolResultChars = parseStrictInt(candidate.maxToolResultChars)
            checks.push(Number.isSafeInteger(maxToolResultChars) && maxToolResultChars >= 200 && maxToolResultChars <= 50000
              ? { key: 'maxToolResultChars', ok: true }
              : { key: 'maxToolResultChars', ok: false, code: 'PREFLIGHT_MAX_TOOL_RESULT_CHARS' })
            if (candidate.cliPath) {
              try { await resolveCli(candidate); checks.push({ key: 'cliPath', ok: true }) }
              catch (error) { checks.push({ key: 'cliPath', ok: false, code: safeErrorCode(error) }) }
            } else checks.push({ key: 'cliPath', ok: true, skipped: true })
            if (candidate.configDir) {
              try {
                if (UNC_PATH_RE.test(candidate.configDir) || /[\0\r\n]/u.test(candidate.configDir)) {
                  throw new CodeBuddyCliError('PREFLIGHT_CONFIG_DIR', '配置目录不能使用 UNC 网络路径或包含非法控制字符。')
                }
                const info = await lstat(candidate.configDir)
                if (info.isSymbolicLink() || !info.isDirectory()) throw new CodeBuddyCliError('PREFLIGHT_CONFIG_DIR', '配置目录必须是一个已存在的文件夹。')
                await access(candidate.configDir, constants.W_OK)
                checks.push({ key: 'configDir', ok: true })
              } catch (error) {
                checks.push({ key: 'configDir', ok: false, code: error instanceof CodeBuddyCliError ? error.code : 'PREFLIGHT_CONFIG_DIR' })
              }
            } else checks.push({ key: 'configDir', ok: true, skipped: true })
            if (candidate.proxyUrl) {
              checks.push(validProxyUrl(candidate.proxyUrl)
                ? { key: 'proxyUrl', ok: true }
                : { key: 'proxyUrl', ok: false, code: 'PREFLIGHT_PROXY_URL' })
            } else checks.push({ key: 'proxyUrl', ok: true, skipped: true })
            return jsonResponse(res, 200, { ok: checks.every((check) => check.ok), checks })
          } else if (action === 'probeNetwork') {
            const overrideProxy = body.proxyUrl !== undefined ? String(body.proxyUrl).trim() : current.proxyUrl
            if (!validProxyUrl(overrideProxy)) {
              return jsonResponse(res, 200, { ok: false, region, target: '', status: 0, elapsedMs: 0, code: 'PREFLIGHT_PROXY_URL', message: '代理地址格式不合法，请填写 http://、https://、socks5:// 或 socks5h:// 地址。' })
            }
            return jsonResponse(res, 200, await probeRegionConnectivity({ region, proxyUrl: overrideProxy }))
          } else if (QUOTA_ACTIONS.includes(action)) {
            let target = current
            if (Object.prototype.hasOwnProperty.call(body, 'accountId')) {
              try { target = await accounts.configForId(configOf(getConfig()), body.accountId ?? null) }
              catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
            }
            if (action === 'quotaDisconnect') maintenance?.forget(target.accountId || 'legacy')
            return jsonResponse(res, 200, await handleQuotaAction(action, target))
          } else if (action === 'checkin' || action === 'keepalive') {
            if (!maintenance) return jsonResponse(res, 503, { ok: false, code: 'MAINTENANCE_UNAVAILABLE', message: 'maintenance not ready' })
            const baseCfg = configOf(getConfig())
            if (action === 'checkin') {
              if (body.all === true) {
                try { return jsonResponse(res, 200, await maintenance.checkinAll(baseCfg, { force: true, signal: controller.signal })) }
                finally { accounts.invalidateSnapshot?.() }
              }
              let target = current
              if (Object.prototype.hasOwnProperty.call(body, 'accountId')) {
                try { target = await accounts.configForId(baseCfg, body.accountId ?? null) }
                catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
              }
              try { return jsonResponse(res, 200, await maintenance.checkinAccount(target, { force: true, signal: controller.signal })) }
              finally { accounts.invalidateSnapshot?.() }
            }
            const allowCliRefresh = baseCfg.allowCliCredentialRefresh === true
            if (body.all === true) {
              try { return jsonResponse(res, 200, await maintenance.keepaliveAll(baseCfg, { allowCliRefresh, signal: controller.signal })) }
              finally { accounts.invalidateSnapshot?.() }
            }
            let target = current
            if (Object.prototype.hasOwnProperty.call(body, 'accountId')) {
              try { target = await accounts.configForId(baseCfg, body.accountId ?? null) }
              catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
            }
            try { return jsonResponse(res, 200, await maintenance.keepaliveAccount(target, { allowCliRefresh, signal: controller.signal })) }
            finally { accounts.invalidateSnapshot?.() }
          } else if (action === 'setup') {
            if (!setupPromise) {
              const setupEpoch = typeof getCliCheckEpoch === 'function' ? getCliCheckEpoch() : 0
              const setupAccountId = String(current?.accountId || '')
              setupPromise = ensureCli(current, {
                signal: controller.signal,
                onStage: (state) => { if (!isDisposed()) runtimeStatus.setup = { state } }
              }).then((result) => {
                if (isDisposed()) return
                if (typeof getCliCheckEpoch !== 'function' || getCliCheckEpoch() === setupEpoch) {
                  const checkedAt = result.checkedAt || Date.now()
                  recordCliCheckTime(cliCheckKeyOf(current), checkedAt)
                  runtimeStatus.cliCheck = {
                    state: 'available',
                    path: result.path,
                    version: result.version,
                    checkedAt,
                    accountId: setupAccountId
                  }
                }
                accounts.invalidateSnapshot?.()
                runtimeStatus.setup = { state: 'ready', ...result }
              }).catch((error) => {
                if (isDisposed()) return
                accounts.invalidateSnapshot?.()
                runtimeStatus.setup = {
                  state: 'error',
                  code: safeErrorCode(error),
                  message: safeMessage(error),
                  ...(error?.installDiagnostics ? { installDiagnostics: error.installDiagnostics } : {})
                }
              }).finally(() => { setupPromise = undefined })
            }
            return jsonResponse(res, 202, await status())
          }
          jsonResponse(res, 200, await status())
        } catch (error) {
          if (!res.headersSent) {
            if (error?.code === 'PROXY_URL_INVALID') {
              return jsonResponse(res, 400, { ok: false, code: 'PROXY_URL_INVALID', error: 'PROXY_URL_INVALID', message: '代理地址格式不合法，请填写 http://、https://、socks5:// 或 socks5h:// 地址。' })
            }
            jsonResponse(res, 500, { error: safeErrorCode(error), message: safeMessage(error) })
          }
        }
      }
    })

    const releaseLogs = webCtx.webServer.register({
      kind: 'exact',
      path: routes.diagnosticsPath,
      handler: async (req, res) => {
        if (!['GET', 'POST'].includes(req.method)) return jsonResponse(res, 405, { error: 'method-not-allowed' })
        if (!trustedLocalRequest(req, req.method === 'POST')) return jsonResponse(res, 403, { error: 'request-not-trusted' })
        try {
          if (req.method === 'GET') return jsonResponse(res, 200, await logs.export())
          let action
          try { action = await sharedReadAction(req, ['armCapture', 'cancelCapture', 'clearLogs', 'exportLogs', 'exportDetailedLogs']) }
          catch { return jsonResponse(res, 400, { error: 'invalid-action' }) }
          if (action === 'exportLogs' || action === 'exportDetailedLogs') return jsonResponse(res, 200, await logs.export(action === 'exportDetailedLogs'))
          if (action === 'armCapture') logs.arm()
          if (action === 'cancelCapture') logs.disarm()
          if (action === 'clearLogs') await logs.clear()
          return jsonResponse(res, 200, await status())
        } catch (error) {
          if (!res.headersSent) jsonResponse(res, 500, { error: safeErrorCode(error), message: safeMessage(error) })
        }
      }
    })

    const releaseAccounts = webCtx.webServer.register({
      kind: 'exact',
      path: routes.accountsPath,
      handler: async (req, res) => {
        if (req.method !== 'POST') return jsonResponse(res, 405, { error: 'method-not-allowed' })
        if (!trustedLocalRequest(req, true)) return jsonResponse(res, 403, { error: 'request-not-trusted' })
        let body
        try { body = await sharedReadLocalJson(req, 262144) } catch { return jsonResponse(res, 400, { error: 'invalid-account-action' }) }
        if (!['add', 'select', 'remove', 'rename', 'prepareLogin', 'rotation'].includes(body.action)) {
          return jsonResponse(res, 400, { error: 'invalid-account-action' })
        }
        try {
          let addedAccount = null
          const maintenance = getMaintenance()
          if (body.action === 'add') addedAccount = await accounts.add(body.label)
          if (body.action === 'select') {
            await accounts.select(body.id)
            invalidateCliCheck?.()
          }
          if (body.action === 'remove') {
            await accounts.remove(body.id)
            await quota.removeAccount(body.id)
            deleteAccountMetrics(body.id)
            maintenance?.forget(body.id)
            invalidateCliCheck?.()
            // 同步清理已删账号在 lastCliCheckedAt 中的节流键
            for (const ck of lastCliCheckedAt.keys()) {
              try {
                const parsed = JSON.parse(ck)
                if (Array.isArray(parsed) && parsed[2] === body.id) lastCliCheckedAt.delete(ck)
              } catch {}
            }
          }
          if (body.action === 'rename') await accounts.rename(body.id, body.label)
          if (body.action === 'prepareLogin') await accounts.prepareLogin(configOf(getConfig()), body.id)
          if (body.action === 'rotation') await accounts.setRotation(body.mode)
          webCtx.emit('llm/adapters-updated')
          return jsonResponse(res, 200, {
            ...(await status({ forceAccounts: true })),
            ...(addedAccount?.id ? { addedAccountId: addedAccount.id } : {})
          })
        } catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
      }
    })

    const releaseUsage = webCtx.webServer.register({
      kind: 'exact',
      path: routes.usagePath,
      handler: async (req, res) => {
        if (req.method !== 'GET') return jsonResponse(res, 405, { error: 'method-not-allowed' })
        if (!trustedLocalRequest(req)) return jsonResponse(res, 403, { error: 'request-not-trusted' })
        try {
          if (!isUsageStoreActive()) return jsonResponse(res, 503, { error: 'usage-unavailable' })
          await storeForUsage.ready
          const url = new URL(req.url ?? routes.usagePath, 'http://localhost')
          const range = url.searchParams.get('range') || 'today'
          const from = url.searchParams.get('from') || ''
          const to = url.searchParams.get('to') || ''
          const model = url.searchParams.get('model') || ''
          return jsonResponse(res, 200, storeForUsage.query({ range, from, to, model }))
        } catch (error) {
          logRouteFailure('GET /usage', error)
          if (!res.headersSent) return jsonResponse(res, 500, { error: 'usage-unavailable' })
        }
      }
    })

    webCtx.effect(() => () => {
      releaseUsage()
      releaseAccounts()
      releaseLogs()
      releaseAction()
      releaseStatus()
    }, `dsh-codebuddy-cli-${region}: local routes`)
  }

  return { publicStatus, registerStatusRoute }
}
