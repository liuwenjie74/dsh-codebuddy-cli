import spawn from 'cross-spawn'
import { execFileSync, spawn as nodeSpawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

// 进程级单例跟踪所有活跃子进程，避免双区模块重复注册 exit 钩子
const activeChildren = new Set()
let exitHookRegistered = false

function cleanupChildrenOnExit() {
  const taskkill = process.platform === 'win32'
    ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
    : ''
  for (const proc of activeChildren) {
    if (process.platform === 'win32' && Number.isInteger(proc.pid)) {
      // Windows 下 proc.kill 无法清理进程树，退出前同步调用 taskkill /T /F 防止孤儿孙进程泄漏
      try {
        execFileSync(taskkill, ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 2000 })
        continue
      } catch {}
    } else if (process.platform !== 'win32' && Number.isInteger(proc.pid)) {
      try { process.kill(-proc.pid, 'SIGKILL'); continue } catch {}
    }
    try { proc.kill('SIGKILL') } catch {}
  }
  activeChildren.clear()
}

export function createCliProcessModule({
  regionMode = 'cn',
  CodeBuddyCliError,
  cliOutputError,
  processFacts = (v) => v
}) {
  function trackChild(child) {
    activeChildren.add(child)
    const untrack = () => activeChildren.delete(child)
    child.once('close', untrack)
    child.once('error', untrack)
    if (!exitHookRegistered) {
      exitHookRegistered = true
      process.once('exit', cleanupChildrenOnExit)
    }
  }

  function terminateProcess(child) {
    if (process.platform === 'win32' && Number.isInteger(child.pid)) {
      const taskkill = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
      // 已知系统绝对路径 .exe 直接调用原生 spawn，避免 cross-spawn 额外的 PATH/PATHEXT 解析开销
      const killer = nodeSpawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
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

  function runProcess(command, args, {
    env = process.env, input = '', timeoutMs = 30000, firstByteTimeoutMs = 0, signal, maxStdoutBytes = 20 * 1024 * 1024
  } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        const error = new CodeBuddyCliError('ABORTED', '请求已取消。')
        if (regionMode === 'intl') {
          error.processDiagnostics = { channel: 'text-json', timeoutMs, elapsedMs: 0, stdoutBytes: 0, stderrBytes: 0, closeObserved: false, deadlineReached: false, terminationInitiator: 'caller' }
        }
        return reject(error)
      }
      const child = spawn(command, args, { cwd: tmpdir(), env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] })
      trackChild(child)
      let stdout = ''
      let stderr = ''
      let stdoutBytes = 0
      let settled = false
      let timedOut = false
      const startedAt = performance.now()
      let stderrBytes = 0
      let terminationInitiator
      let closeObserved = false
      let observedExitCode
      let exitSignal

      const diagnostics = () => processFacts({
        channel: 'text-json',
        timeoutMs,
        elapsedMs: Math.round(performance.now() - startedAt),
        stdoutBytes,
        stderrBytes,
        closeObserved,
        deadlineReached: timedOut,
        ...(terminationInitiator ? { terminationInitiator } : {}),
        ...(closeObserved && Number.isInteger(observedExitCode) ? { exitCode: observedExitCode } : {}),
        ...(exitSignal ? { exitSignal } : {})
      })

      const abortedError = () => {
        const error = new CodeBuddyCliError('ABORTED', '请求已取消。')
        if (regionMode === 'intl') {
          const noticed = (stderr.trim() || stdout.trim()) ? cliOutputError(stdout, stderr, undefined, 'ABORTED', undefined, 'stderr') : null
          if (noticed?.responseDiagnostics?.noticeClass && noticed.responseDiagnostics.noticeClass !== 'none') {
            error.responseDiagnostics = {
              outputMode: 'native-json-schema',
              reason: 'cancelled',
              noticeClass: noticed.responseDiagnostics.noticeClass,
              noticeSource: noticed.responseDiagnostics.noticeSource
            }
          }
        } else {
          const noticed = (stderr.trim() || stdout.trim()) ? cliOutputError(stdout, stderr, undefined, 'ABORTED') : null
          if (noticed?.responseDiagnostics?.noticeClass && noticed.responseDiagnostics.noticeClass !== 'unknown') {
            error.responseDiagnostics = { ...noticed.responseDiagnostics }
          }
        }
        return error
      }

      const timeoutError = () => {
        const msg = regionMode === 'intl'
          ? `CodeBuddy CLI 在 ${Math.round(timeoutMs / 1000)} 秒内未完成调用。版本检查通过不代表模型请求已连通。`
          : `CodeBuddy CLI 在 ${Math.round(timeoutMs / 1000)} 秒内未完成调用。此截止提示不能确定登录、网络或模型权限问题，请查看诊断日志。`
        const noticed = (stderr.trim() || stdout.trim()) ? cliOutputError(stdout, stderr, diagnostics(), 'CLI_TIMEOUT', msg) : null
        if (noticed && noticed.code !== 'CLI_TIMEOUT') return noticed
        const error = new CodeBuddyCliError('CLI_TIMEOUT', msg)
        error.processDiagnostics = diagnostics()
        if (regionMode === 'intl') {
          error.responseDiagnostics = { outputMode: 'native-json-schema', reason: 'deadline', noticeClass: 'none', noticeSource: 'none' }
        }
        return error
      }

      let firstByteTimer = null
      const finish = (error, value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (firstByteTimer) clearTimeout(firstByteTimer)
        signal?.removeEventListener('abort', onAbort)
        if (error) {
          if (!error.processDiagnostics) error.processDiagnostics = diagnostics()
          reject(error)
        } else {
          resolve(value)
        }
      }

      const onAbort = () => {
        terminationInitiator = 'caller'
        finish(abortedError())
        terminateProcess(child)
      }
      const timer = setTimeout(() => {
        timedOut = true
        terminationInitiator = 'deadline'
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
        if (stdoutBytes > maxStdoutBytes) {
          terminationInitiator = 'parser'
          finish(new CodeBuddyCliError('CLI_OUTPUT_TOO_LARGE', 'CodeBuddy CLI 输出超过安全上限。'))
          terminateProcess(child)
          return
        }
        stdout += chunk
      })
      const MAX_STDERR_TOTAL_BYTES = 16 * 1024 * 1024
      const sliceTailSafeUtf16 = (text, maxChars) => {
        if (text.length <= maxChars) return text
        let start = text.length - maxChars
        // 跳过 UTF-16 低代理码元，避免截断产生孤立代理对
        const code = text.charCodeAt(start)
        if (code >= 0xdc00 && code <= 0xdfff && start + 1 < text.length) start += 1
        return text.slice(start)
      }
      child.stderr.on('data', (chunk) => {
        if (settled) return
        stderrBytes += Buffer.byteLength(chunk)
        // 超出 16 MiB 后停止继续拼接，避免异常进程刷屏拖垮进程
        if (stderrBytes <= MAX_STDERR_TOTAL_BYTES) {
          stderr = sliceTailSafeUtf16(stderr + chunk, 32768)
        }
      })
      child.stdin.on('error', () => {})
      child.once('error', (error) => {
        terminationInitiator = 'spawn'
        finish(new CodeBuddyCliError(
          error?.code === 'ENOENT' ? 'CLI_NOT_FOUND' : 'CLI_START_FAILED',
          error?.code === 'ENOENT' ? '找不到 CodeBuddy CLI，请点击“一键配置 CLI”。' : '无法启动 CodeBuddy CLI。'
        ))
      })
      child.once('close', (code, signalName) => {
        if (settled) return
        closeObserved = true
        observedExitCode = code
        terminationInitiator ??= 'process'
        exitSignal = signalName == null ? undefined : ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV'].includes(signalName) ? signalName : 'other'
        const processDiagnostics = diagnostics()
        if (signal?.aborted) { terminationInitiator = 'caller'; finish(abortedError()) }
        else if (code !== 0) finish(cliOutputError(stdout, stderr, processDiagnostics, `CLI_EXIT_${code ?? 'UNKNOWN'}`, `CodeBuddy CLI 退出，代码 ${code ?? '未知'}。`))
        else finish(undefined, { stdout, stderr, processDiagnostics })
      })
      child.stdin.end(input)
    })
  }

  return { trackChild, terminateProcess, runProcess }
}
