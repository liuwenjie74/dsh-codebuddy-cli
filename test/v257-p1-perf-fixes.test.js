import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createImagesModule } from '../lib/shared/images.js'
import { createRequestModule } from '../lib/shared/request.js'
import { redactText, buildRequestSample } from '../lib/shared/request-audit.js'
import { runJsonlChildProcess } from '../lib/shared/cli-image-process.js'
import { createDiagnosticsStore } from '../lib/cn/diagnostics.js'
import { CodeBuddyCliError } from '../lib/cn/cli-response.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// 提取前端 client.js 中的 createFeedbackKit() 便于直接单元测试脱敏引擎
async function loadFeedbackKit() {
  const src = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  const pathStart = src.indexOf('function redactUserPath(')
  const pathEnd = src.indexOf('async function copyText(', pathStart)
  assert.ok(pathStart > 0 && pathEnd > pathStart, '应能定位 redactUserPath')
  const start = src.indexOf('function createFeedbackKit(')
  assert.ok(start > 0, '应能定位 createFeedbackKit')
  // 截取到紧邻的 IssueFeedback 组件定义之前
  const end = src.indexOf('function IssueFeedback(', start)
  assert.ok(end > start, '应能定位 IssueFeedback 边界')
  const fnSrc = `${src.slice(pathStart, pathEnd)}\n${src.slice(start, end)}`
  const sandbox = {
    TextEncoder,
    Uint8Array,
    DataView,
    ArrayBuffer,
    crypto: globalThis.crypto,
    URL,
    Blob,
    JSON,
    Math,
    Date,
    Set,
    Map,
    Object,
    Array,
    Number,
    String,
    RegExp,
    Error
  }
  vm.createContext(sandbox)
  return vm.runInContext(`(() => { ${fnSrc}; return createFeedbackKit() })()`, sandbox)
}

