// Bounded, redacted request samples taken from the system scope only.
//
// Why this exists: the identity rewrite table in prompt-rewrite.js was derived
// statically -- the plugin source never contained the original strings -- so
// until a real makeRequest() output is captured there is no evidence of what
// upstream actually receives. Capture is opt-in (default off), contains the
// system scope only, and never includes user / assistant / tool messages.
//
// Boundary: the wrapped CLI writes its own identity block inside its OAuth
// branch, which never passes through this plugin. No sample can capture that
// text. All this module can audit is the plugin-visible system scope, so callers
// must not describe the two as equivalent.

import { scanIdentities } from './prompt-rewrite.js'
import { redactPemPrivateKeys } from './diagnostics.js'

const MAX_SAMPLE_BYTES = 64 * 1024
const MAX_TEXT_CHARS = 32 * 1024

// Ordered most specific first: a data URI is masked before the generic base64
// rule can split it, and keys are masked before the long-blob rule can eat them.
const REDACTIONS = [
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/gu, '[REDACTED_KEY]'],
  [/\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/gu, '[REDACTED_KEY]'],
  [/\bBearer\s+[A-Za-z0-9._~:+/=-]{8,}/giu, 'Bearer [REDACTED]'],
  [/\bBasic\s+[A-Za-z0-9+/]{8,}={0,2}/giu, 'Basic [REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu, '[REDACTED_JWT]'],
  [/((?:https?|socks5h?|socks4a?|ftp|wss?):\/\/)([^/\s:@"'<>]{1,128}(?::[^/\s@"'<>]{1,256})?)@/giu, '$1[REDACTED]@'],
  [/([?&](?:access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|token|secret|password|passwd|auth|signature|sig)=)[^&\s"'<>]+/giu, '$1[REDACTED]'],
  [/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/giu, '[REDACTED_DATA_URI]'],
  // 补齐与 diagnostics.js 对齐的 KV/JSON 敏感键名脱敏（含转义引号），跳过已由前置规则脱敏的 Bearer/Basic/[REDACTED*] 占位符
  [/((?:\\?["']?(?:access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|x-refresh-token|x-access-token|x-api-key|authorization|client[_-]?secret|private[_-]?key|session[_-]?token|id[_-]?token|password|secret)\\?["']?)\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|\[REDACTED)(?:\\"(?:[^"\\\r\n]|\\(?!").)*\\"|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|[^\s,;"'}\]]+)/giu, '$1"[REDACTED]"'],
  // 否定字符类边界避免吞掉相邻前缀或留下尾部 '=' 填充，同时允许前导 '='（如 token=<base64>）
  [/(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{64,}={0,2}(?![A-Za-z0-9+/=])/gu, '[REDACTED_BLOB]'],
  // 负向后行杜绝无 '@' 长串在 [\w.+-]+ 上的 O(n^2) 回溯
  [/(?<![\w.+-])[\w.+-]{1,128}@[\w-]{1,64}(?:\.[\w-]{1,64})+/gu, '[REDACTED_EMAIL]'],
  [/\+?\d(?:[\s-]?\d){8,}/gu, '[REDACTED_NUMBER]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu, '[REDACTED_ID]']
]

// Masks the patterns above and truncates, in that order, so a truncated tail can
// never leak the part that the size cap cut off mid-secret.
export function redactText(text) {
  if (typeof text !== 'string' || text.length === 0) return ''
  let output = text.includes('PRIVATE KEY') ? redactPemPrivateKeys(text, { allowUnclosed: true }) : text
  for (const [pattern, replacement] of REDACTIONS) {
    pattern.lastIndex = 0
    output = output.replace(pattern, replacement)
  }
  if (output.length > MAX_TEXT_CHARS) {
    let cut = MAX_TEXT_CHARS
    // 回退高代理码元，避免切出孤立 UTF-16 代理对
    if (cut > 0) {
      const code = output.charCodeAt(cut - 1)
      if (code >= 0xd800 && code <= 0xdbff) cut -= 1
    }
    const dropped = output.length - cut
    output = output.slice(0, cut) + `\n…[truncated ${dropped} chars]`
  }
  return output
}

function collectTexts(content, texts) {
  if (typeof content === 'string') {
    texts.push(content)
    return
  }
  if (!Array.isArray(content)) return
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') texts.push(block.text)
  }
}

// System scope only: envelope.system plus messages whose role is exactly
// `system`. Everything else stays out of the sample by construction.
export function systemScopeTexts(system, messages) {
  const texts = []
  if (Array.isArray(system)) collectTexts(system, texts)
  else if (typeof system === 'string') texts.push(system)
  for (const message of Array.isArray(messages) ? messages : []) {
    if (message && (message.role === 'system' || message.role === 'developer')) collectTexts(message.content, texts)
  }
  return texts
}

// Produces the on-disk sample. `rewrite` is whatever request.js measured for
// this very request, so the sample records both the residual audit and the
// rewrite counters that produced it.
export function buildRequestSample({ system, messages, rewrite, precomputed } = {}) {
  const texts = precomputed?.texts ?? systemScopeTexts(system, messages)
  const combined = precomputed?.combined ?? texts.join('\n\n---\n\n')
  let body = redactText(combined)
  let bytes = Buffer.byteLength(body)
  if (bytes > MAX_SAMPLE_BYTES) {
    const suffix = `\n…[truncated at ${MAX_SAMPLE_BYTES} bytes]`
    const budget = Math.max(0, MAX_SAMPLE_BYTES - Buffer.byteLength(suffix))
    // Byte cap on multi-byte text: shrink by characters until it fits with suffix.
    while (body.length > 0 && bytes > budget) {
      let nextLen = Math.floor(body.length * 0.9)
      // 避免切点落在 UTF-16 高低代理对中间产生孤立代理码元
      if (nextLen > 0) {
        const code = body.charCodeAt(nextLen - 1)
        if (code >= 0xd800 && code <= 0xdbff) nextLen -= 1
      }
      body = body.slice(0, nextLen)
      bytes = Buffer.byteLength(body)
    }
    body = `${body}${suffix}`
    bytes = Buffer.byteLength(body)
  }
  const identities = precomputed?.identities ?? scanIdentities(combined)
  return {
    schemaVersion: 1,
    scope: 'system',
    includesUserContent: false,
    systemSegments: texts.length,
    rewrite: {
      enabled: rewrite?.enabled === true,
      hits: Number(rewrite?.hits) || 0,
      residual: Number(rewrite?.residual) || 0
    },
    identities,
    bytes,
    text: body
  }
}
