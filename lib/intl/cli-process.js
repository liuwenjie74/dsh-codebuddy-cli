import { CodeBuddyCliError, cliOutputError } from './cli-response.js'
import { createCliProcessModule } from '../shared/cli-process.js'

export const { trackChild, terminateProcess, runProcess } = createCliProcessModule({
  regionMode: 'intl',
  CodeBuddyCliError,
  cliOutputError
})
