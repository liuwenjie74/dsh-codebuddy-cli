import { isLoopbackHost, trustedLocalRequest, readLocalJson as sharedReadLocalJson, readAction as sharedReadAction } from '../shared/local-http.js'

export { isLoopbackHost, trustedLocalRequest }
export const readLocalJson = (req, maxBytes = 262144, invalidError = 'invalid-json', timeoutMs = 10000) =>
  typeof invalidError === 'number'
    ? sharedReadLocalJson(req, maxBytes, 'invalid-json', invalidError)
    : sharedReadLocalJson(req, maxBytes, invalidError, timeoutMs)
export const readAction = (req, allowed = ['setup', 'refreshModels']) => sharedReadAction(req, allowed, 'invalid-json')
