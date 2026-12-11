// 双区与样本审计共享的凭据/密钥脱敏单一事实源：
// 所有正则均限制为线性无回溯模式，并采用 O(N) 单趟扫描处理 PEM 私钥块，杜绝大样本 ReDoS。

const PEM_BEGIN_RE = /^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/u
const PEM_END_RE = /^-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----/u

/**
 * 严格 O(N) 单趟扫描脱敏 PEM 私钥块（含可选未闭合头/尾），彻底消除重复 BEGIN 导致的 O(N^2) 回溯。
 */
export function redactPemPrivateKeys(text, { allowUnclosed = true } = {}) {
  if (typeof text !== 'string' || !text.includes('PRIVATE KEY')) return text
  const parts = []
  let cursor = 0
  let firstBeginHandled = false
  // 若文本开头存在无对应私钥 BEGIN 的残余 END 私钥尾块，先跳过非私钥 END 块再脱敏至私钥 END 结束
  if (allowUnclosed) {
    let firstPrivateBegin = -1
    let scanBegin = 0
    while (scanBegin < text.length) {
      const idx = text.indexOf('-----BEGIN ', scanBegin)
      if (idx === -1) break
      if (PEM_BEGIN_RE.test(text.slice(idx, idx + 72))) {
        firstPrivateBegin = idx
        break
      }
      scanBegin = idx + 11
    }
    let searchEndFrom = 0
    while (searchEndFrom < text.length) {
      const firstEnd = text.indexOf('-----END ', searchEndFrom)
      if (firstEnd === -1 || (firstPrivateBegin !== -1 && firstEnd >= firstPrivateBegin)) break
      const mEnd = PEM_END_RE.exec(text.slice(firstEnd, firstEnd + 70))
      if (mEnd) {
        parts.push('[REDACTED_PRIVATE_KEY]')
        cursor = firstEnd + mEnd[0].length
        // 即使文本恰好在此孤立尾块处结束（无尾随换行），也需标记已命中以确保返回脱敏文本
        firstBeginHandled = true
        break
      }
      searchEndFrom = firstEnd + 9
    }
  }
  while (cursor < text.length) {
    const beginIdx = text.indexOf('-----BEGIN ', cursor)
    if (beginIdx === -1) {
      parts.push(text.slice(cursor))
      break
    }
    const mBegin = PEM_BEGIN_RE.exec(text.slice(beginIdx, beginIdx + 72))
    if (!mBegin) {
      parts.push(text.slice(cursor, beginIdx + 11))
      cursor = beginIdx + 11
      continue
    }
    parts.push(text.slice(cursor, beginIdx))
    let searchFrom = beginIdx + mBegin[0].length
    let matchedEndAfter = -1
    while (searchFrom < text.length) {
      const endIdx = text.indexOf('-----END ', searchFrom)
      if (endIdx === -1) break
      const mEnd = PEM_END_RE.exec(text.slice(endIdx, endIdx + 70))
      if (mEnd) {
        matchedEndAfter = endIdx + mEnd[0].length
        break
      }
      searchFrom = endIdx + 9
    }
    if (matchedEndAfter !== -1) {
      parts.push('[REDACTED_PRIVATE_KEY]')
      cursor = matchedEndAfter
      firstBeginHandled = true
    } else if (allowUnclosed) {
      parts.push('[REDACTED_PRIVATE_KEY]')
      cursor = text.length
      firstBeginHandled = true
    } else {
      // 不脱敏未闭合块时后续已不存在任何合法 END，直接拼接余下原文并在 O(N) 内结束
      parts.push(text.slice(beginIdx))
      cursor = text.length
      break
    }
  }
  return firstBeginHandled || parts.length > 1 ? parts.join('') : text
}

