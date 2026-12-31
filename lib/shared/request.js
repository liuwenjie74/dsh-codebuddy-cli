import { rewriteSystemScope, scanIdentities } from './prompt-rewrite.js'
import { buildRequestSample, systemScopeTexts } from './request-audit.js'

const MAX_REQUEST_BYTES = 12 * 1024 * 1024
const MAX_CLI_INPUT_BYTES = 20 * 1024 * 1024
const MAX_IMAGE_STREAM_BYTES = 24 * 1024 * 1024
export const MAX_INLINE_IMAGE_DATA_URI_CHARS = 32 * 1024
export const HISTORY_TRIM_STEP = 8
const IMAGE_PLACEHOLDER_RE = /^\[(?:CLI image \d+[; (][^\r\n]*native image[^\r\n]*|DSH image [^\r\n;]+; \d+x\d+; offloaded by DSH[^\r\n]*|Earlier DSH image \(\d+x\d+\) was offloaded[^\r\n]*)\]$/u

function isImagePlaceholderText(text) {
  return typeof text === 'string' && text.startsWith('[') && IMAGE_PLACEHOLDER_RE.test(text)
}

function trimMarker(omitted, total) {
  return `\n\n[...truncated ${omitted} chars; original ${total} chars; re-run the tool if full output is needed...]\n\n`
}

function truncateToolText(text, maxChars) {
  if (typeof text !== 'string' || text.length <= maxChars) return { text, trimmedChars: 0 }
  const reserve = trimMarker(text.length, text.length).length
  let candidate
  if (maxChars <= reserve + 16) {
    candidate = `[...truncated; original ${text.length} chars; re-run tool...]`
  } else {
    const budget = maxChars - reserve
    let headEnd = Math.ceil(budget * 0.7)
    let tailStart = text.length - (budget - headEnd)
    // 避开 UTF-16 高低代理对，防止切点产生孤立代理码元
    if (headEnd > 0) {
      const code = text.charCodeAt(headEnd - 1)
      if (code >= 0xd800 && code <= 0xdbff) headEnd -= 1
    }
    if (tailStart < text.length) {
      const code = text.charCodeAt(tailStart)
      if (code >= 0xdc00 && code <= 0xdfff) tailStart += 1
    }
    if (tailStart < headEnd) tailStart = headEnd
    const omitted = tailStart - headEnd
    candidate = `${text.slice(0, headEnd)}${trimMarker(omitted, text.length)}${text.slice(tailStart)}`
  }
  if (candidate.length >= text.length) return { text, trimmedChars: 0 }
  return { text: candidate, trimmedChars: text.length - candidate.length }
}

/**
 * 对超出保留窗口的历史 tool 文本执行 KV Cache 友好型阶梯裁剪（不原地修改入参，跳过图片占位块）。
 */
export function trimHistoricalToolResults(messages, opts = {}) {
  if (!Array.isArray(messages) || messages.length === 0 || opts?.enabled === false) {
    return { messages, trimmedToolMessages: 0, trimmedChars: 0, cutoff: 0 }
  }
  const keepRecent = Number.isSafeInteger(opts.keepRecent) && opts.keepRecent >= 0 ? opts.keepRecent : 12
  const maxChars = Number.isSafeInteger(opts.maxChars) && opts.maxChars > 0 ? opts.maxChars : 2000
  const step = Number.isSafeInteger(opts.step) && opts.step >= 1 ? opts.step : HISTORY_TRIM_STEP
  const rawCutoff = messages.length - keepRecent
  // 按固定步长向下对齐裁剪边界，确保连续多轮历史前缀字节恒等以保护上游 Prompt Cache
  const cutoff = rawCutoff > 0 ? Math.floor(rawCutoff / step) * step : 0
  if (cutoff <= 0) {
    return { messages, trimmedToolMessages: 0, trimmedChars: 0, cutoff: 0 }
  }

  let nextMessages = null
  let trimmedToolMessages = 0
  let trimmedChars = 0

  for (let i = 0; i < cutoff; i += 1) {
    const message = messages[i]
    if (!message || message.role !== 'tool') continue
    if (typeof message.content === 'string') {
      if (isImagePlaceholderText(message.content) || message.content.length <= maxChars) continue
      const res = truncateToolText(message.content, maxChars)
      if (res.trimmedChars <= 0) continue
      if (!nextMessages) nextMessages = messages.slice()
      nextMessages[i] = { ...message, content: res.text }
      trimmedToolMessages += 1
      trimmedChars += res.trimmedChars
    } else if (Array.isArray(message.content)) {
      let nextContent = null
      let msgSaved = 0
      for (let j = 0; j < message.content.length; j += 1) {
        const block = message.content[j]
        if (!block || block.type !== 'text' || typeof block.text !== 'string') continue
        if (isImagePlaceholderText(block.text) || block.text.length <= maxChars) continue
        const res = truncateToolText(block.text, maxChars)
        if (res.trimmedChars <= 0) continue
        if (!nextContent) nextContent = message.content.slice()
        nextContent[j] = { ...block, text: res.text }
        msgSaved += res.trimmedChars
      }
      if (nextContent) {
        if (!nextMessages) nextMessages = messages.slice()
        nextMessages[i] = { ...message, content: nextContent }
        trimmedToolMessages += 1
        trimmedChars += msgSaved
      }
    }
  }

  return { messages: nextMessages ?? messages, trimmedToolMessages, trimmedChars, cutoff }
}
// 支持 RFC 2397 MIME 参数（如 ;charset=utf-8;base64,）与换行折行 Base64 载荷，防止绕过 32 KiB 预算且不跨空格误吞后续文本
const inlineImageDataUriPattern = /data:image\/[a-z0-9.+-]{1,64}(?:;[a-z0-9._-]{1,32}=[a-z0-9._+-]{1,64}){0,4};base64,[A-Za-z0-9+/]+(?:\r?\n[A-Za-z0-9+/]+)*={0,2}/giu

export function createRequestModule({
  CodeBuddyCliError,
  modelSystemPrompt,
  envelopeInstructions,
  submissionRule,
  promptLead,
  imageUnsupportedMessage = '图片尚未通过附件服务转换，不能把附件引用作为文字图片发送。',
  regionLabelPrefix = '',
  cliStageLabel = 'CLI 编码输入',
  imageStageLabel = cliStageLabel,
  assertDataUriInMakeRequest = false,
  includeCliInputBytesOnEnvelopeOverflow = false
}) {
  function inlineImageDataUriStats(messages = [], system = undefined) {
    let count = 0, characters = 0
    const visited = new WeakSet()
    const inspect = (value) => {
      if (typeof value === 'string') {
        if (value.length < 22 || !/data:image\//iu.test(value)) return
        inlineImageDataUriPattern.lastIndex = 0
        for (const match of value.matchAll(inlineImageDataUriPattern)) {
          count += 1
          characters += match[0].length
        }
      } else if (Array.isArray(value) || (value && typeof value === 'object')) {
        if (visited.has(value)) return
        visited.add(value)
        for (const item of Array.isArray(value) ? value : Object.values(value)) inspect(item)
        // 不删除 visited 记录：共享引用只统计一次，避免 DAG 结构触发指数级重复遍历
      }
    }
    if (system !== undefined) inspect(system)
    for (const message of Array.isArray(messages) ? messages : []) {
      inspect(message?.content)
      if (message?.reasoning !== undefined) inspect(message.reasoning)
      if (message?.toolCalls !== undefined) inspect(message.toolCalls)
    }
    return { inlineImageDataUriCount: count, inlineImageDataUriChars: characters }
  }

  function assertInlineImageDataUriBudget(diagnostics) {
    if ((diagnostics?.inlineImageDataUriChars ?? 0) > MAX_INLINE_IMAGE_DATA_URI_CHARS) {
      throw new CodeBuddyCliError('IMAGE_DATA_URI_TOO_LARGE',
        '历史中有超过 32,768 个字符的内联图片 data URI。插件未提交本轮模型请求；请通过 DSH 图片附件重新上传，或新建对话并保留必要摘要。')
    }
  }

  function requestSizeError(stage, bytes, limit, extra = {}, descriptionOverride) {
    const description = descriptionOverride ?? (stage === 'envelope' ? '文字请求封装' : cliStageLabel)
    const error = new CodeBuddyCliError('REQUEST_TOO_LARGE',
      `${description}为 ${bytes} 字节，超过${regionLabelPrefix}本地 ${limit / 1024 / 1024} MiB 上限；本次未启动模型调用。图片卸载不压缩文字历史，请保留原对话，在新对话中提供必要摘要，或查看配置页的尺寸分解。`)
    error.requestDiagnostics = { ...extra, requestLimitStage: stage, requestBytes: bytes, requestLimitBytes: limit }
    return error
  }

  function assertCliInputBudget(input) {
    const cliInputBytes = Buffer.byteLength(input)
    if (cliInputBytes > MAX_CLI_INPUT_BYTES) {
      throw requestSizeError('cli-input', cliInputBytes, MAX_CLI_INPUT_BYTES, { cliInputBytes })
    }
    return { cliInputBytes }
  }

  function serializeMessage(message) {
    if (!message || typeof message !== 'object') return { role: 'unknown', content: String(message) }
    const result = { role: String(message.role ?? 'unknown') }
    for (const key of ['id', 'name', 'toolCallId', 'toolName', 'toolCalls', 'reasoning', 'content']) {
      if (message[key] !== undefined) result[key] = message[key]
    }
    if (message.role === 'tool' && typeof message.isError === 'boolean') result.isError = message.isError
    if (Array.isArray(message.content) && message.content.some((block) => block?.type === 'image')) {
      throw new CodeBuddyCliError('IMAGE_UNSUPPORTED', imageUnsupportedMessage)
    }
    return result
  }

  function makeRequest(options, tools, responseSchema, imageDataUri = undefined) {
    const safeTools = Array.isArray(tools) ? tools : []
    const envelope = {
      protocol: 'dsh-codebuddy-model/v1',
      instructions: envelopeInstructions,
      system: options.system ?? null,
      tools: safeTools,
      ...(responseSchema ? { responseSchema } : {}),
      messages: (options.messages ?? []).map(serializeMessage),
      submission: {
        nativeTool: 'StructuredOutput',
        rule: submissionRule,
        shape: { text: '给用户的回复；需要等待工具结果时可以为空', toolCalls: [] },
        toolRequestShape: { name: 'tools 中的精确 name（此处是数据字段，不是原生工具调用）', arguments: {} }
      }
    }
    // 仅在调用方显式启用 historyTrim.enabled === true 时执行裁剪，确保既有直调 makeRequest() 的单测零破坏
    const trimResult = options?.historyTrim?.enabled === true
      ? trimHistoricalToolResults(envelope.messages, options.historyTrim)
      : { messages: envelope.messages, trimmedToolMessages: 0, trimmedChars: 0, cutoff: 0 }
    envelope.messages = trimResult.messages
    const rewriteAudit = { enabled: options?.rewriteClientNames === true, hits: 0, residual: 0 }
    let systemScopePrecomputed
    if (rewriteAudit.enabled) {
      const applied = rewriteSystemScope(envelope)
      envelope.system = applied.system
      envelope.messages = applied.messages
      rewriteAudit.hits = applied.hits
      const texts = systemScopeTexts(envelope.system, envelope.messages)
      const combined = texts.join('\n\n---\n\n')
      const audit = scanIdentities(combined)
      rewriteAudit.residual = audit.uncovered
      systemScopePrecomputed = { texts, combined, identities: audit }
    }
    const serialized = {}
    for (const [key, val] of Object.entries(envelope)) {
      if (val !== undefined) {
        let encoded
        try { encoded = JSON.stringify(val) } catch {
          throw new CodeBuddyCliError('REQUEST_INVALID', '请求内容包含无法序列化的数据结构，已阻止发送。')
        }
        if (encoded !== undefined) serialized[key] = encoded
      }
    }
    const envelopeJson = `{${Object.entries(serialized).map(([key, val]) => `${JSON.stringify(key)}:${val}`).join(',')}}`
    const prompt = `${promptLead}\n\n${envelopeJson}`
    const promptBytes = Buffer.byteLength(prompt)
    imageDataUri ??= inlineImageDataUriStats(envelope.messages, envelope.system)
    if (assertDataUriInMakeRequest) assertInlineImageDataUriBudget(imageDataUri)
    const diagnostics = {
      promptBytes,
      systemBytes: Buffer.byteLength(serialized.system ?? 'null'),
      messagesBytes: Buffer.byteLength(serialized.messages ?? '[]'),
      toolsBytes: serialized.tools ? Buffer.byteLength(serialized.tools) : 0,
      schemaBytes: Object.hasOwn(envelope, 'responseSchema') ? Buffer.byteLength(serialized.responseSchema ?? 'null') : 0,
      messageCount: envelope.messages.length,
      toolCount: safeTools.length,
      ...(trimResult.trimmedToolMessages > 0 ? { trimmedToolMessages: trimResult.trimmedToolMessages } : {}),
      ...(trimResult.trimmedChars > 0 ? { trimmedChars: trimResult.trimmedChars } : {}),
      ...imageDataUri
    }
    diagnostics.envelopeOverheadBytes = promptBytes - diagnostics.systemBytes - diagnostics.messagesBytes - diagnostics.toolsBytes - diagnostics.schemaBytes
    if (promptBytes > MAX_REQUEST_BYTES) {
      throw requestSizeError('envelope', promptBytes, MAX_REQUEST_BYTES, {
        ...diagnostics,
        ...(includeCliInputBytesOnEnvelopeOverflow ? { cliInputBytes: promptBytes } : {})
      })
    }
    if (options?.captureRequestSamples === true && !systemScopePrecomputed) {
      // 关闭改写但开启样本采集时，先扫描系统提示词确保样本中的 rewrite.residual 与 identities.uncovered 一致
      const texts = systemScopeTexts(envelope.system, envelope.messages)
      const combined = texts.join('\n\n---\n\n')
      const audit = scanIdentities(combined)
      rewriteAudit.residual = audit.uncovered
      systemScopePrecomputed = { texts, combined, identities: audit }
    }
    const requestSample = options?.captureRequestSamples === true
      ? buildRequestSample({ system: envelope.system, messages: envelope.messages, rewrite: rewriteAudit, precomputed: systemScopePrecomputed })
      : undefined
    return { prompt, diagnostics, rewrite: rewriteAudit, ...(requestSample ? { requestSample } : {}) }
  }

  function makeImageStreamInput(prompt, nativeImages) {
    if (typeof prompt !== 'string' || !Array.isArray(nativeImages) || nativeImages.length === 0) {
      throw new CodeBuddyCliError('CLI_STREAM_INPUT_INVALID', '图片请求缺少有效提示或原生图片内容。')
    }
    // 按段构造有序 JSONL 片段数组，避免一次性拼接最大 24 MiB 连续大字符串，直连 cli-image-process 的 drain 背压泵
    const chunks = [
      '{"type":"user","session_id":"","parent_tool_use_id":null,"message":{"role":"user","content":[{"type":"text","text":',
      JSON.stringify(prompt),
      '}'
    ]
    for (const img of nativeImages) {
      chunks.push(',', JSON.stringify(img))
    }
    chunks.push(']}}\n')
    let bytes = 0
    for (const part of chunks) bytes += Buffer.byteLength(part)
    if (bytes > MAX_IMAGE_STREAM_BYTES) {
      throw requestSizeError('cli-input', bytes, MAX_IMAGE_STREAM_BYTES, { cliInputBytes: bytes, streamInputBytes: bytes }, imageStageLabel)
    }
    let joinedInput
    return {
      chunks,
      bytes,
      get input() {
        return (joinedInput ??= chunks.join(''))
      }
    }
  }

  return {
    MAX_INLINE_IMAGE_DATA_URI_CHARS,
    MODEL_SYSTEM_PROMPT: modelSystemPrompt,
    inlineImageDataUriStats,
    assertInlineImageDataUriBudget,
    assertCliInputBudget,
    makeRequest,
    makeImageStreamInput
  }
}
