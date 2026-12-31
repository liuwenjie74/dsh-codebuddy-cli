import spawn from 'cross-spawn'
import { tmpdir } from 'node:os'
import { performance } from 'node:perf_hooks'

/**
 * 统一的 JSONL 图片子进程生命周期管理器：封装 spawn、双定时器（总超时/首帧超时）、
 * stdout 行切分与大小熔断、stderr 尾部截取、drain 排空与进程树终止。
 */
export function runJsonlChildProcess({
  command,
  args,
  env = process.env,
  input,
  timeoutMs = 180000,
  firstByteTimeoutMs = 0,
  signal,
  maxStdoutBytes = 20 * 1024 * 1024,
  terminalDrainMs = 1000,
  spawnImpl = spawn,
  trackChild,
  terminateProcess,
  hooks
}) {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now()
    let pending = ''
    let stdoutBytes = 0
    let stderrBytes = 0
    let stderr = ''
    let settled = false
    let stopping = false
    let closeObserved = false
    let observedExitCode
    let exitSignal
    let timer
    let firstByteTimer
    let firstByteMs
    let firstByteSeen = false
    let drainTimer
    let cleanupTimer

    const metrics = () => ({
      elapsedMs: Math.round(performance.now() - startedAt),
      ...(firstByteMs !== undefined ? { firstByteMs } : {}),
      stdoutBytes,
      stderrBytes,
      stderr,
      closeObserved,
      observedExitCode,
      exitSignal,
      stopping
    })

    const MAX_STDERR_TOTAL_BYTES = 16 * 1024 * 1024
    const sliceTailSafeUtf16 = (text, maxChars) => {
      if (text.length <= maxChars) return text
      let start = text.length - maxChars
      // 跳过 UTF-16 低代理码元，防止截断代理对产生孤立代理字符
      const code = text.charCodeAt(start)
      if (code >= 0xdc00 && code <= 0xdfff && start + 1 < text.length) start += 1
      return text.slice(start)
    }

    let child = null
    const finish = (error, code, extra) => {
      if (settled) return
      // 先锁定 settled 并立即释放全部定时器与信号监听，避免 hooks.onFinish 同步抛错导致 Promise 永不 settle 与资源泄漏
      settled = true
      clearTimeout(timer)
      clearTimeout(firstByteTimer)
      clearTimeout(drainTimer)
      clearTimeout(cleanupTimer)
      signal?.removeEventListener('abort', onAbort)
      let result
      try {
        result = hooks.onFinish ? hooks.onFinish({ error, code, extra, metrics: metrics() }) : { error, payload: undefined }
      } catch (hookError) {
        if (child && !closeObserved) terminateProcess(child)
        reject(hookError)
        return
      }
      if (result.error) {
        if (child && !closeObserved) terminateProcess(child)
        reject(result.error)
      } else {
        resolve(result.payload)
      }
    }

    const clearFirstByte = () => {
      if (!firstByteSeen) {
        firstByteSeen = true
        firstByteMs = Math.max(0, Math.round(performance.now() - startedAt))
      }
      if (firstByteTimer) {
        clearTimeout(firstByteTimer)
        firstByteTimer = null
      }
    }

    let drainStarted = false
    const startDrain = () => {
      // 幂等保护：防止重复调用创建多个并行 drainTimer
      if (drainStarted || settled) return
      drainStarted = true
      // 已拿到最终结果进入 drain 窗口时立即停止总超时和首包定时器，避免排空期间被误判超时
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      clearFirstByte()
      drainTimer = setTimeout(() => {
        stopping = true
        hooks.onDrainStart?.()
        if (child) terminateProcess(child)
        cleanupTimer = setTimeout(() => {
          if (pending.trim() && hooks.shouldFlushTailOnDrain?.()) {
            const last = pending
            pending = ''
            hooks.onLine(last, true, ctrl)
          }
          if (signal?.aborted) onAbort()
          else if (!settled) hooks.onDrainTimeout?.(ctrl)
        }, 1500)
        cleanupTimer.unref?.()
      }, terminalDrainMs)
      drainTimer.unref?.()
    }

    const ctrl = {
      isSettled: () => settled,
      isStopping: () => stopping,
      metrics,
      finish,
      startDrain,
      clearFirstByte
    }

    const onAbort = () => hooks.onAbort(ctrl)
    // 预取消路径走统一 hooks.onAbort，确保错误携带完整的 processDiagnostics 字段且不 spawn 子进程
    if (signal?.aborted) {
      hooks.onAbort(ctrl)
      return
    }

    child = spawnImpl(command, args, {
      cwd: tmpdir(),
      env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe']
    })
    trackChild(child)
    timer = setTimeout(() => hooks.onTimeout(ctrl), timeoutMs)
    timer.unref?.()

    if (Number.isSafeInteger(firstByteTimeoutMs) && firstByteTimeoutMs > 0 && firstByteTimeoutMs < timeoutMs) {
      firstByteTimer = setTimeout(() => {
        // 二次检查已收到有效首帧标记，防止临界时间点竞态误杀
        if (settled || firstByteSeen) return
        hooks.onFirstByteTimeout(ctrl)
      }, firstByteTimeoutMs)
      firstByteTimer.unref?.()
    }

    signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')

    child.stdout.on('data', (chunk) => {
      if (settled) return
      stdoutBytes += Buffer.byteLength(chunk)
      if (stdoutBytes > maxStdoutBytes) {
        hooks.onStdoutOverflow(ctrl)
        return
      }
      pending += chunk
      let start = 0
      let newline
      // 游标单趟切分 JSONL 行，避免同一 chunk 含多行时重复 slice 产生 O(K^2) 开销
      while (!settled && (newline = pending.indexOf('\n', start)) !== -1) {
        const line = pending.slice(start, newline)
        start = newline + 1
        hooks.onLine(line, false, ctrl)
      }
      if (start > 0) pending = pending.slice(start)
    })

    child.stderr.on('data', (chunk) => {
      if (settled) return
      stderrBytes += Buffer.byteLength(chunk)
      // 超过 16 MiB 熔断上限后停止继续拼接字符串，防止恶意/异常子进程刷爆 stderr 耗尽 CPU
      if (stderrBytes <= MAX_STDERR_TOTAL_BYTES) {
        stderr = sliceTailSafeUtf16(stderr + chunk, 32768)
      }
    })

    child.stdin.on('error', () => {})
    child.once('error', (error) => hooks.onSpawnError(error, ctrl))
    child.once('close', (code, signalName) => {
      closeObserved = true
      observedExitCode = code
      exitSignal = signalName == null ? undefined
        : ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT', 'SIGSEGV'].includes(signalName) ? signalName : 'other'
      hooks.onBeforeCloseFlush?.({ code, signalName, metrics: metrics() })
      if (settled) return
      if (pending.trim() && !(stopping && hooks.hasFinals?.())) {
        const tail = pending
        pending = ''
        hooks.onLine(tail, true, ctrl)
      }
      if (settled) return
      if (signal?.aborted) { onAbort(); return }
      hooks.onClose({ code, signalName, metrics: metrics() }, ctrl)
    })

    // 支持分段数组输入并遵循 Node.js Writable 背压机制，避免超大图 JSONL 持续堆积内存缓冲
    if (Array.isArray(input)) {
      let idx = 0
      let closed = false
      const stopWriting = () => { closed = true }
      child.stdin.once('error', stopWriting)
      child.stdin.once('close', stopWriting)
      const pump = () => {
        while (!closed && !settled && idx < input.length) {
          const part = input[idx++]
          if (!part) continue
          if (!child.stdin.write(part)) {
            child.stdin.once('drain', pump)
            return
          }
        }
        if (!closed && !settled) child.stdin.end()
      }
      pump()
    } else {
      child.stdin.end(input)
    }
  })
}
