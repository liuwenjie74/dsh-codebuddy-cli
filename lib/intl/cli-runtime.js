import { CodeBuddyCliError } from './cli-response.js'
import { runProcess } from './cli-process.js'
import { cliInvocation } from './cli-invocation.js'
import { createCliRuntimeModule } from '../shared/cli-runtime.js'

export const { cliEnv, cliCandidates, resolveCli, inspectCli, loginCommand, ensureCli, clearCliCache } = createCliRuntimeModule({
  internetEnv: 'external',
  regionDirName: 'dsh-codebuddy-cli-intl',
  labelPrefix: '国际版',
  defaultIntlConfigDir: true,
  installBaseUrl: 'https://copilot.tencent.com',
  CodeBuddyCliError,
  runProcess,
  cliInvocation
})
