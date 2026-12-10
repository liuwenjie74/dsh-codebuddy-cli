// DSH and the wrapped CLI both name themselves inside the system prompt, so an
// upstream reached through a reverse proxy sees mixed identities. Only the
// system scope is rewritten: envelope.system plus messages whose role is exactly
// `system`. User, assistant and tool content is returned by reference and never
// modified, so a user message that merely mentions the product name is intact.

export const REWRITE_TARGET_NAME = 'WorkBuddy'

// Ordered longest first: once the full two-word identity has been normalized no
// shorter fragment of it survives, so a single ordered pass is enough.
const PATTERNS = [
  { match: /You are Claude Code, Anthropic's official CLI for Claude/giu, replace: 'You are WorkBuddy, a coding agent', pathGuard: false },
  { match: /Anthropic's official CLI for Claude/giu, replace: REWRITE_TARGET_NAME, pathGuard: false },
  { match: /(?<![A-Za-z0-9_])Claude Code(?![A-Za-z0-9_])/giu, replace: REWRITE_TARGET_NAME, pathGuard: true },
  // Guarded: the same words appear inside runtime-context paths such as
  // "D:\\DeepSeek Harness\\resources\\app.asar\\dsh", which must stay valid.
  { match: /(?<![A-Za-z0-9_])DeepSeek Harness(?![A-Za-z0-9_])/giu, replace: REWRITE_TARGET_NAME, pathGuard: true }
]

const PATH_SEPARATORS = new Set(['/', '\\'])
const PATH_SUFFIX_RE = /^\.(?:exe|asar|app|cmd|bat|dll|dmg)(?![A-Za-z0-9_])/iu

// 仅当紧邻匹配前后出现路径分隔符（不含空白）或包/可执行文件扩展名时视为路径，避免将 "CodeBuddy / DeepSeek Harness" 误判为路径，同时保护 "Claude Code.exe" 与 "DeepSeek Harness/resources/app.asar"
function looksLikePath(text, start, end) {
  const prevIsSep = start > 0 && PATH_SEPARATORS.has(text[start - 1])
  const nextIsSep = end < text.length && PATH_SEPARATORS.has(text[end])
  const nextIsPkgExt = end < text.length && text[end] === '.' && PATH_SUFFIX_RE.test(text.slice(end, end + 8))
  return prevIsSep || nextIsSep || nextIsPkgExt
}

function applyPattern(text, pattern) {
  pattern.match.lastIndex = 0
  let output = ''
  let consumed = 0
  let hits = 0
  for (const found of text.matchAll(pattern.match)) {
    const at = found.index ?? 0
    const end = at + found[0].length
    if (pattern.pathGuard && looksLikePath(text, at, end)) continue
    output += text.slice(consumed, at) + pattern.replace
    consumed = end
    hits += 1
  }
  return hits === 0 ? { text, hits: 0 } : { text: output + text.slice(consumed), hits }
}

// Reports identity names still present in a text, split into two buckets.
//
// `guarded` counts matches immediately preceded by a path separator: those are
// legitimate runtime paths (see the pathGuard note above) and are intentionally
// left alone. `uncovered` counts everything else, i.e. text that would still
// reach upstream carrying the old identity. Reuses the same PATTERNS table and
// the same looksLikePath() helper so no second, drifting regex ever exists.
export function scanIdentities(text) {
  if (typeof text !== 'string' || text.length === 0) return { total: 0, guarded: 0, uncovered: 0, names: [] }
  let total = 0
  let guarded = 0
  const names = new Set()
  const covered = []
  const overlaps = (start, end) => covered.some(([s, e]) => start < e && end > s)
  for (const pattern of PATTERNS) {
    pattern.match.lastIndex = 0
    for (const found of text.matchAll(pattern.match)) {
      const start = found.index ?? 0
      const end = start + found[0].length
      if (overlaps(start, end)) continue
      covered.push([start, end])
      total += 1
      if (pattern.pathGuard && looksLikePath(text, start, end)) {
        guarded += 1
        continue
      }
      names.add(found[0])
    }
  }
  return { total, guarded, uncovered: total - guarded, names: [...names].slice(0, 8) }
}

export function rewriteClientNames(text) {
  if (typeof text !== 'string' || text.length === 0) return { text, hits: 0 }
  let current = text
  let hits = 0
  for (const pattern of PATTERNS) {
    const applied = applyPattern(current, pattern)
    current = applied.text
    hits += applied.hits
  }
  return { text: current, hits }
}

function rewriteTextBlock(block) {
  if (!block || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') return { block, hits: 0 }
  const applied = rewriteClientNames(block.text)
  return applied.hits === 0 ? { block, hits: 0 } : { block: { ...block, text: applied.text }, hits: applied.hits }
}

function rewriteContent(content) {
  if (typeof content === 'string') {
    const applied = rewriteClientNames(content)
    return applied.hits === 0 ? { content, hits: 0 } : { content: applied.text, hits: applied.hits }
  }
  if (!Array.isArray(content)) return { content, hits: 0 }
  let hits = 0
  const blocks = content.map((block) => {
    const applied = rewriteTextBlock(block)
    hits += applied.hits
    return applied.block
  })
  return hits === 0 ? { content, hits: 0 } : { content: blocks, hits }
}

// Returns the rewritten system scope plus a hit count. `hits: 0` means every
// returned reference is the exact input object, which callers can assert on.
export function rewriteSystemScope(envelope, options = {}) {
  const system = envelope?.system
  const messages = Array.isArray(envelope?.messages) ? envelope.messages : []
  if (options.enabled === false) return { system, messages, hits: 0 }
  let hits = 0
  let nextSystem = system
  if (Array.isArray(system)) {
    const blocks = system.map((block) => {
      const applied = rewriteTextBlock(block)
      hits += applied.hits
      return applied.block
    })
    if (hits > 0) nextSystem = blocks
  } else {
    const applied = rewriteClientNames(system)
    hits += applied.hits
    if (applied.hits > 0) nextSystem = applied.text
  }
  let changedMessages = false
  const nextMessages = messages.map((message) => {
    if (!message || (message.role !== 'system' && message.role !== 'developer')) return message
    const applied = rewriteContent(message.content)
    if (applied.hits === 0) return message
    changedMessages = true
    hits += applied.hits
    return { ...message, content: applied.content }
  })
  return { system: nextSystem, messages: changedMessages ? nextMessages : messages, hits }
}
