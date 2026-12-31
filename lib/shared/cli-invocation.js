import { access, readFile, stat } from 'node:fs/promises'
import path from 'node:path'

const INVOCATION_CACHE_TTL_MS = 30000
const MAX_INVOCATION_CACHE = 32
const invocationCache = new Map()

const UNC_PATH_RE = /^(?:\\\\|\/\/)/u

async function isAccessibleFile(target) {
  await access(target)
  if (!(await stat(target)).isFile()) throw new Error('not a file')
}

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
          // 轻量验证入口文件仍为普通文件且可访问，若已被卸载/删除则自动失效回退重扫
          await isAccessibleFile(cached.value.command)
          if (cached.value.args[0]) await isAccessibleFile(cached.value.args[0])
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
        // 兼容含空格路径、双引号/单引号及 .js/.mjs/.cjs 后缀的官方 npm shim 入口
        const shimRe = /(?:"([^"\r\n]*@tencent-ai[\\/]codebuddy-code[\\/]bin[\\/]codebuddy(?:\.[cm]?js)?)"|'([^'\r\n]*@tencent-ai[\\/]codebuddy-code[\\/]bin[\\/]codebuddy(?:\.[cm]?js)?)'|(?:^|[\s=])([^\s"'\r\n]*@tencent-ai[\\/]codebuddy-code[\\/]bin[\\/]codebuddy(?:\.[cm]?js)?))/gim
        for (const match of shim.matchAll(shimRe)) {
          const rawCandidate = (match[1] || match[2] || match[3] || '').trim()
          if (!rawCandidate) continue
          const candidate = rawCandidate.replace(/^%~dp0/iu, `${directory}\\`).replace(/^%dp0%/iu, `${directory}\\`)
          if (!candidate.includes('%') && !UNC_PATH_RE.test(candidate)) {
            const resolvedEntry = path.resolve(directory, candidate)
            if (!UNC_PATH_RE.test(resolvedEntry)) entries.unshift(resolvedEntry)
          }
        }
      }
    } catch {}
    const nodes = [path.join(directory, 'node.exe'), ...(path.basename(process.execPath).toLowerCase() === 'node.exe' ? [process.execPath] : [])]
    const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path')
    for (const rawDir of (process.env[pathKey] || '').split(path.delimiter).filter(Boolean)) {
      // 剥离 Windows PATH 项首尾双引号，防止 "C:\Program Files\nodejs" 拼接 node.exe 失败
      const dir = rawDir.trim().replace(/^"|"$/gu, '')
      if (dir && !UNC_PATH_RE.test(dir)) nodes.push(path.join(dir, 'node.exe'))
    }
    for (const entry of entries) {
      if (UNC_PATH_RE.test(entry)) continue
      try {
        await isAccessibleFile(entry)
        for (const node of nodes) {
          try {
            await isAccessibleFile(node)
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
