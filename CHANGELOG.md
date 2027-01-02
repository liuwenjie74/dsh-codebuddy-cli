# 更新记录 / Changelog

## 3.2.4 - 2027-01-01

### 复扫残留项与细节收口（R-01–R-04）
- **远程代理 SSRF 边界收紧（`lib/shared/net-ssrf.js`）**：
  - 移除 `isPrivateOrDnsReboundHost` 中重复检查 `signal?.aborted` 的空操作死分支；
  - 在 `remoteProxy=true && failClosed=true` 时拦截非官方明文公网 IPv4/IPv6 字面量，同时保留直连与 `failClosed=false` 源站判定行为，并同步对齐 JSDoc 说明（`R-01`）。
- **CN/INTL 请求校验一致性与契约显式化（`lib/shared/request.js`、`lib/cn/request.js`、`test/cn/request.test.js`）**：
  - 将 `assertDataUriInMakeRequest` 统一为默认 `true` 并在 CN 端启用，使 CN 与 INTL 的 `makeRequest` 均直接拦截超 32,768 字符的内联图片 Data URI；
  - 显式保留 CN 端 `includeCliInputBytesOnEnvelopeOverflow: false` 既有诊断契约（不在 `envelope` 阶段伪造 `cliInputBytes`）并补充注释说明（`R-02`）。
- **代理清理精简与 Windows `cmd.exe` 登录命令引号兼容（`lib/shared/account-helpers.js`、`lib/shared/accounts.js`）**：
  - 精简 `isolatedAccountEnv` 代理环境清理条件，仅对 `NO_PROXY` 执行通配判定，与 `lib/shared/cli-runtime.js` 保持一致；
  - 将 `loginCommand` 的 `-File` 路径参数切换为 `quoteWindowsArg` 双引号转义，同时兼容 Windows `cmd.exe` 与 PowerShell 含空格路径（`R-03`）。
- **非 Windows 账号页指标条清理与测试 DOM 选择器增强（`src/client/43-tab-accounts.js`、`lib/client.js`、`test/helpers/react-test-dom.js`）**：
  - 在 `!multiSupported`（非 Windows）下从顶部 `summaryCells` 隐藏仅多账号模式生效的 `accountSummaryRotation` 指标格，并同步重建 `lib/client.js`；
  - 为 `react-test-dom.js` 新增引号与方括号感知的 `splitSelectorAware`，支持带空格与逗号的属性选择器匹配（`R-04`）。
- **回归测试（`test/v324-residual-hardening.test.js`）**：
  - 新增 4 组回归用例覆盖 `R-01` 至 `R-04` 全部边界，全量单测增至 615 项并全部通过。

## 3.2.3 - 2026-12-31

### 工程门禁、发布可靠性、测试底座与文档收口（F-05–F-10 / F-18–F-20 / F-27–F-29 / F-37–F-41）
- **发布脚本与 CI 门禁加固（`scripts/{check-locales,check-links,release}.mjs`、`.github/workflows/release.yml`、`eslint.config.js`）**：
  - `check-locales.mjs` 扩展错误码正则覆盖 `.code = '...'` 属性赋值与 `PROXY` 领域前缀，消除 `LOG_INVALID_SHAPE` 等经辅助函数设置错误码的检测盲区（`F-37`）；
  - `release.mjs` 为 `git credential fill` 增加 `GIT_TERMINAL_PROMPT=0` 与 10 秒超时防止无交互挂起；`--local-release` 上传超时延长至 120 秒并改为逐资产带重试替换，结尾自校验同步核验 `SHA256SUMS-${target}.txt` 大小与 `digest`（`F-38`）；
  - `check-links.mjs` 扩展仓库内链检查范围至 `lib/{cn,intl,shared}/**/*.js` 与 `locales/*.json`（`F-40`）；
  - `.github/workflows/release.yml` 在上传后增加 `.tgz` 与 `SHA256SUMS-${VERSION}.txt` 存在性与非零大小断言；`eslint.config.js` 补充 `no-debugger` / `no-eval` / `no-implied-eval` 并覆盖 `scripts/**/*.cjs`（`F-05`, `F-06`）。
- **测试底座升级与文档校准（`test/helpers/react-test-dom.js`、`README.md`、`README.en.md`、`test/cn/cli-process-aborted.test.js`）**：
  - `react-test-dom.js` 实现 `MiniElement`/`MiniDocument` 基础 `querySelector`/`querySelectorAll` 匹配（`#id`/`.class`/`tag`/`[attr]`/`[attr="val"]`/逗号与后代选择器），并在事件派发循环中严格尊重 `stopPropagation()` 与 `stopImmediatePropagation()`（`F-39`）；
  - 校准中英文 README，将“额度耗尽自动换号 / quota-exhaustion failover”统一归入多账号管理小节（`F-41`）；
  - 补齐 `test/cn/cli-process-aborted.test.js` 对称用例，并修复 `lib/shared/cli-process.js` 预取消路径仅向 INTL 挂载 `processDiagnostics` 的漂移（`F-41`）。
- **剩余边缘防御与代码整洁度（`lib/shared/{cli-invocation,cli-process,cli-image-process,text-envelope,request-audit,account-maintenance,account-helpers,cli-runtime,usage,accounts}.js`）**：
  - 放宽并严谨化 Windows npm shim 路径解析正则以兼容含空格路径、单/双引号及 `.js`/`.mjs`/`.cjs` 后缀（`F-18`）；
  - `cli-process.js` `cleanupTemp` 补齐 `ENOENT` 处理与 `finally` 中 `activeOutTargets` 兜底移除；`cli-image-process.js` `startDrain()` 增加幂等守卫（`F-19`）；
  - `text-envelope.js` 与 `request-audit.js` 补充非字符串输入前置防御判断（`F-20`）；
  - `account-maintenance.js` 抽出 `shouldIncludeDefaultAccount` 统一双端默认账号纳入逻辑（`F-27`）；
  - `account-helpers.js` `NPM_ENTRY` 兼容 `.js`/`.mjs`/`.cjs` 后缀，并与 `cli-runtime.js` 对齐代理配置下的通配 `NO_PROXY` 清理（`F-28`）；
  - 规范 `usage.js` 为纯 LF 换行并附加不可枚举 `usageSource` 标签；统一 `accounts.js` 业务时间读取为注入时钟 `now()`（`F-29`）。
- **回归测试（`test/v323-engineering-hardening.test.js`）**：
  - 新增 5 组工程门禁、测试 DOM、文档与边缘防御回归测试覆盖全部 16 项。

## 3.2.2 - 2026-12-31

### 跨平台账号维护、双端一致与诊断体验补齐（F-01–F-04 / F-13 / F-15 / F-16 / F-23 / F-24 / F-30–F-33 / F-35 / F-36）
- **前端跨平台、表单校验与诊断体验（`src/client/{25-feedback-kit,40-settings-shell,41-tab-connection,42-tab-models,43-tab-accounts,44-tab-usage}.js`、`locales/{cn,guidance}.{zh,en}.json`、`lib/client.js`）**：
  - 非 Windows 平台（`accountState.supported === false`）保留顶部多账号不支持提示与默认账号维护卡片（查额度、刷新、签到、保活），仅隐藏多账号隔离专属区块；INTL 端在非 Windows 单账号模式或存在 `loginCommand` 时展示登录命令折叠块（`F-30`）；
  - 对齐 `firstByteTimeoutMs` 与 `maxConcurrency` 空值语义（清空输入框不再静默写入 `'0'`），并将 `'maxConcurrency'` 纳入 `needsPreflight`（`F-31`）；
  - 补齐 CN 全部 18 项 `streamReason*` 中英文映射，放开 CN 端 `outcomeTotals` 与 `textStreamMode` 下的 `regionProcessNote` 展示（`F-32`）；
  - 新增中英文 `fix_LOG_INVALID_SHAPE` 错误处置指引（`F-33`）；
  - `ModelsTab` 隐藏数按当前有效模型列表过滤已下线陈旧 ID；`AccountsTab` 移除渲染期直接调用 `Date.now()`，改为状态时间快照满足 React 19 纯渲染约束（`F-35`）；
  - 反馈包 ZIP `crc32` 升级为 256 项 `Uint32Array` 查表实现（`F-36`）。
- **后端配置、代理、首字节超时与性能一致性（`lib/shared/{cli-process,cli-image-process,net-ssrf,net-proxy-fetch,net,region-routes,region-index}.js`）**：
  - 非文件流模式与 JSONL 流模式均在收到首个有效字节/帧时幂等记录 `firstByteMs` 并清理首字节定时器，超时回调二次校验已收包标记，消除空分片误清与临界竞态误杀（`F-13`）；
  - 统一非法 `proxyUrl` 拒绝策略：`createProxyFetch`（含自定义 `fallbackFetch`）、`probeRegionConnectivity` 及主模型请求 `streamWith` 均显式返回/抛出 `PROXY_URL_INVALID` 而非静默回退直连（`F-15`）；
  - 导出 `isPrivateOrLoopbackHost`，为 `isPrivateOrDnsReboundHost` 补充 `remoteProxy` 参数与远程代理 DNS 重绑定信任边界说明（`F-16`）；
  - `/status?checkCli=1` 选中隔离账号时复用 `accounts.assertReady` 的 CLI 探测结果，单次请求不再重复拉起 `--version` 子进程（`F-23`）；
  - 统一 `configOf` 与 `preflight` 全部 6 项整数配置为严格安全整数校验，排除空串/布尔/数组等宽松 `Number()` 强转边界（`F-24`）。
- **CN / INTL 双端对齐（`lib/{shared,cn,intl}/cli-response.js`、`lib/{cn,intl}/cli-image-process.js`、`lib/cn/diagnostics.js`）**：
  - 抽取双端共享的 `stripAnsi` 与 `extractFrameErrorNotice`，对齐 `cliOutputError` 签名、`classifyPrimary` 主错误帧优先分类与非对象 JSON 诊断字段（`F-01`）；
  - 双端 `runImageProcess` 统一透传 `firstByteMs` 并复用共享错误帧提取逻辑（`F-02`）；
  - `lib/cn/diagnostics.js` 对齐 `lib/intl/diagnostics.js`，统一复用共享 `sanitizeRequestDiagnostics` 清洗请求体积诊断（`F-04`）。
- **回归测试（`test/v322-cross-platform-parity.test.js`）**：
  - 新增 6 组端到端与黑盒 UI 回归测试全面覆盖 16 项修复，并同步更新 `test/v305-ui-perf-engineering.test.js` 的 `maxConcurrency` preflight 断言。

