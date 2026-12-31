import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, chmod } from 'node:fs/promises'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'

import { queryModelCatalog } from '../lib/cn/model-catalog.js'
import { createAccountStore } from '../lib/cn/accounts.js'
import { createDiagnosticsStore } from '../lib/cn/diagnostics.js'
import { createUsageStore } from '../lib/shared/usage-store.js'
import { resolveCli, ensureCli, loginCommand } from '../lib/cn/cli-runtime.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

const ROOT = path.resolve(import.meta.dirname, '..')

test('A-01: queryModelCatalog 忽略 null / 原始值 / 数组 JSONL 行且不触发未捕获异常', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v255-a01-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const script = path.join(dir, 'noisy-acp.cjs')
  await writeFile(script, `
    const rl = require('node:readline').createInterface({ input: process.stdin });
    rl.on('line', (line) => {
      const msg = JSON.parse(line);
      if (msg.id === 1) {
        process.stdout.write('null\\n123\\ntrue\\n"plain"\\n[1,2,3]\\n');
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) + '\\n');
      } else if (msg.id === 2) {
        process.stdout.write('null\\n');
        process.stdout.write(JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          result: { models: { currentModelId: 'safe-model', availableModels: [{ modelId: 'safe-model', name: 'Safe Model' }] } }
        }) + '\\n');
      }
    });
  `)
  let closed
  const result = await queryModelCatalog({ cliPath: process.execPath }, {
    timeoutMs: 5000,
    spawnImpl(_cmd, _args, options) {
      const child = spawn(process.execPath, [script], options)
      closed = once(child, 'close')
      return child
    }
  })
  if (closed) await closed
  assert.equal(result.currentModelId, 'safe-model')
  assert.equal(result.models.length, 1)
})

test('A-02: loginCommand 与 login.ps1 防御 PowerShell 5.1 Unicode 弯引号逃逸并原子写入', async (t) => {
  // 1. loginCommand 遇到 Unicode 智能单引号必须改用安全 Base64 表达式
  const smartPath = "C:\\Users\\Alice\u2019s Tools\\codebuddy.exe"
  const cmdWin = loginCommand({ configDir: "D:\\Cfg\u2018Dir" }, smartPath, 'win32')
  assert.equal(cmdWin.includes('\u2018'), false, 'PowerShell 命令不得直接内嵌 U+2018 智能引号')
  assert.equal(cmdWin.includes('\u2019'), false, 'PowerShell 命令不得直接内嵌 U+2019 智能引号')
  assert.ok(cmdWin.includes('FromBase64String('), '含智能引号路径应转为 Base64 运行时解码')

  // 2. prepareLogin 遇到含智能引号的代理或路径时同样编码，且目录内无残留 .tmp 临时文件
  if (process.platform === 'win32') {
    const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v255-a02-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const store = createAccountStore({
      directory: dir,
      platform: 'win32',
      resolveInvocation: async () => ({ command: 'C:\\bin\\codebuddy.exe', args: [] })
    })
    const acct = await store.add('PS转义测试')
    const binDir = path.join(dir, 'node_modules', '@tencent-ai', 'codebuddy-code', 'bin')
    await mkdir(binDir, { recursive: true })
    await writeFile(path.join(binDir, 'codebuddy'), 'console.log("  2.185.0  ")')
    const shim = path.join(dir, 'codebuddy.cmd')
    await writeFile(shim, '@echo off\r\n')

    await store.prepareLogin({ cliPath: shim, proxyUrl: 'http://127.0.0.1:7897/\u2019;calc' }, acct.id)
    const acctDir = path.join(dir, acct.id)
    const ps1 = await readFile(path.join(acctDir, 'login.ps1'), 'utf8')
    assert.equal(ps1.includes('\u2019;calc'), false, '含 Unicode 弯引号的代理不得原样拼入单引号字符串')
    assert.ok(ps1.includes('FromBase64String('), '含 Unicode 弯引号的值应编码为 Base64 解码表达式')
    assert.ok(ps1.includes("2\\.185\\.0$"), 'cli.version 应经 trim 清洗后再拼入正则')
    const files = await readdir(acctDir)
    assert.equal(files.some((name) => name.endsWith('.tmp')), false, '原子替换后不得残留临时文件')
  }
})

