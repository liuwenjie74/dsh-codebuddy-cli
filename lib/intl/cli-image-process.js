import spawn from 'cross-spawn'
import { CodeBuddyCliError, cliOutputError } from './cli-response.js'
import { attachRawResult } from '../shared/cli-response.js'
import { terminateProcess, trackChild } from './cli-process.js'
import { runJsonlChildProcess } from '../shared/cli-image-process.js'

// One DSH request is one JSONL user turn. Never parse JSON candidates from prose.
export function runImageProcess(command, args, {
  env = process.env,
  input,
  timeoutMs = 180000,
  firstByteTimeoutMs = 0,
  channelLabel = 'CLI 图片通道',
  signal,
  maxStdoutBytes = 20 * 1024 * 1024,
  terminalDrainMs = 1000,
  spawnImpl = spawn
} = {}) {
  const finals = []
  let notice = '', noticeSource = 'none', sawInit = false
  let streamReason = 'none', streamPhase = 'await-init', parseStage = 'none'
  let frameIndex = 0, frameBytes = 0, frameCount = 0, initCount = 0, resultCount = 0
  let lastFrameClass = 'none', firstFinalSeen = false, terminationInitiator = 'none', deadlineReached = false

  const processDiagnostics = (code, m) => ({
    channel: 'image-jsonl',
    timeoutMs,
    elapsedMs: m.elapsedMs,
    stdoutBytes: m.stdoutBytes,
    stderrBytes: m.stderrBytes,
    streamReason,
    streamPhase,
    parseStage,
    frameIndex,
    frameBytes,
    frameCount,
    initCount,
    resultCount,
    lastFrameClass,
    firstFinalSeen,
    terminationInitiator,
    closeObserved: m.closeObserved,
    deadlineReached,
    ...(m.exitSignal ? { exitSignal: m.exitSignal } : {}),
    ...(Number.isSafeInteger(code ?? m.observedExitCode) && m.closeObserved ? { exitCode: code ?? m.observedExitCode } : {})
  })

  const invalidFrame = (reason, rawLine) => {
    streamReason = reason
    return attachRawResult(new CodeBuddyCliError('CLI_STREAM_INVALID', `${channelLabel}帧序列不符合已支持的 JSONL 结构；未交付工具调用。`), rawLine)
  }
  const authenticationOrFailure = (text, m, fallbackCode, fallbackMessage, sourceHint = 'stdout') =>
    cliOutputError(text, m.stderr, processDiagnostics(undefined, m), fallbackCode, fallbackMessage, sourceHint)

  return runJsonlChildProcess({
    command, args, env, input, timeoutMs, firstByteTimeoutMs, signal, maxStdoutBytes, terminalDrainMs, spawnImpl,
    trackChild, terminateProcess, CodeBuddyCliError,
    hooks: {
      hasFinals: () => finals.length > 0,
      shouldFlushTailOnDrain: () => finals.length === 0,
      onDrainStart: () => {
        streamPhase = 'draining'
        if (terminationInitiator === 'none') terminationInitiator = 'adapter-drain'
      },
      onDrainTimeout: (ctrl) => ctrl.finish(undefined, undefined, { initiator: 'adapter-drain' }),
      onAbort: (ctrl) => ctrl.finish(new CodeBuddyCliError('ABORTED', '请求已取消。'), undefined, { reason: 'cancelled', initiator: 'external-cancel' }),
      onTimeout: (ctrl) => {
        deadlineReached = true
        streamReason = 'deadline'
        if (terminationInitiator === 'none') terminationInitiator = 'deadline'
        const sourceHint = noticeSource === 'assistant-text' ? noticeSource : 'stderr'
        ctrl.finish(authenticationOrFailure(notice, ctrl.metrics(), 'CLI_TIMEOUT', 'CodeBuddy CLI 调用已达到设置的总时限；尚未取得可交付结果。请检查已完成的 DSH 工具后，再决定是否重试。', sourceHint), undefined, { reason: 'deadline', initiator: 'deadline' })
      },
      onFirstByteTimeout: (ctrl) => {
        deadlineReached = true
        streamReason = 'first-byte-timeout'
        if (terminationInitiator === 'none') terminationInitiator = 'deadline'
        const sec = Math.round(firstByteTimeoutMs / 1000)
        const sourceHint = noticeSource === 'assistant-text' ? noticeSource : 'stderr'
        ctrl.finish(authenticationOrFailure(notice, ctrl.metrics(), 'CLI_TIMEOUT', `CodeBuddy CLI 在 ${sec} 秒内未收到上游模型响应（首帧超时），疑似代理节点无回包或网络挂起，已提前中止。`, sourceHint), undefined, { reason: 'first-byte-timeout', initiator: 'deadline' })
      },
      onStdoutOverflow: (ctrl) => ctrl.finish(new CodeBuddyCliError('CLI_OUTPUT_TOO_LARGE', `${channelLabel}输出超过安全上限。`), undefined, { reason: 'output-too-large' }),
      onSpawnError: (error, ctrl) => {
        const code = error?.code === 'ENOENT' ? 'CLI_NOT_FOUND' : 'CLI_START_FAILED'
        const message = error?.code === 'ENOENT' ? '找不到 CodeBuddy CLI，请点击“一键配置 CLI”。' : `无法启动官方 ${channelLabel}。`
        ctrl.finish(new CodeBuddyCliError(code, message), undefined, { reason: 'spawn-error', initiator: 'spawn-error' })
      },
      onBeforeCloseFlush: () => {
        streamPhase = 'closed'
      },
      onLine: (line, tail, ctrl) => {
        if (!line.trim() || ctrl.isSettled()) return
        frameCount += 1; frameIndex = frameCount; frameBytes = Buffer.byteLength(line); parseStage = tail ? 'tail' : 'line'
        let frame
        try { frame = JSON.parse(line) } catch { lastFrameClass = 'malformed'; ctrl.finish(invalidFrame('json-parse', line)); return }
        if (!frame || typeof frame !== 'object' || Array.isArray(frame) || typeof frame.type !== 'string') {
          lastFrameClass = 'malformed'; ctrl.finish(invalidFrame('frame-shape', line)); return
        }
        if (frame.type !== 'system') ctrl.clearFirstByte()
        const frameClasses = { system: 'system', assistant: 'assistant', result: 'result', error: 'error', control_request: 'control-request' }
        lastFrameClass = frame.type === 'system' && frame.subtype === 'init' ? 'system-init' : Object.hasOwn(frameClasses, frame.type) ? frameClasses[frame.type] : 'other'

        if (frame.type === 'error') {
          const detail = typeof frame.error === 'string' ? frame.error : typeof frame.error?.message === 'string' ? frame.error.message : ''
          const status = [frame.status, frame.error?.status].map(value => String(value ?? ''))
            .find(value => ['400', '401', '402', '403', '429', '502'].includes(value))
          const error = authenticationOrFailure(`${status ? `HTTP ${status} ` : ''}${detail}`, ctrl.metrics(), 'CLI_REQUEST_FAILED', 'CodeBuddy CLI 图片请求失败；请检查登录、模型权限或额度。', 'error-frame')
          error.responseDiagnostics = { ...error.responseDiagnostics, reason: 'error-frame' }
          ctrl.finish(error, undefined, { reason: 'error-frame' })
          return
        }
        if (frame.type === 'control_request') {
          const error = new CodeBuddyCliError('CLI_PERMISSION_REQUIRED', `${channelLabel}请求了交互控制或工具权限，插件未自动放行。请更新官方 CLI 并检查配置。`)
          error.responseDiagnostics = { outputMode: 'native-json-schema', reason: 'permission-frame', noticeClass: 'none', noticeSource: 'none' }
          ctrl.finish(error, undefined, { reason: 'permission-frame' })
          return
        }
        if (frame.type === 'system' && frame.subtype === 'init') {
          if (resultCount > 0) { ctrl.finish(invalidFrame('post-result-sequence')); return }
          initCount += 1
          sawInit = true; streamPhase = 'after-init'; return
        }
        if (frame.type === 'assistant') {
          const content = frame.message?.content
          if (content !== undefined && !Array.isArray(content)) { ctrl.finish(invalidFrame('frame-shape', line)); return }
          for (const block of content ?? []) {
            if (block?.type === 'tool_use' && block.name !== 'StructuredOutput') {
              ctrl.finish(new CodeBuddyCliError('CLI_TOOL_PROTOCOL_ERROR', '模型尝试直接调用原生 CLI 工具；原生工具已禁用，未执行该调用。请重试。'), undefined, { reason: 'frame-shape', initiator: 'adapter-error' })
              return
            }
            if (block?.type !== 'text' || typeof block.text !== 'string') continue
            const candidate = cliOutputError(block.text, '', undefined, 'CLI_STREAM_NOTICE', undefined, 'assistant-text')
            if (candidate.code !== 'CLI_STREAM_NOTICE') { notice = block.text; noticeSource = 'assistant-text' }
          }
        }
        if (frame.type === 'result') {
          resultCount += 1
          firstFinalSeen = true
          if (!sawInit) {
            const error = invalidFrame('result-before-init')
            error.responseDiagnostics = { outputMode: 'native-json-schema', reason: 'result-before-init', finalResultCount: resultCount }
            ctrl.finish(error)
            return
          }
          finals.push(frame)
          if (finals.length > 1) {
            streamReason = 'multiple-results'
            const error = new CodeBuddyCliError('STRUCTURED_OUTPUT_INVALID', `${channelLabel}返回多个最终结果，未选择其中任何一份或交付工具。 [STRUCTURED_OUTPUT_INVALID:native-final-results]`)
            error.responseDiagnostics = { outputMode: 'native-json-schema', reason: 'native-final-results', finalResultCount: finals.length }
            ctrl.finish(error)
            return
          }
          streamPhase = 'after-result'
          ctrl.startDrain()
          return
        }
        if (firstFinalSeen) ctrl.finish(invalidFrame('post-result-sequence'))
      },
      onClose: ({ code, metrics }, ctrl) => {
        const hint = noticeSource === 'assistant-text' ? noticeSource : 'stderr'
        if (code !== 0 && !metrics.stopping) {
          ctrl.finish(authenticationOrFailure(notice, metrics, 'CLI_RESULT_MISSING', `CodeBuddy ${channelLabel}退出（${code ?? 'unknown'}），未返回最终结果。`, hint), code, { reason: 'nonzero-exit' })
        } else if (!sawInit) {
          ctrl.finish(authenticationOrFailure(notice, metrics, 'CLI_RESULT_MISSING', `${channelLabel}未返回初始化帧及唯一最终结果。`, hint), code, { reason: 'missing-init' })
        } else if (finals.length === 0) {
          ctrl.finish(authenticationOrFailure(notice, metrics, 'CLI_RESULT_MISSING', `${channelLabel}在初始化后关闭，未返回最终结果。`, hint), code, { reason: 'missing-result' })
        } else {
          ctrl.finish(undefined, code)
        }
      },
      onFinish: ({ error, code, extra = {}, metrics }) => {
        const { reason, initiator } = extra
        if (reason) streamReason = reason
        if (initiator && terminationInitiator === 'none') terminationInitiator = initiator
        if (error && terminationInitiator === 'none') terminationInitiator = 'adapter-error'
        if (!error && metrics.closeObserved && terminationInitiator === 'none') terminationInitiator = 'natural-close'
        if (error) {
          error.processDiagnostics = processDiagnostics(code, metrics)
          return { error }
        }
        return { payload: { stdout: JSON.stringify(finals), stderr: '', processDiagnostics: processDiagnostics(code, metrics) } }
      }
    }
  })
}
