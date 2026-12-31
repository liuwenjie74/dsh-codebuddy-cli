import spawn from 'cross-spawn'
import { tmpdir } from 'node:os'


const LOGIN_ERROR_RE = /auth|login|unauthori|\b(?:http\s*)?401\b|登录|未授权/iu

export function createModelCatalogModule({ regionLabel, clientVersion, CodeBuddyCliError, terminateProcess, trackChild, cliEnv, resolveCli, cliInvocation }) {
  function normalizeCatalog(result) {
  const source = result?.models?.availableModels
  if (!Array.isArray(source)) throw new CodeBuddyCliError('MODEL_CATALOG_INVALID', 'CLI 没有返回可识别的模型目录，请更新官方 CLI 后重试。')
  const models = []
  const seen = new Set()
  for (const item of source) {
    if (typeof item?.modelId !== 'string' || !item.modelId.trim() || item.modelId.length > 256 || seen.has(item.modelId)) continue
    const meta = item._meta ?? {}
    const credits = typeof meta.credits === 'string' ? meta.credits.slice(0, 256) : null
    // 同时兼容 "x0.5"、"0.5x"（含紧邻中文如 "0.5x积分"、"消耗×0.5"）及 "0 credits"/"0 积分" 免费标识，排除 "1024x768" 与 "Mix 10" / "100 xlarge"
    const rate = credits?.match(/(?:(?:^|[^A-Za-z\d.])(?:x|×)\s*(\d+(?:\.\d+)?)(?![A-Za-z\d.])|(?<![A-Za-z\d.])(\d+(?:\.\d+)?)\s*(?:x|×)(?![A-Za-z\d.]))/iu)
    const rateVal = rate ? (rate[1] ?? rate[2]) : (/^\s*0+(?:\.0+)?\s*(?:credits?|积分)\s*$/iu.test(credits ?? '') ? 0 : null)
    const multiplier = rateVal != null ? Number(rateVal) : null
    const efforts = Array.isArray(meta.effortOptions) ? meta.effortOptions
      .filter((option) => typeof option?.value === 'string' && /^[\w-]{1,40}$/u.test(option.value))
      .map((option) => ({ id: option.value, name: typeof option.name === 'string' ? option.name.slice(0, 80) : option.value })) : []
    seen.add(item.modelId)
    models.push({
      id: item.modelId,
      name: typeof item.name === 'string' && item.name ? item.name.slice(0, 200) : item.modelId,
      credits,
      multiplier: Number.isFinite(multiplier) ? multiplier : null,
      supportsReasoning: meta.supportsReasoning === true,
      supportsImages: meta.supportsImages === true,
      contextWindow: Number.isSafeInteger(meta.maxInputTokens) && meta.maxInputTokens > 0 ? meta.maxInputTokens : null,
      efforts
    })
  }
  if (!models.length) throw new CodeBuddyCliError('MODEL_CATALOG_EMPTY', `CLI 暂未返回可用模型，请先完成${regionLabel}账号登录，再刷新模型。`)
  return { models, currentModelId: typeof result.models.currentModelId === 'string' ? result.models.currentModelId : null }
}

  async function queryModelCatalog(config, { signal, spawnImpl = spawn, timeoutMs = 45000 } = {}) {
  const command = await resolveCli(config, { allowUnsafeCliPath: spawnImpl !== spawn })
  const invocation = await cliInvocation(command)
  if (signal?.aborted) throw new CodeBuddyCliError('ABORTED', '模型检测已取消。')
  return new Promise((resolve, reject) => {
    const child = spawnImpl(invocation.command, [...invocation.args,
      '--acp', '--tools', '', '--setting-sources', '', '--strict-mcp-config',
      '--mcp-config', '{"mcpServers":{}}', '--no-session-persistence'
    ], {
      cwd: tmpdir(), windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...cliEnv(config), DISABLE_AUTOUPDATER: '1', CODEBUDDY_CODE_DISABLE_BACKGROUND_TASKS: '1', CODEBUDDY_DISABLE_AUTO_MEMORY: '1' }
    })
    trackChild(child)
    let pending = ''
    let bytes = 0
    let stderrTail = ''
    let settled = false
    let result
    let cleanupTimer
    const finish = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(cleanupTimer)
      signal?.removeEventListener('abort', onAbort)
      if (error) { terminateProcess(child); reject(error) }
      else resolve(result)
    }
    const onAbort = () => finish(new CodeBuddyCliError('ABORTED', '模型检测已取消。'))
    const timer = setTimeout(() => finish(new CodeBuddyCliError('MODEL_CATALOG_TIMEOUT', '模型检测超时，请检查 CLI 登录和网络后重试。')), timeoutMs)
    timer.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
    const send = (id, method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    child.stdin.on('error', () => {})
    // 保留尾部 16 KiB stderr 参与退出错误分类（如登录失效/401），并安全保留 UTF-16 代理对
    const sliceTailSafeUtf16 = (text, maxChars) => {
      if (text.length <= maxChars) return text
      let start = text.length - maxChars
      const code = text.charCodeAt(start)
      if (code >= 0xdc00 && code <= 0xdfff && start + 1 < text.length) start += 1
      return text.slice(start)
    }
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      if (settled) return
      stderrTail = sliceTailSafeUtf16(stderrTail + chunk, 16384)
    })
    const handleCatalogLine = (line) => {
      let message
      try { message = JSON.parse(line) } catch { return }
      // 仅接受非数组 JSON 对象，防止 null/原始值访问 message.id 触发未捕获异常
      if (!message || typeof message !== 'object' || Array.isArray(message)) return
      if (message.id !== 1 && message.id !== 2) return
      if (message.error) {
        const needsLogin = LOGIN_ERROR_RE.test(String(message.error.message))
        return finish(new CodeBuddyCliError(needsLogin ? 'CLI_LOGIN_REQUIRED' : 'MODEL_CATALOG_FAILED',
          needsLogin ? `请先完成官方 CLI ${regionLabel}账号登录，再刷新模型。` : 'CLI 模型检测失败，请检查登录状态和网络。'))
      }
      if (message.id === 1) send(2, 'session/new', { cwd: tmpdir(), mcpServers: [] })
      if (message.id === 2) {
        try { result = normalizeCatalog(message.result) } catch (error) { finish(error); return }
        child.stdin.end()
        finish()
        // 仅当子进程尚未退出时再设置清理兜底定时器，避免 close 尾帧解析后残留悬空定时器
        if (child.exitCode === null && child.signalCode === null) {
          cleanupTimer = setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) terminateProcess(child)
          }, 300)
          cleanupTimer.unref?.()
        }
      }
    }
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      if (settled || result) return
      try {
        bytes += Buffer.byteLength(chunk)
        if (bytes > 8 * 1024 * 1024) return finish(new CodeBuddyCliError('MODEL_CATALOG_TOO_LARGE', '模型目录输出超过安全上限。'))
        pending += chunk
        let start = 0
        let newline
        // 游标单趟切分 JSONL 行，降低多行响应分片开销
        while (!settled && !result && (newline = pending.indexOf('\n', start)) >= 0) {
          const line = pending.slice(start, newline)
          start = newline + 1
          handleCatalogLine(line)
        }
        if (start > 0) pending = pending.slice(start)
      } catch (error) {
        finish(error)
      }
    })
    child.once('error', () => finish(new CodeBuddyCliError('CLI_START_FAILED', '无法启动 CLI 进行模型检测。')))
    child.once('close', () => {
      clearTimeout(cleanupTimer)
      // 进程直接退出前尝试补解析无末尾换行符的最后一行完整 JSON 帧
      if (!settled && !result && pending.trim()) {
        const tail = pending
        pending = ''
        try { handleCatalogLine(tail) } catch (error) { finish(error); return }
      }
      if (!settled) {
        if (result) { finish(); return }
        const needsLogin = LOGIN_ERROR_RE.test(stderrTail)
        finish(new CodeBuddyCliError(
          needsLogin ? 'CLI_LOGIN_REQUIRED' : 'MODEL_CATALOG_FAILED',
          needsLogin
            ? `请先完成官方 CLI ${regionLabel}账号登录，再刷新模型。`
            : 'CLI 在返回模型目录前退出，请检查登录和网络。'
        ))
      }
    })
    send(1, 'initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'dsh-codebuddy-model-catalog', version: clientVersion },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }
    })
  })
}

  function createModelCatalog(loader, { now = Date.now, ttlMs = 15 * 60000, retryMs = 60000, onRefresh = () => {} } = {}) {
  const MAX_CATALOG_ENTRIES = 32
  const entries = new Map()
  const keyOf = (config) => JSON.stringify([config?.cliPath || '', config?.configDir || '', config?.accountHome || '', config?.proxyUrl || '', config?.accountId || ''])
  const entryOf = (config) => {
    const key = keyOf(config)
    if (!entries.has(key)) {
      if (entries.size >= MAX_CATALOG_ENTRIES) {
        for (const [oldKey, oldVal] of entries) {
          if (!oldVal.promise) { entries.delete(oldKey); break }
        }
      }
      entries.set(key, { state: 'not-checked', models: [], currentModelId: null })
    }
    return entries.get(key)
  }
  return {
    snapshot(config) {
      const existing = entries.get(keyOf(config))
      if (!existing) return { state: 'not-checked', models: [], currentModelId: null }
      const { promise: _promise, inSameTick: _inSameTick, ...publicEntry } = existing
      return publicEntry
    },
    async get(config, { force = false } = {}) {
      const entry = entryOf(config)
      if (entry.promise) {
        const shouldFollowUp = force && !entry.inSameTick
        await entry.promise
        if (!shouldFollowUp) return this.snapshot(config)
        return this.get(config, { force: true })
      }
      const age = now() - (entry.attemptedAt ?? 0)
      if (!force && entry.attemptedAt !== undefined && age < (entry.errorCode ? retryMs : ttlMs)) return this.snapshot(config)
      entry.state = 'checking'
      entry.attemptedAt = now()
      entry.inSameTick = true
      queueMicrotask(() => { entry.inSameTick = false })
      entry.promise = Promise.resolve().then(() => loader(config)).then((result) => {
        Object.assign(entry, result, { state: 'ready', fetchedAt: now() })
        delete entry.errorCode
        delete entry.errorMessage
        try { onRefresh() } catch {}
      }).catch((error) => {
        const code = error instanceof CodeBuddyCliError ? error.code : 'MODEL_CATALOG_FAILED'
        entry.state = entry.models.length ? 'stale' : 'error'
        entry.errorCode = code
        entry.errorMessage = error instanceof CodeBuddyCliError ? error.message : '模型检测失败，请检查 CLI 和网络。'
        // 外部取消（ABORTED）不计入 60s 失败冷却，避免随后的正常 get() 持续命中 ABORTED 缓存
        if (code === 'ABORTED') delete entry.attemptedAt
      }).finally(() => { delete entry.promise; delete entry.inSameTick })
      await entry.promise
      return this.snapshot(config)
    }
  }
}

  function modelLabel(model) {
  return `${model.name}${Number.isFinite(model.multiplier) ? ` · ×${model.multiplier}` : model.credits ? ` · ${model.credits}` : ''}`
}

  function modelInfo(provider, model, configuredEffort = '', maxContextWindow = 0) {
  const reported = Number.isSafeInteger(model?.contextWindow) && model.contextWindow > 0 ? model.contextWindow : 0
  const cap = Number.isSafeInteger(maxContextWindow) && maxContextWindow > 0 ? maxContextWindow : 0
  // 仅对 CLI 上报的正安全整数应用封顶，绝不为未知上下文窗口模型虚构默认上限
  const effectiveContext = reported > 0 ? (cap > 0 ? Math.min(reported, cap) : reported) : 0
  return {
    provider, id: model.id, name: modelLabel(model), inputModalities: model.supportsImages === true ? ['text', 'image'] : ['text'],
    ...(effectiveContext > 0 ? { context: { contextWindow: effectiveContext } } : {}),
    ...(model.supportsReasoning && model.efforts.length ? {
      reasoning: {
        efforts: model.efforts,
        ...(model.efforts.some((option) => option.id === configuredEffort) ? { defaultEffort: configuredEffort } : {})
      }
    } : {})
  }
}
  return { normalizeCatalog, queryModelCatalog, createModelCatalog, modelLabel, modelInfo }
}