test('A-03: diagnostics.sample 先脱敏后截断，杜绝跨 128 KiB 边界凭证泄露与大样本 ReDoS', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v255-a03-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createDiagnosticsStore({ directory: dir })
  const baseCall = { state: 'error', at: Date.now(), model: 'm', durationMs: 10, errorCode: 'CLI_ERROR' }

  // 构造横跨 128 KiB (131072) 切点的 Bearer Token 与多类高危凭证
  const padLen = 131060
  const boundarySecret = 'Bearer SUPER_SECRET_BOUNDARY_TOKEN_9876543210_ABCDEF'
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMTIzIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
  const payload =
    'A'.repeat(padLen) +
    boundarySecret +
    ' ' +
    'B'.repeat(20000) +
    ` jwt=${jwt} url=https://alice:topsecret@proxy.example.com:8080/path?api_key=QUERY_SECRET_XYZ` +
    ' secret=UNQUOTED_SECRET_VALUE' +
    ' -----BEGIN RSA PRIVATE KEY-----\nMIIE_FAKE_KEY_BODY\n-----END RSA PRIVATE KEY-----' +
    ' ' +
    'C'.repeat(140000)

  store.arm()
  const t0 = Date.now()
  await store.record(baseCall, payload)
  const elapsed = Date.now() - t0
  assert.ok(elapsed < 3000, `大样本脱敏应保持线性时间，实际耗时 ${elapsed}ms`)

  const detailed = await store.export(true)
  const sampleText = JSON.stringify(detailed.entries[0].sample)
  assert.equal(sampleText.includes('SUPER_SECRET_BOUNDARY_TOKEN'), false, '跨 128 KiB 边界的 Bearer Token 不得泄露')
  assert.equal(sampleText.includes('9876543210_ABCDEF'), false, '跨边界被劈开的半截 Token 也不得泄露')
  assert.equal(sampleText.includes('SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'), false, 'JWT 不得泄露')
  assert.equal(sampleText.includes('topsecret'), false, 'URL 内嵌密码不得泄露')
  assert.equal(sampleText.includes('QUERY_SECRET_XYZ'), false, 'URL query 敏感参数不得泄露')
  assert.equal(sampleText.includes('UNQUOTED_SECRET_VALUE'), false, '无引号 secret 键值不得泄露')
  assert.equal(sampleText.includes('MIIE_FAKE_KEY_BODY'), false, 'PEM 私钥不得泄露')
})

test('A-04: usage-store 防御未来时间戳清库，且跨 500 条并发压缩无磁盘双写', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v255-a04-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const now = Date.now()
  const store = createUsageStore({ directory: dir })
  await store.ready

  // 1. 正常历史记录 + 异常超前 365 天的未来记录
  store.record({ id: 'hist-1', at: now - 3600_000, model: 'm1', state: 'ok', inputTokens: 100, outputTokens: 20 })
  store.record({ id: 'hist-2', at: now - 1800_000, model: 'm1', state: 'ok', inputTokens: 100, outputTokens: 20 })
  store.record({ id: 'future-skew', at: now + 365 * 24 * 3600_000, model: 'm1', state: 'ok', inputTokens: 10, outputTokens: 5 })
  await store.flush()
  assert.equal(store.size, 3, '异常未来时间戳不得清空正常历史记录')

  // 2. 连续同步写入 505 条记录跨过 500 条 compactDisk 阈值，重载校验严格无重复双写
  const totalAdded = 505
  for (let i = 0; i < totalAdded; i++) {
    store.record({ id: `burst-${i}`, at: now - 5000 + i, model: 'm1', state: 'ok', inputTokens: 10, outputTokens: 5 })
  }
  await store.flush()

  const reloaded = createUsageStore({ directory: dir })
  await reloaded.ready
  assert.equal(reloaded.size, 3 + totalAdded, '跨 500 条并发压缩后重载记录数必须精确无双写')
  const rawLines = (await readFile(path.join(dir, 'usage-history.jsonl'), 'utf8')).trim().split('\n')
  assert.equal(rawLines.length, 3 + totalAdded, '磁盘 JSONL 行数不得出现重复记录')
})

