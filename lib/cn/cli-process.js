import spawn from 'cross-spawn'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { CodeBuddyCliError, cliOutputError } from './cli-response.js'
import { processFacts } from './diagnostic-facts.js'

const activeChildren = new Set()
let exitHookRegistered = false
export function trackChild(child) {
  activeChildren.add(child)
  const untrack = () => activeChildren.delete(child)
  child.once('close', untrack)
  child.once('error', untrack)
  if (!exitHookRegistered) {
    exitHookRegistered = true
    process.once('exit', () => {
      for (const proc of activeChildren) {
        if (process.platform !== 'win32' && Number.isInteger(proc.pid)) {
          try { process.kill(-proc.pid, 'SIGKILL'); continue } catch {}
        }
        try { proc.kill('SIGKILL') } catch {}
      }
      activeChildren.clear()
    })
  }
}

export function terminateProcess(child) {
  if (process.platform === 'win32' && Number.isInteger(child.pid)) {
    const taskkill = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
    const killer = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    killer.on('error', () => { try { child.kill() } catch {} })
    killer.on('exit', (code) => { if (code !== 0) { try { child.kill() } catch {} } })
    killer.unref()
  } else {
    if (Number.isInteger(child.pid)) {
      try { process.kill(-child.pid, 'SIGKILL'); return } catch {}
    }
    try { child.kill('SIGKILL') } catch {}
  }
}

export function runProcess(command, args, {
  env = process.env, input = '', timeoutMs = 30000, firstByteTimeoutMs = 0, signal, maxStdoutBytes = 20 * 1024 * 1024
} = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CodeBuddyCliError('ABORTED', '请求已取消。'))
    const child = spawn(command, args, { cwd: tmpdir(), env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] })
    trackChild(child)
    let stdout = ''
    let stderr = ''
    let stdoutBytes = 0
    let settled = false
    let timedOut = false
    let overflow = false
    const startedAt = performance.now()
    let stderrBytes = 0
    let terminationInitiator, closeObserved = false, observedExitCode, exitSignal
    const diagnostics = () => processFacts({ channel: 'text-json', timeoutMs, elapsedMs: Math.round(performance.now() - startedAt), stdoutBytes, stderrBytes,
      closeObserved, deadlineReached: timedOut, terminationInitiator,
      ...(closeObserved && Number.isInteger(observedExitCode) ? { exitCode: observedExitCode } : {}), ...(exitSignal ? { exitSignal } : {}) })
    const timeoutError = () => {
      const error = new CodeBuddyCliError('CLI_TIMEOUT', `CodeBuddy CLI 在 ${Math.round(timeoutMs / 1000)} 秒内未完成调用。此截止提示不能确定登录、网络或模型权限问题，请查看诊断日志。`)
      error.processDiagnostics = diagnostics()
      return error
    }
    let firstByteTimer = null
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (firstByteTimer) clearTimeout(firstByteTimer)
      signal?.removeEventListener('abort', onAbort)
      if (error) { error.processDiagnostics = diagnostics(); reject(error) }
      else resolve(value)
    }
    const abortedError = () => {
      const error = new CodeBuddyCliError('ABORTED', '请求已取消。')
      const noticed = (stderr.trim() || stdout.trim()) ? cliOutputError(stdout, stderr, undefined, 'ABORTED') : null
      if (noticed?.responseDiagnostics?.noticeClass && noticed.responseDiagnostics.noticeClass !== 'unknown') {
        error.responseDiagnostics = { ...noticed.responseDiagnostics }
      }
      return error
    }
    const onAbort = () => {
      terminationInitiator = 'caller'
      finish(abortedError())
      terminateProcess(child)
    }
    const timer = setTimeout(() => {
      timedOut = true
      terminationInitiator = 'deadline'
      // Settle even if process-tree cleanup does not emit close promptly.
      finish(timeoutError())
      terminateProcess(child)
    }, timeoutMs)
    timer.unref?.()
    if (Number.isSafeInteger(firstByteTimeoutMs) && firstByteTimeoutMs > 0 && firstByteTimeoutMs < timeoutMs) {
      firstByteTimer = setTimeout(() => {
        if (settled || stdoutBytes > 0) return
        timedOut = true
        terminationInitiator = 'deadline'
        const sec = Math.round(firstByteTimeoutMs / 1000)
        finish(cliOutputError(stdout, stderr, diagnostics(), 'CLI_TIMEOUT', `CodeBuddy CLI 在 ${sec} 秒内未收到任何输出（首包超时），疑似网络或代理节点无回包，已提前中止。`))
        terminateProcess(child)
      }, firstByteTimeoutMs)
      firstByteTimer.unref?.()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      if (settled) return
      if (firstByteTimer) { clearTimeout(firstByteTimer); firstByteTimer = null }
      stdoutBytes += Buffer.byteLength(chunk)
      if (stdoutBytes > maxStdoutBytes) { overflow = true; terminationInitiator = 'parser'; finish(new CodeBuddyCliError('CLI_OUTPUT_TOO_LARGE', 'CodeBuddy CLI 输出超过安全上限。')); terminateProcess(child); return }
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => { stderrBytes += Buffer.byteLength(chunk); stderr = (stderr + chunk).slice(-32768) })
    child.stdin.on('error', () => {})
    child.once('error', (error) => { terminationInitiator = 'spawn'; finish(new CodeBuddyCliError(
      error?.code === 'ENOENT' ? 'CLI_NOT_FOUND' : 'CLI_START_FAILED',
      error?.code === 'ENOENT' ? '找不到 CodeBuddy CLI，请点击“一键配置 CLI”。' : '无法启动 CodeBuddy CLI。'
    )); })
    child.once('close', (code, signalName) => {
      if (settled) return
      closeObserved = true; observedExitCode = code; terminationInitiator ??= 'process'
      exitSignal = signalName == null ? undefined : ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV'].includes(signalName) ? signalName : 'other'
      const processDiagnostics = diagnostics()
      if (signal?.aborted) { terminationInitiator = 'caller'; finish(abortedError()) }
      else if (timedOut) finish(timeoutError())
      else if (overflow) finish(new CodeBuddyCliError('CLI_OUTPUT_TOO_LARGE', 'CodeBuddy CLI 输出超过安全上限。'))
      else if (code !== 0) finish(cliOutputError(stdout, stderr, processDiagnostics, `CLI_EXIT_${code ?? 'UNKNOWN'}`, `CodeBuddy CLI 退出，代码 ${code ?? '未知'}。`))
      else finish(undefined, { stdout, stderr, processDiagnostics })
    })
    child.stdin.end(input)
  })
}