// 支持 RFC 2397 可选 MIME 参数（如 ;charset=utf-8;base64,）及 RFC 2045 折行多行 Base64 的 Data URI 脱敏正则
const DATA_URI_RE = /data:[a-z0-9.+-]{1,32}\/[a-z0-9.+-]{1,64}(?:;[a-z0-9._-]{1,32}=[a-z0-9._+-]{1,64}){0,4};base64,[A-Za-z0-9+/]+(?:\r?\n[A-Za-z0-9+/]+)*={0,2}/giu
const CLOUD_KEY_RE = /\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/gu
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu
const URL_CRED_RE = /\b((?:https?|socks5h?|socks4a?|ftp|wss?):\/\/)([^/\s:@"'<>]{1,128}(?::[^/\s@"'<>]{1,256})?)@/giu
const QUERY_SECRET_RE = /([?&](?:access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|token|secret|password|passwd|auth|signature|sig)=)[^&\s"'<>]+/giu
// 覆盖无引号多词 Authorization 认证头（如 Authorization: Token <secret> / ApiKey <secret>），跳过已脱敏占位符
const AUTH_HEADER_KV_RE = /((?:\\?["']?authorization\\?["']?)\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|"?\[REDACTED)(?:[A-Za-z][A-Za-z0-9._-]{0,23}[ \t]+)[^\s,;"'}\]]+/giu
// 兼容普通 JSON 与转义 JSON（\"access_token\":\"...\"），并覆盖协议请求头、密钥键名、单引号转义及截断未闭合引号值；跳过已脱敏占位符
const KV_SECRET_RE = /((?:\\?["']?(?:access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|x-refresh-token|x-access-token|x-api-key|authorization|client[_-]?secret|private[_-]?key|session[_-]?token|id[_-]?token|password|secret)\\?["']?)\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|"?\[REDACTED)(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|[^\s,;"'}\]]+)/giu

const PREFIX_KEY_8_RE = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/gu
const PREFIX_KEY_12_RE = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}/gu
const BEARER_STRICT_RE = /\bBearer\s+[A-Za-z0-9._~:+/=-]{8,}/giu
const BEARER_LOOSE_RE = /\b(Bearer\s+)[A-Za-z0-9._~:+/-]+=*/giu
const BASIC_STRICT_RE = /\bBasic\s+[A-Za-z0-9+/]{8,}={0,2}/giu
const BASIC_LOOSE_RE = /\b(Basic\s+)[A-Za-z0-9+/]+=*/giu

/**
 * 统一执行通用凭据/密钥/JWT/Data URI/KV 敏感字段脱敏。
 * mode = 'sample' 用于诊断原始响应样本；mode = 'audit' 用于请求审计样本（后续会追加邮箱/号码/UUID/长串规则）。
 */
export function redactCommonSecrets(text, { mode = 'sample' } = {}) {
  if (typeof text !== 'string' || !text) return text
  let output = text
  if (output.includes('PRIVATE KEY')) {
    output = redactPemPrivateKeys(output, { allowUnclosed: true })
  }
  if (mode === 'audit') {
    output = output
      .replace(PREFIX_KEY_8_RE, '[REDACTED_KEY]')
      .replace(CLOUD_KEY_RE, '[REDACTED_KEY]')
      .replace(BEARER_STRICT_RE, 'Bearer [REDACTED]')
      .replace(BASIC_STRICT_RE, 'Basic [REDACTED]')
  } else {
    output = output
      .replace(BEARER_LOOSE_RE, '$1[REDACTED]')
      .replace(BASIC_LOOSE_RE, '$1[REDACTED]')
      .replace(PREFIX_KEY_12_RE, '[REDACTED_KEY]')
      .replace(CLOUD_KEY_RE, '[REDACTED_KEY]')
  }
  if (output.includes('eyJ')) output = output.replace(JWT_RE, '[REDACTED_JWT]')
  if (output.includes('://')) output = output.replace(URL_CRED_RE, '$1[REDACTED]@')
  if (output.includes('=') && (output.includes('?') || output.includes('&'))) {
    output = output.replace(QUERY_SECRET_RE, '$1[REDACTED]')
  }
  if (/;base64,/iu.test(output)) output = output.replace(DATA_URI_RE, '[REDACTED_DATA_URI]')
  return output
    .replace(AUTH_HEADER_KV_RE, '$1"[REDACTED]"')
    .replace(KV_SECRET_RE, '$1"[REDACTED]"')
}
