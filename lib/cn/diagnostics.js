import { randomUUID } from 'node:crypto'
import { processFacts, nativeFactSummary, requestBudgetFacts } from './diagnostic-facts.js'
import { createDiagnosticsModule, diagLabel, diagNumber, diagNumeric, sanitizeRequestDiagnostics } from '../shared/diagnostics.js'

export { sanitizeRequestDiagnostics }

function responseSummary(value) {
  if (!value || typeof value !== 'object') return undefined
  const result = { ...nativeFactSummary(value), ...diagNumeric(value, ['characters', 'bytes', 'completeContainers', 'toolCount', 'validProtocolCandidates', 'ignoredContainers', 'duplicateProtocolCandidates', 'openContainerDepth', 'finalResultCount']) }
  for (const key of ['inputType', 'valueType', 'textType', 'toolCallsType', 'reason']) if (typeof value[key] === 'string') result[key] = diagLabel(value[key])
  if (value.outputMode === 'native-json-schema') result.outputMode = 'native-json-schema'
  for (const key of ['hasText', 'hasToolCalls', 'containerSummariesTruncated', 'scanIncomplete', 'scanBroken', 'insideString', 'incompleteTailIgnored']) {
    if (typeof value[key] === 'boolean') result[key] = value[key]
  }
  result.normalizations = Array.isArray(value.normalizations) ? value.normalizations.slice(0, 16).map(diagLabel).filter(Boolean) : []
  if (Array.isArray(value.containerSummaries)) result.containerSummaries = value.containerSummaries.slice(0, 12).map(item => ({
    ...diagNumeric(item, ['characters', 'bytes', 'toolCount']),
    ...Object.fromEntries(['jsonValid', 'hasText', 'hasToolCalls'].filter(key => typeof item[key] === 'boolean').map(key => [key, item[key]])),
    ...Object.fromEntries(['valueType', 'textType', 'toolCallsType'].filter(key => typeof item[key] === 'string').map(key => [key, diagLabel(item[key])]))
  }))
  return result
}

function rewriteFacts(value) {
  if (!value || typeof value !== 'object') return undefined
  const result = {}
  if (typeof value.enabled === 'boolean') result.enabled = value.enabled
  if (diagNumber(value.hits) !== undefined) result.hits = value.hits
  if (diagNumber(value.residual) !== undefined) result.residual = value.residual
  return Object.keys(result).length > 0 ? result : undefined
}

function summary(call) {
  return {
    id: typeof call.id === 'string' && /^[a-f0-9-]{36}$/u.test(call.id) ? call.id : randomUUID(),
    ...diagNumeric(call, ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls']),
    state: call.state === 'success' ? 'success' : 'error',
    model: diagLabel(call.model),
    effort: diagLabel(call.effort),
    errorCode: diagLabel(call.errorCode),
    cliVersion: diagLabel(call.cliVersion),
    pluginVersion: diagLabel(call.pluginVersion),
    ...(typeof call.accountId === 'string' && /^[a-f0-9-]{36}$/u.test(call.accountId) ? { accountId: call.accountId } : {}),
    ...(call.captureAttempted === true ? { captureAttempted: true } : {}),
    ...(call.imageRequest === true ? { imageRequest: true } : {}),
    diagnostics: {
      ...diagNumeric(call.diagnostics, ['messageCount', 'toolCount', 'promptBytes', 'systemBytes', 'messagesBytes', 'toolsBytes', 'imageCount', 'offloadedImageCount', 'imageBytes', 'imageBase64Bytes', 'inlineImageDataUriCount', 'inlineImageDataUriChars']),
      ...requestBudgetFacts(call.diagnostics),
      ...(rewriteFacts(call.diagnostics?.rewrite) ? { rewrite: rewriteFacts(call.diagnostics?.rewrite) } : {})
    },
    processDiagnostics: processFacts(call.processDiagnostics),
    ...(call.errorCode === 'ABORTED' ? { controlClass: 'cancelled' } : call.errorCode === 'IMAGE_OFFLOAD_REQUIRED' ? {
      controlClass: 'image-offload', ...(Number.isSafeInteger(call.offloadImages) && call.offloadImages > 0 && call.offloadImages <= 2147483647 ? { offloadImages: call.offloadImages } : {})
    } : {}),
    responseDiagnostics: responseSummary(call.responseDiagnostics)
  }
}

export const { diagnosticsDirectory, createDiagnosticsStore } = createDiagnosticsModule({
  region: 'cn',
  provider: 'codebuddy-cli-cn',
  dirName: 'dsh-codebuddy-cli-cn',
  buildSummary: summary
})
