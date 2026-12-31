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
  // 香港实测 GET 直返 200 无跳转，且三域脚本 sha256 逐字节一致；HEAD 会 302 到 www.codebuddy.cn，防御性纳入同系官方域
  trustedInstallHosts: ['copilot.tencent.com', 'codebuddy.cn', 'codebuddy.ai'],
  CodeBuddyCliError,
  runProcess,
  cliInvocation
})