## 3.2.1 - 2026-12-31

### 高危安全与核心稳定性加固（F-11 / F-12 / F-14 / F-17 / F-21 / F-22 / F-25 / F-26 / F-34）
- **网络与安全边界加固（`lib/shared/{net-proxy-fetch,cli-runtime,upstream-http,quota-client,checkin-client}.js`）**：
  - 修复 `createProxyFetch` 与 `probeViaProxy` 在 `timeoutMs: 0` 时未区分“禁用超时”与正数超时导致请求立即抛出 `TimeoutError` 的缺陷，并为非法代理错误补充 `code: 'PROXY_URL_INVALID'`（`F-11`）；
  - 远程安装脚本回退下载强制要求 `response.url` 非空、无内嵌凭据、为 `https:` 且归属官方白名单域名，新增 `Content-Type`、`Content-Length`、256 KiB 流式字节上限及非空/非 HTML/非 JSON 错误页校验（`F-12`）；
  - `readBoundedJson` 增加 `AbortSignal` 监听与取消保护，在读体前及流式 `reader.read()` / `response.text()` 中途立即取消底层流并抛出 `AbortError`，并由 `quota-client` 与 `checkin-client` 全链路透传与降级归类（`F-17`）。
- **凭据脱敏与诊断外链安全（`lib/shared/{redact,upstream-http,quota-client,checkin-client}.js`、`src/client/30-feedback.js`、`lib/client.js`）**：
  - 补全 `Cookie:` / `Set-Cookie:` / `X-Cookie:` 与含分号多段 `cookie=`/`set-cookie=` 键值对及 `JSESSIONID` / `PHPSESSID` / `session_id` / `xsrf_token` / `connect.sid` 脱敏规则，并扩展 `ASIA`、`AKID`、`LTAI`、`xox*`、`glpat-`、`hf_`、`npm_`、`pypi-`、`gsk_`、`pplx_`、`xai-`、`r8_`、`whsec_`、`sk_live_`、`ya29.`、`SG.`、`PMAK-`、`sbp_`、`lin_api_`、`ntn_`、`dop_v1_`、`dapi` 等新型密钥前缀（`F-14`）；
  - 在 `upstreamFailure`（及 `QUOTA_PENDING`）公共出口先执行 `redactCommonSecrets` 再截断至 300 字符，杜绝上游失败摘要透传凭据至前端（`F-22`）；
  - 统一 `src/client/30-feedback.js` 截图预览外链为 `rel="noopener noreferrer"`，并通过 `npm run build:client` 同步 `@redact-block` 至 `lib/client.js`（`F-34`）。
- **账号维护稳定性与令牌持久化（`lib/shared/{account-maintenance,region-controllers,region-routes,region-index}.js`、`locales/guidance.{zh,en}.json`）**：
  - 统一在额度控制器、账号维护模块及 `/actions` 路由捕获并前置拦截非法 `proxyUrl`，返回结构化 `PROXY_URL_INVALID`（路由兜底返回 HTTP 400 而非 500），并补齐中英文 `fix_PROXY_URL_INVALID` 处置指引（`F-21`）；
  - 调整 `quotaPoll` 顺序为先原子持久化新签发的 `refreshToken` 并推进 `epoch`，再执行首次 `readQuota`，防止网络抖动丢失一次性授权凭据（`F-25`）；
  - 由 `region-controllers` 暴露并向 `account-maintenance` 注入统一的 `recordQuotaRejection` / `resetQuotaRejections` 协调状态机，`invalidateCache` 仅失效内存缓存而不清零连续拒绝计数（`F-26`）。
- **回归测试（`test/v321-security-stability.test.js`）**：
  - 新增 7 组回归测试全面覆盖 `F-11`、`F-12`、`F-14`、`F-17`、`F-21`、`F-22`、`F-25`、`F-26`、`F-34`，同步更新 5 处既有测试 mock 以贴合真实 `Response.url` 与正数超时语义。

## 3.2.0 - 2026-12-30

### 拆分 `net.js`、迁移 UI 测试脱离 `react-test-renderer` 并启用 React 19 CI（CB-11 / CB-13）
- **拆分 `lib/shared/net.js` 为内聚子模块并保留薄门面**：
  - 拆出 `lib/shared/net-ssrf.js`（代理 URL 校验/脱敏、IPv6 解析与 SSRF/DNS 重绑定拦截）、`lib/shared/net-tunnel.js`（HTTP/SOCKS 隧道建立与连通性探测）和 `lib/shared/net-proxy-fetch.js`（代理 `fetch` 实现与重定向处理）；
  - `lib/shared/net.js` 改为薄门面重导出全部 9 个既有公共函数，保持外部导入与协议行为零变更；
  - 同步更新 6 个源码契约测试（`test/{v236-fixes,v242-fixes,v256-p1-fixes,v260-p2-refactor,v301-backend-audit-fixes,v306-regression-hardening}.test.js`）指向拆分后的子模块；
  - 评估后保留 `lib/shared/region-index.js` 与 `src/client/43-tab-accounts.js` 原状（职责边界清晰，继续拆分收益低且改动面过大）。
- **移除已废弃的 `react-test-renderer` 并新增 React 19 CI 任务（`CB-11`）**：
  - 新增零依赖 `test/helpers/react-test-dom.js`，基于 `react-dom/client`（`createRoot`）+ `React.act` 与最小 DOM shim 实现渲染树查询与事件派发（兼容 React 18.3 与 React 19）；
  - 全部 16 个 UI 测试文件迁移至 `./helpers/react-test-dom.js`，移除 `_fiber?.key` 私有属性依赖并改为 DOM 节点身份断言；
  - 卸载 `devDependencies` 中的 `react-test-renderer`（`package.json`、`package-lock.json`）；
  - `.github/workflows/ci.yml` 新增 `verify-react19` 任务（`ubuntu-latest` / Node 22），以 `npm install --no-save react@19 react-dom@19 && npm run test:strict` 验证 React 19 兼容性。
- **修复 `AccountsTab` 非法 DOM 嵌套（`src/client/43-tab-accounts.js`、`lib/client.js`）**：
  - 将包裹 `accountNote` 与 `Hint` 的 `<p>` 改为 `<div>`（样式保持不变），消除真实 `react-dom/client` 暴露的 `Hint` 浮层 `<div>`/`Notice(p)` 嵌套在 `<p>` 内的 `validateDOMNesting` 警告。
- **回归测试（`test/v320-react-dom-net-split.test.js`）**：
  - 新增 2 项回归测试覆盖 `net.js` 门面导出与拆分模块完整性，以及 `react-test-renderer`/`_fiber` 彻底移除与 `verify-react19` CI 配置。

## 3.1.7 - 2026-12-30

### 文档与提示对齐、外部环境变量串扰诊断及冗余清理（CB-08 / CB-10 / CB-13）
- **文档与代理校验报错全链路对齐（`docs/RELEASE.md`、`README.md`、`README.en.md`、`lib/shared/region-routes.js`）**：
  - `docs/RELEASE.md` 同步 `scripts/release.mjs` 的 `--wait-ci` 模式、步骤 0 `npm run lint`、步骤 3 增量 `node --check` 与步骤 4/5 真实流程；
  - 中英文 README 补齐 `historyTrimEnabled`、`maxContextWindow`、`keepRecentTrim`、`maxToolResultChars`，并将 `textStreamMode` 归回即时生效功能开关区；
  - `region-routes.js` 的 `probeNetwork` 非法代理错误提示补齐 `socks5h://`。
- **默认单账号模式外部认证/网关环境变量只读诊断（`lib/shared/{account-helpers,region-routes}.js`、`src/client/41-tab-connection.js`、`locales/cn.{zh,en}.json`、`lib/client.js`）**：
  - 新增纯函数 `hasInheritedCliAuthEnv()`，非破坏性检测父进程是否设置非空 `CODEBUDDY_{API_KEY,AUTH_TOKEN,BASE_URL}` 或 `ANTHROPIC_{API_KEY,AUTH_TOKEN,BASE_URL}`（仅返回布尔值，绝不剥离变量或泄露值/变量名）；
  - `publicStatus()` 仅在默认单账号模式（`!cfg.accountId`）透出 `inheritedCliAuthEnv`；`ConnectionTab` 仅在该标记为 `true` 时显示 `inheritedCliAuthEnvWarning` 双语提示。
- **清理 `streamWith` 冗余释放调用（`lib/shared/region-index.js`）**：
  - 移除 `finally` 块中已被 `releaseActive()` 涵盖的重复 `releaseAccount()` 调用。
- **回归测试（`test/v317-docs-env-cleanup.test.js`）**：
  - 新增 3 项回归测试覆盖文档/报错文案一致性、`inheritedCliAuthEnv` 布尔边界与防泄露及 UI 条件渲染、`finally` 冗余释放清理。

## 3.1.6 - 2026-12-30

### 代理探测对齐、账号交互修复与安装说明收口（CB-04 / CB-05 / CB-06 / CB-09 / CB-12）
- **对齐系统环境变量代理探测与 `networkVerdict` 判定（`lib/shared/{net,region-routes}.js`）**：
  - `networkFacts()` 新增 `nodeMinor`；`networkVerdict(facts, { explicitProxy })` 在有效显式代理时直接返回 `'proxy-active'`，并将 `NODE_USE_ENV_PROXY` 支持门限对齐至 `nodeMajor >= 24 || (nodeMajor === 22 && nodeMinor >= 18)`；
  - `probeRegionConnectivity()` 在插件 `proxyUrl` 留空、系统环境变量存在合法代理且 `!envProxyEnabled`、`fetchImpl === fetch` 时回退走 `probeViaProxy` 探测并如实透出 `viaProxy`；`publicStatus()` 透传有效 `explicitProxy` 标记。
- **规范代理隧道公网 IPv6 字面量 `Host` 头（`lib/shared/net.js`）**：
  - `singleProxiedRequest()` 在请求未自带 `Host` 头时显式赋值为 `target.host`，保留 IPv6 方括号与非默认端口（RFC 7230 §5.4）。
- **修复前端孤儿账号残留与登录引导误导（`src/client/{43-tab-accounts,41-tab-connection}.js`、`locales/cn.{zh,en}.json`、`lib/client.js`）**：
  - `AccountsTab.addAccount()` 在 `prepareLogin` 失败时自动调用 `remove` 回滚新建占位账号并清理 UI 缓存；
  - `ConnectionTab` 新增 `loginAccountMissing` 双语提示，区分“CLI 未配置”与“CLI 可用但当前选中独立账号尚未生成登录命令”。
