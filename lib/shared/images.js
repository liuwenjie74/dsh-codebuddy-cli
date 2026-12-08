export const IMAGE_LIMITS = Object.freeze({
  maxImages: 5,
  maxImageBytes: 2 * 1024 * 1024,
  maxBase64Bytes: 8 * 1024 * 1024,
  maxDimension: 1920
})

const mediaTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const positive = (value) => Number.isSafeInteger(value) && value > 0

export function createImagesModule({
  CodeBuddyCliError,
  roleUnsupportedMessage = '图片只支持用户消息或 DSH 工具结果；当前消息角色无法映射为图片输入。',
  toolCallInvalidMessage = '工具截图缺少对应的工具调用 ID，无法确认来源；请更新产生截图的工具或插件。',
  offloadedText = (ref) => `[DSH image ${ref.attachmentId}; ${ref.width}x${ref.height}; offloaded by DSH; image bytes are NOT included in this request. Do not infer its contents.]`,
  imageText = (index, ref, version) => `[CLI image ${index}; DSH attachment ${ref.attachmentId}; ${version.width}x${version.height}. The corresponding native image follows the request envelope, in CLI image index order.]`,
  includeImageRequestFlag = false
}) {
  function hasImageBlocks(options) {
    return (options.messages ?? []).some((message) => Array.isArray(message?.content)
      && message.content.some((block) => block?.type === 'image'))
  }

  function hasRetainedImageBlocks(options) {
    return (options.messages ?? []).some((message) => Array.isArray(message?.content)
      && message.content.some((block) => block?.type === 'image' && block.offloaded !== true))
  }

  function countRetainedImageBlocks(options) {
    let count = 0
    for (const message of options.messages ?? []) {
      if (!Array.isArray(message?.content)) continue
      for (const block of message.content) {
        if (block?.type === 'image' && block.offloaded !== true) count += 1
      }
    }
    return count
  }

  function imageTarget(image) {
    if (!positive(image?.width) || !positive(image?.height)) {
      throw new CodeBuddyCliError('IMAGE_ATTACHMENT_INVALID', '图片附件缺少有效尺寸，请重新上传。')
    }
    const scale = Math.min(1, IMAGE_LIMITS.maxDimension / Math.max(image.width, image.height))
    return {
      width: Math.max(1, Math.round(image.width * scale)),
      height: Math.max(1, Math.round(image.height * scale)),
      maxBytes: IMAGE_LIMITS.maxImageBytes
    }
  }

  function validRef(ref) {
    if (!ref || typeof ref.attachmentId !== 'string' || !ref.attachmentId || ref.attachmentId.length > 256
      || /[\x00-\x1f\x7f\]]/u.test(ref.attachmentId)
      || !mediaTypes.has(ref.mediaType) || !positive(ref.bytes) || !positive(ref.width) || !positive(ref.height)) {
      throw new CodeBuddyCliError('IMAGE_ATTACHMENT_INVALID', '图片附件引用无效，请从 DSH 重新上传图片。')
    }
  }

  function requireOffload(count) {
    throw new CodeBuddyCliError('IMAGE_OFFLOAD_REQUIRED',
      '本次图片历史超过请求预算，需要 DSH 卸载较早的图片后继续；若当前 DSH 未启用图片卸载，请减少图片或新建会话。',
      { offloadImages: count })
  }

  function replaceImages(messages, replacements) {
    return messages.map((message, messageIndex) => !Array.isArray(message?.content) ? message : {
      ...message,
      content: message.content.map((block, blockIndex) => replacements.get(`${messageIndex}:${blockIndex}`) ?? block)
    })
  }

  async function prepareImages(options, { attachments, supportsImages } = {}) {
    const occurrences = []
    for (const [messageIndex, message] of (options.messages ?? []).entries()) {
      if (!Array.isArray(message?.content)) continue
      for (const [blockIndex, block] of message.content.entries()) {
        if (block?.type !== 'image') continue
        if (message.role === 'tool'
          && (typeof message.toolCallId !== 'string' || message.toolCallId.trim() === '')) {
          throw new CodeBuddyCliError('IMAGE_TOOL_CALL_INVALID', toolCallInvalidMessage)
        }
        if (message.role !== 'user' && message.role !== 'tool') {
          throw new CodeBuddyCliError('IMAGE_ROLE_UNSUPPORTED', roleUnsupportedMessage)
        }
        validRef(block.attachment)
        occurrences.push({ messageIndex, blockIndex, block })
      }
    }

    const retained = occurrences.filter((item) => item.block.offloaded !== true)
    if (retained.length && supportsImages !== true) {
      throw new CodeBuddyCliError('IMAGE_MODEL_UNSUPPORTED', '当前模型未声明支持图片，或模型目录尚未就绪。请刷新目录并选择标记“图片”的模型。')
    }
    if (retained.length > IMAGE_LIMITS.maxImages) requireOffload(retained.length - IMAGE_LIMITS.maxImages)
    if (retained.length && typeof attachments?.readImageRequest !== 'function') {
      throw new CodeBuddyCliError('IMAGE_SERVICE_UNAVAILABLE', 'DSH 图片附件服务不可用，请更新 DSH 并重新启用插件。')
    }

    const versions = new Map()
    const countedIds = new Set()
    const nativeImages = []
    const replacements = new Map()
    const lengths = []
    let imageBytes = 0
    let imageBase64Bytes = 0

    for (const item of occurrences) {
      if (options.signal?.aborted) throw new CodeBuddyCliError('ABORTED', '请求已取消。')
      const ref = item.block.attachment
      const key = `${item.messageIndex}:${item.blockIndex}`
      if (item.block.offloaded === true) {
        replacements.set(key, { type: 'text', text: offloadedText(ref) })
        continue
      }

      let version = versions.get(ref.attachmentId)
      if (!version) {
        try { version = await attachments.readImageRequest(ref, imageTarget(ref), options.signal) }
        catch {
          if (options.signal?.aborted) throw new CodeBuddyCliError('ABORTED', '请求已取消。')
          throw new CodeBuddyCliError('IMAGE_READ_FAILED', '无法读取 DSH 图片附件，请重新上传；未发送不完整图片。')
        }
        if (options.signal?.aborted) throw new CodeBuddyCliError('ABORTED', '请求已取消。')
        if (!(version?.data instanceof Uint8Array) || !version.data.byteLength || !mediaTypes.has(version.mediaType)
          || version.bytes !== version.data.byteLength || !positive(version.width) || !positive(version.height)
          || version.width > IMAGE_LIMITS.maxDimension || version.height > IMAGE_LIMITS.maxDimension) {
          throw new CodeBuddyCliError('IMAGE_ATTACHMENT_INVALID', 'DSH 返回的图片请求数据不合法，请更新 DSH 或重新上传。')
        }
        if (version.data.byteLength > IMAGE_LIMITS.maxImageBytes) {
          throw new CodeBuddyCliError('IMAGE_TOO_LARGE', '单张图片转换后仍超过 2 MiB，请缩小图片后重新上传。')
        }
        // 仅缓存元数据与 base64 字符串，避免继续持有原始 Uint8Array 造成双份内存峰值；已为 Buffer 时直接编码减少 view 包装
        const base64 = Buffer.isBuffer(version.data)
          ? version.data.toString('base64')
          : Buffer.from(version.data.buffer, version.data.byteOffset, version.data.byteLength).toString('base64')
        version = {
          bytes: version.bytes,
          width: version.width,
          height: version.height,
          mediaType: version.mediaType,
          base64
        }
        versions.set(ref.attachmentId, version)
      }

      const data = version.base64
      // 同一 attachmentId 在上下文多次引用时去重统计唯一字节负载与卸载计数，避免虚增预算引发误卸载
      if (!countedIds.has(ref.attachmentId)) {
        countedIds.add(ref.attachmentId)
        imageBytes += version.bytes
        imageBase64Bytes += data.length
        lengths.push(data.length)
      }
      const imageIndex = nativeImages.length + 1
      replacements.set(key, { type: 'text', text: imageText(imageIndex, ref, version) })
      nativeImages.push({ type: 'image', source: { type: 'base64', media_type: version.mediaType, data } })
    }

    if (imageBase64Bytes > IMAGE_LIMITS.maxBase64Bytes) {
      let remaining = imageBase64Bytes
      let count = 0
      while (remaining > IMAGE_LIMITS.maxBase64Bytes && count < lengths.length) remaining -= lengths[count++]
      requireOffload(Math.max(1, count))
    }

    return {
      options: { ...options, messages: replaceImages(options.messages ?? [], replacements) },
      nativeImages,
      ...(includeImageRequestFlag ? { imageRequest: retained.length > 0 } : {}),
      diagnostics: {
        imageCount: retained.length,
        offloadedImageCount: occurrences.length - retained.length,
        imageBytes,
        imageBase64Bytes
      }
    }
  }

  return { IMAGE_LIMITS, hasImageBlocks, hasRetainedImageBlocks, countRetainedImageBlocks, imageTarget, prepareImages }
}
