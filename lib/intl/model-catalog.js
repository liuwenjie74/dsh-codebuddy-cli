import { CodeBuddyCliError } from './cli-response.js'
import { terminateProcess, trackChild } from './cli-process.js'
import { cliEnv, resolveCli } from './cli-runtime.js'
import { cliInvocation } from './cli-invocation.js'
import { createModelCatalogModule } from '../shared/model-catalog.js'
import { PLUGIN_VERSION } from '../shared/version.js'

export const { normalizeCatalog, queryModelCatalog, createModelCatalog, modelLabel, modelInfo } = createModelCatalogModule({
  regionLabel: '国际',
  clientVersion: PLUGIN_VERSION,
  CodeBuddyCliError,
  terminateProcess,
  trackChild,
  cliEnv,
  resolveCli,
  cliInvocation
})