- **国际版安装脚本重定向防御性白名单加固（`lib/{shared,intl}/cli-runtime.js`）**：
  - 经香港实测，`GET https://copilot.tencent.com/cli/install.{ps1,sh}` 直返 `200` 无跳转且与 `www.codebuddy.cn` / `www.codebuddy.ai` 脚本逐字节一致（仅 `HEAD` 302 到 `www.codebuddy.cn`）；因此保留 `installBaseUrl: 'https://copilot.tencent.com'` 不变，新增可选 `trustedInstallHosts` 并在国际版防御性纳入 `['copilot.tencent.com', 'codebuddy.cn', 'codebuddy.ai']`（严格保持 `https:` 协议与精确/子域匹配）。
- **更新 `setupNote` 双语说明（`locales/cn.{zh,en}.json`、`lib/client.js`）**：
  - 准确反映 `npm` 托管安装优先（Windows `x64/arm64`、macOS、Linux）与官方脚本回退（Windows 仅限 `x64`）策略。
- **回归测试（`test/v316-proxy-accounts-ux.test.js`）**：
  - 新增 6 项回归测试覆盖 `nodeMinor` / `networkVerdict`、系统代理隧道回退探测、IPv6 `Host` 方括号、`addAccount` 失败回滚、`ConnectionTab` 分流提示、`trustedInstallHosts` 白名单及 `setupNote` 双语文案。

## 3.1.5 - 2026-12-30

### 紧急安全隐私修复与防数据丢失补丁（CB-01 / CB-02 / CB-03 / CB-07）
- **宿主退出时同步清理 `stdoutToFile` 临时输出目录（`lib/shared/cli-process.js`）**：
  - 新增模块级 `activeOutTargets` 与统一 `ensureExitHook()`，在 `mkdtempSync` 创建 `dsh-cb-out-*` 后立即登记关闭回调，并在异步 `cleanupTemp()` 删除成功后移除；
  - `cleanupChildrenOnExit()` 在终止活跃子进程树后同步关闭残留 `fd` 并执行 `rmSync(dir, { recursive: true, force: true })`，消除进程异常或提前退出时未脱敏 CLI 输出残留 `%TEMP%` 的泄露风险。
- **防止 Windows 瞬态文件锁误归档清空历史诊断与 90 天用量（`lib/shared/{atomic-fs,diagnostics,usage-store}.js`）**：
  - `atomic-fs.js` 导出 `RETRYABLE_FS_CODES`（`EPERM`、`EBUSY`、`EACCES`）供 `usage-store.js` 复用；
  - `diagnostics.js` 启动读取改用 `readFileWithRetry()` 并抽取 `parseDiagnosticsEntries()`，仅对 `SyntaxError` 与 `LOG_INVALID_SHAPE` 允许置 `pendingCorruptArchive = true`；底层 IO 读错置 `readBlocked = true`（保持 `LOG_READ_FAILED`）并在下次 `persist()` 前重试合并读取，仍失败则禁止覆写或归档原文件；
  - `usage-store.js` 的 `loadJsonlStream()` 对 `RETRYABLE_FS_CODES` 接入 4 次退避重试，抽取 `loadFromDisk()` / `tryRecoverRead()`；底层 IO 读错不再置 `pendingCorruptArchive = true`（保留既有状态机变量与源码契约），改为 `readBlocked = true` 并在后续写入前重试合并历史后全量原子落盘。
