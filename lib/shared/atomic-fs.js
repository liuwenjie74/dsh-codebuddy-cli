import { readFile, rename } from 'node:fs/promises'

export const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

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
      const retryable = RETRYABLE_FS_CODES.has(err?.code)
      if (!retryable || i >= attempts - 1) throw err
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (i + 1)))
    }
  }
  if (lastError) throw lastError
}

/**
 * 带 Windows 瞬态锁定退避重试的文件读取：缓解杀毒软件或并发替换窗口引发的 EPERM/EBUSY/EACCES。
 */
export async function readFileWithRetry(filePath, encoding = 'utf8', { attempts = 4, baseDelayMs = 30 } = {}) {
  let lastError = null
  for (let i = 0; i < attempts; i++) {
    try {
      return await readFile(filePath, encoding)
    } catch (err) {
      lastError = err
      const retryable = RETRYABLE_FS_CODES.has(err?.code)
      if (!retryable || i >= attempts - 1) throw err
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (i + 1)))
    }
  }
  if (lastError) throw lastError
}
