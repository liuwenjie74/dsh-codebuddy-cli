import { CodeBuddyCliError } from './cli-response.js'
import { createImagesModule } from '../shared/images.js'

export const { IMAGE_LIMITS, hasImageBlocks, hasRetainedImageBlocks, countRetainedImageBlocks, imageTarget, prepareImages } = createImagesModule({
  CodeBuddyCliError,
  roleUnsupportedMessage: '图片只支持用户消息或带有效 toolCallId 的工具结果；assistant、system 和 developer 图片不受支持。',
  toolCallInvalidMessage: '工具结果中的图片缺少有效的 toolCallId，无法关联到对应工具调用。',
  offloadedText: (ref) => `[Earlier DSH image (${ref.width}x${ref.height}) was offloaded. Its image bytes are not included in this request; do not infer its contents.]`,
  imageText: (index, _ref, version) => `[CLI image ${index} (${version.width}x${version.height}); the matching native image block follows the DSH history in CLI image index order.]`,
  includeImageRequestFlag: true
})
