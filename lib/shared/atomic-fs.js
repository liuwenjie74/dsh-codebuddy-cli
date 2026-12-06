import { rename } from 'node:fs/promises'

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

/**
 * 带 Windows 瞬态锁定退避重试的原子重命名：缓解杀毒软件或并发读短时占用引发的 EPERM/EBUSY/EACCES。
 */
export async function renameWithRetry(src, dest, { attempts = 4, baseDelayMs = 40 } = {}) {
  let lastError = null
  for (let i = 0; i < attempts; i++) {
    try {
      await rename(src, dest)
      return
    } catch (err) {
      lastError = err
      const retryable = RETRYABLE_RENAME_CODES.has(err?.code)
      if (!retryable || i >= attempts - 1) throw err
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (i + 1)))
    }
  }
  if (lastError) throw lastError
}
