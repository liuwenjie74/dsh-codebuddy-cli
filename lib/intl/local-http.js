import { isLoopbackHost, trustedLocalRequest, readLocalJson as sharedReadLocalJson, readAction as sharedReadAction } from '../shared/local-http.js'

export { isLoopbackHost, trustedLocalRequest }
export const readLocalJson = (req, maxBytes = 262144, timeoutMs = 10000) => sharedReadLocalJson(req, maxBytes, 'invalid-json', timeoutMs)
export const readAction = (req, allowed = ['setup', 'refreshModels']) => sharedReadAction(req, allowed, 'invalid-json')
