import spawn from 'cross-spawn'
import { execFileSync, spawn as nodeSpawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants as fsConstants, closeSync, fstatSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

const STDOUT_FILE_POLL_MS = 250
const CLEANUP_RETRY_DELAYS_MS = [20, 50, 100, 200, 400]

function readAllFromFd(fd, size) {
  if (size <= 0) return { text: '', bytes: 0 }
  const buffer = Buffer.allocUnsafe(size)
  let offset = 0
  // 显式从偏移 0 读取，避免继承给子进程后共享的 file offset 停留在 EOF 导致读出空串
  while (offset < size) {
    const read = readSync(fd, buffer, offset, size - offset, offset)
    if (read === 0) break
    offset += read
  }
  return { text: buffer.subarray(0, offset).toString('utf8'), bytes: offset }
}

// 进程级单例跟踪所有活跃子进程与临时输出目录，避免双区模块重复注册 exit 钩子
const activeChildren = new Set()
const activeOutTargets = new Map()
let exitHookRegistered = false

function ensureExitHook() {
  if (exitHookRegistered) return
  exitHookRegistered = true
  process.once('exit', cleanupChildrenOnExit)
}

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
  // 宿主退出时事件循环已停止，异步 rm 无法继续执行，必须同步关闭残留 fd 并清理临时目录
  for (const [dir, closeFn] of activeOutTargets) {
    try { closeFn() } catch {}
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
  }
  activeOutTargets.clear()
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
    ensureExitHook()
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
    env = process.env, input = '', timeoutMs = 30000, firstByteTimeoutMs = 0, signal, maxStdoutBytes = 20 * 1024 * 1024, stdoutToFile = false
  } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        const error = new CodeBuddyCliError('ABORTED', '请求已取消。')
        error.processDiagnostics = processFacts({ channel: 'text-json', timeoutMs, elapsedMs: 0, stdoutBytes: 0, stderrBytes: 0, closeObserved: false, deadlineReached: false, terminationInitiator: 'caller' })
        return reject(error)
      }
      const startedAt = performance.now()
      let stdout = ''
      let stderr = ''
      let stdoutBytes = 0
      let firstByteMs
      let settled = false
      let timedOut = false
      let stderrBytes = 0
      let streamReason
      let terminationInitiator
      let closeObserved = false
      let observedExitCode
      let exitSignal
      let outDir = null
      let outFd = null
      let outFdClosed = false
      let tempCleaned = false
      let tempCleaning = null
      let cleanupFallbackTimer = null
      let stdoutPollTimer = null

      const closeOutFd = () => {
        if (outFd === null || outFdClosed) return
        outFdClosed = true
        try { closeSync(outFd) } catch {}
        outFd = null
      }

      const cleanupTemp = () => {
        if (!outDir || tempCleaned) return Promise.resolve()
        if (tempCleaning) return tempCleaning
        if (cleanupFallbackTimer) { clearTimeout(cleanupFallbackTimer); cleanupFallbackTimer = null }
        const dirToRemove = outDir
        tempCleaning = (async () => {
          closeOutFd()
          try {
            for (let attempt = 0; attempt <= CLEANUP_RETRY_DELAYS_MS.length; attempt += 1) {
              try {
                await rm(dirToRemove, { recursive: true, force: true })
                tempCleaned = true
                return
              } catch (err) {
                if (err?.code === 'ENOENT') {
                  tempCleaned = true
                  return
                }
                const retryable = err?.code === 'EBUSY' || err?.code === 'EPERM'
                if (!retryable || attempt === CLEANUP_RETRY_DELAYS_MS.length) {
                  tempCleaning = null
                  return
                }
                await new Promise((r) => setTimeout(r, CLEANUP_RETRY_DELAYS_MS[attempt]))
              }
            }
          } finally {
            if (tempCleaned) activeOutTargets.delete(dirToRemove)
          }
        })()
        return tempCleaning
      }

      const scheduleTempCleanup = () => {
        if (!outDir || tempCleaned || cleanupFallbackTimer) return
        cleanupFallbackTimer = setTimeout(() => {
          cleanupFallbackTimer = null
          void cleanupTemp()
        }, 500)
        cleanupFallbackTimer.unref?.()
      }

      const diagnostics = () => processFacts({
        channel: 'text-json',
        timeoutMs,
        elapsedMs: Math.round(performance.now() - startedAt),
        ...(firstByteMs !== undefined ? { firstByteMs } : {}),
        stdoutBytes,
        stderrBytes,
        closeObserved,
        deadlineReached: timedOut,
        ...(streamReason ? { streamReason } : {}),
        ...(terminationInitiator ? { terminationInitiator } : {}),
        ...(closeObserved && Number.isInteger(observedExitCode) ? { exitCode: observedExitCode } : {}),
        ...(exitSignal ? { exitSignal } : {})
      })

      let child = null
      if (stdoutToFile) {
        try {
          outDir = mkdtempSync(join(tmpdir(), 'dsh-cb-out-'))
          activeOutTargets.set(outDir, closeOutFd)
          ensureExitHook()
          const outPath = join(outDir, `out-${randomUUID()}.json`)
          const flags = fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_RDWR | (fsConstants.O_NOFOLLOW || 0)
          outFd = openSync(outPath, flags, 0o600)
          if (!fstatSync(outFd).isFile()) throw new Error('stdout temp path is not a regular file')
        } catch {
          terminationInitiator = 'spawn'
          closeOutFd()
          void cleanupTemp().finally(() => {
            const error = new CodeBuddyCliError('CLI_START_FAILED', '无法创建 CodeBuddy CLI 临时输出文件。')
            error.processDiagnostics = diagnostics()
            reject(error)
          })
          return
        }
      }

      try {
        child = spawn(command, args, {
          cwd: tmpdir(),
          env,
          windowsHide: true,
          detached: process.platform !== 'win32',
          stdio: ['pipe', stdoutToFile ? outFd : 'pipe', 'pipe']
        })
      } catch (spawnError) {
        terminationInitiator = 'spawn'
        closeOutFd()
        void cleanupTemp().finally(() => {
          const error = new CodeBuddyCliError(
            spawnError?.code === 'ENOENT' ? 'CLI_NOT_FOUND' : 'CLI_START_FAILED',
            spawnError?.code === 'ENOENT' ? '找不到 CodeBuddy CLI，请点击“一键配置 CLI”。' : '无法启动 CodeBuddy CLI。'
          )
          error.processDiagnostics = diagnostics()
          reject(error)
        })
        return
      }
      trackChild(child)

      const sampleOutFileSize = () => {
        if (outFd === null || outFdClosed) return stdoutBytes
        try {
          const size = fstatSync(outFd).size
          if (size > stdoutBytes) stdoutBytes = size
          if (stdoutBytes > 0 && firstByteMs === undefined) {
            firstByteMs = Math.max(0, Math.round(performance.now() - startedAt))
            if (firstByteTimer) { clearTimeout(firstByteTimer); firstByteTimer = null }
          }
          return size
        } catch {
          return stdoutBytes
        }
      }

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
      const clearTimers = () => {
        clearTimeout(timer)
        if (firstByteTimer) { clearTimeout(firstByteTimer); firstByteTimer = null }
        if (stdoutPollTimer) { clearInterval(stdoutPollTimer); stdoutPollTimer = null }
        signal?.removeEventListener('abort', onAbort)
      }
      const finish = (error, value) => {
        if (settled) return
        settled = true
        clearTimers()
        if (stdoutToFile) {
          closeOutFd()
          if (!closeObserved) scheduleTempCleanup()
        }
        if (error) {
          if (!error.processDiagnostics) error.processDiagnostics = diagnostics()
          reject(error)
        } else {
          resolve(value)
        }
      }

      const failOverflow = () => {
        terminationInitiator = 'parser'
        closeOutFd()
        terminateProcess(child)
        finish(new CodeBuddyCliError('CLI_OUTPUT_TOO_LARGE', 'CodeBuddy CLI 输出超过安全上限。'))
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
          if (settled) return
          if (stdoutToFile) {
            // 触发瞬间补检一次 fstat，避免轮询间隔内已写出输出却被误杀
            const size = sampleOutFileSize()
            if (size > maxStdoutBytes) { failOverflow(); return }
            if (size > 0) return
          }
          // 二次核验已收到首字节标记，杜绝临界时间点收包与超时回调竞态误杀
          if (firstByteMs !== undefined || stdoutBytes > 0) return
          timedOut = true
          terminationInitiator = 'deadline'
          streamReason = 'first-byte-timeout'
          const sec = Math.round(firstByteTimeoutMs / 1000)
          finish(cliOutputError(stdout, stderr, diagnostics(), 'CLI_TIMEOUT', `CodeBuddy CLI 在 ${sec} 秒内未收到任何输出（首包超时），疑似网络或代理节点无回包，已提前中止。`))
          terminateProcess(child)
        }, firstByteTimeoutMs)
        firstByteTimer.unref?.()
      }

      signal?.addEventListener('abort', onAbort, { once: true })
      child.stderr.setEncoding('utf8')
      if (stdoutToFile) {
        stdoutPollTimer = setInterval(() => {
          if (settled) return
          if (sampleOutFileSize() > maxStdoutBytes) failOverflow()
        }, STDOUT_FILE_POLL_MS)
        stdoutPollTimer.unref?.()
      } else {
        child.stdout.setEncoding('utf8')
        child.stdout.on('data', (chunk) => {
          if (settled) return
          const chunkBytes = Buffer.byteLength(chunk)
          stdoutBytes += chunkBytes
          // 仅在收到首个非空字节块时幂等记录 firstByteMs 并清除首字节定时器，避免空分片误清计时器
          if (chunkBytes > 0 && firstByteMs === undefined) {
            firstByteMs = Math.max(0, Math.round(performance.now() - startedAt))
            if (firstByteTimer) { clearTimeout(firstByteTimer); firstByteTimer = null }
          }
          if (stdoutBytes > maxStdoutBytes) { failOverflow(); return }
          stdout += chunk
        })
      }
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
        if (settled) {
          closeOutFd()
          void cleanupTemp()
          return
        }
        clearTimers()
        terminationInitiator = 'spawn'
        const wrapped = new CodeBuddyCliError(
          error?.code === 'ENOENT' ? 'CLI_NOT_FOUND' : 'CLI_START_FAILED',
          error?.code === 'ENOENT' ? '找不到 CodeBuddy CLI，请点击“一键配置 CLI”。' : '无法启动 CodeBuddy CLI。'
        )
        if (stdoutToFile) {
          closeOutFd()
          void cleanupTemp().finally(() => finish(wrapped))
          return
        }
        finish(wrapped)
      })
      child.once('close', (code, signalName) => {
        closeObserved = true
        observedExitCode = code
        if (settled) {
          closeOutFd()
          void cleanupTemp()
          return
        }
        clearTimers()
        terminationInitiator ??= 'process'
        exitSignal = signalName == null ? undefined : ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV'].includes(signalName) ? signalName : 'other'
        const finalizeClose = () => {
          const processDiagnostics = diagnostics()
          if (signal?.aborted) { terminationInitiator = 'caller'; finish(abortedError()) }
          else if (code !== 0) finish(cliOutputError(stdout, stderr, processDiagnostics, `CLI_EXIT_${code ?? 'UNKNOWN'}`, `CodeBuddy CLI 退出，代码 ${code ?? '未知'}。`))
          else finish(undefined, { stdout, stderr, processDiagnostics })
        }
        if (stdoutToFile) {
          const finalSize = sampleOutFileSize()
          if (finalSize > maxStdoutBytes) {
            terminationInitiator = 'parser'
            closeOutFd()
            void cleanupTemp().finally(() => {
              finish(new CodeBuddyCliError('CLI_OUTPUT_TOO_LARGE', 'CodeBuddy CLI 输出超过安全上限。'))
            })
            return
          }
          let readFailed = false
          try {
            if (finalSize > 0 && !signal?.aborted) {
              const readResult = readAllFromFd(outFd, finalSize)
              stdout = readResult.text
              stdoutBytes = readResult.bytes
            }
          } catch {
            readFailed = true
          } finally {
            closeOutFd()
          }
          void cleanupTemp().finally(() => {
            if (readFailed) {
              finish(new CodeBuddyCliError('CLI_OUTPUT_INVALID', '无法读取 CodeBuddy CLI 临时输出文件。'))
              return
            }
            finalizeClose()
          })
          return
        }
        finalizeClose()
      })
      child.stdin.end(input)
    })
  }

  return { trackChild, terminateProcess, runProcess }
}