- **修复 `redactUserPath` 混合斜杠与转义斜杠脱敏绕过（`src/client/10-helpers.js`、`lib/client.js`）**：
  - 统一兼容正反斜杠与转义斜杠 `(?:\\{1,2}|\\?\/)`，并在两条正则用户名捕获组同时排除 `\` 与 `/`，修复 `C:\Users/Alice/...` 与 `C:\/Users\/Alice` 用户名泄露及 `C:/Users/Alice\AppData\...` 过度吞噬路径问题。
- **修复跨平台测试环境隔离与临时目录清理（`test/{v262-runtime-convergence,feedback}.test.js`）**：
  - `test/v262-runtime-convergence.test.js` 同步隔离并恢复 `process.env.LOCALAPPDATA`，避免非 Windows 下 `createAccountStore({ platform: 'win32' })` 写脏真实 `~/AppData/Local`；`test/feedback.test.js` 为 `dkn-feedback-test-*` 补齐 `t.after` 清理钩子。
- **回归测试（`test/v315-safety-lock-redaction.test.js`）**：
  - 新增 4 组回归用例覆盖 `process.exit(0)` 同步清理 `dsh-cb-out-*`、`diagnostics.js` 瞬态/持续 `EBUSY` 与损坏 JSON 分流、`usage-store.js` 瞬态/持续 `EPERM` 不误归档及解锁合并，以及 `redactUserPath` 混合/转义斜杠与反馈取证包导出脱敏。

## 3.1.4 - 2026-12-30

### 长会话历史工具结果 KV-Cache 友好裁剪与 `contextWindow` 上限封顶
- **新增 `maxContextWindow` 安全上限封顶（`lib/shared/model-catalog.js`、`lib/shared/region-index.js`）**：
  - 在 `Config` 与 `configOf()` 新增 `.volatile()` 字段 `maxContextWindow`（默认 `200000`；`0` 表示透传 CLI 原始上报值，正数安全整数范围 `16000`–`2000000`，非法值如空串/布尔/越界回退默认 `200000`）；
  - 扩展 `modelInfo(provider, model, configuredEffort = '', maxContextWindow = 0)`：仅对 CLI 上报的正安全整数 `contextWindow` 应用封顶，未知/`null`/`0` 模型保持省略 `context` 字段绝不虚构上限；`normalizeCatalog()` 保留原始上报值不被篡改；
  - `RegionCodeBuddyCliAdapter.resolveModel()` 同步传入 `current.maxContextWindow`，并在 `settings/document-updated` 事件中额外触发 `ctx.emit('llm/models-updated', provider)` 以刷新宿主上下文上限。
- **实现 KV-Cache 友好型历史 `tool` 结果本地裁剪（`lib/shared/{request,region-index,diagnostics}.js`、`lib/cn/diagnostics.js`、`src/client/25-feedback-kit.js`）**：
  - 新增 `historyTrimEnabled`（默认 `true`）、`keepRecentTrim`（默认 `12`，范围 `4`–`200`）、`maxToolResultChars`（默认 `2000`，范围 `200`–`50000`）3 项 `.volatile()` 配置；
  - 在 `lib/shared/request.js` 导出 `HISTORY_TRIM_STEP = 8` 与纯函数 `trimHistoricalToolResults()`，仅在 `makeRequest()` 显式接收 `historyTrim.enabled === true` 时生效（`region-index.js` 的 `streamWith()` 显式透传，既有直调单测零破坏）；
  - 采用固定步长 `8` 向下对齐裁剪边界，确保连续多轮历史前缀字节恒等以保护上游 `cacheReadTokens`；仅裁剪 `< cutoff` 的 `role === 'tool'` 文本，采用头尾 70%/30% 摘要保留与截断标注（含原字符数及可重调工具提示），跳过 CN/INTL `prepareImages()` 图片占位块，切点避开 UTF-16 代理对，且绝不原地修改入参；
  - 新增纯数值诊断字段 `trimmedToolMessages` 与 `trimmedChars`（不落正文），打通 `shared/cn/intl` 诊断存储与前端反馈包白名单。
- **后端 `preflight`/`/status`、设置页、双语词表与处置指引全链路对齐（`lib/shared/region-routes.js`、`src/client/{40-settings-shell,41-tab-connection}.js`、`locales/{cn,guidance}.{zh,en}.json`、`test/helpers/ui-harness.js`）**：
  - `publicStatus()` 透出 4 个新配置字段；`preflight` 补齐 `PREFLIGHT_MAX_CONTEXT_WINDOW`、`PREFLIGHT_KEEP_RECENT_TRIM`、`PREFLIGHT_MAX_TOOL_RESULT_CHARS` 严格整数范围校验并更新双区 `model-visibility.test.js`（9 项检查）；
  - 连接页新增 `historyTrimEnabled` 即时开关与 3 项高级参数输入框；`save()` 补齐范围预检、增量 `preflight` 透传与字段名映射（避免失败提示误回退为 `cliPath`），并同步更新中英词表与 `fix_PREFLIGHT_*` 指引。
- **回归测试（`test/v314-long-session-context.test.js`）**：
  - 覆盖双区 `maxContextWindow` 封顶契约、`settings/document-updated` 事件与 `streamWith()` 透传、步长 `8` 前缀稳定性、代理对安全与不可变性、CN/INTL `prepareImages()` 占位块保护、后端 `preflight`/`/status` 及中英双语前端黑盒 UI 测试。

## 3.1.3 - 2026-12-30

### 修复官方 CLI 大输出管道截断并补齐 `CLI_OUTPUT_INVALID` 失败样本采集
- **安全临时文件 `stdoutToFile` 模式根治大输出管道截断（`lib/shared/{cli-process,region-index}.js`、`lib/{cn,intl}/diagnostic-facts.js`）**：
  - `runProcess()` 新增可选参数 `stdoutToFile = false`（默认关闭，小输出命令 `inspectCli`/`ensureCli` 保持原有管道行为）；`lib/shared/region-index.js` 在默认纯文本 `--output-format json` 模型调用处显式传入 `stdoutToFile: true`（双区同步生效）；
  - 私有 `0o700` 随机临时目录 + `O_CREAT | O_EXCL | O_RDWR | O_NOFOLLOW`（`0o600`）独占创建输出文件并经 `fstatSync` 校验为常规文件；子进程退出后显式从偏移 `0` 读取 `outFd`（避免继承 fd 共享 EOF 偏移读出空串），并先校验最终 `size <= maxStdoutBytes` 防止 OOM；
  - 保留 `firstByteTimeoutMs` 首包超时（定时 `250ms` `fstat` 轮询记录 `firstByteMs` 并清除首包定时器，超时触发瞬间补检一次 `fstat` 防误杀，继续沿用仓库既有 `CLI_TIMEOUT` 错误码并补充 `streamReason: 'first-byte-timeout'`）与 `maxStdoutBytes` 实时熔断（不等进程退出立即 `terminateProcess` 并报 `CLI_OUTPUT_TOO_LARGE`、`terminationInitiator: 'parser'`）；
  - 覆盖正常 `close`、非零退出、`ABORTED`、`CLI_TIMEOUT`、`CLI_OUTPUT_TOO_LARGE`、`spawn` 异常等全路径先关闭 `outFd` 再清理临时目录（Windows 下对 `EBUSY`/`EPERM` 有限退避重试）；在双区 `diagnostic-facts.js` 白名单补充 `firstByteMs`。
- **补齐解析失败分支的不可枚举 `rawResult` 诊断样本挂载（`lib/{shared,cn,intl}/cli-response.js`、`lib/{cn,intl}/cli-image-process.js`）**：
  - 在 `lib/shared/cli-response.js` 抽取 `attachRawResult(error, rawText)`，仅在非空字符串时以不可枚举属性挂载 `rawResult`，严禁混入 `stderr` 或暴露至 `error.message`、`Object.keys(error)`、`JSON.stringify(error)`；
  - 覆盖双区 `cliOutputError()` 的 `CLI_OUTPUT_INVALID` 分支、双区 `readResult()` 的 `!isRecord(document)` 分支、`finalResult()` 非 `native` 无结果数组分支，以及双区 `cli-image-process.js` 的 `CLI_STREAM_INVALID`（`partial-tail` / `json-parse` / `frame-shape`）；带图请求继续由 `suppressRawSample` 与 `diagnostics.js` 双重拦截绝不落盘，非图样本仍经过 `redact.js` 先脱敏后头尾各 `128 KiB` 截断。
- **回归测试（`test/v313-stdout-file-diagnostics.test.js`）**：
  - 新增 5 组回归用例覆盖 768 KB 退出竞态零截断、`CLI_OUTPUT_TOO_LARGE` 实时熔断、`firstByteTimeoutMs` 首包超时与正常慢请求放行、`ABORTED`/`CLI_TIMEOUT`/`CLI_NOT_FOUND` 全路径清理，以及 `armCapture` 样本采集脱敏与隐私红线。

## 3.1.2 - 2026-12-28

### 放行 DSH `0.4.x` 全系列兼容与 3 处 P2/P3 工程细节收口
- **放行 DSH `0.4.0-rc.1`、`0.4.0` 与 `0.4.x` 全系列（`package.json`、`package-lock.json`、`README.md`、`README.en.md`、`test/v311-compat-cache-license.test.js`）**：
  - 将 `engines.dsh` 与 7 个 `@deepseek-ai/dsh-*` `peerDependencies` 调整为 `>=0.2.1-rc.2 <0.3.0-0 || >=0.3.0-0 <0.4.0-0 || >=0.4.0-0 <0.5.0-0`：在严格 `node-semver`（不开启 `includePrerelease`）下同时放行 `0.2.1-rc.2`、`0.3.0-rc.1 ~ rc.5`、`0.4.0-rc.1`、`0.4.0` 与 `0.4.x`，在 DSH `includePrerelease: true` 预检下继续兼容 `0.2.2-rc.*`，并严格拒绝 `0.5.0-0` 及以上版本；
  - 只读核查确认 `lib/` 与 `src/client/` 无 `ctx.on`/`ctx.once` 布尔简写、无 `.` 分隔服务键、无 `timer` 服务依赖。
- **调优 `accounts.snapshot()` 默认缓存 TTL（`lib/shared/accounts.js`）**：
  - 将 `createAccountStore` 默认 `snapshotTtlMs` 由 `4000` 调整至 `15000`（15 秒），匹配前端 `40-settings-shell.js` 每 10 秒稳态 `/status` 轮询；全部写操作、维护动作（`checkin`/`keepalive`/`setup`）与 `?checkCli=1` 仍立即失效缓存，`storageError` 不缓存、`snapshotInFlight` 去重与浅拷贝隔离保持不变。
- **前置门禁补齐 Lint（`scripts/release.mjs`、`test/v270-ui-engineering.test.js`）**：
  - 在 `scripts/release.mjs` 步骤 0 只读前置门禁补入 `run('npm', ['run', 'lint'], { useCrossSpawn: true })`，与远端 CI `check:all` 对齐；同步在 `test/v270-ui-engineering.test.js` 隔离沙箱复制列表补入 `eslint.config.js`。
- **ESLint `.cjs` 与 `compactCss()` 块注释边界收口（`eslint.config.js`、`scripts/client-build-shared.mjs`）**：
  - `eslint.config.js` 拆出 `test/**/*.cjs` 并配置 `sourceType: 'commonjs'`（显式包含 `globals.node` 与 `globals.commonjs`），`test/**/*.{js,mjs}` 保持 `sourceType: 'module'`；
  - `compactCss()` 跳过 `/* ... */` 块注释时仅在行尾非空白处补入单个分隔空格，并在 `appendCode()` 合并处去重跨段空白，避免 `1px/*c*/solid` 粘连且不破坏引号字符串与 `calc(...)` 空格。
- **回归测试（`test/v312-dsh04-polish.test.js`）**：
  - 新增 5 组回归用例覆盖 DSH `0.4.x` SemVer 范围、15s 默认快照 TTL 与失效链路、`release.mjs` 步骤 0 Lint、`eslint.config.js` `.cjs` 配置及 `compactCss()` 块注释分隔与保真。

## 3.1.1 - 2026-12-24

### DSH 门禁收紧、MITNC-1.0 许可证与缓存/preflight/脱敏边界加固
- **收紧 DSH 兼容门禁上限并放宽 React 19 peer（`package.json`、`package-lock.json`、`README.md`、`README.en.md`）**：
  - 将 `engines.dsh` 与 7 个 `@deepseek-ai/dsh-*` `peerDependencies` 统一收紧为 `>=0.2.1-rc.2 <0.4.0-0`，避免 `includePrerelease: true` 门禁误放行含破坏性变更的 `0.4.0-alpha.1+`；
  - 将 `peerDependencies.react` 放宽为 `"^18.2.0 || ^19.0.0"`，兼容 DSH `0.3.0-rc.1+` React 19 宿主；同步更新中英文 README 兼容范围表述（标注 `DSH 0.3.0-rc.1 ~ rc.5` 及已核查 `CodeBuddy CLI 2.191.3`）。
- **引入 `MIT + NO CLAUDE License (MITNC-1.0)` 许可证（`LICENSE`、`package.json`、`package-lock.json`、`README.md`、`README.en.md`）**：
  - 新增根目录 `LICENSE`，完整写入 `the-shop/mitnc` 官方 88 行 `MITNC-1.0` 文本（`SPDX-License-Identifier: LicenseRef-MITNC-1.0`，版权声明 `Copyright (c) 2026 liuwenjie74`）；
  - `package.json` 声明 `"license": "SEE LICENSE IN LICENSE"` 并将 `"LICENSE"` 纳入 `"files"` 发布白名单；中英文 README 顶部补充 `License: MITNC-1.0` 徽章，文末新增许可证说明小节。
- **加固 `accounts.snapshot()` 短 TTL 缓存与全链路主动失效（`lib/shared/{accounts,region-routes}.js`）**：
  - `lib/shared/accounts.js`：仅在 `!baseValue.storageError` 时写入 `snapshotCache`；引入绑定 `snapshotEpoch` 的 `snapshotInFlight` 合并并发冷/过期读盘；`materialize()` 同步对 `base.defaultLogin` 与每个 `account.identity` 做浅拷贝防污染；
  - `lib/shared/region-routes.js`：在 `keepalive`、`checkin`（含单号与批量、`finally` 兜底）及 `setup` 完成/失败路径补齐 `accounts.invalidateSnapshot?.()`。
- **补齐前端 `preflight` `maxConcurrency` 标签映射与增量透传（`src/client/40-settings-shell.js`、`lib/client.js`）**：
  - `itemLabel` 补齐 `failed.key === 'maxConcurrency' ? t('maxConcurrency')` 避免误显示 `cliPath`；触发服务端 `preflight` 且 `Object.hasOwn(changed, 'maxConcurrency')` 时透传 `maxConcurrency: changed.maxConcurrency`，未改动时省略由后端按当前配置校验。
- **收口 `lib/shared/redact.js` 脱敏边界并单源同步前端（`lib/shared/redact.js`、`lib/client.js`）**：
  - 将 `COOKIE_HEADER_RE` 无引号分支收口为 `[^\s\r\n}][^\r\n}]*`，避免在内联日志对象中越过同行 `}` 吞掉非敏感字段；在 `KV_SECRET_RE` 补充 `auth[_-]?token`、`csrf[_-]?token`、`x-csrf-token`。
- **CI Node 24 矩阵与回归测试（`.github/workflows/ci.yml`、`test/v311-compat-cache-license.test.js`）**：
  - `.github/workflows/ci.yml` 补充 `node-version: ['22', '24']` 测试矩阵；新增 `test/v311-compat-cache-license.test.js` 覆盖门禁、许可证、快照缓存、路由失效、前端 `preflight` 与脱敏单源同步。

## 3.1.0 - 2026-12-19

### 轮询缓存减负、超大模块拆解与双区响应收敛
- **`GET /status` 账号快照短 TTL 缓存减负（`lib/shared/{accounts,region-routes,region-index}.js`）**：
  - `createAccountStore` 新增可参数化 `snapshotTtlMs`（默认 `4000ms`）与 `now` 时钟注入，基于 `snapshotEpoch` 缓存磁盘账号扫描结果，每次返回浅拷贝并实时叠加 `activeCalls`、`exhaustedUntil` 与 `cliVerdict`（避免调用方写入 `usage`/`lastUsedAt` 污染缓存）；
  - 所有显式写操作（`add`/`select`/`remove`/`rename`/`setRotation`/`prepareLogin`）、`invalidateCliCheck()`、`settings/document-updated`、`GET /status?checkCli=1` 与 `POST /accounts` 均主动失效缓存，确保强一致性与 `ETag`/`304` 短路正常。
- **前端超大模块拆解与 `CB_CSS` 安全压缩（`src/client/{25-feedback-kit,30-feedback,43b-usage-charts,44-tab-usage}.js`、`scripts/client-build-shared.mjs`、`eslint.config.js`、`lib/client.js`）**：
  - 将 `createFeedbackKit` 及其打包/校验/脱敏逻辑拆出为 `src/client/25-feedback-kit.js`（保留 `// @redact-block` 与全部既有测试提取边界），将 SVG 趋势柱图、分模型堆叠条与缓存命中率环形图拆出为 `src/client/43b-usage-charts.js`（保留 `// @intl-lookup-start` / `// @intl-lookup-end` 与全部 ARIA/键盘/Tooltip 交互）；
  - 在 `scripts/client-build-shared.mjs` 新增 `compactCss()` 并在 `renderStyleBlock()` 中对 `CB_CSS` 做安全空白与注释压缩（原样保留引号字符串、`calc(...)` 空格、`:is(...)`、`@media`/`@container` 与规则顺序），`lib/client.js` 原始体积由 `418,622` 字节降至 `414,665` 字节（gzip 由 `110,902` 降至 `110,531` 字节）。
