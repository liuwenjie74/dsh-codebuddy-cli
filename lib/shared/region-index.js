import z from '@deepseek-ai/schemastery'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { performance } from 'node:perf_hooks'
import { randomUUID } from 'node:crypto'
import { access, lstat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { trustedLocalRequest, readAction as sharedReadAction, readLocalJson as sharedReadLocalJson } from './local-http.js'
import { cliInvocation } from './cli-invocation.js'
import { normalizeCliUsage } from './usage.js'
import { createQuotaStore, quotaDirectory } from './quota-store.js'
import { inspectCliCredential } from './cli-credentials.js'
import { createAccountMaintenance } from './account-maintenance.js'
import { createUsageStore } from './usage-store.js'
import { isQuotaError } from './rotation.js'
import { sanitizeRequestDiagnostics } from './diagnostics.js'
import { networkFacts, networkVerdict, probeRegionConnectivity, validProxyUrl, createProxyFetch, redactProxyUrl } from './net.js'
import { requestLoginState, exchangeLoginToken, fetchLoginAccount, readQuota, refreshAccessToken } from './quota-client.js'
import { QUOTA_ACTIONS, createConcurrencyGate, createQuotaController } from './region-controllers.js'
import { PLUGIN_VERSION } from './version.js'

const DEFAULT_MODEL = ''
const DEFAULT_EFFORT = ''
const MAX_PER_MODEL_ENTRIES = 256
const MAX_FAILOVER_ATTEMPTS = 16
const CHECK_CLI_THROTTLE_MS = 5000

const LOG_LEVELS = ['error', 'warn', 'info', 'debug']
const LOG_ORDER = { error: 0, warn: 1, info: 2, debug: 3 }
const SAFE_CLI_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/u
const SAFE_CLI_EFFORT_RE = /^[A-Za-z0-9][\w-]{0,39}$/u
const SAFE_TOOL_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/u

function logAllows(level, needed) {
  return (LOG_ORDER[level] ?? 2) >= (LOG_ORDER[needed] ?? 2)
}

function currentValue(value, fallback) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') {
    return currentValue(value.get(), fallback)
  }
  return value === undefined || value === null ? fallback : value
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value)
  return Number.isSafeInteger(n) ? Math.max(min, Math.min(max, n)) : fallback
}

function configOf(config) {
  return {
    cliPath: String(currentValue(config?.cliPath, '')).trim(),
    configDir: String(currentValue(config?.configDir, '')).trim(),
    model: String(currentValue(config?.model, DEFAULT_MODEL)).trim() || DEFAULT_MODEL,
    effort: String(currentValue(config?.effort, DEFAULT_EFFORT)).trim() || DEFAULT_EFFORT,
    timeoutMs: clampNumber(currentValue(config?.timeoutMs, 300000), 15000, 600000, 300000),
    firstByteTimeoutMs: (() => {
      const n = Number(currentValue(config?.firstByteTimeoutMs, 0))
      return Number.isSafeInteger(n) && n >= 15000 && n <= 600000 ? n : 0
    })(),
    textStreamMode: currentValue(config?.textStreamMode, false) === true,
    proxyUrl: String(currentValue(config?.proxyUrl, '')).trim().slice(0, 512),
    rewriteClientNames: currentValue(config?.rewriteClientNames, true) !== false,
    captureRequestSamples: currentValue(config?.captureRequestSamples, false) === true,
    maxConcurrency: clampNumber(currentValue(config?.maxConcurrency, 0), 0, 32, 0),
    logLevel: LOG_LEVELS.includes(String(currentValue(config?.logLevel, 'info')))
      ? String(currentValue(config?.logLevel, 'info'))
      : 'info',
    imageBase64: currentValue(config?.imageBase64, true) !== false,
    autoCheckin: currentValue(config?.autoCheckin, false) === true,
    autoTokenKeepalive: currentValue(config?.autoTokenKeepalive, false) === true,
    allowCliCredentialRefresh: currentValue(config?.allowCliCredentialRefresh, false) === true
  }
}

function dayKey(at = Date.now()) {
  const date = new Date(at)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function jsonResponse(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}

function emptyTotals() {
  return {
    calls: 0,
    inputTokens: 0,
    uncachedInputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    toolCalls: 0,
    cancelledRequests: 0,
    imageOffloadRequests: 0,
    offloadImagesRequested: 0,
    historyOffloadedImages: 0
  }
}

function emptyAccountUsage() {
  return {
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cancelledRequests: 0,
    imageOffloadRequests: 0,
    offloadImagesRequested: 0,
    historyOffloadedImages: 0
  }
}

function outcomeFacts(errorCode, offloadImagesRequested = 0, diagnostics) {
  const facts = {}
  if (errorCode === 'ABORTED') facts.cancelled = true
  if (errorCode === 'IMAGE_OFFLOAD_REQUIRED' && Number.isSafeInteger(offloadImagesRequested)
    && offloadImagesRequested > 0 && offloadImagesRequested <= 1_000_000) {
    facts.offloadImagesRequested = offloadImagesRequested
  }
  if (Number.isSafeInteger(diagnostics?.offloadedImageCount) && diagnostics.offloadedImageCount > 0
    && diagnostics.offloadedImageCount <= 1_000_000) {
    facts.historyOffloadedImages = diagnostics.offloadedImageCount
  }
  return facts
}

function applyOutcomeCounters(target, facts) {
  if (facts.cancelled) target.cancelledRequests += 1
  if (facts.offloadImagesRequested) {
    target.imageOffloadRequests += 1
    target.offloadImagesRequested += facts.offloadImagesRequested
  }
  target.historyOffloadedImages += facts.historyOffloadedImages || 0
}

function requestTools(options) {
  const source = options.tools ?? options.toolHistory?.tools ?? []
  return source.filter((tool) => tool && typeof tool.name === 'string' && SAFE_TOOL_NAME_RE.test(tool.name))
    .map((tool) => ({
      name: tool.name,
      description: typeof tool.description === 'string' ? tool.description : '',
      parameters: tool.parameters && typeof tool.parameters === 'object' && !Array.isArray(tool.parameters)
        ? tool.parameters
        : { type: 'object', properties: {} }
    }))
}

function outputSchema(tools) {
  const names = [...new Set(tools.map((tool) => tool.name))]
  const toolNameSchema = names.length > 0
    ? { type: 'string', enum: names }
    : { type: 'string' }
  return {
    type: 'object',
    description: 'Submit this response using the native StructuredOutput tool only. DSH tool requests are data in toolCalls, not direct native function calls.',
    additionalProperties: false,
    properties: {
      text: { type: 'string' },
      toolCalls: {
        type: 'array',
        description: 'Requests for DSH to execute later. Put the DSH tool name and arguments here; never invoke a DSH tool as a native CLI function.',
        ...(names.length === 0 ? { maxItems: 0 } : {}),
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: toolNameSchema,
            arguments: { type: 'object' }
          },
          required: ['name', 'arguments']
        }
      }
    },
    required: ['text', 'toolCalls']
  }
}

