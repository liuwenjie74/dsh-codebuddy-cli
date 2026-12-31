import { randomUUID } from 'node:crypto'
import { processFacts, nativeFactSummary, requestBudgetFacts } from './diagnostic-facts.js'
import { createDiagnosticsModule, diagLabel, diagNumeric, sanitizeRequestDiagnostics, sanitizeResponseSummary, sanitizeRewriteFacts, UUID_V4_RE } from '../shared/diagnostics.js'

export { sanitizeRequestDiagnostics }

const boundedCount = (value, max = 1_000_000) => Number.isSafeInteger(value) && value > 0 && value <= max ? value : undefined

function summary(call) {
  const offloadRequested = boundedCount(call.offloadImagesRequested)
  const historyOffloaded = boundedCount(call.historyOffloadedImages)
  const rewrite = sanitizeRewriteFacts(call.diagnostics?.rewrite)
  return {
    id: typeof call.id === 'string' && /^[a-f0-9-]{36}$/u.test(call.id) ? call.id : randomUUID(),
    ...diagNumeric(call, ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls']),
    state: call.state === 'success' ? 'success' : 'error',
    model: diagLabel(call.model),
    effort: diagLabel(call.effort),
    errorCode: diagLabel(call.errorCode),
    cliVersion: diagLabel(call.cliVersion),
    pluginVersion: diagLabel(call.pluginVersion),
    ...(typeof call.accountId === 'string' && UUID_V4_RE.test(call.accountId) ? { accountId: call.accountId } : {}),
    ...(call.captureAttempted === true ? { captureAttempted: true } : {}),
    ...(call.imageRequest === true ? { imageRequest: true } : {}),
    ...(call.cancelled === true ? { cancelled: true } : {}),
    ...(offloadRequested ? { offloadImagesRequested: offloadRequested } : {}),
    ...(historyOffloaded ? { historyOffloadedImages: historyOffloaded } : {}),
    diagnostics: {
      ...diagNumeric(call.diagnostics, ['messageCount', 'toolCount', 'promptBytes', 'systemBytes', 'messagesBytes', 'toolsBytes', 'imageCount', 'offloadedImageCount', 'imageBytes', 'imageBase64Bytes', 'streamInputBytes', 'inlineImageDataUriCount', 'inlineImageDataUriChars', 'trimmedToolMessages', 'trimmedChars']),
      ...requestBudgetFacts(call.diagnostics),
      ...(rewrite ? { rewrite } : {})
    },
    processDiagnostics: processFacts(call.processDiagnostics),
    ...(call.errorCode === 'ABORTED' ? { controlClass: 'cancelled' } : call.errorCode === 'IMAGE_OFFLOAD_REQUIRED' ? {
      controlClass: 'image-offload', ...(Number.isSafeInteger(call.offloadImages) && call.offloadImages > 0 && call.offloadImages <= 2147483647 ? { offloadImages: call.offloadImages } : {})
    } : {}),
    responseDiagnostics: sanitizeResponseSummary(call.responseDiagnostics, { extraFacts: nativeFactSummary })
  }
}

export const { diagnosticsDirectory, createDiagnosticsStore } = createDiagnosticsModule({
  region: 'cn',
  provider: 'codebuddy-cli-cn',
  dirName: 'dsh-codebuddy-cli-cn',
  buildSummary: summary
})