test('A-05: cli-process 将活跃子进程跟踪提升为进程级单例并在 Windows exit 使用同步 taskkill 清树', async () => {
  const src = await readFile(path.join(ROOT, 'lib', 'shared', 'cli-process.js'), 'utf8')
  const moduleStart = src.indexOf('export function createCliProcessModule')
  assert.ok(src.indexOf('const activeChildren = new Set()') < moduleStart, 'activeChildren 必须为进程级单例')
  assert.ok(src.includes('execFileSync(taskkill'), 'Windows 退出钩子必须同步执行 taskkill 清理进程树')
})

test('A-06: resolveCli 拒绝 UNC 与非官方程序，ensureCli 优先 npm 且支持脚本 SHA-256 校验，拒绝非法 CLI Flag', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v255-a06-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  // 1. UNC 路径拒绝
  await assert.rejects(
    () => resolveCli({ cliPath: '\\\\evil-server\\share\\codebuddy.exe' }),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_PATH_INVALID'
  )

  // 2. 存在的非官方程序拒绝（POSIX 须置可执行位以免先被 X_OK 权限拦截）
  const fakeEvil = path.join(dir, 'not-codebuddy.exe')
  await writeFile(fakeEvil, 'stub')
  await chmod(fakeEvil, 0o755)
  await assert.rejects(
    () => resolveCli({ cliPath: fakeEvil }),
    (err) => err instanceof CodeBuddyCliError && err.code === 'CLI_PATH_INVALID'
  )

  // 3. ensureCli 优先走 npm 托管安装，不触发远端脚本下载
  let checks = 0
  let fetchCalled = false
  let npmCalled = false
  const npmRes = await ensureCli({}, {
    inspect: async () => { if (++checks === 1) throw new CodeBuddyCliError('CLI_NOT_FOUND', 'missing'); return { path: '/managed/cli', version: '2.185.0' } },
    findNpm: async () => '/usr/bin/npm',
    fetchImpl: async () => { fetchCalled = true; throw new Error('should not fetch when npm succeeds') },
    run: async (cmd) => { npmCalled = cmd === '/usr/bin/npm'; return { stdout: '' } }
  })
  assert.equal(npmRes.installed, true)
  assert.equal(npmCalled, true, '本机有 npm 时应优先走官方 npm 包安装')
  assert.equal(fetchCalled, false, 'npm 成功时不应拉取远端安装脚本')

  // 4. 无 npm 回退远端脚本时校验 installerSha256
  const body = '# official fallback script'
  const goodSha = createHash('sha256').update(body).digest('hex')
  const makeTrustedResponse = (url) => {
    const res = new Response(body)
    Object.defineProperty(res, 'url', { value: url })
    return res
  }
  await assert.rejects(
    () => ensureCli({}, {
      inspect: async () => { throw new CodeBuddyCliError('CLI_NOT_FOUND', 'missing') },
      findNpm: async () => null,
      fetchImpl: async (url) => makeTrustedResponse(url),
      installerSha256: '0'.repeat(64),
      run: async () => { throw new Error('must not run mismatched installer') }
    }),
    (err) => err.code === 'CLI_INSTALL_FAILED'
  )

  let scriptChecks = 0
  const okFallback = await ensureCli({}, {
    inspect: async () => { if (++scriptChecks === 1) throw new CodeBuddyCliError('CLI_NOT_FOUND', 'missing'); return { path: '/fallback/cli', version: '2.185.0' } },
    findNpm: async () => null,
    fetchImpl: async (url) => makeTrustedResponse(url),
    installerSha256: goodSha,
    run: async () => ({ stdout: '' })
  })
  assert.equal(okFallback.installed, true)

  // 5. allowRemoteScript: false 禁用脚本回退
  await assert.rejects(
    () => ensureCli({}, {
      inspect: async () => { throw new CodeBuddyCliError('CLI_NOT_FOUND', 'missing') },
      findNpm: async () => null,
      allowRemoteScript: false,
      fetchImpl: async () => { throw new Error('must not fetch when disabled') }
    }),
    (err) => err.code === 'CLI_INSTALL_FAILED'
  )

  // 6. shared region-index 与 CN / INTL 源码均具备安全 CLI 参数校验与工具名过滤
  const regionSrc = await readFile(path.join(ROOT, 'lib', 'shared', 'region-index.js'), 'utf8')
  assert.ok(regionSrc.includes('SAFE_CLI_MODEL_RE'), 'shared region-index 必须校验 selectedModel 防止 Flag 注入')
  assert.ok(regionSrc.includes('SAFE_CLI_EFFORT_RE'), 'shared region-index 必须校验 effort 防止 Flag 注入')
  assert.ok(regionSrc.includes('SAFE_TOOL_NAME_RE'), 'shared region-index 必须校验 tool.name 标识符')
  assert.ok(regionSrc.includes("'CLI_ARGUMENT_INVALID'"), 'shared region-index 必须对非法参数抛出 CLI_ARGUMENT_INVALID')
  for (const region of ['cn', 'intl']) {
    const src = await readFile(path.join(ROOT, 'lib', region, 'index.js'), 'utf8')
    assert.ok(src.includes('createRegionPlugin('), `${region} 必须复用 shared createRegionPlugin`)
  }
})