- **双区 `cli-response.js` 深度收敛（`lib/{shared,cn,intl}/cli-response.js`）**：
  - 在 `lib/shared/cli-response.js` 新增 `isErrorResultFrame()` 与参数化 `buildCliFrameError()`，收口双区错误帧识别、主文案分类、`stderr` 二次分类回落与 `usage`/`modelUsage` 透传流程，严格保留双区差异化 `noticeClass`、`noticeSource` 与 `responseDiagnostics` 字段。
- **回归测试（`test/v310-perf-architecture.test.js`、`test/v308-edge-hardening.test.js`）**：
  - 新增 3 组回归用例覆盖快照短 TTL 缓存与主动失效、前端模块拆分与 `CB_CSS` 保真及双区错误帧收敛一致性，同步将 `v308` 源码契约检查指向 `src/client/25-feedback-kit.js`。

## 3.0.9 - 2026-12-19

### 阶段二工程化升级：公共 UI 测试基座、CLI 版本单源与静态 Lint 门禁
- **抽离公共 UI 测试基座并替换脆弱断言（`test/helpers/ui-harness.js`）**：
  - 统一收口 `CLIENT_SOURCE`、`nodeText`、`deferred`、`loadClientFeedbackKit`、`createUiHarness` 与 `makeStatus`，迁移 `test/{v303-final-audit-fixes,v305-ui-perf-engineering,v306-regression-hardening,v308-edge-hardening}.test.js` 删除约 469 行重复夹具代码；
  - 将 `v305 #1`（`quotaActionSeq`）与 `v306 #2`（`clearAccountUiCache`）锁死内部变量名的正则断言替换为等价黑盒 UI 并发行为断言，保留安全边界、脚本契约与 CSS 顺序断言。
- **官方 CLI 已核查版本列表单源派生（`scripts/{build-client,client-build-shared}.mjs`、`locales/cn.{zh,en}.json`、`src/client/{00-header,43-tab-accounts}.js`、`lib/client.js`）**：
  - `locales/cn.{zh,en}.json` 的 `accountValidation` 文案改用 `{versions}` 占位符，由 `scripts/build-client.mjs` 新增 `// @cli-version-block` 插槽从 `lib/shared/cli-version.js` 单源注入 `ACCOUNT_CLI_VERSION`；`AccountsTab` 优先展示 `accountState.requiredCliVersion || ACCOUNT_CLI_VERSION`；
  - `renderRedactBlock()` 与 `renderStyleBlock()` 对齐裁剪生成产物中的独立注释行（源码注释仍保留在 `lib/shared/redact.js`），使发布包 `.tgz` 较 `3.0.8` 减小 1,194 字节；同步更新 `test/{hint,cli-version}.test.js` 覆盖中英双语渲染与运行时覆写。
- **引入零运行时依赖 ESLint 静态门禁并清零 40 项历史告警（`eslint.config.js`、`package.json`、`package-lock.json`、`.github/workflows/{ci,release}.yml`）**：
  - 仅在 `devDependencies` 新增 `eslint` 与 `globals`（发布包清单 79 个文件不含测试、脚本与 Lint 配置），配置覆盖 `lib/`（排除 `lib/client.js`）、`src/client/`（含轻量片段处理器与顶层跨片段声明豁免）、`scripts/`、`test/`，串联进 `npm run check:all` 并同步 CI/Release 工作流说明；
  - 修复 `lib/shared/cli-image-process.js`、`lib/shared/model-catalog.js`、`src/client/10-helpers.js`（清理死常量 `T_LINE` / `T_LINE_STRONG`）及多个测试文件中的全部 40 项未使用变量与空块告警。

## 3.0.8 - 2026-12-19

### 边界缺陷修复与单源收口
- **加固 `scripts/release.mjs --wait-ci` 的 `SHA256SUMS` 资产新鲜度与校验**：
  - 在 `--wait-ci` 轮询前按 `${expectedSha}  ${tgzName}\n` 计算预期 `expectedSumsSha` 与 `expectedSumsSize`；
  - 为 `sumsAsset` 增加新鲜度校验（有 `digest` 匹配 `sha256:${expectedSumsSha}`，否则按整秒向下取整比较 `updated_at >= Math.floor(waitStartedAt / 1000) * 1000`），同步将 `tgzAsset` 无 `digest` 时间比较改为整秒向下取整避免 GitHub API 秒级截断误拒；
  - 轮询完成后校验 `sumsAsset.size === expectedSumsSize` 与 `sumsAsset.digest`（若存在）一致。
- **修正 `lib/shared/redact.js` 裸 `token` 状态字面量误伤与转义 JSON 引号格式**：
  - `BARE_TOKEN_KV_RE` 放行无引号的常见状态字面量（`null`、`true`、`false`、`undefined`、`none`、`missing`、`expired`、`invalid`、`empty`），同时保持真实凭据脱敏与 `mode === 'audit'` 既有契约不变；
  - `AUTH_HEADER_KV_RE`、`COOKIE_HEADER_RE`、`KV_SECRET_RE`、`BARE_TOKEN_KV_RE` 在原始值以 `\"` 开头时输出 `\"[REDACTED]\"`，并补齐负向先行断言覆盖转义引号，保持外层转义 JSON 合法且二次脱敏幂等；经 `npm run build:client` 单源同步至 `lib/client.js`。
- **补全 `lib/shared/account-maintenance.js` 签到 CLI 401 回落二次刷新**：
  - 在 `checkinAccount()` 的 `resolved.source === 'cli'` 401 回落分支记录 `usedCachedDeviceToken`；若复用缓存设备令牌重试签到仍返回 `CHECKIN_UNAUTHORIZED` 且未中止、`epoch` 未变化，则最多再持锁调用一次 `refreshDeviceTokenForCheckin` 换取新令牌并重试签到。
- **补齐 `lib/shared/region-routes.js` `preflight` `maxConcurrency` 校验与 500 诊断收口**：
  - `POST /actions` 的 `preflight` 分支读取可选 `body.maxConcurrency`（未传取 `current.maxConcurrency ?? 0`），严格校验 `0–32` 安全整数（拒绝空串、布尔、`null` 等隐式转换值），不合法返回 `PREFLIGHT_MAX_CONCURRENCY`；
  - `GET /status` 与 `GET /usage` 的 `catch` 分支补充仅含区域、接口名与受控脱敏错误名/错误码的轻量诊断输出，不泄露凭据或路径且不改变 500 JSON 响应结构。
- **清理单源冗余并补齐回归测试**：
  - 移除 `scripts/sync-version.mjs` `UNRELATED_VERSIONS` 中在 `...ACCOUNT_CLI_VERIFIED_VERSIONS` 后重复手写的 `'2.191.3'`；
  - 让 `src/client/30-feedback.js` 的 `redact()` 直接复用 `src/client/10-helpers.js` 的 `redactUserPath()`，同步兼容 `test/{v257,v271,v302,v304,v306}-*.test.js` 的独立提取测试与双区 `model-visibility.test.js` 的 6 项 `preflight` 断言；
  - 新增 `test/v308-edge-hardening.test.js`（5 组用例）覆盖上述全部 5 项修复。

## 3.0.7 - 2026-12-18

### CodeBuddy CLI `2.191.3` 全链路适配与版本白名单更新
- **国际版运行环境枚举对齐 `external`（`lib/intl/cli-runtime.js`、`lib/intl/accounts.js`）**：
  - 将国际版 `cliEnv`、`isolatedAccountEnv` 与 `loginCommand` 中的 `CODEBUDDY_INTERNET_ENVIRONMENT` 由 `'public'` 对齐为官方 `2.191.3` 枚举 `'external'`，消除 `Failed to load product config for environment="public"` 回退告警，并与 ACP `authMethods` 及会话路由判定保持一致；同步更新 `test/{coexist,intl/*}.test.js` 断言。
- **更新 `2.191.3` 已核查版本白名单与前端文案（`lib/shared/cli-version.js`、`scripts/sync-version.mjs`、`locales/cn.{zh,en}.json`、`lib/client.js`）**：
  - 将 `'2.191.3'` 加入 `ACCOUNT_CLI_VERIFIED_VERSIONS` 与 `UNRELATED_VERSIONS`，并同步更新中英文界面已核查 CLI 版本列表及 `npm run build:client` 构建产物与 `test/cli-version.test.js` 断言。
- **免费模型积分倍率解析兼容（`lib/shared/model-catalog.js`）**：
  - 完善 `normalizeCatalog` 对独立 `"0 credits"` / `"0.00 credits"` / `"0 积分"` 标签的解析，正确归零为 `multiplier: 0`，同时避免误匹配模型名内数字或像素尺寸文案。
- **跨区 `local_storage` 排查文档与回归测试（`docs/intl/{多账号使用指南,ACCOUNT_GUIDE.en}.md`、`test/v2191-cli-compat.test.js`）**：
  - 补充跨区误登录后清理 `<configDir>/local_storage/` 站点预热缓存（`CodeBuddy-Environment-Cache`、`CodeBuddy-Product-Cache*`、`ab_test_snapshot`）的排查指引；
  - 新增 `test/v2191-cli-compat.test.js`（3 组用例）覆盖 `2.191.3` 版本判定、`external` 环境注入、免费倍率与 `effortOptions` 解析及双区流式 `system/status` 帧兼容。

## 3.0.6 - 2026-12-17

### 回归修复与边界收口加固
- **修复跨源重定向源站误用 Fail-Closed 导致的 SSRF 守卫绕过（`lib/shared/net.js`）**：
  - `isPrivateOrDnsReboundHost(hostname, { signal, timeoutMs = 2500, lookup = dns.lookup, failClosed = true })` 新增 `failClosed` 选项；在非中止异常/超时场景下仅 `failClosed === true` 时对非官方域名默认拦截，源站传 `failClosed: false` 避免 `socks5h://` 或本地 DNS 失败/超时时因 `!true` 短路绕过目标站 `169.254.169.254` / `127.0.0.1` 拦截；
  - 跨源重定向判断前后检查 `init.signal?.aborted` 并直接抛出 `AbortError`，消除中止信号放行窗口。
