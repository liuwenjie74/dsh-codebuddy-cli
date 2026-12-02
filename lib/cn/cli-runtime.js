import { CodeBuddyCliError } from './cli-response.js'
import { runProcess } from './cli-process.js'
import { cliInvocation } from './cli-invocation.js'
import { isolatedAccountEnv, assertAccountInvocation } from './accounts.js'
import { createCliRuntimeModule } from '../shared/cli-runtime.js'

export const { cliEnv, cliCandidates, resolveCli, inspectCli, loginCommand, ensureCli } = createCliRuntimeModule({
  internetEnv: 'internal',
  regionDirName: 'dsh-codebuddy-cli-cn',
  defaultIntlConfigDir: false,
  installBaseUrl: 'https://www.codebuddy.cn',
  CodeBuddyCliError,
  runProcess,
  cliInvocation,
  // 通过延迟包装函数避免与 accounts.js 相互导入触发 ESM TDZ
  isolatedAccountEnv: (...args) => isolatedAccountEnv(...args),
  assertAccountInvocation: (...args) => assertAccountInvocation(...args)
})
