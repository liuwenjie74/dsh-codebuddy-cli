// 网络安全校验、代理隧道与代理 fetch 门面导出（实现按职责拆分至 net-ssrf.js / net-tunnel.js / net-proxy-fetch.js）。
export {
  redactProxyUrl,
  hasProxyCredentials,
  validProxyUrl,
  parseIpv6Bytes,
  isPrivateOrLoopbackHost,
  isPrivateOrDnsReboundHost
} from './net-ssrf.js'
export {
  networkFacts,
  networkVerdict,
  probeRegionConnectivity,
  createProxyFetch
} from './net-proxy-fetch.js'