- **修复 `AccountsTab` `quotaBusy` 并发锁永久泄漏（`src/client/43-tab-accounts.js`）**：
  - 新增独立的 `quotaActionSeq` ref 专供 `quotaAction()` 与 `clearAccountUiCache()` 校验防重入，与后台 `loadBalances()` 的 `quotaSeq` 彻底解耦，防止 `loadBalances` 打断在途 `quotaAction` 导致跳过 `finally` 清理；
  - `clearAccountUiCache(id)` 同步从 `quotaBusy` 中移除 `id`，避免删号或确认登录后顶栏「刷新额度」按钮永久置灰。
- **补全多 `Cookie:` / `Set-Cookie:` 请求头与非纯数字裸 `token` 键脱敏（`lib/shared/redact.js`、`lib/client.js`）**：
  - 在 `KV_SECRET_RE` 前新增 `COOKIE_HEADER_RE`，整行脱敏分号分隔的多项 `Cookie:` 及 `Set-Cookie:` 响应头值；
  - 新增 `BARE_TOKEN_KV_RE` 覆盖 JSON/转义 JSON/`token=...`/`token: ...` 裸键凭据，并排除 `token: 123` 等纯数字计数及已脱敏占位符，经 `npm run build:client` 单源内联至 `lib/client.js`。
- **轮询 ETag 同步复位与发布校验加固（`src/client/40-settings-shell.js`、`scripts/release.mjs`、`src/client/44-tab-usage.js`）**：
  - `applyStatus(next, etag = '')` 内部统一更新 `lastStatusEtagRef.current = etag`，仅 10s 轮询 `200` 回包传入 `payload.nextEtag`，所有非轮询状态更新自动清零 ETag，防止状态回退时命中旧 `304` 停留在陈旧快照；
  - `scripts/release.mjs --wait-ci` 记录 `waitStartedAt` 并在轮询内按 `sha256:${expectedSha}`（无 digest 时按 `updated_at >= waitStartedAt`）过滤旧资产，防止重发同名 tag 误判；
  - `UsageTab` 在判定 `isStaticHistoryRange` 前先将反序 `custom` 日期归一化为 `effectiveTo`，与后端 `usage-store.js` 保持语义一致。
- **回归测试（`test/v306-regression-hardening.test.js`）**：新增 6 组回归用例覆盖上述全部修复项及跨平台 Node 22 行为。

## 3.0.5 - 2026-12-16

### 前端交互闭环、无障碍体验、轮询性能与工程门禁加固
- **账号额度刷新与重入锁加固（`src/client/43-tab-accounts.js`）**：
  - `quotaAction()` `finally` 块补齐 `mountedRef.current && quotaSeq.current[key] === seq` 守卫后再清除 `quotaBusy[key]`，防止 `clearAccountUiCache` 后旧请求提前解除新请求的禁用锁；
  - `refreshAll()` 对齐后端维护口径，将无 `pathError` 且已绑定余额（`balances[key]?.available`）、桌面端加密凭据（`CLI_CREDENTIAL_ENCRYPTED`）及 `CLI_CREDENTIAL_EXPIRED` 状态账号纳入顶栏「刷新额度」范围。
- **日志忙态复位与连接设置增量校验（`src/client/{45-tab-logs,40-settings-shell}.js`、`locales/guidance.{zh,en}.json`）**：
  - `LogsTab` 首屏自动加载 `useEffect` 在 `!snapshotReady || activeRegion === false || !active || logCollapsed` 早退前显式复位 `setLogBusy(false)`，消除切页/切区中断加载导致工具栏按钮永久置灰的问题；
  - 为 `maxConcurrency` 越界新增专用校验码 `PREFLIGHT_MAX_CONCURRENCY` 与中英文引导文案（明确 `0–32` 整数范围）；`save()` 仅对 `changed` 实际改动的相关字段发起 `preflight`，不再因未改动的旧 `cliPath`/`configDir` 阻断 `model`/`effort`/`maxConcurrency` 保存。
- **`/status` ETag / 304 轻量化轮询（`lib/shared/region-routes.js`、`src/client/40-settings-shell.js`）**：
  - 后端 `GET /status` 基于响应体计算强 `ETag`，无 `?checkCli=1` 且命中 `If-None-Match` 时直接返回 `304 Not Modified`；前端 10s 轮询携带上次 `ETag`，收到 `304` 直接跳过 `response.json()` 与 `applyStatus` 序列化比对。
- **模型搜索防抖响应与用量看板无障碍优化（`src/client/{42-tab-models,44-tab-usage}.js`）**：
  - `ModelsTab` 引入 `React.useDeferredValue(search)`（兼容降级原值）平滑过滤大目录；
  - `UsageTab` 趋势柱条 `<rect role="button" tabIndex="0">` 补齐 `Enter` / `Space` / `Escape` 键盘交互；监听筛选条件与 `buckets` 变化复位 `hoverBucketIdx`；`custom` 历史区间（`usageTo < today`）忽略 10s 轮询的 `usage?.calls` 变动免重查。
- **工程卫生、词表边界与发布可观测性（`scripts/{check-locales,release}.mjs`、`lib/shared/cli-runtime.js`、`CHANGELOG.md`、`docs/CHANGELOG-archive.md`）**：
  - `src/client/44-tab-usage.js` 使用 `// @intl-lookup-start` / `// @intl-lookup-end` 显式标记国际版查表作用域，`scripts/check-locales.mjs` 缺标或反序直接报错退出；
  - `cli-runtime.js` `ensureCli` 返回值新增 `installMethod: 'npm' | 'script'`；`scripts/release.mjs` 默认模式新增 `--wait-ci` 轮询检测远端 Release 与双资产就绪；将 `v1.x` / `v2.x` 历史归档至 `docs/CHANGELOG-archive.md` 并保留链接。
- **回归测试（`test/v305-ui-perf-engineering.test.js`）**：新增 6 组回归测试覆盖全部前端交互、轮询轻量化、词表边界与工程门禁加固项。

## 3.0.4 - 2026-12-16

### 后端高危安全、并发状态机、用量存储事务与前后端脱敏单源化修复
- **凭据脱敏补漏与前后端单源化（`lib/shared/redact.js`、`scripts/{client-build-shared,build-client}.mjs`、`src/client/30-feedback.js`、`lib/client.js`）**：
  - `redactPemPrivateKeys(text, { allowUnclosed = true, unclosedPlaceholder = '[REDACTED_PRIVATE_KEY]' })` 在 `allowUnclosed` 模式下持续消费全部孤立 `-----END ... PRIVATE KEY-----` 尾块，修复拼接多段无头私钥残片时第二段起泄露原文的问题并保持 $O(N)$ 单趟扫描；支持 `unclosedPlaceholder` 供前端沿用 `[REDACTED_TRUNCATED_PRIVATE_KEY]` 契约；
  - `KV_SECRET_RE` 补齐 `proxy[_-]?authorization`、`cookie`、`set-cookie`、`x-token`、`x-auth-token`；`AUTH_HEADER_KV_RE` 扩展覆盖 `Proxy-Authorization` 及带逗号参数的多段认证方案（如 AWS4 `Credential=..., SignedHeaders=..., Signature=...` 与 `Digest ..., response="..."`）；
  - 通过 `scripts/client-build-shared.mjs` `renderRedactBlock()` 与 `// @redact-block` 构建期插槽将 `lib/shared/redact.js` 单源内联至 `src/client/30-feedback.js` / `lib/client.js`，消除前后端双套脱敏漂移并同步覆盖无冒号 URL 令牌、孤立 PEM 尾块、Data URI、云密钥与敏感请求头；同步对齐 `test/{v257-p1-perf-fixes,v271-backend-hardening}.test.js` 断言。
- **用量存储压缩冷却门控与归档事务加固（`lib/shared/usage-store.js`）**：
  - 将 `compactCooldown === 0` 提升为所有压缩分支（含 `pendingOversizedArchive`、`pendingCorruptArchive`、`migratedFromLegacy`、`mustCompactBeforeAppend`、`needsCompact`、`appendsSinceCompact >= COMPACT_AFTER_APPENDS`）的统一前置门控，消除迁移/归档持续失败击穿冷却导致的写放大；
  - `compactDisk()` 将 `pendingOversizedArchive` / `pendingCorruptArchive` / `oversizedSourceFile` 的清零推迟至 `renameWithRetry(tmp, file)` 成功之后；若旧文件已归档但 `tmp -> file` 重命名失败则置 `mustCompactBeforeAppend = true`，禁止回退单条 `appendFile` 造成其余内存记录丢失；常规追加分支仅在 `!needsCompact && !mustCompactBeforeAppend` 时清除 `USAGE_WRITE_FAILED`。
- **切号状态同步、`maxConcurrency` 热唤醒、卸载守卫与跨源重定向防护（`lib/shared/{region-index,region-routes,region-controllers,net}.js`）**：
  - `invalidateCliCheck()` 同步清空 `runtimeStatus.accountError = ''`（覆盖账号 `select` 与 `remove`），消除切换至健康账号或删除异常账号后的错误残留；
  - `createConcurrencyGate` 将 `giveSlotToNext` 与 `drainWaiters` 提升至闭包顶层并暴露 `notifyLimitChanged()`，`acquireCallSlot()` 入口若存在旧排队则先按最新上限排空，`region-index.js` 在 `settings/document-updated` 回调调用 `notifyLimitChanged()` 实现 `maxConcurrency` 热调大/改回 `0` 即时唤醒；
  - `streamWith` 正常成功路径在 `recordCall(...)` 与 `logs.record(...)` 外层补齐 `if (!disposed)` 守卫；`region-index.js` 向 `createRegionRoutes` 传入 `getCliCheckEpoch`，`setup` 安装完成回写 `runtimeStatus.cliCheck` 时校验 `!isDisposed() && getCliCheckEpoch() === setupEpoch` 并附带 `accountId`；
  - `net.js` `isPrivateOrDnsReboundHost(hostname, { signal, timeoutMs = 2500 })` 为 `dns.lookup` 包装 2.5s 超时（`.unref?.()`）并联动请求 `signal`，`catch` 分支仅对官方域名白名单（`/(?:^|\.)(?:codebuddy|workbuddy)\.(?:cn|ai)$/iu`）放行代理侧远端 DNS 解析（兼容 `socks5h://`），其余不可解析跨源重定向目标默认 Fail-Closed 拦截。
