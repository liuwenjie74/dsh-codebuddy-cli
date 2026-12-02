import { CodeBuddyCliError } from './cli-response.js'
import { createImagesModule } from '../shared/images.js'

export const { IMAGE_LIMITS, hasImageBlocks, hasRetainedImageBlocks, imageTarget, prepareImages } = createImagesModule({
  CodeBuddyCliError
})
