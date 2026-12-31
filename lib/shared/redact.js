// 双区与样本审计共享的凭据/密钥脱敏单一事实源：
// 所有正则均限制为线性无回溯模式，并采用 O(N) 单趟扫描处理 PEM 私钥块，杜绝大样本 ReDoS。

const PEM_BEGIN_RE = /^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/u
const PEM_END_RE = /^-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----/u

/**
 * 严格 O(N) 单趟扫描脱敏 PEM 私钥块（含可选未闭合头/尾），彻底消除重复 BEGIN 导致的 O(N^2) 回溯。
 */
export function redactPemPrivateKeys(text, { allowUnclosed = true, unclosedPlaceholder = '[REDACTED_PRIVATE_KEY]' } = {}) {
  if (typeof text !== 'string' || !text.includes('PRIVATE KEY')) return text
  const findNextPrivateBegin = (fromIndex) => {
    let scan = fromIndex
    while (scan < text.length) {
      const idx = text.indexOf('-----BEGIN ', scan)
      if (idx === -1) return null
      const mBegin = PEM_BEGIN_RE.exec(text.slice(idx, idx + 72))
      if (mBegin) return { index: idx, length: mBegin[0].length }
      scan = idx + 11
    }
    return null
  }
  const parts = []
  let cursor = 0
  let firstBeginHandled = false
  while (cursor < text.length) {
    const nextBegin = findNextPrivateBegin(cursor)
    const limit = nextBegin ? nextBegin.index : text.length
    // 若 allowUnclosed 为真，持续消费到达下一个合法私钥 BEGIN 之前的全部孤立 END 私钥尾块，杜绝多段残片漏网
    if (allowUnclosed) {
      let searchEndFrom = cursor
      while (searchEndFrom < limit) {
        const endIdx = text.indexOf('-----END ', searchEndFrom)
        if (endIdx === -1 || endIdx >= limit) break
        const mEnd = PEM_END_RE.exec(text.slice(endIdx, endIdx + 70))
        if (mEnd) {
          parts.push('[REDACTED_PRIVATE_KEY]')
          cursor = endIdx + mEnd[0].length
          firstBeginHandled = true
          searchEndFrom = cursor
          continue
        }
        searchEndFrom = endIdx + 9
      }
    }
    if (!nextBegin) {
      parts.push(text.slice(cursor))
      break
    }
    parts.push(text.slice(cursor, nextBegin.index))
    let searchFrom = nextBegin.index + nextBegin.length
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
      parts.push(unclosedPlaceholder)
      cursor = text.length
      firstBeginHandled = true
    } else {
      // 不脱敏未闭合块时后续已不存在任何合法 END，直接拼接余下原文并在 O(N) 内结束
      parts.push(text.slice(nextBegin.index))
      cursor = text.length
      break
    }
  }
  return firstBeginHandled || parts.length > 1 ? parts.join('') : text
}