/**
 * 合并插件生命周期卸载信号与单次调用取消信号，确保卸载或热重载时立即清理所有在途子进程。
 */
function mergeSignals(pluginSignal, callSignal) {
  if (!pluginSignal) return { signal: callSignal, cleanup: () => {} }
  if (!callSignal) return { signal: pluginSignal, cleanup: () => {} }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return { signal: AbortSignal.any([pluginSignal, callSignal]), cleanup: () => {} }
  }
  const merged = new AbortController()
  const onPluginAbort = () => merged.abort(pluginSignal.reason)
  const onCallAbort = () => merged.abort(callSignal.reason)
  if (pluginSignal.aborted) {
    merged.abort(pluginSignal.reason)
    return { signal: merged.signal, cleanup: () => {} }
  }
  if (callSignal.aborted) {
    merged.abort(callSignal.reason)
    return { signal: merged.signal, cleanup: () => {} }
  }
  pluginSignal.addEventListener('abort', onPluginAbort, { once: true })
  callSignal.addEventListener('abort', onCallAbort, { once: true })
  return {
    signal: merged.signal,
    cleanup: () => {
      pluginSignal.removeEventListener('abort', onPluginAbort)
      callSignal.removeEventListener('abort', onCallAbort)
    }
  }
}

/**
 * 双区共享的主控工厂：收敛 CN / INTL 两区的状态容器、热重载隔离、路由及适配器执行管线。
 */
