// Recover only lexical string errors in an exact, complete text-only envelope.
// No missing delimiters, duplicate/extra fields or nonempty tool arrays are
// accepted. Valid JSON escapes keep their normal JSON meaning.
export function recoverTextEnvelope(source) {
  if (typeof source !== 'string' || !source) return null
  let index = 0, changed = false, content
  const seen = new Set()
  const isSpace = (code) => code === 32 || code === 9 || code === 13 || code === 10
  const space = () => { while (index < source.length && isSpace(source.charCodeAt(index))) index++ }
  const take = (char) => {
    space()
    if (source[index] !== char) return false
    index++
    return true
  }
  const string = (recover) => {
    if (source[index++] !== '"') return null
    // 使用分段切片数组拼接，避免大段文本逐字符 += 造成高频中间字符串分配
    const parts = ['"']
    let segmentStart = index
    const flush = (end) => {
      if (end > segmentStart) parts.push(source.slice(segmentStart, end))
    }
    while (index < source.length) {
      const code = source.charCodeAt(index)
      if (code === 34) { // '"'
        flush(index)
        index++
        parts.push('"')
        try { return { value: JSON.parse(parts.join('')) } } catch { return null }
      }
      if (code === 92) { // '\\'
        const next = source[index + 1]
        if (next === undefined) return null
        if ('"\\/bfnrt'.includes(next)) {
          index += 2
        } else if (next === 'u' && /^[0-9a-f]{4}$/iu.test(source.slice(index + 2, index + 6))) {
          index += 6
        } else {
          if (!recover) return null
          flush(index)
          parts.push('\\\\')
          index += 1
          segmentStart = index
          changed = true
        }
      } else if (code < 32) {
        if (!recover) return null
        flush(index)
        parts.push(JSON.stringify(source[index]).slice(1, -1))
        index += 1
        segmentStart = index
        changed = true
      } else {
        index += 1
      }
    }
    return null
  }
  if (!take('{')) return null
  for (let count = 0; count < 2; count++) {
    space()
    const key = string(false)?.value
    if (!['text', 'toolCalls'].includes(key) || seen.has(key) || !take(':')) return null
    seen.add(key)
    if (key === 'text') {
      space()
      const result = string(true)
      if (!result) return null
      content = result.value
    } else if (!take('[') || !take(']')) return null
    if (count === 0 && !take(',')) return null
  }
  if (!take('}')) return null
  space()
  if (index !== source.length || !changed) return null
  return { text: content, toolCalls: [] }
}
