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
  region: 'cn',
  name: 'llm-codebuddy-cli-cn',
  provider: 'codebuddy-cli-cn',
  providerDisplayName: 'CodeBuddy CLI（国内版）',
  officialHome: 'https://www.codebuddy.cn',
  installationGuide: 'https://www.codebuddy.cn/docs/cli/installation',
  configDirDescription: '可选：CLI 配置目录，仅改变此目录不能隔离登录；多账号请使用账号管理。',
  routes: {
    statusPath: '/plugins/dsh-codebuddy-cli-cn/status',
    actionPath: '/plugins/dsh-codebuddy-cli-cn/actions',
    diagnosticsPath: '/plugins/dsh-codebuddy-cli-cn/diagnostics',
    accountsPath: '/plugins/dsh-codebuddy-cli-cn/accounts',
    usagePath: '/plugins/dsh-codebuddy-cli-cn/usage'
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
  localJsonInvalidError: 'invalid-body'
})

export const { name, inject, Config, apply } = plugin
