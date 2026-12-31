import z from '@deepseek-ai/schemastery'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { performance } from 'node:perf_hooks'
import { randomUUID } from 'node:crypto'
import { cliInvocation } from './cli-invocation.js'
import { normalizeCliUsage } from './usage.js'
import { createQuotaStore, quotaDirectory } from './quota-store.js'
import { inspectCliCredential } from './cli-credentials.js'
import { createAccountMaintenance } from './account-maintenance.js'
import { createUsageStore } from './usage-store.js'
import { isQuotaError } from './rotation.js'
import { sanitizeRequestDiagnostics } from './diagnostics.js'
import { createProxyFetch, validProxyUrl } from './net.js'
import { requestLoginState, exchangeLoginToken, fetchLoginAccount, readQuota, refreshAccessToken } from './quota-client.js'
import { createConcurrencyGate, createQuotaController } from './region-controllers.js'
import { createRegionMetrics } from './region-metrics.js'
import { createRegionRoutes } from './region-routes.js'
import { PLUGIN_VERSION } from './version.js'

const DEFAULT_MODEL = ''
const DEFAULT_EFFORT = ''
const MAX_FAILOVER_ATTEMPTS = 16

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

function strictSafeInt(value) {
  if (typeof value === 'boolean' || value === null || value === undefined || Array.isArray(value)) return Number.NaN
  if (typeof value === 'string' && value.trim() === '') return Number.NaN
  const n = Number(value)
  return Number.isSafeInteger(n) ? n : Number.NaN
}

function clampStrictNumber(value, min, max, fallback) {
  const n = strictSafeInt(value)
  return Number.isSafeInteger(n) ? Math.max(min, Math.min(max, n)) : fallback
}

