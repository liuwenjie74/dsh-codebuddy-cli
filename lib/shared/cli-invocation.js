import { access, readFile, stat } from 'node:fs/promises'
import path from 'node:path'

const INVOCATION_CACHE_TTL_MS = 30000
const MAX_INVOCATION_CACHE = 32
const invocationCache = new Map()

/**
 * 主动清空 cliInvocation 短缓存（供测试或遇 ENOENT 后重试调用）。
 */
export function clearCliInvocationCache(executable) {
  if (!executable) {
    invocationCache.clear()
    return
  }
  const key = process.platform === 'win32' ? path.resolve(String(executable)).toLowerCase() : path.resolve(String(executable))
  invocationCache.delete(key)
}

export async function cliInvocation(executable, { fresh = false } = {}) {
  const raw = String(executable ?? '')
  // Launch official npm installations directly: cmd.exe wrappers can consume
  // protocol stdin and keep grandchildren alive after cancellation on Windows.
  if (process.platform === 'win32' && /^(?:codebuddy|codebuddy-code|cbc)\.cmd$/iu.test(path.basename(raw))) {
    const cacheKey = path.resolve(raw).toLowerCase()
    if (!fresh) {
      const cached = invocationCache.get(cacheKey)
      if (cached && Date.now() - cached.at < INVOCATION_CACHE_TTL_MS) {
        try {
          // 轻量验证入口文件仍存在，若已被卸载/删除则自动失效回退重扫
          await access(cached.value.command)
          if (cached.value.args[0]) await access(cached.value.args[0])
          return { command: cached.value.command, args: [...cached.value.args] }
        } catch {
          invocationCache.delete(cacheKey)
        }
      }
    }
    const directory = path.dirname(raw)
    const entries = [path.join(directory, 'node_modules', '@tencent-ai', 'codebuddy-code', 'bin', 'codebuddy')]
    try {
      if ((await stat(raw)).size < 65536) {
        const shim = await readFile(raw, 'utf8')
        for (const match of shim.matchAll(/"([^"\r\n]*@tencent-ai[\\/]codebuddy-code[\\/]bin[\\/]codebuddy)"/giu)) {
          const candidate = match[1].replace(/^%~dp0/iu, `${directory}\\`).replace(/^%dp0%/iu, `${directory}\\`)
          if (!candidate.includes('%')) entries.unshift(path.resolve(directory, candidate))
        }
      }
    } catch {}
    const nodes = [path.join(directory, 'node.exe'), ...(path.basename(process.execPath).toLowerCase() === 'node.exe' ? [process.execPath] : [])]
    const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path')
    for (const dir of (process.env[pathKey] || '').split(path.delimiter).filter(Boolean)) nodes.push(path.join(dir, 'node.exe'))
    for (const entry of entries) {
      try {
        await access(entry)
        for (const node of nodes) {
          try {
            await access(node)
            const resolved = { command: node, args: [entry] }
            if (invocationCache.size >= MAX_INVOCATION_CACHE && !invocationCache.has(cacheKey)) {
              invocationCache.delete(invocationCache.keys().next().value)
            }
            invocationCache.set(cacheKey, { at: Date.now(), value: resolved })
            return { command: resolved.command, args: [...resolved.args] }
          } catch {}
        }
      } catch {}
    }
  }
  return { command: raw, args: [] }
}