// 支持 RFC 2397 可选 MIME 参数（如 ;charset=utf-8;base64,）及 RFC 2045 折行多行 Base64 的 Data URI 脱敏正则
const DATA_URI_RE = /data:[a-z0-9.+-]{1,32}\/[a-z0-9.+-]{1,64}(?:;[a-z0-9._-]{1,32}=[a-z0-9._+-]{1,64}){0,4};base64,[A-Za-z0-9+/]+(?:\r?\n[A-Za-z0-9+/]+)*={0,2}/giu
const CLOUD_KEY_RE = /\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AKID[A-Za-z0-9]{24,}|LTAI[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[0-9]-[A-Za-z0-9-]{10,}|gl(?:pat|dt|rt)-[A-Za-z0-9_-]{16,}|(?:hf|npm|gsk|pplx|r8|sbp|ntn)_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|xai-[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9]{16,}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9_-]{16,}|ya29\.[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|PMAK-[A-Za-z0-9-]{20,}|lin_api_[A-Za-z0-9]{20,}|do[po]_v1_[a-f0-9]{32,}|dapi[a-f0-9]{32})\b/gu
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu
const URL_CRED_RE = /\b((?:https?|socks5h?|socks4a?|ftp|wss?):\/\/)([^/\s:@"'<>]{1,128}(?::[^/\s@"'<>]{1,256})?)@/giu
const QUERY_SECRET_RE = /([?&](?:access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|token|secret|password|passwd|auth|signature|sig|cookie|session(?:[_-]?id)?|sid|xsrf[_-]?token|csrf[_-]?token)=)[^&\s"'<>]+/giu
// 覆盖无引号多词 Authorization / Proxy-Authorization 认证头（含 AWS4 / Digest 等逗号分隔多段参数），允许值内含先序 [REDACTED_*] 占位符，跳过已脱敏占位符
const AUTH_HEADER_KV_RE = /((?:\\?["']?(?:proxy[_-]?authorization|authorization)\\?["']?)\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|(?:\\?"|\\?'|")?\[REDACTED)(?:[A-Za-z][A-Za-z0-9._-]{0,23}[ \t]+)(?:[A-Za-z0-9_.-]+=(?:"[^"\r\n]*"|(?:[^\s,"'}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+)|(?:[^\s,;"'}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+)(?:[ \t]*,[ \t]*[A-Za-z0-9_.-]+=(?:"[^"\r\n]*"|(?:[^\s,"'}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+))*/giu
// 完整脱敏 Cookie / Set-Cookie HTTP 头（涵盖分号分隔的多项 Cookie 与响应头属性），避免 KV_SECRET_RE 在首个 ; 截断漏脱后续 Cookie
const COOKIE_HEADER_RE = /((?:\\?["']?(?:set-cookie|x-cookie|cookie)\\?["']?)[ \t]*:[ \t]*)(?!(?:\\?"|\\?'|")?\[REDACTED\](?:\\?"|\\?'|")?(?=[ \t]*(?:[,}]|\r?\n|$)))(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|[^\s\r\n}][^\r\n}]*)/giu
// 脱敏 cookie= / set-cookie= 等号键值对（支持分号分隔多段 Cookie，排除 URL 查询串内由 QUERY_SECRET_RE 处理的片段）
const COOKIE_EQ_RE = /((?<![?&A-Za-z0-9_-])(?:\\?["']?(?:set-cookie|x-cookie|cookie)\\?["']?)[ \t]*=[ \t]*)(?!(?:\\?"|\\?'|")?\[REDACTED\](?:\\?"|\\?'|")?(?=[ \t]*(?:[,&}]|\s|$)))(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|[^\s,;"'}\[\]]+(?:[ \t]*;[ \t]*[^\r\n}]*)?)/giu
// 兼容普通 JSON 与转义 JSON（\"access_token\":\"...\"），并覆盖协议请求头、Cookie、会话标识、密钥键名、单引号转义及截断未闭合引号值；跳过已脱敏占位符
const KV_SECRET_RE = /((?:\\?["']?(?:access[_-]?token|refresh[_-]?token|auth[_-]?token|csrf[_-]?token|xsrf[_-]?token|api[_-]?key|apikey|x-refresh-token|x-access-token|x-api-key|x-auth-token|x-csrf-token|x-xsrf-token|x-cookie|x-token|proxy[_-]?authorization|authorization|set-cookie|cookie|client[_-]?secret|private[_-]?key|session[_-]?token|session[_-]?id|sessionid|jsessionid|phpsessid|connect\.sid|id[_-]?token|password|secret)\\?["']?)\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|(?:\\?"|\\?'|")?\[REDACTED)(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|(?:[^\s,;"'}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+)/giu
// 独立脱敏裸 token 键，后续经回调排除纯数字计数（如 token: 123）、无引号状态字面量及已脱敏占位符
const BARE_TOKEN_KV_RE = /((?<![A-Za-z0-9_-])\\?["']?token\\?["']?\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|(?:\\?"|\\?'|")?\[REDACTED)(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|(?:[^\s,;"'&}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+)/giu
const SAFE_BARE_TOKEN_LITERALS = new Set(['null', 'true', 'false', 'undefined', 'none', 'missing', 'expired', 'invalid', 'empty'])
// 保留外层转义 JSON 字符串的 \" 定界符，确保二次脱敏幂等且结构合法
const formatRedactedKv = (match, prefix) => (match.slice(prefix.length).startsWith('\\"') ? `${prefix}\\"[REDACTED]\\"` : `${prefix}"[REDACTED]"`)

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
    .replace(AUTH_HEADER_KV_RE, formatRedactedKv)
    .replace(COOKIE_HEADER_RE, formatRedactedKv)
    .replace(COOKIE_EQ_RE, formatRedactedKv)
    .replace(KV_SECRET_RE, formatRedactedKv)
    .replace(BARE_TOKEN_KV_RE, (match, prefix) => {
      const value = match.slice(prefix.length)
      const unquoted = value.replace(/^(?:\\?"|\\?')|(?:\\?"|\\?')$/gu, '')
      if (!unquoted || /^\d+$/u.test(unquoted) || /^\[REDACTED(?:_[A-Z0-9_]+)?\]$/u.test(unquoted)) return match
      // 放行无引号的常见状态字面量，避免 {"token":null}、token: missing 等诊断信息被误脱敏
      if (value === unquoted && SAFE_BARE_TOKEN_LITERALS.has(unquoted.toLowerCase())) return match
      // audit 模式下保留无引号 64+ Base64 长串交由 request-audit 归类为 [REDACTED_BLOB]
      if (mode === 'audit' && value === unquoted && /^[A-Za-z0-9+/]{64,}={0,2}$/u.test(unquoted)) return match
      if (!(/[A-Za-z_\-./+=~!@#$%^&*]/u.test(unquoted) || unquoted.length >= 8)) return match
      return formatRedactedKv(match, prefix)
    })
}
