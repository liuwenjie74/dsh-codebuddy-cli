import { randomUUID } from 'node:crypto'
import { createDiagnosticsModule, diagLabel, diagNumeric, sanitizeRequestDiagnostics, sanitizeResponseSummary, sanitizeRewriteFacts, UUID_V4_RE } from '../shared/diagnostics.js'
import { boundedInteger, fixedEnums, processFacts } from './diagnostic-facts.js'

export { sanitizeRequestDiagnostics }

function summary(call) {
  const rewrite = sanitizeRewriteFacts(call.diagnostics?.rewrite)
  return {
    id: typeof call.id === 'string' && /^[a-f0-9-]{36}$/u.test(call.id) ? call.id : randomUUID(),
    ...diagNumeric(call, ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls']),
    ...(typeof call.accountId === 'string' && UUID_V4_RE.test(call.accountId) ? { accountId: call.accountId } : {}),
    state: call.state === 'success' ? 'success' : 'error', model: diagLabel(call.model), effort: diagLabel(call.effort),
    errorCode: diagLabel(call.errorCode), cliVersion: diagLabel(call.cliVersion), pluginVersion: diagLabel(call.pluginVersion),
    ...(call.captureAttempted === true ? { captureAttempted: true } : {}),
    ...(call.imageRequest === true ? { imageRequest: true } : {}),
    ...(call.errorCode === 'ABORTED' ? { controlClass: 'cancelled' } : call.errorCode === 'IMAGE_OFFLOAD_REQUIRED' ? {
      controlClass: 'image-offload', ...(Number.isSafeInteger(call.offloadImages) && call.offloadImages > 0 && call.offloadImages <= 2147483647 ? { offloadImages: call.offloadImages } : {})
    } : {}),
    ...(call.cancelled === true ? { cancelled: true } : {}),
    ...(boundedInteger(call.offloadImagesRequested, 1_000_000) > 0 ? { offloadImagesRequested: call.offloadImagesRequested } : {}),
    ...(boundedInteger(call.historyOffloadedImages, 1_000_000) > 0 ? { historyOffloadedImages: call.historyOffloadedImages } : {}),
    diagnostics: { ...sanitizeRequestDiagnostics(call.diagnostics), ...(rewrite ? { rewrite } : {}) },
    processDiagnostics: processFacts(call.processDiagnostics),
    responseDiagnostics: sanitizeResponseSummary(call.responseDiagnostics, {
      extraFacts: (value) => fixedEnums(value, ['structuredOutputType', 'finalSubtypeClass', 'noticeClass', 'noticeSource']),
      extraFlags: ['hasStructuredOutput', 'resultTypeValid']
    })
  }
}

export const { diagnosticsDirectory, createDiagnosticsStore } = createDiagnosticsModule({
  region: 'intl',
  provider: 'codebuddy-cli-intl',
  dirName: 'dsh-codebuddy-cli-intl',
  buildSummary: summary
})