test('A-07: 前端账号概览锚点带区域后缀、/status 轮询带序号防回退与定时器统一托管', async () => {
  const client = await readFile(path.join(ROOT, 'lib', 'client.js'), 'utf8')
  assert.ok(client.includes('const targetId = `${target}-${region}`'), '账号概览点击跳转必须拼接区域后缀以匹配 DOM ID')
  assert.ok(client.includes('const statusSeqRef = React.useRef(0)'), '/status 轮询必须维护递增序号防止旧响应覆盖新状态')
  assert.ok(client.includes('statusSeqRef.current === seq'), '/status 回调必须校验序号一致性')
  assert.ok(client.includes('const scheduleTimer = React.useCallback((fn, ms) =>'), '延迟定时器必须经由 scheduleTimer 统一托管并在卸载清理')
  assert.ok(client.includes('const removed = await postAccounts({ action: \'remove\', id })'), 'cancelAdd 仅在后端删除成功后清理 UI 缓存')
})

test('A-08: release.mjs 改为白名单暂存与 CI 单一发布源，release.yml 精确上传版本包并加并发锁', async () => {
  const releaseScript = await readFile(path.join(ROOT, 'scripts', 'release.mjs'), 'utf8')
  assert.equal(releaseScript.includes("git(['add', '-A'])"), false, '严禁使用 git add -A 过度暂存')
  assert.ok(releaseScript.includes('isAllowedReleasePath'), '发布脚本必须使用白名单路径暂存')
  assert.ok(releaseScript.includes('--local-release'), '默认应交由 CI 创建 Release，本地直传须显式 --local-release')
  assert.ok(releaseScript.includes('AbortSignal.timeout(GITHUB_API_TIMEOUT_MS)'), 'GitHub API 请求必须设置超时')
  assert.ok(releaseScript.includes('--pack-destination'), 'npm pack 应直接输出至 releases 目录')

  const workflow = await readFile(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8')
  assert.ok(workflow.includes('concurrency:'), 'CI Release 工作流应配置 concurrency 防止并发冲突')
  assert.equal(workflow.includes('for f in releases/*.tgz'), false, 'CI 不得使用通配符上传 releases/*.tgz')
  assert.ok(workflow.includes('TGZ="releases/dsh-codebuddy-cli-${VERSION}.tgz"'), 'CI 必须精确上传当前版本包')

  // 对当前 package.json 版本做 dry-run 演练，确保完整链路无报错
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))
  const dry = spawnSync(process.execPath, ['scripts/release.mjs', pkg.version, '--dry-run'], {
    cwd: ROOT,
    encoding: 'utf8'
  })
  assert.equal(dry.status, 0, dry.stderr || dry.stdout)
  assert.ok(dry.stdout.includes('.github/workflows/release.yml'), '默认 dry-run 应提示由 CI 单一链路创建 Release')
})