test('B-13: 前端 useFormSnapshot 稳定回调、/status 摘要去重及大对象 useMemo 缓存', async () => {
  const client = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  assert.match(client, /function useFormSnapshot\(form\) \{\s*\/\/[^\n]*\n\s*const subscribe = React\.useCallback/u)
  assert.match(client, /const applyStatus = React\.useCallback\(\(next, etag = ''\) => \{/u)
  assert.match(client, /lastStatusJsonRef\.current/u)
  assert.match(client, /const logReportJson = React\.useMemo\(/u)
  assert.match(client, /const usageDerived = React\.useMemo\(/u)
  assert.match(client, /const localCandidatePreview = React\.useMemo\(/u)
  assert.match(client, /const redactedAttachments = React\.useMemo\(/u)
})

test('B-14: 前端 Toast 状态机完全收口，无绕过 showOk/showError/showInfo/clearNotice 的裸 setNotice 调用', async () => {
  const client = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  assert.equal(client.includes('toastDismissed'), false, '不应残留死状态 toastDismissed')
  const lines = client.split('\n')
  const rawSetNoticeLines = lines
    .map((line, idx) => ({ line, num: idx + 1 }))
    .filter(({ line }) => line.includes('setNotice(')
      && !line.includes('const showOk =')
      && !line.includes('const showError =')
      && !line.includes('const showInfo =')
      && !line.includes('const clearNotice ='))
  assert.deepEqual(rawSetNoticeLines, [], '所有 Toast 更新必须经由语义化辅助函数收口')
})

test('B-15: 前端外链统一经 SafeExternalLink 校验、路径 title 脱敏且 feedbackKit.redact 覆盖全量凭据模式', async () => {
  const client = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  assert.match(client, /function SafeExternalLink\(\{ href, style(?:, className)?, children \}\)/u)
  assert.match(client, /rel: 'noopener noreferrer'/u)
  assert.match(client, /h\(SafeExternalLink, \{ href: t\('toolCoverageUrl'\) \}/u)
  assert.equal(client.includes("title: status?.cliCheck?.path || ''"), false, '不得在 title 属性暴露完整未脱敏本机路径')

  const kit = await loadFeedbackKit()
  const sample = [
    'proxy=https://alice:s3cr3tPass@proxy.corp.local:8080/path?access_token=tok_xyz987&foo=1',
    'auth=Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==',
    'jwt=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEAtestkeydata\n-----END RSA PRIVATE KEY-----',
    'win=C:\\Users\\AliceSmith\\AppData\\Local\\dsh',
    'mac=/Users/AliceSmith/Library/Application Support/dsh',
    'linux=/home/bob_dev/.config/dsh'
  ].join('\n')
  const redacted = kit.redact(sample)
  for (const leak of ['alice:s3cr3tPass', 'tok_xyz987', 'QWxhZGRpbjpvcGVuIHNlc2FtZQ==', 'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U', 'MIIEpAIBAAKCAQEAtestkeydata', 'AliceSmith', 'bob_dev']) {
    assert.equal(redacted.includes(leak), false, `脱敏结果不应包含明文：${leak}`)
  }
  assert.ok(redacted.includes('[REDACTED]@'))
  assert.ok(redacted.includes('[REDACTED_JWT]'))
  assert.ok(redacted.includes('[REDACTED_PRIVATE_KEY]'))
  assert.ok(redacted.includes('C:\\Users\\<user>\\AppData'))
  assert.ok(redacted.includes('/Users/<user>/Library'))
  assert.ok(redacted.includes('/home/<user>/.config'))
})

test('B-16a: images.js countRetainedImageBlocks 精确计数且 prepareImages 复用附件缓存不重复读盘', async () => {
  const { countRetainedImageBlocks, prepareImages } = createImagesModule({ CodeBuddyCliError })
  const ref = { attachmentId: 'att-1', mediaType: 'image/png', bytes: 16, width: 100, height: 100 }
  const messages = [{
    role: 'user',
    content: [
      { type: 'image', attachment: ref, offloaded: true },
      { type: 'image', attachment: ref },
      { type: 'image', attachment: ref }
    ]
  }]
  assert.equal(countRetainedImageBlocks({ messages }), 2)
  let readCalls = 0
  const data = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
  const res = await prepareImages({ messages }, {
    supportsImages: true,
    attachments: {
      async readImageRequest() {
        readCalls += 1
        return { data, bytes: data.byteLength, mediaType: 'image/png', width: 100, height: 100 }
      }
    }
  })
  assert.equal(readCalls, 1)
  assert.equal(res.nativeImages.length, 2)
  assert.equal(res.diagnostics.imageCount, 2)
  assert.equal(res.diagnostics.offloadedImageCount, 1)
})

test('B-16b: request.js inlineImageDataUriStats 对深层共享 DAG 线性完成不触发指数遍历', () => {
  const { inlineImageDataUriStats } = createRequestModule({
    CodeBuddyCliError,
    modelSystemPrompt: 'sys',
    envelopeInstructions: 'inst',
    submissionRule: 'rule',
    promptLead: 'lead'
  })
  // 构造 28 层菱形 DAG：若存在 visited.delete(value) 会执行 2^28 次递归导致卡死
  let node = { text: 'data:image/png;base64,AAAA' }
  for (let i = 0; i < 28; i += 1) node = { left: node, right: node }
  const started = Date.now()
  const stats = inlineImageDataUriStats([{ role: 'user', content: node }])
  assert.equal(stats.inlineImageDataUriCount, 1)
  assert.ok(Date.now() - started < 500, 'DAG 遍历应在 500ms 内线性完成')
})

test('B-16c: request-audit.js 电话正则无 ReDoS 且 buildRequestSample 支持复用 precomputed 结果', () => {
  const started = Date.now()
  const out = redactText('prefix ' + '1 '.repeat(12000) + 'end')
  assert.ok(Date.now() - started < 500, '长数字串脱敏不应触发多项式回溯')
  assert.ok(out.includes('[REDACTED_NUMBER]'))

  const precomputed = {
    texts: ['WorkBuddy system prompt'],
    combined: 'WorkBuddy system prompt',
    identities: { total: 0, guarded: 0, uncovered: 0, names: [] }
  }
  const sample = buildRequestSample({ system: 'ignored', messages: [], rewrite: { enabled: true, hits: 1, residual: 0 }, precomputed })
  assert.equal(sample.systemSegments, 1)
  assert.equal(sample.text, 'WorkBuddy system prompt')
  assert.deepEqual(sample.identities, precomputed.identities)
})

test('B-16d: cli-image-process.js 游标切分多行 JSONL chunk 且支持数组分段 stdin 写入', async () => {
  const linesReceived = []
  let stdinPayload = ''
  const result = await runJsonlChildProcess({
    command: 'synthetic',
    args: [],
    input: ['{"part":1}', '{"part":2}\n'],
    timeoutMs: 5000,
    spawnImpl() {
      const child = new EventEmitter()
      child.stdin = new PassThrough()
      child.stdout = new PassThrough()
      child.stderr = new PassThrough()
      child.kill = () => {}
      child.stdin.on('data', (chunk) => { stdinPayload += chunk.toString('utf8') })
      child.stdin.on('finish', () => {
        queueMicrotask(() => {
          const bigChunk = Array.from({ length: 300 }, (_, i) => JSON.stringify({ n: i })).join('\n') + '\n'
          child.stdout.write(bigChunk)
          child.stdout.end()
          child.stderr.end()
          child.emit('close', 0, null)
        })
      })
      return child
    },
    trackChild() {},
    terminateProcess() {},
    CodeBuddyCliError,
    hooks: {
      onLine(line) { linesReceived.push(JSON.parse(line).n) },
      onClose(_info, ctrl) { ctrl.finish(undefined, 0) },
      onAbort(ctrl) { ctrl.finish(new CodeBuddyCliError('ABORTED', 'aborted')) },
      onTimeout(ctrl) { ctrl.finish(new CodeBuddyCliError('CLI_TIMEOUT', 'timeout')) },
      onFirstByteTimeout(ctrl) { ctrl.finish(new CodeBuddyCliError('CLI_TIMEOUT', 'fb')) },
      onStdoutOverflow(ctrl) { ctrl.finish(new CodeBuddyCliError('CLI_OUTPUT_TOO_LARGE', 'overflow')) },
      onSpawnError(err, ctrl) { ctrl.finish(err) },
      onFinish({ error }) { return error ? { error } : { payload: linesReceived.length } }
    }
  })
  assert.equal(result, 300)
  assert.equal(linesReceived[0], 0)
  assert.equal(linesReceived[299], 299)
  assert.equal(stdinPayload, '{"part":1}{"part":2}\n')
})

test('B-16e: diagnostics.js 支持防抖合并写盘并在 flush/export 时强制落盘', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-v257-diag-'))
  t.after(async () => {
    await rm(directory, { recursive: true, force: true })
  })
  const store = createDiagnosticsStore({ directory, flushDelayMs: 5000 })
  for (let i = 0; i < 10; i += 1) {
    await store.record({ id: `call-${i}`, state: 'success', model: 'm1', at: 1000 + i, durationMs: 12 })
  }
  // 防抖窗口未到且尚未 flush，此时磁盘上不应立即落盘
  await assert.rejects(() => readFile(path.join(directory, 'diagnostics.json'), 'utf8'), { code: 'ENOENT' })
  // export() 必须强制 flush 并持久化全部 10 条
  const report = await store.export()
  assert.equal(report.entries.length, 10)
  const disk = JSON.parse(await readFile(path.join(directory, 'diagnostics.json'), 'utf8'))
  assert.equal(disk.entries.length, 10)
})

test('B-17: 双区 imageBase64=false 按实际未卸载图片数返回 offloadImages，且消除重复校验与英文残留', async () => {
  const regionSrc = await readFile(path.join(ROOT, 'lib/shared/region-index.js'), 'utf8')
  assert.match(regionSrc, /offloadImages:\s*retainedImageCount/u)
  assert.equal(regionSrc.includes('The config directory must be an existing folder.'), false)
  assert.match(regionSrc, /recordCall\(\{[\s\S]*?state:\s*'success'[\s\S]*?processDiagnostics:\s*processResult\.processDiagnostics/u)
  assert.equal((regionSrc.match(/assertInlineImageDataUriBudget\(/gu) || []).length, 1, 'region-index 只应在汇总诊断时执行单次 assertInlineImageDataUriBudget 校验')
  for (const region of ['cn', 'intl']) {
    const idx = await readFile(path.join(ROOT, `lib/${region}/index.js`), 'utf8')
    assert.match(idx, /createRegionPlugin\(/u)
  }
})

test('B-18 & B-19: 前端无 isZh ? 硬编码文案、词表零候选死键且工程脚本全部加固', async () => {
  const client = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  assert.equal(client.includes('isZh ?'), false, 'lib/client.js 不应残留绕过词表的 isZh ? 硬编码文案')
  assert.match(client, /@locales-start:localeZh/u)
  assert.match(client, /@locales-end:guidanceEn/u)

  const localeCheck = spawnSync(process.execPath, ['scripts/check-locales.mjs'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(localeCheck.status, 0, localeCheck.stderr || localeCheck.stdout)
  assert.equal(localeCheck.stdout.includes('候选死键'), false, '词表应零候选死键：' + localeCheck.stdout)

  const syncVer = await readFile(path.join(ROOT, 'scripts/sync-version.mjs'), 'utf8')
  assert.match(syncVer, /ACCOUNT_CLI_VERIFIED_VERSIONS/u)
  assert.match(syncVer, /error\?\.code !== 'ENOENT'/u)

  const buildShared = await readFile(path.join(ROOT, 'scripts/client-build-shared.mjs'), 'utf8')
  assert.match(buildShared, /renameWithRetry/u)
  assert.match(buildShared, /@locales-start:/u)
  const buildLoc = await readFile(path.join(ROOT, 'scripts/build-client-locales.mjs'), 'utf8')
  assert.match(buildLoc, /writeFileAtomic/u)
  assert.match(buildLoc, /client-build-shared\.mjs/u)

  const checkLinks = await readFile(path.join(ROOT, 'scripts/check-links.mjs'), 'utf8')
  assert.match(checkLinks, /deriveRepoMarker/u)
  assert.match(checkLinks, /stripMarkdownCode/u)
  assert.equal(checkLinks.includes("const marker = 'https://github.com/liuwenjie74/dsh-codebuddy-cli/'"), false)
})