export function createRegionPlugin({
  region,
  name,
  provider,
  providerDisplayName,
  officialHome,
  installationGuide,
  configDirDescription,
  routes,
  CodeBuddyCliError,
  collectStructuredResult,
  runProcess,
  runImageProcess,
  hasImageBlocks,
  hasRetainedImageBlocks,
  countRetainedImageBlocks,
  prepareImages,
  imageTarget,
  cliEnv,
  inspectCli,
  resolveCli,
  ensureCli,
  loginCommand,
  createModelCatalog,
  queryModelCatalog,
  modelInfo,
  createAccountStore,
  createModelPrefs,
  validModelId,
  assertCliInputBudget,
  assertInlineImageDataUriBudget,
  inlineImageDataUriStats,
  makeRequest,
  makeImageStreamInput,
  MODEL_SYSTEM_PROMPT,
  parseStructuredResponse,
  createDiagnosticsStore,
  localJsonInvalidError = 'invalid-body'
}) {
  const inject = ['llm', 'attachments']
  const Config = z.object({
    cliPath: z.string().description('CodeBuddy CLI 可执行文件路径；留空时自动检测当前电脑的安装位置。').default('').volatile(),
    configDir: z.string().description(configDirDescription).default('').volatile(),
    model: z.string().description('默认模型 ID（可选）；模型目录自动检测，实际使用 DSH 会话中选择的模型。').default(DEFAULT_MODEL).volatile(),
    effort: z.string().description('默认推理强度（可选）；留空时跟随模型默认值，可选项从 CLI 自动检测。').default(DEFAULT_EFFORT).volatile(),
    timeoutMs: z.number().description('单次 CLI 调用超时（毫秒）。').default(300000).volatile(),
    firstByteTimeoutMs: z.number().description('首包/无响应提前超时（毫秒）；0 表示关闭，推荐国际版设为 45000–60000 以免死节点干等。').default(0).volatile(),
    textStreamMode: z.boolean().description('纯文本流式帧通道（实时探活）：开启后纯文本请求改走 stream-json 逐帧解析，可实时捕获 init 阶段与网络异常。').default(false).volatile(),
    proxyUrl: z.string().description('可选：仅作用于本区 CLI 子进程与连通性探测的代理地址（如 http://127.0.0.1:7897），留空继承系统环境。').default('').volatile(),
    rewriteClientNames: z.boolean().description('覆盖标识：把系统提示中的客户端自称替换为 WorkBuddy（大小写不敏感，仅系统提示范围）。').default(true).volatile(),
    captureRequestSamples: z.boolean().description('采集脱敏请求样本：把每次请求的系统提示范围（已脱敏、已截断）另存到诊断目录，默认关闭。').default(false).volatile(),
    maxConcurrency: z.number().description('最大并发调用数：0 表示不限制；达到上限后新请求排队等待，避免上游 429 雪崩。').default(0).volatile(),
    logLevel: z.string().description('日志级别：error 只记失败，info 记全部调用，debug 与 info 相同（保留给更细的诊断）。').default('info').volatile(),
    imageBase64: z.boolean().description('图片自动转 Base64：关闭后不再把图片附件内联进请求，带图请求会提示改走离线通道。').default(true).volatile(),
    autoCheckin: z.boolean().description('每日自动签到：按东八区窗口自动执行国内版签到或国际版活跃信标，默认关闭。').default(false).volatile(),
    autoTokenKeepalive: z.boolean().description('Token 定时续期：每日自动续期已保存的设备授权令牌，默认关闭。').default(false).volatile(),
    allowCliCredentialRefresh: z.boolean().description('允许续期并原子写回明文 CLI 凭据：仅作用于明文 .info 文件，跳过桌面端加密凭据，默认关闭。').default(false).volatile()
  })

  const safeErrorCode = (error) => (error instanceof CodeBuddyCliError ? error.code : 'CLI_ERROR')
  const safeMessage = (error) => (error instanceof CodeBuddyCliError
    ? error.message
    : 'CodeBuddy CLI 调用失败；请检查登录状态与 CLI 配置。')

  function assertSafeCliArg(value, pattern, label) {
    if (!value) return ''
    const text = String(value).trim()
    if (!pattern.test(text)) {
      throw new CodeBuddyCliError('CLI_ARGUMENT_INVALID', `CLI 参数 ${label} 格式非法，已拒绝传入。`)
    }
    return text
  }

  function apply(ctx, config) {
    // 全部运行态、统计表、并发闸门与额度控制器均封装在 apply 实例作用域内，彻底隔离热重载与多实例状态
    const getConfig = () => config
    const controller = new AbortController()

    const runtimeStatus = {
      activeCalls: 0,
      cliCheck: { state: 'not-checked' },
      setup: { state: 'idle' },
      totals: emptyTotals(),
      today: { date: '', calls: 0, inputTokens: 0, outputTokens: 0 },
      perModel: new Map(),
      recentCalls: [],
      lastCall: undefined,
      recentFailures: [],
      modelFallback: null,
      failover: null,
      accountError: ''
    }
    const accountUsage = new Map()
    const accountLastUsed = new Map()
    const activeCliChecks = new Map()
    const lastCliCheckedAt = new Map()
    const MAX_CLI_CHECK_KEYS = 64
    let disposed = false
    let legacyActiveCalls = 0

    const recordCliCheckTime = (key, ts) => {
      if (lastCliCheckedAt.size >= MAX_CLI_CHECK_KEYS && !lastCliCheckedAt.has(key)) {
        lastCliCheckedAt.delete(lastCliCheckedAt.keys().next().value)
      }
      lastCliCheckedAt.set(key, ts)
    }

    const accountUsageFor = (key) => {
      const usage = accountUsage.get(key) || emptyAccountUsage()
      for (const [field, fallback] of Object.entries(emptyAccountUsage())) {
        if (!Number.isSafeInteger(usage[field]) || usage[field] < 0) usage[field] = fallback
      }
      return usage
    }

    const quota = createQuotaController({
      region,
      officialHome,
      inspectCliCredential,
      createQuotaStore: region === 'intl'
        ? () => createQuotaStore({ directory: quotaDirectory('intl') })
        : createQuotaStore,
      createProxyFetch,
      requestLoginState,
      exchangeLoginToken,
      fetchLoginAccount,
      readQuota,
      refreshAccessToken
    })
    const { quotaState, handleQuotaAction } = quota
    const emptyBalance = () => ({ available: false, officialHome })
    const quotaKey = (cfg) => String(cfg?.accountId || 'legacy')

    const { acquireCallSlot, resetConcurrencyGate } = createConcurrencyGate({
      CodeBuddyCliError,
      getActiveCalls: () => runtimeStatus.activeCalls,
      setActiveCalls: (value) => { runtimeStatus.activeCalls = value }
    })

    const logs = createDiagnosticsStore({ pluginVersion: PLUGIN_VERSION })
    const accounts = createAccountStore()
    const prefs = createModelPrefs()
    const storeForUsage = createUsageStore({ region })
    let usageStoreActive = true
    const storeForQuota = quota.attach(logs, accounts)
    let maintenance = null

    const cliCheckKeyOf = (cfg) => JSON.stringify([cfg?.cliPath || '', cfg?.configDir || '', cfg?.accountId || ''])

    async function checkCli(cfg, signal) {
      const key = cliCheckKeyOf(cfg)
      const targetAccountId = String(cfg?.accountId || '')
      let task = activeCliChecks.get(key)
      if (!task) {
        if (runtimeStatus.cliCheck?.state !== 'available') runtimeStatus.cliCheck = { state: 'checking', accountId: targetAccountId }
        // 不向共享探测绑定单次请求级 signal，防止单方取消连坐其他调用方并污染全局 cliCheck 状态
        task = (async () => {
          const canUpdateGlobal = () => {
            if (disposed) return false
            const cur = runtimeStatus.cliCheck
            return !cur || cur.state === 'not-checked' || cur.state === 'checking' || !cur.accountId || cur.accountId === targetAccountId
          }
          try {
            const inspected = await inspectCli(cfg, { signal: controller.signal })
            const checkedAt = inspected.checkedAt || Date.now()
            recordCliCheckTime(key, checkedAt)
            const result = { state: 'available', ...inspected, accountId: targetAccountId }
            if (canUpdateGlobal()) runtimeStatus.cliCheck = result
            return result
          } catch (error) {
            const code = safeErrorCode(error)
            // ABORTED 属于瞬态取消，绝不写入 5 秒节流时间戳，也不将状态污染为 unavailable
            if (code === 'ABORTED') {
              if (runtimeStatus.cliCheck?.state === 'checking' && runtimeStatus.cliCheck.accountId === targetAccountId) {
                runtimeStatus.cliCheck = { state: 'not-checked' }
              }
              return { state: 'unavailable', code, checkedAt: Date.now() }
            }
            const checkedAt = Date.now()
            recordCliCheckTime(key, checkedAt)
            const result = { state: 'unavailable', code, checkedAt, accountId: targetAccountId }
            if (canUpdateGlobal()) runtimeStatus.cliCheck = result
            return result
          }
        })().finally(() => { if (activeCliChecks.get(key) === task) activeCliChecks.delete(key) })
        activeCliChecks.set(key, task)
      }
      if (!signal) return task
      if (signal.aborted) return runtimeStatus.cliCheck
      return new Promise((resolve) => {
        const onAbort = () => resolve(runtimeStatus.cliCheck)
        signal.addEventListener('abort', onAbort, { once: true })
        task.then((res) => { signal.removeEventListener('abort', onAbort); resolve(res) })
      })
    }

    function rememberFailure(call) {
      if (!call || call.errorCode === 'ABORTED' || call.errorCode === 'IMAGE_OFFLOAD_REQUIRED') return
      runtimeStatus.recentFailures.unshift({
        id: call.id,
        at: call.at,
        model: call.model,
        errorCode: call.errorCode,
        errorMessage: call.errorMessage,
        durationMs: call.durationMs,
        diagnostics: call.diagnostics,
        responseDiagnostics: call.responseDiagnostics,
        processDiagnostics: call.processDiagnostics
      })
      runtimeStatus.recentFailures.length = Math.min(runtimeStatus.recentFailures.length, 5)
    }

    function addToday(at, inputTokens, outputTokens) {
      const key = dayKey(at)
      if (runtimeStatus.today.date !== key) runtimeStatus.today = { date: key, calls: 0, inputTokens: 0, outputTokens: 0 }
      runtimeStatus.today.calls += 1
      runtimeStatus.today.inputTokens += inputTokens
      runtimeStatus.today.outputTokens += outputTokens
    }

    function addPerModel(model, inputTokens, outputTokens, cacheReadTokens = 0) {
      if (!model) return
      if (!runtimeStatus.perModel.has(model) && runtimeStatus.perModel.size >= MAX_PER_MODEL_ENTRIES) {
        const oldestKey = runtimeStatus.perModel.keys().next().value
        if (oldestKey !== undefined) runtimeStatus.perModel.delete(oldestKey)
      }
      const entry = runtimeStatus.perModel.get(model) || { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }
      entry.calls += 1
      entry.inputTokens += inputTokens
      entry.outputTokens += outputTokens
      entry.cacheReadTokens += Number.isSafeInteger(cacheReadTokens) && cacheReadTokens > 0 ? cacheReadTokens : 0
      runtimeStatus.perModel.set(model, entry)
    }

    function rememberRecentCall(call) {
      if (!call) return
      runtimeStatus.recentCalls.unshift({
        id: call.id,
        at: call.at,
        model: call.model,
        state: call.state,
        durationMs: call.durationMs,
        inputTokens: call.inputTokens,
        outputTokens: call.outputTokens,
        toolCalls: call.toolCalls,
        ...(call.errorCode ? { errorCode: call.errorCode } : {})
      })
      runtimeStatus.recentCalls.length = Math.min(runtimeStatus.recentCalls.length, 20)
    }

    function recordUsageStore(call) {
      if (!usageStoreActive) return
      storeForUsage.record(call)
    }

    function recordCall({
      id, state, config: callConfig, usage, modelUsage, diagnostics, durationMs,
      toolCalls = 0, errorCode, errorMessage, processDiagnostics, responseDiagnostics,
      imageRequest = false, offloadImagesRequested = 0
    }) {
      const normalized = normalizeCliUsage(usage, modelUsage)
      const facts = outcomeFacts(errorCode, offloadImagesRequested, diagnostics)
      runtimeStatus.totals.calls += 1
      const totalIn = normalized.inputTokens + normalized.cacheReadTokens + normalized.cacheWriteTokens
      runtimeStatus.totals.inputTokens += totalIn
      runtimeStatus.totals.uncachedInputTokens += normalized.inputTokens
      runtimeStatus.totals.cacheReadTokens += normalized.cacheReadTokens
      runtimeStatus.totals.cacheWriteTokens += normalized.cacheWriteTokens
      runtimeStatus.totals.outputTokens += normalized.outputTokens
      runtimeStatus.totals.toolCalls += toolCalls
      applyOutcomeCounters(runtimeStatus.totals, facts)

      const key = callConfig.accountId || 'legacy'
      const perAccount = accountUsageFor(key)
      perAccount.calls += 1
      perAccount.inputTokens += totalIn
      perAccount.outputTokens += normalized.outputTokens
      applyOutcomeCounters(perAccount, facts)
      accountUsage.set(key, perAccount)

      const at = Date.now()
      runtimeStatus.lastCall = {
        id,
        state,
        ...(callConfig.accountId ? { accountId: callConfig.accountId } : {}),
        model: callConfig.model,
        at,
        inputTokens: totalIn,
        outputTokens: normalized.outputTokens,
        uncachedInputTokens: normalized.inputTokens,
        cacheReadTokens: normalized.cacheReadTokens,
        cacheWriteTokens: normalized.cacheWriteTokens,
        durationMs,
        diagnostics,
        ...(imageRequest ? { imageRequest: true } : {}),
        ...facts,
        ...(responseDiagnostics ? { responseDiagnostics } : {}),
        ...(processDiagnostics ? { processDiagnostics } : {}),
        usageSource: modelUsage ? 'cli-model-usage' : 'cli-aggregate',
        toolCalls,
        ...(errorCode ? { errorCode, errorMessage } : {})
      }
      addToday(at, totalIn, normalized.outputTokens)
      addPerModel(callConfig.model, totalIn, normalized.outputTokens, normalized.cacheReadTokens)
      rememberRecentCall(runtimeStatus.lastCall)
      recordUsageStore({
        ...runtimeStatus.lastCall,
        ...(errorCode === 'ABORTED' ? { controlClass: 'cancelled' } : errorCode === 'IMAGE_OFFLOAD_REQUIRED' ? { controlClass: 'image-offload' } : {})
      })
      if (callConfig.accountId) accountLastUsed.set(callConfig.accountId, at)
      if (errorCode) rememberFailure(runtimeStatus.lastCall)
      return normalized
    }

    function recordFailedCall({
      id, config: callConfig, errorCode, errorMessage, durationMs, diagnostics = {},
      processDiagnostics, responseDiagnostics, offloadImages = 0, imageRequest = false
    }) {
      runtimeStatus.totals.calls += 1
      const facts = outcomeFacts(errorCode, offloadImages, diagnostics)
      applyOutcomeCounters(runtimeStatus.totals, facts)
      const key = callConfig.accountId || 'legacy'
      const total = accountUsageFor(key)
      total.calls += 1
      applyOutcomeCounters(total, facts)
      accountUsage.set(key, total)

      const at = Date.now()
      runtimeStatus.lastCall = {
        id,
        state: 'error',
        ...(callConfig.accountId ? { accountId: callConfig.accountId } : {}),
        model: callConfig.model || 'CLI default',
        at,
        errorCode,
        errorMessage,
        ...(processDiagnostics ? { processDiagnostics } : {}),
        ...(responseDiagnostics ? { responseDiagnostics } : {}),
        diagnostics,
        durationMs,
        ...(imageRequest ? { imageRequest: true } : {}),
        ...facts
      }
      addToday(at, 0, 0)
      addPerModel(callConfig.model || 'CLI default', 0, 0, 0)
      rememberRecentCall(runtimeStatus.lastCall)
      recordUsageStore({
        ...runtimeStatus.lastCall,
        ...(errorCode === 'ABORTED' ? { controlClass: 'cancelled' } : errorCode === 'IMAGE_OFFLOAD_REQUIRED' ? { controlClass: 'image-offload' } : {})
      })
      if (callConfig.accountId) accountLastUsed.set(callConfig.accountId, at)
      rememberFailure(runtimeStatus.lastCall)
    }

    async function publicStatus(cfg, catalog) {
      const accountState = await accounts.snapshot()
      accountState.defaultUsage = accountUsageFor('legacy')
      for (const account of accountState.accounts) {
        account.usage = accountUsageFor(account.id)
        account.lastUsedAt = accountLastUsed.get(account.id) ?? null
      }
      const netFacts = networkFacts()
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
        usage: {
          ...runtimeStatus.totals,
          today: { ...runtimeStatus.today },
          perModel: [...runtimeStatus.perModel]
            .map(([model, stats]) => ({ model, ...stats }))
            .sort((a, b) => (b.inputTokens + b.outputTokens) - (a.inputTokens + a.outputTokens)),
          recentCalls: runtimeStatus.recentCalls,
          lastCall: runtimeStatus.lastCall ?? null,
          modelFallback: runtimeStatus.modelFallback ?? null,
          failover: runtimeStatus.failover ?? null,
          recentFailures: runtimeStatus.recentFailures
        },
        network: { ...netFacts, verdict: networkVerdict(netFacts) },
        balance: { ...(quotaState.byKey.get(quotaKey(cfg)) ?? emptyBalance()), officialHome },
        rotation: accountState.rotation ?? 'off',
        cliRuntime: /\.exe$/iu.test(String(runtimeStatus.cliCheck?.path ?? '')) ? 'native' : 'npm'
      }
    }

    function registerStatusRoute(webCtx, catalog) {
      let setupPromise
      const selected = () => accounts.selected(configOf(getConfig()))
      const status = async () => {
        let current
        try { current = await selected() } catch { current = configOf(getConfig()) }
        await logs.ready
        return publicStatus(current, catalog)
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
            const checkKey = cliCheckKeyOf(current)
            const lastChecked = lastCliCheckedAt.get(checkKey)
            if (url.searchParams.get('checkCli') === '1'
              && (lastChecked === undefined || Date.now() - lastChecked > CHECK_CLI_THROTTLE_MS)) {
              if (!current.accountId) runtimeStatus.accountError = ''
              if (current.accountId) {
                try { await accounts.assertReady(current, inspectCli, { signal: controller.signal }); runtimeStatus.accountError = '' }
                catch (error) { runtimeStatus.accountError = safeErrorCode(error) || 'ACCOUNT_UNKNOWN' }
              }
              await checkCli(current, controller.signal)
            }
            await logs.ready
            jsonResponse(res, 200, await publicStatus(current, catalog))
          } catch { jsonResponse(res, 500, { error: 'status-unavailable' }) }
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
            try { body = await sharedReadLocalJson(req, 262144, localJsonInvalidError) } catch { return jsonResponse(res, 400, { error: 'invalid-action' }) }
            const action = body.action
            if (!['setup', 'refreshModels', 'setModelVisibility', 'probeNetwork', 'preflight', 'checkin', 'keepalive', ...QUOTA_ACTIONS].includes(action)) {
              return jsonResponse(res, 400, { error: 'invalid-action' })
            }
            let current
            try { current = await selected() } catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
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
                proxyUrl: body.proxyUrl !== undefined ? String(body.proxyUrl).trim() : current.proxyUrl
              }
              const checks = []
              const timeout = Number(candidate.timeoutMs)
              checks.push(Number.isSafeInteger(timeout) && timeout >= 15000 && timeout <= 600000
                ? { key: 'timeoutMs', ok: true }
                : { key: 'timeoutMs', ok: false, code: 'PREFLIGHT_TIMEOUT_RANGE' })
              const firstByte = Number(candidate.firstByteTimeoutMs ?? 0)
              const firstByteValid = Number.isSafeInteger(firstByte) && (firstByte === 0 || (firstByte >= 15000 && firstByte <= 600000 && (!Number.isSafeInteger(timeout) || timeout < 15000 || firstByte < timeout)))
              checks.push(firstByteValid
                ? { key: 'firstByteTimeoutMs', ok: true }
                : { key: 'firstByteTimeoutMs', ok: false, code: 'PREFLIGHT_FIRST_BYTE_TIMEOUT' })
              if (candidate.cliPath) {
                try { await resolveCli(candidate); checks.push({ key: 'cliPath', ok: true }) }
                catch (error) { checks.push({ key: 'cliPath', ok: false, code: safeErrorCode(error) }) }
              } else checks.push({ key: 'cliPath', ok: true, skipped: true })
              if (candidate.configDir) {
                try {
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
                return jsonResponse(res, 200, { ok: false, region, target: '', status: 0, elapsedMs: 0, code: 'PREFLIGHT_PROXY_URL', message: '代理地址格式不合法，请填写 http://、https:// 或 socks5:// 地址。' })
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
                if (body.all === true) return jsonResponse(res, 200, await maintenance.checkinAll(baseCfg, { force: true, signal: controller.signal }))
                let target = current
                if (Object.prototype.hasOwnProperty.call(body, 'accountId')) {
                  try { target = await accounts.configForId(baseCfg, body.accountId ?? null) }
                  catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
                }
                return jsonResponse(res, 200, await maintenance.checkinAccount(target, { force: true, signal: controller.signal }))
              }
              const allowCliRefresh = baseCfg.allowCliCredentialRefresh === true
              if (body.all === true) return jsonResponse(res, 200, await maintenance.keepaliveAll(baseCfg, { allowCliRefresh, signal: controller.signal }))
              let target = current
              if (Object.prototype.hasOwnProperty.call(body, 'accountId')) {
                try { target = await accounts.configForId(baseCfg, body.accountId ?? null) }
                catch (error) { return jsonResponse(res, 409, { error: safeErrorCode(error), message: safeMessage(error) }) }
              }
              return jsonResponse(res, 200, await maintenance.keepaliveAccount(target, { allowCliRefresh, signal: controller.signal }))
            } else if (action === 'setup') {
              if (!setupPromise) {
                setupPromise = ensureCli(current, {
                  signal: controller.signal,
                  onStage: (state) => { runtimeStatus.setup = { state } }
                }).then((result) => {
                  const checkedAt = result.checkedAt || Date.now()
                  lastCliCheckedAt.set(cliCheckKeyOf(current), checkedAt)
                  runtimeStatus.cliCheck = { state: 'available', path: result.path, version: result.version, checkedAt }
                  runtimeStatus.setup = { state: 'ready', ...result }
                }).catch((error) => {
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
            if (!res.headersSent) jsonResponse(res, 500, { error: safeErrorCode(error), message: safeMessage(error) })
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
            try { action = await sharedReadAction(req, ['armCapture', 'cancelCapture', 'clearLogs', 'exportLogs', 'exportDetailedLogs'], localJsonInvalidError) }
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
          try { body = await sharedReadLocalJson(req, 262144, localJsonInvalidError) } catch { return jsonResponse(res, 400, { error: 'invalid-account-action' }) }
          if (!['add', 'select', 'remove', 'rename', 'prepareLogin', 'rotation'].includes(body.action)) {
            return jsonResponse(res, 400, { error: 'invalid-account-action' })
          }
          try {
            let addedAccount = null
            if (body.action === 'add') addedAccount = await accounts.add(body.label)
            if (body.action === 'select') await accounts.select(body.id)
            if (body.action === 'remove') {
              await accounts.remove(body.id)
              await quota.removeAccount(body.id)
              accountUsage.delete(body.id)
              accountLastUsed.delete(body.id)
              maintenance?.forget(body.id)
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
              ...(await status()),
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
            if (!usageStoreActive) return jsonResponse(res, 503, { error: 'usage-unavailable' })
            await storeForUsage.ready
            const url = new URL(req.url ?? routes.usagePath, 'http://localhost')
            const range = url.searchParams.get('range') || 'today'
            const from = url.searchParams.get('from') || ''
            const to = url.searchParams.get('to') || ''
            const model = url.searchParams.get('model') || ''
            return jsonResponse(res, 200, storeForUsage.query({ range, from, to, model }))
          } catch {
            return jsonResponse(res, 500, { error: 'usage-unavailable' })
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

    class RegionCodeBuddyCliAdapter extends LlmAdapter {
      constructor(catalog, attachmentsGetter) {
        super()
        this.catalog = catalog
        this.getAttachments = attachmentsGetter
      }

      providerInfo(id) {
        return { id, name: providerDisplayName }
      }

      async listModels(id) {
        const current = await accounts.selected(configOf(getConfig()))
        const catalog = await this.catalog.get(current)
        const hidden = await prefs.hiddenSet()
        const visible = catalog.models.filter((model) => !hidden.has(model.id))
        const source = visible.length ? visible : catalog.models
        const models = source.map((model) => {
          const info = modelInfo(id, model)
          return { provider: id, id: model.id, name: info.name, inputModalities: info.inputModalities }
        })
        if (current.model && !hidden.has(current.model) && !models.some((model) => model.id === current.model)) {
          models.push({ provider: id, id: current.model, name: current.model, inputModalities: ['text'] })
        }
        return models
      }

      async resolveModel(id, model) {
        const routed = await accounts.route(configOf(getConfig()), model, { required: true })
        const current = routed.config
        const catalog = await this.catalog.get(current)
        const found = catalog.models.find((item) => item.id === routed.model)
        return found ? modelInfo(id, found, current.effort) : { provider: id, id: routed.model, name: routed.model, inputModalities: ['text'] }
      }

      imageRequestTarget(_id, _model, image) {
        return imageTarget(image)
      }

      async *stream(options) {
        const requestStartedAt = performance.now()
        let routed = await accounts.route(configOf(getConfig()), options.model, { required: true })
        const triedAccounts = new Set(routed.config.accountId ? [routed.config.accountId] : [])
        for (let attempt = 0; ; attempt += 1) {
          const callId = randomUUID()
          let emitted = false
          try {
            for await (const chunk of this.streamWith(routed, options, callId, requestStartedAt)) {
              emitted = true
              yield chunk
            }
            return
          } catch (error) {
            const accountId = routed.config.accountId
            const canRetry = !emitted && Boolean(accountId) && isQuotaError(error) && triedAccounts.size < MAX_FAILOVER_ATTEMPTS
            if (!canRetry || await accounts.rotationMode() !== 'quota') throw error
            await accounts.markExhausted(accountId)
            const next = await accounts.route(configOf(getConfig()), options.model, { required: true })
            const nextId = next.config.accountId
            if (!nextId || triedAccounts.has(nextId)) throw error
            triedAccounts.add(nextId)
            runtimeStatus.failover = { from: accountId, to: nextId, at: Date.now() }
            routed = next
          }
        }
      }

      async *streamWith(routed, options, callId, requestStartedAt) {
        const current = routed.config
        const { signal: effectiveSignal, cleanup: cleanupSignal } = mergeSignals(controller.signal, options.signal)
        const preflightModel = routed.model || current.model || 'CLI default'
        const tools = requestTools(options)
        const hasNativeImageBlocks = hasImageBlocks(options)
        const hasRetainedImages = hasRetainedImageBlocks(options)
        const textImageDataUri = inlineImageDataUriStats(options.messages, options.system)
        const imageRequest = hasRetainedImages || textImageDataUri.inlineImageDataUriCount > 0
        const suppressRawSample = hasNativeImageBlocks || textImageDataUri.inlineImageDataUriCount > 0

        let accountCli
        let catalog
        let model
        let effort = options.reasoningEffort || current.effort
        let callConfig = { ...current, model: preflightModel }
        let schema
        let args

        try {
          if (effectiveSignal?.aborted) throw new CodeBuddyCliError('ABORTED', '请求已取消。')
          // assertReady 与目录读取放在并发槽位排队之前，快速失败不占用有限并发名额
          accountCli = await accounts.assertReady(current, inspectCli, { signal: effectiveSignal })
          catalog = hasRetainedImages
            ? await this.catalog.get(current)
            : this.catalog.snapshot(current)

          const hiddenModels = await prefs.hiddenSet()
          const requestedModel = routed.model || ''
          const enabledModel = (id) => Boolean(id) && !hiddenModels.has(id)
          const firstEnabled = catalog.models.find((item) => !hiddenModels.has(item.id))?.id || ''
          const selectedModel = assertSafeCliArg(
            enabledModel(requestedModel) ? requestedModel
              : enabledModel(current.model) ? current.model
                : (requestedModel ? firstEnabled : ''),
            SAFE_CLI_MODEL_RE,
            'model'
          )
          runtimeStatus.modelFallback = requestedModel && selectedModel && requestedModel !== selectedModel
            ? { requested: requestedModel, used: selectedModel, at: Date.now() }
            : null
          model = catalog.models.find((item) => item.id === (selectedModel || catalog.currentModelId))
          if (model && (!model.supportsReasoning || (model.efforts.length && !model.efforts.some((option) => option.id === effort)))) effort = ''
          effort = assertSafeCliArg(effort, SAFE_CLI_EFFORT_RE, 'effort')
          callConfig = { ...current, model: selectedModel || catalog.currentModelId || 'CLI default' }
          schema = outputSchema(tools)
          args = [
            '--print',
            '--output-format', 'json',
            '--json-schema', JSON.stringify(schema),
            '--tools', 'StructuredOutput',
            '--setting-sources', current.accountId ? '' : 'user',
            '--strict-mcp-config',
            '--mcp-config', '{"mcpServers":{}}',
            ...(selectedModel ? ['--model', selectedModel] : []),
            ...(effort ? ['--effort', effort] : []),
            '--max-turns', tools.length === 0 ? '2' : '4',
            '--no-session-persistence',
            '--system-prompt', MODEL_SYSTEM_PROMPT
          ]
        } catch (error) {
          cleanupSignal()
          const errorCode = safeErrorCode(error)
          const errorMessage = safeMessage(error)
          recordFailedCall({
            id: callId,
            config: callConfig,
            errorCode,
            errorMessage,
            durationMs: Math.round(performance.now() - requestStartedAt),
            diagnostics: textImageDataUri,
            imageRequest
          })
          const logNeeded = errorCode === 'ABORTED' ? 'info' : 'error'
          if (logAllows(current.logLevel, logNeeded)) {
            await logs.record({ ...runtimeStatus.lastCall, cliVersion: runtimeStatus.cliCheck.version })
          }
          const wrapped = new CodeBuddyCliError(errorCode, errorMessage, { requestId: callId, offloadImages: error?.failure?.offloadImages })
          if (Object.keys(sanitizeRequestDiagnostics(error?.requestDiagnostics)).length) {
            wrapped.requestDiagnostics = sanitizeRequestDiagnostics(error.requestDiagnostics)
          }
          throw wrapped
        }

        let slot
        try {
          slot = await acquireCallSlot(current.maxConcurrency, effectiveSignal)
        } catch (error) {
          cleanupSignal()
          const errorCode = safeErrorCode(error)
          const errorMessage = safeMessage(error)
          if (!disposed) {
            recordFailedCall({ id: callId, config: callConfig, errorCode, errorMessage, diagnostics: textImageDataUri })
            const logNeeded = errorCode === 'ABORTED' ? 'info' : 'error'
            if (logAllows(current.logLevel, logNeeded)) {
              await logs.record({ ...runtimeStatus.lastCall, cliVersion: runtimeStatus.cliCheck.version })
            }
          }
          throw new CodeBuddyCliError(errorCode, errorMessage, { requestId: callId })
        }
        const releaseAccount = accounts.begin(current)
        const isLegacyCall = !current.accountId
        let activeCounted = false
        let legacyCounted = false
        slot.promote()
        if (slot.isCurrent()) {
          runtimeStatus.activeCalls += 1
          activeCounted = true
          if (isLegacyCall) {
            legacyActiveCalls += 1
            legacyCounted = true
          }
        }
        let active = true
        const releaseActive = () => {
          if (!active) return
          active = false
          // 同步释放账号活跃计数与全局并发槽位，确保 legacy 活跃计数精准保护 CLI .info 续期写锁
          releaseAccount()
          // 仅在同一生命周期 generation 内递减计数，防止热重载清零后旧请求误扣新实例的 activeCalls
          if (activeCounted && slot.isCurrent()) {
            runtimeStatus.activeCalls = Math.max(0, runtimeStatus.activeCalls - 1)
          }
          if (legacyCounted && slot.isCurrent()) {
            legacyActiveCalls = Math.max(0, legacyActiveCalls - 1)
          }
          activeCounted = false
          legacyCounted = false
          slot.release()
        }

        let raw
        let callProcessDiagnostics
        let diagnostics = { ...textImageDataUri }
        let normalized = normalizeCliUsage({})
        const startedAt = performance.now()
        let recorded = false
        let toolCount = 0

        try {
          const retainedImageCount = countRetainedImageBlocks(options)
          if (retainedImageCount > 0 && current.imageBase64 === false) {
            throw new CodeBuddyCliError('IMAGE_OFFLOAD_REQUIRED', '图片自动转 Base64 已关闭，本次带图请求未发送；请开启该开关，或减少图片后重试。', { offloadImages: retainedImageCount })
          }
          const images = hasNativeImageBlocks
            ? await prepareImages({ ...options, signal: effectiveSignal }, { attachments: this.getAttachments?.(), supportsImages: model?.supportsImages === true })
            : undefined
          const imageDiagnostics = images?.diagnostics ?? {}
          diagnostics = { ...textImageDataUri, ...imageDiagnostics }
          assertInlineImageDataUriBudget(diagnostics)
          const request = makeRequest({
            ...(images?.options ?? options),
            rewriteClientNames: current.rewriteClientNames !== false,
            captureRequestSamples: current.captureRequestSamples === true
          }, tools, schema, textImageDataUri)
          diagnostics = { ...request.diagnostics, ...imageDiagnostics, ...(request.rewrite ? { rewrite: request.rewrite } : {}) }
          if (request.requestSample) void logs.recordRequestSample(request.requestSample)

          const nativeImages = images?.nativeImages ?? []
          let input
          if (nativeImages.length > 0) {
            const streamInput = makeImageStreamInput(request.prompt, nativeImages)
            input = streamInput.input
            diagnostics = { ...diagnostics, streamInputBytes: streamInput.bytes, cliInputBytes: streamInput.bytes }
          } else {
            input = request.prompt
            diagnostics = { ...diagnostics, ...assertCliInputBudget(input) }
          }
          if (effectiveSignal?.aborted) throw new CodeBuddyCliError('ABORTED', '请求已取消。')
          const command = await cliInvocation(accountCli?.path || await resolveCli(current))

          let processResult
          if (nativeImages.length > 0) {
            const imageArgs = [...args]
            imageArgs[imageArgs.indexOf('--output-format') + 1] = 'stream-json'
            imageArgs.push('--input-format', 'stream-json', '--verbose', '--allowedTools', 'StructuredOutput')
            processResult = await runImageProcess(command.command, [...command.args, ...imageArgs], {
              env: cliEnv(current),
              input,
              timeoutMs: current.timeoutMs,
              firstByteTimeoutMs: current.firstByteTimeoutMs,
              signal: effectiveSignal
            })
          } else if (current.textStreamMode === true) {
            const streamArgs = [...args]
            streamArgs[streamArgs.indexOf('--output-format') + 1] = 'stream-json'
            streamArgs.push('--verbose', '--allowedTools', 'StructuredOutput')
            processResult = await runImageProcess(command.command, [...command.args, ...streamArgs], {
              env: cliEnv(current),
              input,
              timeoutMs: current.timeoutMs,
              firstByteTimeoutMs: current.firstByteTimeoutMs,
              channelLabel: 'CLI 流式通道',
              signal: effectiveSignal
            })
          } else {
            processResult = await runProcess(command.command, [...command.args, ...args], {
              env: cliEnv(current),
              input,
              timeoutMs: current.timeoutMs,
              firstByteTimeoutMs: current.firstByteTimeoutMs,
              signal: effectiveSignal
            })
          }

          callProcessDiagnostics = processResult.processDiagnostics
          raw = collectStructuredResult(processResult.stdout, processResult)
          normalized = normalizeCliUsage(raw.usage, raw.modelUsage)
          const response = parseStructuredResponse(raw.result, tools)
          response.responseDiagnostics = {
            ...(raw.responseDiagnostics ?? {}),
            ...response.responseDiagnostics,
            ...(raw.finalResultCount !== undefined ? { finalResultCount: raw.finalResultCount } : {})
          }
          toolCount = response.calls.length
          recordCall({
            id: callId,
            state: 'success',
            config: callConfig,
            usage: raw.usage,
            modelUsage: raw.modelUsage,
            diagnostics,
            durationMs: Math.round(performance.now() - startedAt),
            toolCalls: toolCount,
            processDiagnostics: processResult.processDiagnostics,
            responseDiagnostics: response.responseDiagnostics,
            imageRequest
          })
          recorded = true
          if (logAllows(current.logLevel, 'info')) {
            await logs.record({
              ...runtimeStatus.lastCall,
              effort,
              timeoutMs: current.timeoutMs,
              cliVersion: runtimeStatus.cliCheck.version,
              processDiagnostics: processResult.processDiagnostics,
              ...(imageRequest ? { imageRequest: true } : {})
            })
          }
          releaseActive()

          let index = 0
          if (response.text.length > 0) {
            yield { type: 'block-start', index, blockType: 'text' }
            yield { type: 'block-end', index, block: { type: 'text', text: response.text } }
            index += 1
          }
          for (const call of response.calls) {
            yield { type: 'block-start', index, blockType: 'tool-call' }
            yield {
              type: 'block-end',
              index,
              block: { type: 'tool-call', id: call.id, name: call.name, arguments: call.arguments }
            }
            index += 1
          }
          yield { type: 'usage', usage: normalized }
          yield { type: 'finish', reason: toolCount > 0 ? { kind: 'tool-calls' } : { kind: 'stop' } }
        } catch (error) {
          const cleanReqDiag = sanitizeRequestDiagnostics(error?.requestDiagnostics)
          if (Object.keys(cleanReqDiag).length > 0) {
            diagnostics = { ...diagnostics, ...cleanReqDiag }
          }
          const errorCode = safeErrorCode(error)
          const failedUsage = raw?.usage ?? error?.usage
          const errorMessage = safeMessage(error)
          const processDiagnostics = error instanceof CodeBuddyCliError ? error.processDiagnostics ?? callProcessDiagnostics : callProcessDiagnostics
          if (error?.responseDiagnostics && raw?.responseDiagnostics) {
            error.responseDiagnostics = { ...raw.responseDiagnostics, ...error.responseDiagnostics }
          }
          const responseDiagnostics = error instanceof CodeBuddyCliError
            ? { outputMode: 'native-json-schema', ...error.responseDiagnostics }
            : { outputMode: 'native-json-schema' }
          const offloadImages = error?.failure?.offloadImages

          if (!disposed) {
            if (!recorded && (failedUsage || raw?.modelUsage || error?.modelUsage)) {
              recordCall({
                id: callId,
                state: 'error',
                config: callConfig,
                usage: failedUsage,
                modelUsage: raw?.modelUsage ?? error?.modelUsage,
                diagnostics,
                durationMs: Math.round(performance.now() - startedAt),
                toolCalls: toolCount,
                errorCode,
                errorMessage,
                processDiagnostics,
                responseDiagnostics,
                imageRequest,
                offloadImagesRequested: offloadImages
              })
            } else if (!recorded) {
              recordFailedCall({
                id: callId,
                config: callConfig,
                errorCode,
                errorMessage,
                durationMs: Math.round(performance.now() - startedAt),
                diagnostics,
                processDiagnostics,
                responseDiagnostics,
                offloadImages,
                imageRequest
              })
            }

            const logNeeded = errorCode === 'ABORTED' ? 'info' : 'error'
            if (!recorded && logAllows(current.logLevel, logNeeded)) {
              await logs.record({
                ...runtimeStatus.lastCall,
                effort,
                offloadImages,
                timeoutMs: current.timeoutMs,
                cliVersion: runtimeStatus.cliCheck.version,
                ...(imageRequest ? { imageRequest: true } : {})
              }, suppressRawSample ? undefined : raw?.result ?? error?.rawResult)
            }
          }

          const wrapped = new CodeBuddyCliError(errorCode, errorMessage, { requestId: callId, offloadImages })
          if (Object.keys(cleanReqDiag).length > 0) wrapped.requestDiagnostics = cleanReqDiag
          if (error?.processDiagnostics) wrapped.processDiagnostics = error.processDiagnostics
          if (error?.responseDiagnostics) wrapped.responseDiagnostics = error.responseDiagnostics
          throw wrapped
        } finally {
          cleanupSignal()
          releaseAccount()
          releaseActive()
        }
      }
    }

    const catalog = createModelCatalog(async (current) => {
      await accounts.assertReady(current, inspectCli, { signal: controller.signal })
      const cli = await checkCli(current, controller.signal)
      if (cli.state !== 'available') throw new CodeBuddyCliError(cli.code, '请先完成 CLI 配置，再刷新模型。')
      return queryModelCatalog({ ...current, cliPath: cli.path }, { signal: controller.signal })
    }, {
      onRefresh: () => { if (!controller.signal.aborted) ctx.emit('llm/adapters-updated') }
    })

    const adapter = new RegionCodeBuddyCliAdapter(catalog, () => ctx.attachments)
    const releaseAdapter = ctx.llm.registerAdapter([provider], adapter)
    ctx.effect(() => () => releaseAdapter(), `dsh-codebuddy-cli-${region}: model adapter`)
    ctx.on('settings/document-updated', () => ctx.emit('llm/adapters-updated'))
    ctx.inject(['webServer'], (webCtx) => registerStatusRoute(webCtx, catalog))

    maintenance = createAccountMaintenance({
      region,
      quotaStore: storeForQuota,
      getAccounts: () => accounts,
      getConfig: () => configOf(getConfig()),
      getActiveCalls: (key) => (!key || key === 'legacy')
        ? legacyActiveCalls
        : accounts.activeCalls(key),
      onQuotaInvalidated: (key) => quota.invalidateCache(key)
    })
    const stopMaintScheduler = maintenance.startScheduler(controller.signal)

    ctx.effect(() => () => {
      disposed = true
      legacyActiveCalls = 0
      stopMaintScheduler()
      maintenance = null
      controller.abort()
      void logs.flush().catch(() => {})
      resetConcurrencyGate()
      activeCliChecks.clear()
      lastCliCheckedAt.clear()
      if (usageStoreActive) {
        usageStoreActive = false
        void storeForUsage.flush().catch(() => {})
      }
      quota.detach(logs, accounts, storeForQuota)
      runtimeStatus.cliCheck = { state: 'not-checked' }
      runtimeStatus.setup = { state: 'idle' }
      runtimeStatus.totals = emptyTotals()
      runtimeStatus.today = { date: '', calls: 0, inputTokens: 0, outputTokens: 0 }
      runtimeStatus.perModel.clear()
      runtimeStatus.recentCalls = []
      runtimeStatus.lastCall = undefined
      runtimeStatus.recentFailures = []
      runtimeStatus.modelFallback = null
      runtimeStatus.failover = null
      runtimeStatus.accountError = ''
      accountUsage.clear()
      accountLastUsed.clear()
    }, `dsh-codebuddy-cli-${region}: catalog refresh`)
  }

  return { name, inject, Config, apply }
}
