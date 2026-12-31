import path from 'node:path'
import { validProxyUrl } from './net.js'

// 第三方云/AI 密钥与危险 Node 运行时变量剥离名单
export const STRIP_SENSITIVE_ENV_RE = /^(?:OPENAI_API_KEY|DEEPSEEK_API_KEY|GITHUB_TOKEN|GH_TOKEN|NPM_TOKEN|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN|GOOGLE_APPLICATION_CREDENTIALS|NODE_OPTIONS|NODE_TLS_REJECT_UNAUTHORIZED)$/iu
// 单账号默认模式下仍会被子进程继承的外部认证或网关覆盖环境变量（仅用于只读存在性诊断，不剥离）
const INHERITED_CLI_AUTH_ENV_RE = /^(?:CODEBUDDY_(?:API_KEY|AUTH_TOKEN|BASE_URL)|ANTHROPIC_(?:API_KEY|AUTH_TOKEN|BASE_URL))$/iu
const SENSITIVE_THIRD_PARTY_ENV = STRIP_SENSITIVE_ENV_RE
// 兼容官方 npm 包的 bin/codebuddy 及其 .js/.mjs/.cjs 变体入口
const NPM_ENTRY = /[\\/]node_modules[\\/]@tencent-ai[\\/]codebuddy-code[\\/]bin[\\/]codebuddy(?:\.[cm]?js)?$/iu
const NATIVE_ENTRY = /^(?:codebuddy|codebuddy-code|cbc)\.exe$/iu

/**
 * 检测父进程是否设置可能影响默认单账号模式的外部 CLI 认证或网关变量（只返回布尔值，不暴露值或变量名）。
 */
export function hasInheritedCliAuthEnv(env = process.env) {
  return Object.entries(env || {}).some(([key, value]) => INHERITED_CLI_AUTH_ENV_RE.test(key) && String(value ?? '').trim().length > 0)
}

/**
 * 判定 NO_PROXY 是否包含全局通配（如 '*'），若启用插件代理则必须剥离全局通配防止吞掉代理流量，同时保留局部回环/内网豁免。
 */
export function isWildcardNoProxy(value) {
  return String(value ?? '').split(',').some((part) => {
    const trimmed = part.trim()
    return trimmed === '*' || trimmed === '.' || trimmed === '0.0.0.0/0'
  })
}

/**
 * 无状态账号隔离环境与官方入口校验辅助工厂。
 * 独立于 cli-runtime 与 accounts，用于彻底消除二者之间的 ESM 循环依赖。
 */
export function createAccountEnvHelpers({ internetEnv, labelPrefix = '', CodeBuddyCliError }) {
  const fail = (code, message) => new CodeBuddyCliError(code, message)

  /**
   * 判定 CLI 调用形态：仅允许官方 npm shim（node.exe + 单一官方 bin/codebuddy 入口）或官方原生可执行文件。
   */
  function accountInvocationForm(invocation) {
    const command = String(invocation?.command ?? '')
    const args = Array.isArray(invocation?.args) ? invocation.args : []
    const name = path.win32.basename(command)
    // 严格校验 node.exe 参数序列：必须恰好只有 1 个参数且指向官方 bin/codebuddy 入口，拒绝 -e/--require 等附加标志
    if (name.toLowerCase() === 'node.exe' && args.length === 1 && typeof args[0] === 'string' && !args[0].startsWith('-') && NPM_ENTRY.test(args[0])) {
      return 'npm'
    }
    if (NATIVE_ENTRY.test(name) && args.length === 0) return 'native'
    return ''
  }

  function assertAccountInvocation(invocation) {
    const form = accountInvocationForm(invocation)
    if (!form) {
      throw fail('ACCOUNT_CLI_RUNTIME_UNVERIFIED', `${labelPrefix}多账号隔离只支持官方 CodeBuddy CLI：npm 版的 codebuddy.cmd，或官方安装包里的 codebuddy.exe。当前选择的入口不在支持范围内，已阻止调用。`)
    }
    return form
  }

  function isolatedAccountEnv(config, inherited = process.env) {
    if (!config.accountHome) throw fail('ACCOUNT_ENV_INVALID', '账号隔离目录缺失，已阻止调用。')
    const rawProxy = String(config.proxyUrl ?? '').trim()
    const safeProxy = rawProxy && validProxyUrl(rawProxy) ? rawProxy : ''
    const env = { ...inherited }
    for (const key of Object.keys(env)) {
      if (
        /^(?:CODEBUDDY|WORKBUDDY|ACC_PRODUCT_CONFIG|ANTHROPIC_)/iu.test(key)
        || /^(?:HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|LOCALAPPDATA|APPDATA|XDG_CONFIG_HOME|XDG_DATA_HOME|XDG_STATE_HOME|NODE_OPTIONS)$/iu.test(key)
        || SENSITIVE_THIRD_PARTY_ENV.test(key)
        || (safeProxy && (/^(?:HTTP_PROXY|HTTPS_PROXY|ALL_PROXY)$/iu.test(key) || (key.toUpperCase() === 'NO_PROXY' && isWildcardNoProxy(env[key]))))
        || (!safeProxy && rawProxy && /^(?:HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY)$/iu.test(key) && isWildcardNoProxy(env[key]))
      ) delete env[key]
    }
    Object.assign(env, {
      HOME: config.accountHome,
      USERPROFILE: config.accountHome,
      LOCALAPPDATA: path.join(config.accountHome, 'AppData', 'Local'),
      APPDATA: path.join(config.accountHome, 'AppData', 'Roaming'),
      XDG_CONFIG_HOME: path.join(config.accountHome, '.config'),
      XDG_DATA_HOME: path.join(config.accountHome, '.local', 'share'),
      XDG_STATE_HOME: path.join(config.accountHome, '.local', 'state'),
      CODEBUDDY_CONFIG_DIR: config.configDir,
      CODEBUDDY_INTERNET_ENVIRONMENT: internetEnv,
      DISABLE_AUTOUPDATER: '1',
      DISABLE_TELEMETRY: '1',
      CODEBUDDY_DISABLE_AUTO_MEMORY: '1',
      CODEBUDDY_CODE_DISABLE_BACKGROUND_TASKS: '1',
      ...(safeProxy ? {
        HTTPS_PROXY: safeProxy, HTTP_PROXY: safeProxy, ALL_PROXY: safeProxy,
        https_proxy: safeProxy, http_proxy: safeProxy, all_proxy: safeProxy
      } : {})
    })
    return env
  }

  return { accountInvocationForm, assertAccountInvocation, isolatedAccountEnv }
}