- **跨平台测试兼容性与账号平台透传修复（`f54c8f8` · `lib/shared/accounts.js`、`test/`）**：
  - `accounts.js` `failover()` 与 `identityOf()` 向 `inspectCliCredential` 显式透传 `platform`，修复 Windows/非默认平台多账号故障转移与身份判定偏差；
  - 统一 `test/` 下跨平台文件权限与路径测试兼容及 Node 22 事件循环保活处理，使 GitHub Actions 跨平台 CI 全绿。
- **回归测试（`test/v304-backend-security-state.test.js`）**：
  - 新增 6 组回归测试覆盖全部 6 项修复（与 `f54c8f8` 一起构成 `v3.0.4` 完整交付）。

## 3.0.3 - 2026-12-11

### 全仓审计收官修复（第六轮全量扫透 · 2 项 P1 + 15 项 P2 清零）
- **凭据脱敏与诊断存储安全（`lib/shared/{redact,diagnostics}.js`）**：
  - 修复 `redactPemPrivateKeys` 在文本恰好以孤立 `-----END ... PRIVATE KEY-----` 尾块结束（无尾随换行或字符）时未置 `firstBeginHandled = true` 导致整段私钥原样返回的高危绕过；扩展 `KV_SECRET_RE` 三处引号尾锚至 `\\?(?=\r?\n|$)`，消除多行截断引号/跨行转义泄露密钥正文的漏洞；
  - `diagnostics.js` `clear()` 遇到 `requests/` 符号链接时按错误码保留 `LOG_UNSAFE_PATH` 安全告警；>2 MiB 超大样本尾部兜底正则扩展覆盖含 `.` 分段长令牌（超大 JWT）与 RFC 2045 折行多行 Base64 片段。
- **多账号事务隔离、额度状态机、CLI 响应分类与用量退避（`lib/shared/{accounts,region-controllers,cli-response,cli-runtime,usage-store}.js`）**：
  - 修复 `accounts.js` `mutate()` 吞掉读取旧 `index.json` 的非 `ENOENT` 异常（如 Windows 短锁）并在回滚分支无条件 `unlink(file)` 毁坏既有索引的高危隐患；回滚遇到 `prevMetadataSeen === true` 时禁止删库，优先恢复原文并兜底序列化 `prevState`；`route()` 与 `markExhausted()` 先核验账号存在于索引再处理，杜绝已删账号触发静默故障转移；
  - `region-controllers.js` `quotaPoll` 在 `getQuotaStore().write()` 返回后再次校验 `currentQuotaEpoch(key) !== epoch`，阻止并发断开/删号后向 `quotaState.byKey` 复活幽灵缓存；
  - `cli-response.js` `finalResult()` 在 JSON 数组无 `result` 帧时（含 `native` 与非 `native` 模式）回落返回最后一个错误帧交双区 `readResult` 与 `stderr` 统一分类；`cli-runtime.js` 为 Windows `loginCommand` Base64 解码表达式补齐外层括号 `(...)`；
  - `usage-store.js` 引入显式 `compactCooldown` 修复压缩失败后 `needsCompact = true` 击穿 20 条退避的写放大问题，首次从旧路径迁移压缩失败时通过 `!migratedFromLegacy` 避免创建残缺新文件永久屏蔽历史迁移。
- **前端交互闭环、无障碍结构与 CSS 优先级（`src/client/{41-tab-connection,43-tab-accounts,44-tab-usage,45-tab-logs}.js`、`src/client/styles/{00-tokens,20-components}.css`）**：
  - `LogsTab` 首屏加载失败后点击工具栏「查看普通日志」直接调用 `logAction('view')` 重试，无报告重试失败恢复 `logLoadError` 错误告警；`ConnectionTab` 与 `LogsTab` 对 `network.caFile` 统一应用 `redactUserPath` 脱敏本机用户名；
  - `AccountsTab` 在 `!accountState` 时渲染带 `role="tabpanel"` / `id` / `aria-labelledby` 与 `role="status"` 的骨架占位容器（消除悬空 `aria-controls` 并保持既有布局契约）；
  - `UsageTab` 将含可聚焦交互 `<rect role="button">` 的趋势图 `<svg>` 由 `role="img"` 修正为 `role="group"`；`00-tokens.css` 在 `@media (forced-colors: active)` 并列覆盖国际版区域选择器，`20-components.css` 将 `@container (max-width: 720px)` 移至 `.cb-table` 基础规则之后恢复生效，并重建 `lib/client.js`。
- **回归测试（`test/{v303-final-audit-fixes,v302-ui-a11y-engineering}.test.js`）**：
  - 新增 6 组覆盖全部 17 项修复的自动化回归测试，并同步 `UsageTab` `svg[role="group"]` 与 `svg[role="img"]` 断言（全量 526 项严格测试全部通过）。

## 3.0.2 - 2026-12-10

### 前端 CSS 级联防御、无障碍交互、账号与日志修复及工程文档同步（第五轮审计 · 前端与工程全量修复）
- **CSS 级联隔离与高对比度/窄屏响应式打磨（`src/client/styles/{00-tokens,10-base,20-components,30-tabs}.css`）**：
  - 移除自定义样式中的 `@layer` 分层包装，使 `.cb-ui ...` 规则保留正常非分层级联优先级，避免未分层宿主样式覆盖控件外观；
  - 将输入框 `:focus-visible` 的 `outline: none` 升级为 `outline: 2px solid transparent`，将 `.cb-tab[aria-selected="true"]::after` 激活线改为 `border-bottom-color`，并为 `.cb-dropzone:focus-within` 与 `Switch` 轨道/滑块边框补齐 Forced Colors 高对比度可见轮廓；
  - 限定 `.cb-ui .cb-section > .cb-card-hd` 直接子元素负边距并增加顶部圆角防溢出，为模型表补齐 `@container (max-width: 720px)` 响应规则，将日志行摘要断点提前至 `@media (max-width: 900px)` 并为 `.cb-chip` 增加省略截断，5 格指标条奇数末项增加 `grid-column: 1 / -1`、`.cb-toast-with-bar` 在 `@media (max-width: 640px)` 上移防遮挡保存条；清理 `--cb-bg-page`、`--cb-subtle`、`--cb-hover`、`--cb-radius-lg`、`.cb-metric-sub`、`opacity: 1 !important` 等死样式。
- **壳层无障碍语义、Toast 原子状态与路径/剪贴板加固（`src/client/{10-helpers,20-primitives,40-settings-shell,41-tab-connection}.js`）**：
  - `10-helpers.js` 为 `formatTime` 补齐 `Number.isNaN(d.getTime())` 兜底，新增 `redactUserPath()`（连接页 `cliCheck.path` 展示与 tooltip 前置脱敏本机用户名）与带 `textarea + execCommand('copy')` 降级的 `copyText()`，清理死常量 `T_BRAND`；
  - `20-primitives.js` 移除顶层影子常量 `groups`，升级 `Hint` 为暗色安全变量（`--cb-bg-elevated` / `--cb-text` / `--cb-border-strong` / `--cb-shadow-float`）、绑定 `id`/`aria-controls`/`role="tooltip"`、增加 120ms 移出延迟与二次点击关闭；
  - `40-settings-shell.js` 将 `<nav role="tablist">` 改为 `<div role="tablist">` 并为全部 5 组 `tab` / `tabpanel` 配对 `id`、`aria-controls`、`aria-labelledby` 与 `hidden`；常驻挂载 `aria-live` 通知容器、将关闭按钮命中区扩至 `minHeight: 24`；将 Toast 文本、语义色与递增序号收敛为单一原子 `toast` 状态，消除异步回调撕裂，并使 `error` / 多行 / 长错误消息保持常驻直至手动关闭；
  - `41-tab-connection.js` 将未配置代理文本从 `unknown` 修正为 `notConfigured`（中文「未配置」），`via` 改为 `viaProxy`。
- **模型、账号、用量、日志与嵌入式反馈功能修复（`src/client/{30-feedback,42-tab-models,43-tab-accounts,44-tab-usage,45-tab-logs}.js`）**：
  - `30-feedback.js` 修复截断 PEM 私钥（缺失 `-----END`）脱敏漏报为 `[REDACTED_TRUNCATED_PRIVATE_KEY]`，非激活态同步重置 `logLoading`，并将截图 `alt`、文件清单项与「不上传报告」说明纳入双语词表；
  - `42-tab-models.js` 能力筛选组补齐 `role="group"` 与 `aria-label`，移除不可排序列的无效 `aria-sort`，排序按钮触控高度升至 `minHeight: 24`，空状态重置按钮统一复用 `t('resetFilters')`；
  - `43-tab-accounts.js` `clearAccountUiCache` 同步递增 `nextQuotaSeq(id)`、`quotaAsked` 改为绑定登录状态的 `Map`，`confirmAccountLogin` 清理缓存后立即重载额度并弹出 `t('accountLoginConfirmed')`；复制授权链接失败改为显式 `showError`，加载骨架屏添加 `role="status"`；
  - `44-tab-usage.js` 硬化 `safeCsvCell` 防护换行/前导空白注入公式，为趋势图与模型柱图补齐 SVG `role="img"` / `aria-label` 与柱条 `role="button"`/`aria-label`，清理死样式常量 `cellStyle`/`thCellStyle`/`cb-bar-col`；
  - `45-tab-logs.js` 为诊断列表首屏加载失败增加 `logLoadError` 显式告警与重试按钮（不再静默展示空列表），移除死 `preview` 分支与展开「查看日志」时的重复 `GET` 请求。
- **双语词表、工程脚本、文档对齐与回归测试（`locales/*.json`、`scripts/{check-locales,release}.mjs`、`README*.md`、`docs/cn/TOOL_COMPATIBILITY*.md`、`test/v302-ui-a11y-engineering.test.js`）**：
  - 补全 `locales/{cn,intl,feedback}.{zh,en}.json` 新增词条并修复 `intl.en.json` `{notice} Basic` 空格缺失与 `networkHint` 文案；`scripts/check-locales.mjs` 支持多行查表对象校验；`scripts/release.mjs` `--local-release` 同步发布/替换 `SHA256SUMS-${target}.txt`；
  - 对齐中英文 `README` 与工具适配文档的双区域预算（20 MiB 文本 / 24 MiB `image-jsonl` 图片流）与用量看板描述；
  - 新增 `test/v302-ui-a11y-engineering.test.js`（5 组测试），并按新实现同步 `test/{v300-ui-redesign,hint,v271-backend-hardening,checkin-client}.test.js` 断言。

