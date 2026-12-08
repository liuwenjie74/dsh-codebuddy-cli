import { normalizeCliUsage } from './usage.js'

const MAX_PER_MODEL_ENTRIES = 256

function dayKey(at = Date.now()) {
  const date = new Date(at)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function emptyTotals() {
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

export function emptyAccountUsage() {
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

/**
 * 区域运行时指标与用量统计状态机：独立管理调用计数、按模型/按账号统计、
 * 最近失败列表及本地持久化用量写入。
 */
export function createRegionMetrics({ storeForUsage, isUsageStoreActive }) {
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

  const accountUsageFor = (key) => {
    const usage = accountUsage.get(key) || emptyAccountUsage()
    for (const [field, fallback] of Object.entries(emptyAccountUsage())) {
      if (!Number.isSafeInteger(usage[field]) || usage[field] < 0) usage[field] = fallback
    }
    return usage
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
    if (!isUsageStoreActive()) return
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

  function deleteAccountMetrics(accountId) {
    accountUsage.delete(accountId)
    accountLastUsed.delete(accountId)
  }

  function usageSnapshot() {
    return {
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
    }
  }

  function resetMetrics() {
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
  }

  return {
    runtimeStatus,
    accountUsage,
    accountLastUsed,
    accountUsageFor,
    rememberFailure,
    addToday,
    addPerModel,
    rememberRecentCall,
    recordUsageStore,
    recordCall,
    recordFailedCall,
    deleteAccountMetrics,
    usageSnapshot,
    resetMetrics
  }
}