function configOf(config) {
  return {
    cliPath: String(currentValue(config?.cliPath, '')).trim(),
    configDir: String(currentValue(config?.configDir, '')).trim(),
    model: String(currentValue(config?.model, DEFAULT_MODEL)).trim() || DEFAULT_MODEL,
    effort: String(currentValue(config?.effort, DEFAULT_EFFORT)).trim() || DEFAULT_EFFORT,
    timeoutMs: clampStrictNumber(currentValue(config?.timeoutMs, 300000), 15000, 600000, 300000),
    firstByteTimeoutMs: (() => {
      const n = strictSafeInt(currentValue(config?.firstByteTimeoutMs, 0))
      return Number.isSafeInteger(n) && n >= 15000 && n <= 600000 ? n : 0
    })(),
    maxContextWindow: (() => {
      const n = strictSafeInt(currentValue(config?.maxContextWindow, 200000))
      return Number.isSafeInteger(n) && (n === 0 || (n >= 16000 && n <= 2000000)) ? n : 200000
    })(),
    historyTrimEnabled: currentValue(config?.historyTrimEnabled, true) !== false,
    keepRecentTrim: clampStrictNumber(currentValue(config?.keepRecentTrim, 12), 4, 200, 12),
    maxToolResultChars: clampStrictNumber(currentValue(config?.maxToolResultChars, 2000), 200, 50000, 2000),
    textStreamMode: currentValue(config?.textStreamMode, false) === true,
    proxyUrl: String(currentValue(config?.proxyUrl, '')).trim().slice(0, 512),
    rewriteClientNames: currentValue(config?.rewriteClientNames, true) !== false,
    captureRequestSamples: currentValue(config?.captureRequestSamples, false) === true,
    maxConcurrency: clampStrictNumber(currentValue(config?.maxConcurrency, 0), 0, 32, 0),
    logLevel: LOG_LEVELS.includes(String(currentValue(config?.logLevel, 'info')))
      ? String(currentValue(config?.logLevel, 'info'))
      : 'info',
    imageBase64: currentValue(config?.imageBase64, true) !== false,
    autoCheckin: currentValue(config?.autoCheckin, false) === true,
    autoTokenKeepalive: currentValue(config?.autoTokenKeepalive, false) === true,
    allowCliCredentialRefresh: currentValue(config?.allowCliCredentialRefresh, false) === true
  }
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
  createDiagnosticsStore
}) {
  const inject = ['llm', 'attachments']
  const Config = z.object({
    cliPath: z.string().description('CodeBuddy CLI 可执行文件路径；留空时自动检测当前电脑的安装位置。').default('').volatile(),
    configDir: z.string().description(configDirDescription).default('').volatile(),
    model: z.string().description('默认模型 ID（可选）；模型目录自动检测，实际使用 DSH 会话中选择的模型。').default(DEFAULT_MODEL).volatile(),
    effort: z.string().description('默认推理强度（可选）；留空时跟随模型默认值，可选项从 CLI 自动检测。').default(DEFAULT_EFFORT).volatile(),
    timeoutMs: z.number().description('单次 CLI 调用超时（毫秒）。').default(300000).volatile(),
    firstByteTimeoutMs: z.number().description('首包/无响应提前超时（毫秒）；0 表示关闭，推荐国际版设为 45000–60000 以免死节点干等。').default(0).volatile(),
    maxContextWindow: z.number().description('上下文窗口上限封顶（tokens）；默认 200000，0 表示透传 CLI 原始上报值，正数范围 16000–2000000。').default(200000).volatile(),
    historyTrimEnabled: z.boolean().description('历史工具结果本地裁剪：开启后按阶梯步长裁剪超出保留窗口的历史 tool 文本，控制输入膨胀并保护 Prompt Cache。').default(true).volatile(),
    keepRecentTrim: z.number().description('历史裁剪保留窗口：完整保留最近 N 条消息不裁剪（范围 4–200）。').default(12).volatile(),
    maxToolResultChars: z.number().description('历史工具结果字符上限：超出保留窗口的历史 tool 文本按头尾摘要保留的最大字符数（范围 200–50000）。').default(2000).volatile(),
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

    const logs = createDiagnosticsStore({ pluginVersion: PLUGIN_VERSION })
    const accounts = createAccountStore()
    const prefs = createModelPrefs()
    const storeForUsage = createUsageStore({ region })
    let usageStoreActive = true

    const metrics = createRegionMetrics({
      storeForUsage,
      isUsageStoreActive: () => usageStoreActive
    })
    const { runtimeStatus, recordCall, recordFailedCall } = metrics
    const activeCliChecks = new Map()
    const lastCliCheckedAt = new Map()
    const MAX_CLI_CHECK_KEYS = 64
    let cliCheckEpoch = 0
    let disposed = false
    let legacyActiveCalls = 0

    const invalidateCliCheck = () => {
      cliCheckEpoch += 1
      runtimeStatus.cliCheck = { state: 'not-checked' }
      runtimeStatus.accountError = ''
      accounts.invalidateSnapshot?.()
    }

    const recordCliCheckTime = (key, ts) => {
      if (lastCliCheckedAt.size >= MAX_CLI_CHECK_KEYS && !lastCliCheckedAt.has(key)) {
        lastCliCheckedAt.delete(lastCliCheckedAt.keys().next().value)
      }
      lastCliCheckedAt.set(key, ts)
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
      refreshAccessToken,
      signal: controller.signal
    })
    const { quotaState, handleQuotaAction } = quota
    const emptyBalance = () => ({ available: false, officialHome })
    const quotaKey = (cfg) => String(cfg?.accountId || 'legacy')

    const { acquireCallSlot, notifyLimitChanged, resetConcurrencyGate } = createConcurrencyGate({
      CodeBuddyCliError,
      getActiveCalls: () => runtimeStatus.activeCalls,
      setActiveCalls: (value) => { runtimeStatus.activeCalls = value },
      getLimit: () => configOf(getConfig()).maxConcurrency
    })

    const storeForQuota = quota.attach(logs, accounts)
    let maintenance = null

    const cliCheckKeyOf = (cfg) => JSON.stringify([cfg?.cliPath || '', cfg?.configDir || '', cfg?.accountId || ''])

    async function checkCli(cfg, signal, { prefetched = null } = {}) {
      const key = cliCheckKeyOf(cfg)
      const targetAccountId = String(cfg?.accountId || '')
      const checkEpoch = cliCheckEpoch
      const canUpdateGlobal = () => {
        if (disposed || checkEpoch !== cliCheckEpoch) return false
        const cur = runtimeStatus.cliCheck
        return !cur || cur.state === 'not-checked' || cur.state === 'checking' || !cur.accountId || cur.accountId === targetAccountId
      }
      if (prefetched && typeof prefetched.path === 'string' && typeof prefetched.version === 'string') {
        const checkedAt = prefetched.checkedAt || Date.now()
        recordCliCheckTime(key, checkedAt)
        const result = { state: 'available', ...prefetched, accountId: targetAccountId }
        if (canUpdateGlobal()) runtimeStatus.cliCheck = result
        return result
      }
      let task = activeCliChecks.get(key)
      if (!task) {
        if (runtimeStatus.cliCheck?.state !== 'available') runtimeStatus.cliCheck = { state: 'checking', accountId: targetAccountId }
        // 不向共享探测绑定单次请求级 signal，防止单方取消连坐其他调用方并污染全局 cliCheck 状态
        task = (async () => {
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

    const { registerStatusRoute } = createRegionRoutes({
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
      getCliCheckEpoch: () => cliCheckEpoch,
      cliCheckKeyOf,
      recordCliCheckTime,
      inspectCli,
      resolveCli,
      ensureCli,
      loginCommand,
      getMaintenance: () => maintenance,
      storeForUsage,
      isUsageStoreActive: () => usageStoreActive,
      controller,
      isDisposed: () => disposed,
      CodeBuddyCliError,
      safeErrorCode,
      safeMessage,
      validModelId
    })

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
        const routed = await accounts.route(configOf(getConfig()), model)
        const current = routed.config
        const catalog = await this.catalog.get(current)
        const found = catalog.models.find((item) => item.id === routed.model)
        return found ? modelInfo(id, found, current.effort, current.maxContextWindow) : { provider: id, id: routed.model, name: routed.model, inputModalities: ['text'] }
      }

      imageRequestTarget(_id, _model, image) {
        return imageTarget(image)
      }

      async *stream(options) {
        const requestStartedAt = performance.now()
        let routed = await accounts.route(configOf(getConfig()), options.model)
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
            const next = await accounts.route(configOf(getConfig()), options.model)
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
          if (!disposed) {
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
            captureRequestSamples: current.captureRequestSamples === true,
            historyTrim: {
              enabled: current.historyTrimEnabled !== false,
              keepRecent: current.keepRecentTrim,
              maxChars: current.maxToolResultChars
            }
          }, tools, schema, textImageDataUri)
          diagnostics = { ...request.diagnostics, ...imageDiagnostics, ...(request.rewrite ? { rewrite: request.rewrite } : {}) }
          if (request.requestSample) void logs.recordRequestSample(request.requestSample)

          const nativeImages = images?.nativeImages ?? []
          let input
          if (nativeImages.length > 0) {
            const streamInput = makeImageStreamInput(request.prompt, nativeImages)
            // 直接传递分段数组给 runImageProcess 激活背压写入泵，避免拼装最大 24 MiB 连续单字符串
            input = streamInput.chunks ?? streamInput.input
            diagnostics = { ...diagnostics, streamInputBytes: streamInput.bytes, cliInputBytes: streamInput.bytes }
          } else {
            input = request.prompt
            diagnostics = { ...diagnostics, ...assertCliInputBudget(input) }
          }
          if (effectiveSignal?.aborted) throw new CodeBuddyCliError('ABORTED', '请求已取消。')
          if (current.proxyUrl && !validProxyUrl(current.proxyUrl)) {
            throw new CodeBuddyCliError('PROXY_URL_INVALID', '代理地址格式不合法，请填写 http://、https://、socks5:// 或 socks5h:// 地址。')
          }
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
              stdoutToFile: true,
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
          if (!disposed) {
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
    const releaseSettings = ctx.on('settings/document-updated', () => {
      accounts.invalidateSnapshot?.()
      notifyLimitChanged()
      ctx.emit('llm/models-updated', provider)
      ctx.emit('llm/adapters-updated')
    })
    ctx.effect(() => () => { if (typeof releaseSettings === 'function') releaseSettings() }, `dsh-codebuddy-cli-${region}: settings listener`)
    ctx.inject(['webServer'], (webCtx) => registerStatusRoute(webCtx, catalog))

    maintenance = createAccountMaintenance({
      region,
      quotaStore: storeForQuota,
      getAccounts: () => accounts,
      getConfig: () => configOf(getConfig()),
      getActiveCalls: (key) => (!key || key === 'legacy')
        ? legacyActiveCalls
        : accounts.activeCalls(key),
      onQuotaInvalidated: (key) => quota.invalidateCache(key),
      recordQuotaRejection: (key, opts) => quota.recordQuotaRejection(key, opts),
      resetQuotaRejections: (key) => quota.resetQuotaRejections(key)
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
      metrics.resetMetrics()
    }, `dsh-codebuddy-cli-${region}: catalog refresh`)
  }

  return { name, inject, Config, apply }
}
