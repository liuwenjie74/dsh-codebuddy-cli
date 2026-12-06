import { CodeBuddyCliError } from './cli-response.js'
import { runProcess } from './cli-process.js'
import { cliInvocation } from './cli-invocation.js'
import { createCliRuntimeModule } from '../shared/cli-runtime.js'

export const { cliEnv, cliCandidates, resolveCli, inspectCli, loginCommand, ensureCli, clearCliCache } = createCliRuntimeModule({
  internetEnv: 'internal',
  regionDirName: 'dsh-codebuddy-cli-cn',
  labelPrefix: '',
  defaultIntlConfigDir: false,
  installBaseUrl: 'https://www.codebuddy.cn',
  CodeBuddyCliError,
  runProcess,
  cliInvocation
})