## 3.0.1 - 2026-12-10

### 后端安全纵深、网络代理与多账号状态机加固版（第五轮审计 · 后端全量修复）
- **网络代理、上游 HTTP 与本地接口安全（`lib/shared/{net,upstream-http,local-http,region-routes}.js`、`lib/intl/local-http.js`）**：
  - 修复 HTTPS 代理 `CONNECT` 隧道未显式传入 `servername` 导致 Node.js 取 `Host` 头（目标域名）校验代理证书必报 `ERR_TLS_CERT_ALTNAME_INVALID` 并泄露 SNI 的高危缺陷；为 `createProxyFetch` 重定向总超时错误补充 `err.name = 'TimeoutError'`；
  - `readBoundedJson` 改为入口固定截止时间戳 `deadlineAt` 防止慢滴灌无限续命、改用独立 `Uint8Array` 视图拷贝并增加 `reader.cancel()` 短超时保护；
  - `trustedLocalRequest` 收紧存在 `Origin` / `Sec-Fetch-Site` 的本地 `GET` 校验至同源（防同机跨端口站点探测 `/status?checkCli=1`）；对齐 `lib/intl/local-http.js` `readLocalJson` 参数签名；`preflight` 拦截 `configDir` 的 UNC 路径与控制字符（先于 `lstat`）。
- **诊断软链防护与凭据脱敏深化（`lib/shared/{redact,diagnostics}.js`）**：
  - `redactCommonSecrets` 与 `redactPemPrivateKeys` 补齐 5 类绕过：未闭合截断引号 KV、无引号多词 `Authorization` 认证头（如 `Token`/`ApiKey`）、大小写不敏感 `;BASE64,` 预检、RFC 2045 多行折行 Base64 Data URI，以及前置 `-----END CERTIFICATE-----` 掩护后续私钥尾块的问题；
  - `diagnostics.js` 启动 `ready` 无论主日志是否存在均校验 `requests` 目录软链，`recordRequestSample` 在 `mkdir` 前先检验 `LOG_UNSAFE_PATH` 与双向软链防外部建目录；`>2 MiB` 样本尾部新增跨切点残余长凭据/Base64 兜底遮盖。
- **多账号、额度、维护、CLI 协议与存储状态机（`lib/shared/{cli-response,region-controllers,region-index,accounts,account-helpers,account-maintenance,cli-credentials,quota-store,quota-client,usage-store,prompt-rewrite,model-catalog,cli-runtime,cli-process}.js`、`lib/{cn,intl}/cli-response.js`、`lib/intl/request.js`）**：
  - `failureNotice()` 改为按行拼接并同时保留 `HTTP <status>` 前缀行与原始行，彻底修复多字段错误帧击穿 `^` / `^...$` 正则导致 `402`/`429` 故障转移失效的问题；双区 `readResult` 识别无 `is_error` 的 `type: "error"` 帧并在未知主帧下回落 `stderr` 二次分类；
  - `region-controllers.js` 补全 401 重试遇瞬态网络错误的 `else return retryOutcome`（阻止误计拒绝并清空合法 `refreshToken`）、锁外写回采用 `activeRefreshToken`、`quotaPoll` 写入新授权后推进 `epoch`；`region-index.js` 预检异常补齐 `!disposed` 守卫；
  - `accounts.js` 为 `quotePs()` Base64 降级表达式补齐外层括号修复 PowerShell 参数模式报错、`mutate()` 回滚恢复 `metadataSeen` 防止首次新建失败永久锁死库、`failover()` 在无新鲜凭据时降级选用 `CLI_CREDENTIAL_EXPIRED` 备用账号；
  - `account-maintenance.js` 为预中止 `AbortSignal` 立即短路零调用零未捕获拒绝、`keepaliveAccount` CLI 升级等待校验 `epochOf(key)` 防 `forget()` 后复活已移除账号、`listTargetConfigs` 纳入已过期默认账号、`checkinAccount` CLI 令牌 401 时回落同账号设备授权重试一次，并修复定时重试保留 `deviceDate`/`expiresAt` 与前序 `QUOTA_REFRESH_REJECTED` 错误码；
  - `cli-credentials.js` 全量改用 `readFileWithRetry` 抵抗 Windows 短锁；`quota-store.js` 扩展跨进程刷新锁等待上限至 ~24s 并在超时 fail-closed、严格比对 `clear()` CAS 空令牌；`quota-client.js` 翻页前中止返回 `QUOTA_NETWORK`；`usage-store.js` 先写临时快照再归档旧文件且失败回退 `appendFile`，并引入 500 条滞回缓冲裁剪；
  - `prompt-rewrite.js` 为 `Claude Code` 启用 `pathGuard`、补 ASCII 词边界与 `.exe`/`.asar` 等后缀保护；`model-catalog.js` 修复中文紧邻倍率解析（`0.5x积分`）与 JSON-RPC 401 识别；`cli-runtime.js`/`account-helpers.js` 拦截非法 `proxyUrl` 注入；`cli-process.js` 总超时解析 `stderr` 错误码；移除 `lib/intl/request.js` 过时的图片不支持提示覆盖。
- **回归测试（`test/v301-backend-audit-fixes.test.js`）**：新增 15 组覆盖全部后端安全、代理、协议、多账号与存储加固项的自动化测试（含真实 PowerShell 带智能撇号路径执行验证）。

## 3.0.0 - 2026-12-09

### 前端视觉体系与信息架构全面重设计（精密现代桌面工作台风 · 第四轮审计视觉大版）
- **构建期零依赖 CSS 分层模块化与现代设计令牌体系（`src/client/styles/{00-tokens,10-base,20-components,30-tabs}.css`、`scripts/{client-build-shared,build-client}.mjs`、`src/client/10-helpers.js`）**：
  - 彻底取代原 107 行手写模板字符串与数百处重复内联样式对象，通过 `CLIENT_STYLE_PARTS` 与 `// @styles-block` 在构建期无损内联四层模块化 CSS（保持单文件零外部依赖自包含产物 `lib/client.js`）；
  - 严格遵循现代 Web 设计与无障碍最佳实践：采用确定性 `@layer cb-tokens, cb-base, cb-components, cb-tabs, cb-utilities;` 级联层；基于 `color-mix(in oklab, ...)` 构建四级表面明暗阶梯（规避 Chromium 低色度 `oklch` 偏粉），原生通透适配 DSH 亮/暗双主题；支持 CN 科技蓝（`#2563eb`）与 INTL 沉稳靛青（`#0284c7` / `#0ea5e9`）双区域微色锚（穿透嵌套 `.cb-ui` 与 Switch 轨道联动）；提供 `@media (forced-colors: active)` 高对比度兜底与 `prefers-reduced-motion` 动画减弱支持；清理全部已废弃旧内联样式常量。
- **壳层顶栏、原语与五大页签全面重设计（`src/client/{20-primitives,30-feedback,40-settings-shell,41-tab-connection,42-tab-models,43-tab-accounts,44-tab-usage,45-tab-logs,50-entry}.js`、`locales/cn.{zh,en}.json`）**：
  - **顶栏与导航**：精绘矢量品牌 SVG 徽标 `.cb-brand-mark`、版本号胶囊 `.cb-version-tag`、CSS `::before` 伪元素地区色点切换器（不污染按钮文本 DOM）、伪元素激活指示线的现代 Tab 栏（彻底消除 1px 垂直溢出滚动条）、毛玻璃底浮 `.cb-save-bar` 与带状态图标 `.cb-toast`；
  - **连接与行为**：精简首卡头并引入统一 `.cb-conn-env-bar`、移除重复 `cliCheckNote`、8 项开关按「对话与传输行为 / 账号自动化 / 诊断与样本采集」三分组排布、高级表单升级为桌面对称 2 列响应网格 `.cb-form-grid`（`<input>`/`<select>` 统一表面底色，且推理强度补齐 `item.name || item.id` 兜底）；
  - **模型目录**：将 4 层堆叠筛选压缩为 2 层一体化 `.cb-toolbar`，表格启用 `container-type: inline-size`、粘性表头、右对齐等宽数字、窄屏 `min-width: 680px` 平滑横向滚动，以及停用行 `.cb-row-disabled` 变淡同时保持右侧开关列 `.cb-td-action` 清晰可点；
  - **账号与额度**：外层改用 `.cb-section-plain` 根治 4 层套娃边框；新增首字母 `.cb-avatar` 徽标；将额度包明细归位至右侧 `.cb-credit-panel` 消除跨列视觉撕裂；未授权态左对齐；其他账号独立为 `.cb-acct-list-card` 且按钮主次分明；
  - **Token 用量**：顶部筛选器去卡片化；构建带水平虚线网格、Y/X 轴刻度、键盘可聚焦柱条与自绘即时 Hover Tooltip（`.cb-chart-tip`）的矢量 SVG 趋势柱图；融合原重复的模型堆叠条与表格为单一可视化构成卡；升级 68×68 缓存命中环与零失败健康态卡片（同时补齐 `okCalls` 统计兜底）；
  - **日志与嵌入式反馈**：6 按钮语义分组，日志条目升级为单容器 CSS Grid 等宽对齐列表；`IssueFeedback` 新增 `embedded` 属性彻底修复嵌入日志页时的双标题打架问题，并升级水平 3 级图例 `.cb-tier-legend` 与自定义拖拽上传区 `.cb-dropzone`；同步清理废弃的 `colCalls`/`perModelTitle` 词表键，保持零候选死键。
- **测试现代化与亮暗双主题实机验收（`test/{v300-ui-redesign,accounts-ui,models-ui,v241-ui,v257-p1-perf-fixes}.test.js`）**：
  - 按类名与行为语义现代化 4 处旧内联样式字面量断言，新增 `test/v300-ui-redesign.test.js` 覆盖构建期 CSS 令牌合约与壳层/5 大页签/嵌入式反馈无头渲染行为；
  - 完成 1280px 亮色、暗色 + 国际版、720px 窄宽双轮实机浏览器可视化验收（0 JS 控制台报错），针对实机发现完成国际版色锚穿透、Tab 无垂直滚动条、窄屏表格横滚与跨内核下拉框箭头统一打磨。

---

- [查看 v1.x / v2.x 历史更新归档](docs/CHANGELOG-archive.md)
