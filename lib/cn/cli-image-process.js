import spawn from 'cross-spawn'
import { CodeBuddyCliError, cliOutputError } from './cli-response.js'
import { attachRawResult } from '../shared/cli-response.js'
import { terminateProcess, trackChild } from './cli-process.js'
import { processFacts } from './diagnostic-facts.js'
import { runJsonlChildProcess } from '../shared/cli-image-process.js'

// One input turn per process. Read JSONL frames, never JSON candidates in text.
export function runImageProcess(command, args, { env = process.env, input, timeoutMs = 180000, firstByteTimeoutMs = 0, channelLabel = 'CLI 图片通道', signal,
  maxStdoutBytes = 20 * 1024 * 1024, terminalDrainMs = 1000, spawnImpl = spawn } = {}) {
  const finals = []
  let notice = '', noticeFacts
  const state = { channel: 'image-jsonl', streamReason: 'none', streamPhase: 'awaiting-frame', lastFrameClass: 'none', totalFrames: 0, initCount: 0, finalResultCount: 0, firstFinalSeen: false, deadlineReached: false, tailFrame: false }
  const diagnostics = (code, m) => processFacts({ ...state, timeoutMs, elapsedMs: m.elapsedMs, stdoutBytes: m.stdoutBytes, stderrBytes: m.stderrBytes, closeObserved: m.closeObserved, exitSignal: m.exitSignal, ...(m.closeObserved && Number.isInteger(code ?? m.observedExitCode) ? { exitCode: code ?? m.observedExitCode } : {}) })
  const invalid = (reason, rawLine) => {
    state.streamReason = reason
    return attachRawResult(new CodeBuddyCliError('CLI_STREAM_INVALID', `${channelLabel}协议校验未通过；未交付本次工具请求。请查看诊断日志中的固定原因码和帧状态。`), rawLine)
  }
  const classified = (text, stderr, fallbackCode, fallbackMessage, source) => {
    const error = cliOutputError(text, stderr, undefined, fallbackCode, fallbackMessage)
    if (error.responseDiagnostics?.noticeSource === 'stdout') error.responseDiagnostics.noticeSource = source
    if (error.responseDiagnostics?.noticeClass === 'unknown' && noticeFacts) error.responseDiagnostics = { ...noticeFacts }
    return error
  }

  return runJsonlChildProcess({
    command, args, env, input, timeoutMs, firstByteTimeoutMs, signal, maxStdoutBytes, terminalDrainMs, spawnImpl,
    trackChild, terminateProcess, CodeBuddyCliError,
    hooks: {
      hasFinals: () => finals.length > 0,
      shouldFlushTailOnDrain: () => finals.length === 0,
      onDrainStart: () => { state.streamPhase = 'draining' },
      onDrainTimeout: (ctrl) => ctrl.finish(undefined, undefined, 'terminal-drain'),
      onAbort: (ctrl) => { state.streamReason = 'cancelled'; ctrl.finish(new CodeBuddyCliError('ABORTED', '请求已取消。'), undefined, 'caller') },
      onTimeout: (ctrl) => {
        state.streamReason = 'deadline'; state.deadlineReached = true
        ctrl.finish(classified(notice, ctrl.metrics().stderr, 'CLI_TIMEOUT', `CodeBuddy CLI 含图片历史的请求在 ${Math.round(timeoutMs / 1000)} 秒内未返回最终结果。该提示不代表图片过大或登录失效，请查看诊断日志。`, 'assistant-notice'), undefined, 'deadline')
      },
      onFirstByteTimeout: (ctrl) => {
        state.streamReason = 'first-byte-timeout'; state.deadlineReached = true
        const sec = Math.round(firstByteTimeoutMs / 1000)
        ctrl.finish(classified(notice, ctrl.metrics().stderr, 'CLI_TIMEOUT', `CodeBuddy CLI 在 ${sec} 秒内未收到上游模型响应（首帧超时），疑似代理节点无回包或网络挂起，已提前中止。`, 'assistant-notice'), undefined, 'deadline')
      },
      onStdoutOverflow: (ctrl) => {
        state.streamReason = 'output-limit'
        ctrl.finish(new CodeBuddyCliError('CLI_OUTPUT_TOO_LARGE', `${channelLabel}输出超过安全上限。`))
      },
      onSpawnError: (error, ctrl) => {
        state.streamReason = 'spawn-failed'
        const isNotFound = error?.code === 'ENOENT'
        ctrl.finish(new CodeBuddyCliError(isNotFound ? 'CLI_NOT_FOUND' : 'CLI_START_FAILED', isNotFound ? '找不到 CodeBuddy CLI，请点击“一键配置 CLI”。' : `无法启动官方 ${channelLabel}。`), undefined, 'spawn')
      },
      onLine: (line, tail, ctrl) => {
        if (!line.trim() || ctrl.isSettled()) return
        state.totalFrames += 1; state.frameIndex = state.totalFrames; state.frameBytes = Buffer.byteLength(line); state.tailFrame = tail
        let frame
        try { frame = JSON.parse(line) } catch { ctrl.finish(invalid(tail ? 'partial-tail' : 'json-parse', line)); return }
        if (!frame || typeof frame !== 'object' || Array.isArray(frame) || typeof frame.type !== 'string') return ctrl.finish(invalid('frame-shape', line))
        const classes = { system: frame.subtype === 'init' ? 'init' : 'system', assistant: 'assistant', user: 'user', result: 'result', error: 'error', control_request: 'control', stream_event: 'stream-event' }
        state.lastFrameClass = Object.hasOwn(classes, frame.type) ? classes[frame.type] : 'other'
        state.streamPhase = finals.length ? 'after-result' : 'receiving'
        if (state.lastFrameClass === 'init') state.initCount += 1
        if (frame.type !== 'system') ctrl.clearFirstByte()
        if (frame.type === 'error') {
          state.streamReason = 'error-frame'
          const message = typeof frame.error === 'string' ? frame.error : typeof frame.error?.message === 'string' ? frame.error.message : ''
          const status = [frame.status, frame.error?.status].map(value => String(value ?? ''))
            .find(value => ['400', '401', '402', '403', '429', '502'].includes(value))
          const errNotice = `${status ? `HTTP ${status} ` : ''}${message}`
          return ctrl.finish(classified(errNotice, ctrl.metrics().stderr, 'CLI_REQUEST_FAILED', `CodeBuddy ${channelLabel}返回错误；请查看普通诊断中的错误类别。`, 'error-frame'))
        }
        if (frame.type === 'assistant') {
          if (frame.message?.content !== undefined && !Array.isArray(frame.message.content)) return ctrl.finish(invalid('frame-shape', line))
          if ((frame.message?.content ?? []).some(block => block?.type === 'tool_use' && block.name !== 'StructuredOutput')) {
            state.streamReason = 'native-tool-protocol'
            return ctrl.finish(new CodeBuddyCliError('CLI_TOOL_PROTOCOL_ERROR', '模型把 DSH 工具误当成 CLI 原生工具调用，未交付本次工具请求。请保留诊断 ID 并重试；若重复出现，请反馈插件日志。'))
          }
          for (const block of frame.message?.content ?? []) if (block?.type === 'text' && typeof block.text === 'string') {
            const candidate = cliOutputError(block.text, '', undefined, 'CLI_STREAM_NOTICE')
            if (candidate.code !== 'CLI_STREAM_NOTICE') { notice = block.text; noticeFacts = { ...candidate.responseDiagnostics, noticeSource: 'assistant-notice' } }
          }
        }
        if (frame.type === 'control_request') { state.streamReason = 'permission-frame'; return ctrl.finish(new CodeBuddyCliError('CLI_PERMISSION_REQUIRED', `${channelLabel}请求了交互控制或工具权限，插件未自动放行。请更新官方 CLI 并检查配置。`)) }
        // 保持国内版既有元数据/扩展帧兼容契约，仅拒绝在最终结果后出现逆序 system/init 帧
        if (frame.type !== 'result') {
          if (finals.length > 0 && state.lastFrameClass === 'init') return ctrl.finish(invalid('post-result-sequence'))
          return
        }
        finals.push(frame)
        state.finalResultCount = finals.length; state.firstFinalSeen = true; state.streamPhase = 'after-result'
        if (finals.length > 1) {
          state.streamReason = 'multiple-results'
          const error = new CodeBuddyCliError('STRUCTURED_OUTPUT_INVALID', `${channelLabel}返回多个最终结果，未选择其中任何一份或交付工具。 [STRUCTURED_OUTPUT_INVALID:native-final-results]`)
          error.responseDiagnostics = { outputMode: 'native-json-schema', reason: 'native-final-results', finalResultCount: finals.length }
          return ctrl.finish(error)
        }
        ctrl.startDrain()
      },
      onClose: ({ code, metrics }, ctrl) => {
        state.streamPhase = 'closed'
        if ((code !== 0 && !metrics.stopping) || finals.length === 0) {
          state.streamReason = code !== 0 && !metrics.stopping ? 'nonzero-exit' : 'no-final-result'
          return ctrl.finish(classified(notice, metrics.stderr, 'CLI_RESULT_MISSING', `${channelLabel}未返回最终结果；未使用普通文字替代。`, 'assistant-notice'), code, metrics.stopping ? 'terminal-drain' : 'process')
        }
        ctrl.finish(undefined, code, metrics.stopping ? 'terminal-drain' : 'process')
      },
      onFinish: ({ error, code, extra: origin = 'parser', metrics }) => {
        state.terminationInitiator = metrics.closeObserved ? (metrics.stopping ? 'terminal-drain' : 'process') : metrics.stopping ? 'terminal-drain' : origin
        if (metrics.closeObserved) state.streamPhase = 'closed'
        if (error) {
          error.processDiagnostics = diagnostics(code, metrics)
          return { error }
        }
        return { payload: { stdout: JSON.stringify(finals), stderr: '', processDiagnostics: diagnostics(code, metrics) } }
      }
    }
  })
}
