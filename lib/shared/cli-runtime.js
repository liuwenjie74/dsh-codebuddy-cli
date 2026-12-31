import { access, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { createProxyFetch, validProxyUrl } from './net.js'
import { createAccountEnvHelpers, STRIP_SENSITIVE_ENV_RE, isWildcardNoProxy } from './account-helpers.js'
import { clearCliInvocationCache } from './cli-invocation.js'

const OFFICIAL_CLI_BASENAME = /^(?:codebuddy|codebuddy-code|cbc)(?:\.exe|\.cmd)?$/iu
const UNC_PATH_RE = /^(?:\\\\|\/\/)/u
const PS_UNSAFE_CHARS = /[\u2018\u2019\u201A\u201B\r\n\u2028\u2029]/u

function envValue(env, key) {
  return env[Object.keys(env).find((item) => item.toLowerCase() === key.toLowerCase())] || ''
}

export function createCliRuntimeModule({
  internetEnv = 'internal',
  regionDirName = 'dsh-codebuddy-cli-cn',
  labelPrefix = '',
  defaultIntlConfigDir = false,
  installBaseUrl = 'https://www.codebuddy.cn',
  trustedInstallHosts = [],
  CodeBuddyCliError,
  runProcess,
  cliInvocation,
  isolatedAccountEnv,
  assertAccountInvocation
}) {
  // 默认由无循环依赖的 account-helpers 直接装配，避免 cli-runtime 与 accounts 相互导入
  const defaultAccountHelpers = createAccountEnvHelpers({ internetEnv, labelPrefix, CodeBuddyCliError })
  const resolveIsolatedEnv = isolatedAccountEnv ?? defaultAccountHelpers.isolatedAccountEnv
  const assertAccountEntry = assertAccountInvocation ?? defaultAccountHelpers.assertAccountInvocation
  const DEFAULT_INTL_DIR_NAME = '.dsh-codebuddy-cli-intl'

  function cliEnv(config = {}, env = process.env) {
    if (config.accountHome) return resolveIsolatedEnv(config, env)
    const rawProxy = String(config.proxyUrl ?? '').trim()
    const safeProxy = rawProxy && validProxyUrl(rawProxy) ? rawProxy : ''
    const stripKeys = new Set(['CODEBUDDY_CONFIG_DIR', 'CODEBUDDY_INTERNET_ENVIRONMENT', ...(safeProxy ? ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'] : [])])
    const parent = Object.fromEntries(
      Object.entries(env).filter(([key, value]) => {
        const upper = key.toUpperCase()
        if (stripKeys.has(upper) || STRIP_SENSITIVE_ENV_RE.test(key)) return false
        if ((safeProxy || rawProxy) && upper === 'NO_PROXY' && isWildcardNoProxy(value)) return false
        return true
      })
    )
    return {
      ...parent,
      CODEBUDDY_INTERNET_ENVIRONMENT: internetEnv,
      DISABLE_AUTOUPDATER: '1',
      DISABLE_TELEMETRY: '1',
      CODEBUDDY_DISABLE_AUTO_MEMORY: '1',
      CODEBUDDY_CODE_DISABLE_BACKGROUND_TASKS: '1',
      ...(safeProxy ? {
        HTTPS_PROXY: safeProxy, HTTP_PROXY: safeProxy, ALL_PROXY: safeProxy,
        https_proxy: safeProxy, http_proxy: safeProxy, all_proxy: safeProxy
      } : {}),
      ...(defaultIntlConfigDir
        ? { CODEBUDDY_CONFIG_DIR: config.configDir || path.join(homedir(), DEFAULT_INTL_DIR_NAME) }
        : (config.configDir ? { CODEBUDDY_CONFIG_DIR: config.configDir } : {}))
    }
  }

  function cliCandidates(configured = '', {
    platform = process.platform, env = process.env, home = homedir(), execPath = process.execPath, allowFallback = false
  } = {}) {
    const p = platform === 'win32' ? path.win32 : path.posix
    let selected = String(configured).trim().replace(/^"(.*)"$/u, '$1').replace(/^\/([a-z]:[\\/])/iu, '$1')
    if (selected.startsWith('~/') || selected.startsWith('~\\')) selected = p.join(home, selected.slice(2))
    if (platform === 'win32') selected = selected.replace(/%([^%]+)%/gu, (match, name) => envValue(env, name) || match)
    const generic = !selected || /^(?:codebuddy|cbc)(?:\.cmd|\.exe)?$/iu.test(selected)
    const names = platform === 'win32' ? ['codebuddy.exe', 'codebuddy.cmd', 'cbc.cmd'] : ['codebuddy', 'cbc']
    const dirs = [p.dirname(execPath), ...envValue(env, 'PATH').split(platform === 'win32' ? ';' : ':').filter(Boolean)]
    if (platform === 'win32') {
      const local = envValue(env, 'LOCALAPPDATA') || p.join(home, 'AppData', 'Local')
      const roaming = envValue(env, 'APPDATA') || p.join(home, 'AppData', 'Roaming')
      dirs.push(p.join(local, 'codebuddy', 'bin'), p.join(roaming, 'npm'),
        p.join(home, '.local', 'bin'),
        p.join(local, 'Programs', 'nodejs'), p.join(local, 'Programs', 'dkn-node'),
        p.join(envValue(env, 'ProgramFiles') || 'C:\\Program Files', 'nodejs'),
        envValue(env, 'NVM_SYMLINK'), p.join(local, regionDirName, 'cli', 'node_modules', '.bin'), p.join(local, regionDirName, 'cli'))
    } else {
      dirs.push(p.join(home, '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin',
        p.join(home, '.npm-global', 'bin'), p.join(home, `.${regionDirName}`, 'cli', 'node_modules', '.bin'), p.join(home, `.${regionDirName}`, 'cli', 'bin'))
    }
    const candidates = []
    if (selected && !generic) {
      if (p.isAbsolute(selected) || selected.includes('/') || selected.includes('\\')) candidates.push(p.resolve(selected))
      else for (const dir of dirs.filter(Boolean)) candidates.push(p.join(dir.replace(/^"|"$/gu, ''), selected))
      if (!allowFallback) return [...new Set(candidates)]
    }
    for (const dir of dirs.filter(Boolean)) for (const name of names) candidates.push(p.join(dir.replace(/^"|"$/gu, ''), name))
    const seen = new Set()
    return candidates.filter((candidate) => {
      const key = platform === 'win32' ? candidate.toLowerCase() : candidate
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  function assertSafeCliPath(candidate, { allowUnsafeCliPath = false } = {}) {
    const raw = String(candidate ?? '')
    if (!raw || /[\0\r\n]/u.test(raw) || UNC_PATH_RE.test(raw)) {
      throw new CodeBuddyCliError('CLI_PATH_INVALID', 'CLI 路径无效：禁止使用网络共享（UNC）路径或控制字符。')
    }
    if (!allowUnsafeCliPath) {
      const name = path.win32.basename(raw)
      if (!OFFICIAL_CLI_BASENAME.test(name)) {
        throw new CodeBuddyCliError('CLI_PATH_INVALID', 'CLI 路径必须指向官方 CodeBuddy CLI 可执行文件。')
      }
    }
  }

  const RESOLVE_CACHE_TTL_MS = 30000
  const MAX_RESOLVE_CACHE = 32
  const resolveCache = new Map()

  function clearCliCache() {
    resolveCache.clear()
    inspectCache.clear()
    clearCliInvocationCache()
  }

  async function resolveCli(config, options = {}) {
    const rawConfigured = String(config?.cliPath ?? '').trim().replace(/^"(.*)"$/u, '$1')
    if (rawConfigured && (/[\0\r\n]/u.test(rawConfigured) || UNC_PATH_RE.test(rawConfigured))) {
      throw new CodeBuddyCliError('CLI_PATH_INVALID', 'CLI 路径无效：禁止使用网络共享（UNC）路径或控制字符。')
    }
    const isDefaultOptions = !options.platform && !options.env && !options.home && !options.execPath && !options.fresh
    const cacheKey = isDefaultOptions ? JSON.stringify([rawConfigured, Boolean(options.allowFallback), Boolean(options.allowUnsafeCliPath)]) : ''
    if (cacheKey) {
      const cached = resolveCache.get(cacheKey)
      if (cached && Date.now() - cached.at < RESOLVE_CACHE_TTL_MS) {
        try {
          await access(cached.path, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
          if ((await stat(cached.path)).isFile()) return cached.path
        } catch {
          resolveCache.delete(cacheKey)
        }
      }
    }
    for (const candidate of cliCandidates(config.cliPath, options)) {
      if (!candidate || /[\0\r\n]/u.test(candidate) || UNC_PATH_RE.test(candidate)) {
        if (rawConfigured) throw new CodeBuddyCliError('CLI_PATH_INVALID', 'CLI 路径无效：禁止使用网络共享（UNC）路径或控制字符。')
        continue
      }
      try {
        await access(candidate, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
        if ((await stat(candidate)).isFile()) {
          assertSafeCliPath(candidate, options)
          if (cacheKey) {
            if (resolveCache.size >= MAX_RESOLVE_CACHE && !resolveCache.has(cacheKey)) {
              resolveCache.delete(resolveCache.keys().next().value)
            }
            resolveCache.set(cacheKey, { path: candidate, at: Date.now() })
          }
          return candidate
        }
      } catch (error) {
        if (error instanceof CodeBuddyCliError) throw error
      }
    }
    throw new CodeBuddyCliError('CLI_NOT_FOUND', '找不到 CodeBuddy CLI，请点击“一键配置 CLI”。')
  }

  const INSPECT_CACHE_TTL_MS = 30000
  const MAX_INSPECT_CACHE = 32
  const inspectCache = new Map()
  const inspectInFlight = new Map()

  async function inspectCli(config, { signal, allowFallback = false, run = runProcess, fresh = false } = {}) {
    if (signal?.aborted) throw new CodeBuddyCliError('ABORTED', '请求已取消。')
    const useCache = run === runProcess && !fresh
    const cacheKey = useCache ? JSON.stringify([config.cliPath || '', config.configDir || '', config.accountHome || '', Boolean(allowFallback), Boolean(config.accountId)]) : ''
    // 对共享缓存探测使用引用计数的内部 AbortController：单方取消不连坐其他调用方，仅当全部订阅者取消时立即中止底层子进程
    const attachSubscriber = (entry) => {
      if (signal?.aborted) return Promise.reject(new CodeBuddyCliError('ABORTED', '请求已取消。'))
      entry.subscribers += 1
      let detached = false
      const detach = () => {
        if (detached) return
        detached = true
        entry.subscribers = Math.max(0, entry.subscribers - 1)
        if (entry.subscribers === 0 && entry.controller) {
          // 末位订阅者取消时同步移除 inFlight 条目，防止异步结算窗口期内新调用复用已中止的僵尸任务
          if (inspectInFlight.get(cacheKey) === entry) inspectInFlight.delete(cacheKey)
          try { entry.controller.abort() } catch {}
        }
      }
      if (!signal) {
        return entry.promise.finally(detach)
      }
      return new Promise((resolve, reject) => {
        const onAbort = () => {
          detach()
          reject(new CodeBuddyCliError('ABORTED', '请求已取消。'))
        }
        signal.addEventListener('abort', onAbort, { once: true })
        entry.promise.then(
          (val) => { signal.removeEventListener('abort', onAbort); detach(); resolve(val) },
          (err) => { signal.removeEventListener('abort', onAbort); detach(); reject(err) }
        )
      })
    }
    if (useCache) {
      const cached = inspectCache.get(cacheKey)
      if (cached && Date.now() - cached.checkedAt < INSPECT_CACHE_TTL_MS) {
        try {
          await access(cached.path, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
          if ((await stat(cached.path)).isFile()) return cached
        } catch {
          inspectCache.delete(cacheKey)
        }
      }
      const existing = inspectInFlight.get(cacheKey)
      if (existing && !existing.controller?.signal?.aborted) return attachSubscriber(existing)
    }
    const sharedController = useCache && typeof AbortController === 'function' ? new AbortController() : null
    const effectiveSignal = useCache ? sharedController?.signal : signal
    const probe = (async () => {
      let lastError
      const rawConfigured = String(config?.cliPath ?? '').trim().replace(/^"(.*)"$/u, '$1')
      if (rawConfigured && (/[\0\r\n]/u.test(rawConfigured) || UNC_PATH_RE.test(rawConfigured))) {
        throw new CodeBuddyCliError('CLI_PATH_INVALID', 'CLI 路径无效：禁止使用网络共享（UNC）路径或控制字符。')
      }
      for (const candidate of cliCandidates(config.cliPath, { allowFallback })) {
        if (!candidate || /[\0\r\n]/u.test(candidate) || UNC_PATH_RE.test(candidate)) {
          if (rawConfigured) throw new CodeBuddyCliError('CLI_PATH_INVALID', 'CLI 路径无效：禁止使用网络共享（UNC）路径或控制字符。')
          continue
        }
        try {
          await access(candidate, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
          if (!(await stat(candidate)).isFile()) continue
        } catch { continue }
        try {
          assertSafeCliPath(candidate)
          const invocation = await cliInvocation(candidate)
          if (config.accountId) assertAccountEntry(invocation)
          const { stdout } = await run(invocation.command, [...invocation.args, '--version'], { env: cliEnv(config), signal: effectiveSignal, timeoutMs: 7000, maxStdoutBytes: 4096 })
          const version = stdout.match(/\b\d+\.\d+\.\d+(?:[-+][\w.-]+)?\b/u)?.[0]
          if (!version) throw new CodeBuddyCliError('CLI_VERSION_INVALID', 'CLI 版本信息无法识别，请选择官方 CodeBuddy CLI。')
          const result = { path: candidate, version, checkedAt: Date.now() }
          if (useCache) {
            if (inspectCache.size >= MAX_INSPECT_CACHE && !inspectCache.has(cacheKey)) {
              inspectCache.delete(inspectCache.keys().next().value)
            }
            inspectCache.set(cacheKey, result)
          }
          return result
        } catch (error) {
          if (effectiveSignal?.aborted) throw error
          lastError = error
        }
      }
      throw lastError || new CodeBuddyCliError('CLI_NOT_FOUND', '找不到 CodeBuddy CLI，请点击“一键配置 CLI”。')
    })()
    if (useCache) {
      const entry = { promise: probe, controller: sharedController, subscribers: 0 }
      inspectInFlight.set(cacheKey, entry)
      probe.finally(() => { if (inspectInFlight.get(cacheKey) === entry) inspectInFlight.delete(cacheKey) }).catch(() => {})
      return attachSubscriber(entry)
    }
    return probe
  }

  function loginCommand(config, executable, platform = process.platform) {
    if (defaultIntlConfigDir) {
      config = { ...config, configDir: config.configDir || path.join(homedir(), DEFAULT_INTL_DIR_NAME) }
    }
    if (!executable) return ''
    const sanitize = (value) => String(value).replace(/[\0\r\n]/gu, '')
    if (platform === 'win32') {
      // PowerShell 5.1 将 Unicode 智能单引号识别为字符串边界，含此类字符时切换为安全 Base64 表达式
      const quote = (value) => {
        const clean = sanitize(value)
        if (PS_UNSAFE_CHARS.test(clean)) {
          return `([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(clean, 'utf8').toString('base64')}')))`
        }
        return `'${clean.replaceAll("'", "''")}'`
      }
      return `$env:CODEBUDDY_INTERNET_ENVIRONMENT='${internetEnv}'; ${config.configDir ? `$env:CODEBUDDY_CONFIG_DIR=${quote(config.configDir)}; ` : 'Remove-Item Env:CODEBUDDY_CONFIG_DIR -ErrorAction SilentlyContinue; '}& ${quote(executable)}`
    }
    const quote = (value) => `'${sanitize(value).replaceAll("'", "'\\''")}'`
    return `${config.configDir ? '' : 'env -u CODEBUDDY_CONFIG_DIR '}CODEBUDDY_INTERNET_ENVIRONMENT=${internetEnv} ${config.configDir ? `CODEBUDDY_CONFIG_DIR=${quote(config.configDir)} ` : ''}${quote(executable)}`
  }

  async function locateNpm() {
    const name = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    const directories = [...new Set(cliCandidates('', { allowFallback: true }).map((file) => path.dirname(file)))]
    for (const directory of directories) {
      const candidate = path.join(directory, name)
      try { await access(candidate, process.platform === 'win32' ? constants.F_OK : constants.X_OK); return candidate } catch {}
    }
    return null
  }

  async function ensureCli(config, {
    signal,
    onStage = () => {},
    run = runProcess,
    fetchImpl = fetch,
    inspect = inspectCli,
    findNpm = locateNpm,
    allowRemoteScript = true,
    installerSha256 = ''
  } = {}) {
    onStage('detecting')
    try { return { ...await inspect(config, { signal, allowFallback: true, run }), installed: false } } catch (error) {
      if (signal?.aborted) throw error
    }
    if (!['win32', 'darwin', 'linux'].includes(process.platform) || !['x64', 'arm64'].includes(process.arch)) {
      throw new CodeBuddyCliError('CLI_INSTALL_PLATFORM', '此平台请先按官方安装指南安装 CLI，再自动检测。')
    }
    // 全局 CLI 安装必须剥离单账号隔离目录，防止将工具装进隔离账号私有目录并清理全部 CLI 路径缓存
    const globalInstallConfig = { ...config, accountHome: '', accountId: '' }
    // 优先采用官方 npm 托管前缀安装（Windows x64/arm64 均支持），避免默认直接以 Bypass 权限执行无签名远端脚本
    let npmErrorCode = ''
    const npm = await findNpm()
    if (npm) {
      try {
        onStage('installing')
        const base = process.platform === 'win32'
          ? path.join(envValue(process.env, 'LOCALAPPDATA') || path.join(homedir(), 'AppData', 'Local'), regionDirName)
          : path.join(homedir(), `.${regionDirName}`)
        await run(npm, ['install', '--prefix', path.join(base, 'cli'), '--registry', 'https://registry.npmjs.org',
          '--no-audit', '--no-fund', '@tencent-ai/codebuddy-code@latest'], {
          env: { ...cliEnv(globalInstallConfig), npm_config_cache: path.join(base, 'npm-cache') },
          signal, timeoutMs: 240000, maxStdoutBytes: 1024 * 1024
        })
        clearCliCache()
        onStage('detecting')
        return { ...await inspect({ ...config, cliPath: '' }, { signal, allowFallback: true, run, fresh: true }), installed: true, installMethod: 'npm' }
      } catch (npmError) {
        if (signal?.aborted) throw new CodeBuddyCliError('ABORTED', '配置已取消。')
        npmErrorCode = String(npmError?.code || 'NPM_INSTALL_FAILED').slice(0, 64)
      }
    } else {
      npmErrorCode = 'NPM_NOT_FOUND'
    }
    if (process.platform === 'win32' && process.arch !== 'x64') {
      throw new CodeBuddyCliError('CLI_INSTALL_PLATFORM', '此平台请先按官方安装指南安装 CLI，再自动检测。')
    }
    // 仅当无可用 npm 或 npm 安装失败且允许脚本回退时，执行受控官方 HTTPS 安装脚本
    if (!allowRemoteScript) {
      const err = new CodeBuddyCliError('CLI_INSTALL_FAILED', '官方 CLI 安装未完成，请检查网络，或打开官方安装指南后重试自动检测。')
      err.installDiagnostics = { npmErrorCode, scriptErrorCode: 'REMOTE_SCRIPT_DISABLED' }
      throw err
    }
    onStage('installing')
    const directory = await mkdtemp(path.join(tmpdir(), 'dsh-codebuddy-install-'))
    try {
      const MAX_INSTALLER_BYTES = 256 * 1024
      const extension = process.platform === 'win32' ? 'ps1' : 'sh'
      const installUrl = `${installBaseUrl}/cli/install.${extension}`
      if (!/^https:\/\//iu.test(installUrl)) throw new Error('invalid installer protocol')
      const downloadSignal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(30000)])
      const effectiveFetch = createProxyFetch(config?.proxyUrl, fetchImpl, { maxResponseBytes: MAX_INSTALLER_BYTES })
      const response = await effectiveFetch(installUrl, { signal: downloadSignal })
      if (!response.ok) throw new Error('download failed')
      // 强制校验最终落点 response.url 非空、无内嵌凭据、为 HTTPS 且归属官方白名单域，防止空 URL 或重定向绕过
      const finalUrlRaw = typeof response.url === 'string' ? response.url.trim() : ''
      if (!finalUrlRaw) {
        throw new Error('installer redirected to untrusted origin')
      }
      let finalUrl
      try {
        finalUrl = new URL(finalUrlRaw)
      } catch {
        throw new Error('installer redirected to untrusted origin')
      }
      const expectedHost = new URL(installBaseUrl).hostname.toLowerCase()
      const allowedHosts = new Set([expectedHost, ...trustedInstallHosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean)])
      const finalHost = finalUrl.hostname.toLowerCase()
      const trusted = [...allowedHosts].some((host) => finalHost === host || finalHost.endsWith(`.${host}`))
      if (finalUrl.protocol !== 'https:' || finalUrl.username || finalUrl.password || !trusted) {
        throw new Error('installer redirected to untrusted origin')
      }
      const contentType = String(response.headers?.get?.('content-type') || '').trim().toLowerCase()
      if (contentType && /^(?:text\/html|application\/(?:xhtml\+xml|json|xml|pdf|zip|gzip|x-msdownload)|image\/|audio\/|video\/)/iu.test(contentType)) {
        throw new Error('installer content failed validation')
      }
      const contentLength = Number(response.headers?.get?.('content-length'))
      if (Number.isFinite(contentLength) && contentLength > MAX_INSTALLER_BYTES) {
        throw new Error('installer too large')
      }
      let payloadBuf
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader()
        const chunks = []
        let size = 0
        try {
          while (true) {
            if (downloadSignal.aborted) {
              await reader.cancel().catch(() => {})
              throw new Error('download aborted')
            }
            const { value, done } = await reader.read()
            if (done) break
            const buf = Buffer.isBuffer(value)
              ? Buffer.from(value)
              : ArrayBuffer.isView(value)
                ? Buffer.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
                : Buffer.from(String(value ?? ''), 'utf8')
            size += buf.length
            if (size > MAX_INSTALLER_BYTES) {
              await reader.cancel().catch(() => {})
              throw new Error('installer too large')
            }
            chunks.push(buf)
          }
          payloadBuf = Buffer.concat(chunks, size)
        } finally {
          try { reader.releaseLock() } catch {}
        }
      } else if (typeof response.arrayBuffer === 'function') {
        // 优先读取原始二进制字节，确保代理响应下 SHA-256 摘要与严格 UTF-8 校验保真
        payloadBuf = Buffer.from(await response.arrayBuffer())
        if (payloadBuf.length > MAX_INSTALLER_BYTES) throw new Error('installer too large')
      } else if (typeof response.text === 'function') {
        const text = await response.text()
        payloadBuf = Buffer.from(text, 'utf8')
        if (payloadBuf.length > MAX_INSTALLER_BYTES) throw new Error('installer too large')
      } else {
        throw new Error('empty installer body')
      }
      if (!payloadBuf.length) throw new Error('empty installer body')
      const expectedSha = String(installerSha256 || '').trim().toLowerCase()
      if (expectedSha) {
        if (!/^[a-f0-9]{64}$/u.test(expectedSha)) throw new Error('invalid installer sha256')
        const actualSha = createHash('sha256').update(payloadBuf).digest('hex')
        if (actualSha !== expectedSha) throw new Error('installer sha256 mismatch')
      }
      const scriptText = new TextDecoder('utf-8', { fatal: true }).decode(payloadBuf)
      const trimmedScript = scriptText.trim()
      let isJsonErrorPayload = false
      if (/^[{\[]/u.test(trimmedScript)) {
        try { JSON.parse(trimmedScript); isJsonErrorPayload = true } catch {}
      }
      if (!trimmedScript || scriptText.includes('\0') || isJsonErrorPayload || /^<(?:!doctype|html|head|body|script|xml|\?xml)\b/iu.test(trimmedScript)) {
        throw new Error('installer content failed validation')
      }
      const installer = path.join(directory, `install.${extension}`)
      await writeFile(installer, payloadBuf, { mode: 0o700, flag: 'wx' })
      const command = process.platform === 'win32'
        ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
        : '/bin/bash'
      const args = process.platform === 'win32'
        ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', installer]
        : [installer]
      await run(command, args, { env: cliEnv(globalInstallConfig), signal, timeoutMs: 240000, maxStdoutBytes: 1024 * 1024 })
      clearCliCache()
      onStage('detecting')
      return { ...await inspect({ ...config, cliPath: '' }, { signal, allowFallback: true, run, fresh: true }), installed: true, installMethod: 'script' }
    } catch (error) {
      if (signal?.aborted) throw new CodeBuddyCliError('ABORTED', '配置已取消。')
      const installErr = new CodeBuddyCliError('CLI_INSTALL_FAILED', '官方 CLI 安装未完成，请检查网络，或打开官方安装指南后重试自动检测。')
      installErr.installDiagnostics = { npmErrorCode, scriptErrorCode: String(error?.code || error?.message || 'SCRIPT_INSTALL_FAILED').slice(0, 64) }
      throw installErr
    } finally {
      const relative = path.relative(tmpdir(), directory)
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) await rm(directory, { recursive: true, force: true }).catch(() => {})
    }
  }

  return { cliEnv, cliCandidates, resolveCli, inspectCli, loginCommand, ensureCli, clearCliCache }
}
