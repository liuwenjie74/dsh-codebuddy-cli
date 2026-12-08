import { createRegionPlugin } from '../shared/region-index.js'
import { CodeBuddyCliError, collectStructuredResult } from './cli-response.js'
import { runProcess } from './cli-process.js'
import { runImageProcess } from './cli-image-process.js'
import { hasImageBlocks, hasRetainedImageBlocks, countRetainedImageBlocks, prepareImages, imageTarget } from './images.js'
import { cliEnv, inspectCli, resolveCli, ensureCli, loginCommand } from './cli-runtime.js'
import { createModelCatalog, queryModelCatalog, modelInfo } from './model-catalog.js'
import { createAccountStore } from './accounts.js'
import { createModelPrefs, validModelId } from './model-prefs.js'
import { assertCliInputBudget, assertInlineImageDataUriBudget, inlineImageDataUriStats, makeRequest, makeImageStreamInput, MODEL_SYSTEM_PROMPT } from './request.js'
import { parseStructuredResponse } from './model-response.js'
import { createDiagnosticsStore } from './diagnostics.js'

const plugin = createRegionPlugin({
  region: 'intl',
  name: 'llm-codebuddy-cli-intl',
  provider: 'codebuddy-cli-intl',
  providerDisplayName: 'CodeBuddy CLI（国际版）',
  officialHome: 'https://www.codebuddy.ai',
  installationGuide: 'https://www.codebuddy.ai/docs/cli/quickstart',
  configDirDescription: '可选：默认单账号登录配置目录。多账号请使用账号管理分别隔离 CLI 配置与 Windows 用户目录。',
  routes: {
    statusPath: '/plugins/dsh-codebuddy-cli-intl/status',
    actionPath: '/plugins/dsh-codebuddy-cli-intl/actions',
    diagnosticsPath: '/plugins/dsh-codebuddy-cli-intl/diagnostics',
    accountsPath: '/plugins/dsh-codebuddy-cli-intl/accounts',
    usagePath: '/plugins/dsh-codebuddy-cli-intl/usage'
  },
  CodeBuddyCliError,
  collectStructuredResult,
  runProcess,
  runImageProcess,
  hasImageBlocks,
  hasRetainedImageBlocks,
  countRetainedImageBlocks,
  prepareImages,
  imageTarget,
  cliEnv,
  inspectCli,
  resolveCli,
  ensureCli,
  loginCommand,
  createModelCatalog,
  queryModelCatalog,
  modelInfo,
  createAccountStore,
  createModelPrefs,
  validModelId,
  assertCliInputBudget,
  assertInlineImageDataUriBudget,
  inlineImageDataUriStats,
  makeRequest,
  makeImageStreamInput,
  MODEL_SYSTEM_PROMPT,
  parseStructuredResponse,
  createDiagnosticsStore,
  localJsonInvalidError: 'invalid-json'
})

export const { name, inject, Config, apply } = plugin
