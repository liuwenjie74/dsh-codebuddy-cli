# 更新记录 / Changelog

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

## 2.8.1 - 2026-12-09

### 后端 P1 竞态死锁修复、流式背压内存优化与发布包体减重（代码审计第四轮 · 稳定性与工程版）
- **P1 并发死锁与切号状态锁死修复（`lib/shared/{region-controllers,region-index,region-routes}.js`）**：
  - 修复 `maxConcurrency` 从默认 `0` 运行时热改为正数时，在途无限制请求的空 `release()` 不会唤醒 `slotWaiters` 队列从而引发全区后续调用永久死锁的高危缺陷；`createConcurrencyGate` 接入动态 `getLimit`，在释放槽位时按最新生效上限唤醒队首等待者（热改回 `0` 时全部放行）；
  - 为 `checkCli` 引入单调递增 `cliCheckEpoch` 并在切换/移除账号时主动重置 `runtimeStatus.cliCheck`，彻底修复切号后状态页 `cliCheck`/`cliRuntime`/`loginCommand` 永久卡死在旧账号过期快照的问题；
  - `createQuotaController` 向上游请求透传插件卸载 `signal`；并发排队取消记录补齐 `durationMs` 与 `imageRequest`。
- **并发探测竞态、凭据净化与签到重试边界修复（`lib/shared/{cli-runtime,quota-client,quota-store,checkin-client}.js`）**：
  - `cli-runtime.js` `inspectCli` 在末位订阅者取消时同步移除 `inspectInFlight` 并在复用前校验未中止，彻底杜绝异步结算窗口内并发调用被僵尸任务连坐报 `ABORTED`；
  - `quota-client.js` 为 `X-Refresh-Token` 与 `Authorization` 鉴权头补齐 `cleanHeaderValue` 净化、清理死导入并将第 2+ 页翻页网络异常统一归类为 `QUOTA_NETWORK`；`quota-store.js` 拒绝包含控制字符（如 CR/LF）的异常令牌；
  - `checkin-client.js` 国内版领奖步在非 JSON 判断前优先识别 `401/403` 返回 `CHECKIN_UNAUTHORIZED`（保障自动刷 Token 重试链路），并为三处 `catch` 补齐 `signal?.aborted -> CHECKIN_ABORTED`。
- **流式背压直连与代码去重（`lib/shared/{request,region-index,model-response,redact,diagnostics,request-audit}.js`、`lib/intl/{diagnostic-facts,diagnostics,cli-response,cli-process}.js`）**：
  - `makeImageStreamInput` 改为按段输出有序 JSONL 片段数组 `chunks` 并由 `region-index.js` 直传 `runImageProcess`，真正激活 `cli-image-process.js` 的 `drain` 背压泵并消除最大 24 MiB 连续大字符串拼接峰值（保留惰性 `input` getter 兼容既有调用方）；
  - `model-response.js` 单容器回退路径复用 `parsedSpanCache.get(0)` 避免二次 `JSON.parse`；抽取 `lib/shared/redact.js` 统一凭据脱敏规则（同步覆盖 RFC 2397 MIME 参数 Data URI）与 `lib/intl/diagnostic-facts.js` 消除国际版内部白名单重复。
- **发布包体减重与工程门禁加固（`package.json`、`locales/intl.{zh,en}.json`、`scripts/{check-locales,release}.mjs`、`.github/workflows/{ci,release}.yml`、`docs/RELEASE.md`、`test/v281-backend-engineering.test.js`）**：
  - `package.json` `files` 移除 187 kB 的 `CHANGELOG.md` 与内部文档 `docs/RELEASE.md`，`.tgz` 压缩包体积立减 ~24%；
  - `scripts/check-locales.mjs` 补齐对 `44-tab-usage.js` 近 90 个对象查找表翻译键的静态校验，清理死变量与 `locales/intl.*.json` 中与 CN 逐字重复的 `usageTotals`；
  - `scripts/release.mjs` 复用 `scripts/run-tests.mjs` 递归发现并消除重复全仓语法/词表检查；`ci.yml` 补齐 `test/**/*.cjs`；`release.yml` 补齐 `Syntax check` 并在 Linux CI 打包侧生成权威 `SHA256SUMS-<version>.txt` 随 Release 上传；同步修复 `test/v271-backend-hardening.test.js` 跨日硬编码日期。

## 2.8.0 - 2026-12-08

### 双区协议与诊断收敛、主控模块拆解、网络/背压优化与工程门禁升级（代码审计第三轮 · 架构与工程收官版）
- **CN / INTL 双区诊断、流式协议与请求改写收敛（`lib/shared/{diagnostics,request,prompt-rewrite}.js`、`lib/{cn,intl}/{diagnostics,diagnostic-facts,cli-image-process,cli-response,request}.js`）**：
  - `lib/shared/diagnostics.js` 统一导出 `UUID_V4_RE`、`sanitizeRewriteFacts`、`sanitizeResponseSummary`（过滤 `containerSummaries` 中的 `null`/非对象元素消除读盘崩溃）；CN 补齐 `streamInputBytes`、`cancelled`、`offloadImagesRequested`、`historyOffloadedImages` 及 `resultTypeValid` 判定一致化；INTL 统一 `PROCESS_NUMBER_LIMITS.timeoutMs` 上限至 `2_147_483_647` 并补齐 `IMAGE_OFFLOAD_REQUIRED` 下的 `offloadImages`；
  - 双区 `cli-image-process.js` 补齐 `'502'` 错误帧状态码归类为 `CLI_NETWORK_ERROR`；CN 补齐 `post-result-sequence`（收到最终结果后出现逆序 `system/init` 帧即拒绝，同时保持既有元数据/扩展帧兼容）及 `error?.code === 'ENOENT'` 空安全与统一文案；INTL 补齐 `channel: 'image-jsonl'` 与 `exitSignal` 字段；
  - CN `cli-response.js` 补齐 `clean` 字符串空安全与跨流 `'mixed'` 归因；INTL `cli-response.js` 放开 `timeoutMs`、补齐 `channel`/`exitSignal`/`terminationInitiator` 枚举并在非 `native` 失败路径同样保留 `responseDiagnostics`；
  - `lib/shared/request.js` 与 `lib/intl/request.js` 拆分 `cliStageLabel`（纯文本「CLI 编码输入」）与 `imageStageLabel`（图片流「CLI 图片输入」），修复国际版纯文本超限误报图片文案；关闭改写但开启样本采集时同步 `rewrite.residual` 与 `identities.uncovered`；
  - `lib/shared/prompt-rewrite.js` 改进 `looksLikePath(text, start, end)`，精准判断紧邻前/后路径分隔符（不跨空白），正常改写 `"CodeBuddy / DeepSeek Harness"` 并列短语并保护 `"DeepSeek Harness/resources/app.asar"` 等相对路径。
- **`region-index.js` 千行主控拆解与网络/进程背压优化（`lib/shared/{region-index,region-metrics,region-routes,cli-image-process,cli-process,net}.js`、`lib/{cn,intl}/index.js`）**：
  - 将原 1,350 行 `lib/shared/region-index.js` 拆分为 `lib/shared/region-metrics.js`（运行态指标与用量统计状态机）、`lib/shared/region-routes.js`（五大受保护本地管理路由）与瘦身后的 `lib/shared/region-index.js`（主控装配与流式调用管线）；显式将 `settings/document-updated` 监听托管进 `ctx.effect` 释放；清理 `accounts.route` 死参数与冗余 `localJsonInvalidError`；
  - `lib/shared/cli-image-process.js` 分段数组写入 `stdin` 接入 Node.js `Writable` 背压（`drain`）控制；`lib/shared/cli-process.js` 移除只写未读 `overflow` 死变量并对绝对路径 `taskkill.exe` 改用原生 `node:child_process` `spawn`；
  - `lib/shared/net.js` 跨源重定向同步剥离自定义 `Host` 头，`createProxyFetch` 多跳重定向按初始 `timeoutMs` 总预算递减超时，防止 6 跳放大总耗时。
- **工程脚本、CI 与测试发现门禁升级（`scripts/{check-locales,check-links,sync-version,release,run-tests}.mjs`、`.github/workflows/release.yml`、`locales/guidance.{zh,en}.json`、`package.json`、`test/v280-convergence-engineering.test.js`）**：
  - `scripts/check-locales.mjs` 改为直接扫描 `src/client/*.js`（排除内联词表模块）消除死键盲区，新增中英 `{placeholder}` 占位符集合一致硬校验、反馈面板 `feedbackZh.*`/`feedbackHeading*` 必选键校验，并在 `domainPrefix` 补全 `LOG|USAGE`（同步在 `locales/guidance.{zh,en}.json` 补齐 9 条 `LOG_*`/`USAGE_*` 双语处置指引）；
  - `scripts/check-links.mjs` 对 Markdown 中匹配本仓前缀的 GitHub `blob/tree` 绝对链接同步校验本地文件存在性；`scripts/sync-version.mjs` 将围栏判定升级为严格状态机（区分 ```` ``` ```` 与 `~~~` 且要求同字符闭合）；
  - `scripts/release.mjs` 与 `.github/workflows/release.yml` 在复用已有 GitHub Release 时同步更新 Release Notes 正文；新增零依赖递归测试运行器 `scripts/run-tests.mjs` 并接入 `package.json` 全部测试脚本；
  - 新增 `test/v280-convergence-engineering.test.js` 覆盖上述全部收敛与工程升级项。

## 2.7.2 - 2026-12-08

### 前端交互修复、双语词表纠偏、可访问性（a11y）与文档同步（代码审计第三轮 · 前端与体验修复版）
- **前端核心交互与边界缺陷修复（`src/client/{20-primitives,30-feedback,40-settings-shell,41-tab-connection,42-tab-models,43-tab-accounts,44-tab-usage,45-tab-logs,50-entry}.js`、`lib/shared/region-index.js`）**：
  - `ModelsTab` 修复点击「状态列」降序排序完全失效及非状态列无法跨启/停分组全局排序的问题（默认仍保持已启用在前，点击任意表头列后全局升降序并以启停态稳定兜底）；
  - `AccountsTab` 将当前选中独立账号的名称标题与「改备注」/`InlineRename` 移出已登录分支，未登录或凭据异常时不再丢失名称与重命名入口；`cancelAdd` 补齐 `action`/`readOnly` 并发锁守卫；`commitRename` 仅在服务端成功时关闭编辑框避免失败丢失草稿；后端在 `status.accounts.defaultUsage` 透出默认账号独立用量并在前端优先消费，避免选中默认账号时误展全区合计；
  - `InlineRename` 按 `Enter` 前校验 `disabled` 与非空输入；`ConnectionTab` 悬停 `title` 展示脱敏后的完整可执行路径，按 `prefBusyKey` 精准定位对应开关行的“保存中…”提示消除布局跳动；
  - `UsageTab` 修复 `cacheReadTokens > inputTokens` 时分模型堆叠条形图溢出 `100%` 被 SVG 截断，CSV 导出先校验时间戳合法性防止抛 `RangeError`，并去重 `bucketVal`；
  - `LogsTab` 统一 `isCancelledEntry` 取消口径对齐计数、隐藏开关与「失败/取消」分段筛选，清空日志直接置空条目避免二次 GET 闪烁骨架屏，超 80 条时展示截断提示；
  - `IssueFeedback` 合并 grid 行内的标记/提示/标签消除错位、移除 `<textarea>` 非法 `type` 属性，并为非安全上下文（局域网 HTTP 无 `crypto.subtle`/`randomUUID`）提供标准纯 JS SHA-256 与随机 ID 降级；
  - 为 `UsageTab`、`LogsTab` 与 `useRegionReadiness` 全部 3 处裸 `fetch` 补齐超时中止保护，`useRegionReadiness` 增加浅比较避免状态未变时整树无效重绘。
- **高频误导文案纠偏、词表清理与可访问性（a11y）升级（`locales/{cn,feedback}.{zh,en}.json`、`src/client/{20-primitives,40-settings-shell,45-tab-logs}.js`）**：
  - 拆分通用 `copied`（「已复制 / Copied」）与 `copiedLoginCommand`（「已复制登录命令 / Sign-in command copied」），修复复制日志/授权链接/诊断 ID 误报“已复制登录命令”；刷新额度加载态改用 `quotaLoading`（不再报“正在检测模型…”）；新增 `noMatchingLogs` 替代日志空搜索的“没有匹配的模型。”；消除批量维护结果硬编码中文全角冒号；
  - 清理 `locales/feedback.{zh,en}.json` 中 3 个死键（`feedbackBasics`/`feedbackStory`/`feedbackEvidence`）及断层序号 `"4. "`，更新 `feedbackDetailNote` 指向日志页顶部采集按钮；修正 `cn.*.json` 的 `noticeDetail` 占位符（`{classification}`）、`ACCOUNT_MODEL_INVALID` 与过时的进程/代理文案；
  - 可访问性补全：`SettingsLauncher` 补充 `useScopedStyles()` 样式注入；`Hint` 在键盘聚焦与悬停展开态均支持按 `Escape` 关闭；`tablist` 支持方向键/`Home`/`End` 转移焦点、roving `tabIndex` 并移除非法 `aria-pressed`；Toast 关闭按钮改用独立 `closeNotice` 标签；日志搜索框补全 `aria-label`。
- **文档对齐与全仓验收（`README.md`、`README.en.md`、`docs/安装与迁移.md`、`test/v272-ui-i18n-a11y.test.js`）**：
  - 修正中英文 README 用量总览为 5 格，修正 `docs/安装与迁移.md` 关于额度耗尽自动换号开关的描述；
  - 新增 `test/v272-ui-i18n-a11y.test.js` 覆盖非安全上下文 SHA-256 降级、模型表格全局升降序、未登录独立账号重命名与草稿保留、a11y 属性、词表与文档对齐；同步更新 `test/models-ui.test.js` 与 `test/v241-ui.test.js`，全仓 `npm run check:all` 与 `npm run test:strict`（`486 / 486`）全部通过。

## 2.7.1 - 2026-12-08

### 后端安全纵深、P0 稳定性、CLI 安装路径与状态存储一致性全面加固（代码审计第三轮 · 后端修复版）
- **P0 进程崩溃消除与锁/代理关键缺陷修复（`lib/shared/{quota-store,net,local-http}.js`、`lib/intl/local-http.js`）**：
  - 修复 `quota-store.js` 中 `serializeKey` 与 `refreshWithLock` 裸调 `next.finally(...)` 未处理派生 Promise 拒绝的问题，彻底杜绝磁盘/刷新异常触发 Node 22 `UnhandledPromiseRejection` 导致宿主进程崩溃；延长跨进程刷新锁退避等待至 ~8–10 秒、禁止静默吞掉 `symlink-not-allowed`、写锁异常清理 0 字节死锁文件并在 Windows 下归一化 `key` 大小写；
  - 修复 `net.js` 中 `singleProxiedRequest` 同时传 `agent: false` 与 `createConnection` 导致 Node.js 静默忽略 `createConnection`、请求绕过 HTTP/SOCKS5 代理隧道直接裸连公网的高危缺陷；`isPrivateOrLoopbackHost` 剥离 FQDN 末尾点号并拦截单标签及 `.internal`/`.local`/`.lan`/`.home.arpa`/`.localdomain` 等常见内网后缀；为 `singleProxiedRequest` 补充 `arrayBuffer()` 原始字节接口与 `settled` 守卫；
  - `local-http.js` 对 GET 请求同步拦截 `Sec-Fetch-Site: cross-site`、按服务端实际协议校验跨协议 `Origin`、兼容 `Uint8Array` 块并在超时分支清理异步迭代器；`lib/intl/local-http.js` 透传 `timeoutMs`。
- **三端 PEM ReDoS 根治与日志/请求/反馈脱敏加固（`lib/shared/{diagnostics,request-audit}.js`、`src/client/30-feedback.js`）**：
  - 前后端三处 PEM 私钥脱敏由回溯正则重构为严格 $O(N)$ 单趟线性扫描（`redactPemPrivateKeys`），消除重复未闭合 `BEGIN` 引发的数秒主线程卡死；
  - 修复 `diagnostics.js` 启动遇 `LOG_UNSAFE_PATH` 被误当损坏文件在 `assertNoSymlink` 前归档绕过符号链接保护的漏洞，细化符号链接与普通文件阻塞错误区分；修复 `persistIfDirty` 提前清零 `dirty` 导致瞬态写盘失败永久丢数；`recordRequestSample` 改为按 64 KiB UTF-8 字节安全截断；
  - 统一 `request-audit.js`、`diagnostics.js` 与 `30-feedback.js` 脱敏规则，补齐未闭合 PEM、KV 敏感键、单/双引号转义、含冒号 `Bearer`、Windows JSON 双反斜杠路径及 UTF-16 代理对边界截断保护。
- **CLI 安装路径阻断修复、启动解析与凭据目录安全（`lib/shared/{cli-runtime,cli-invocation,cli-credentials}.js`、`locales/cn.{zh,en}.json`）**：
  - `cliCandidates` 补充 `<base>/cli/node_modules/.bin`（双平台），彻底修复 `ensureCli` 执行 `npm install --prefix` 后必报 `CLI_NOT_FOUND` 被迫回退无签名脚本（及 Windows ARM64 失败）的阻断问题；`ensureCli` 优先走 `arrayBuffer()` 保障 SHA-256 与 UTF-8 字节保真并校验直连最终落点仍为官方 HTTPS 域；`inspectCli` 入口拦截预取消信号并补齐 `stat.isFile()` 校验；配置代理时同步注入 `ALL_PROXY`/`all_proxy`；
  - `cli-invocation.js` 剥离 Windows `PATH` 项首尾双引号、拒绝 `.cmd` shim 解析出的 UNC 路径并校验 `isFile()`；
  - `cli-credentials.js` 将 `assertSafeAuthDirectory` 扩展至全部 4 层（含 `CodeBuddyExtension`）、在续期写盘前增加 TOCTOU 复检、透传 `CLI_CREDENTIAL_UNSAFE` 并补齐 `accountIdentityUNSAFE` 双语词条；统一 `parseExpiresAtMs()` 与 `expMs` 降序选候选，写回前严格校验 token 类型/长度并 `try/catch` 包装 `refreshFn`。
- **并发状态机、账号/维护一致性与热重载防护（`lib/shared/{region-controllers,account-maintenance,accounts,account-helpers,region-index,model-prefs}.js`）**：
  - `region-controllers.js` 改用全局单调递增 `epochSeq` 且 `removeAccount` 保留 epoch 墓碑，彻底阻断已删账号凭据被在途请求幽灵复活；补齐首次刷新拒绝分支 `stale()` 与写删盘容错；`createConcurrencyGate` 升级为 FIFO 槽位 handoff 防高并发插队饥饿；为 `quotaState.pending`/`quotaLoggedAt` 增加 TTL 惰性淘汰上限；
  - `account-maintenance.js` 引入账号 epoch 与 `forget` 主动 abort（同步联动 `quotaDisconnect`）；`attachSharedAbort` 订阅归零同步移除 `inFlight*` 消灭僵尸任务；取消态禁止覆写当日成功缓存；修复 `keepaliveAccount` 升级双刷失败令牌、`checkinAccount` 缓存令牌 401 持锁刷新重试、国际版无独立账号/非 Windows 平台纳入 `legacy` 维护；
  - `accounts.js` `load()` 接入 `readFileWithRetry`、`add()` 在 `commitHooks` 重命名失败时补偿回滚 `index.json` 消灭无目录幽灵账号、`failover()` 移出串行队列并预检目录安全、`serializedRead` 超时跳过幽灵读；`login.ps1` 与 `isolatedAccountEnv` 对齐敏感环境变量、通配 `NO_PROXY`、`HOMEDRIVE`/`HOMEPATH` 及 `ALL_PROXY`；
  - `region-index.js` 同步 `releaseAccount()` 与 `releaseActive()` 并单独维护 `legacyActiveCalls` 保护 `.info` 写锁；卸载置 `disposed` 守卫防止异步 `catch` 污染已 flush 日志；`acquireCallSlot` 取消记账、`checkCli` 遇 `ABORTED` 不入 5s 节流并隔离账号状态、删除账号清理 `lastCliCheckedAt`、`setModelVisibility` 防全隐藏逻辑下沉 `model-prefs.js` 串行写事务内（同时保留 `MODEL_PREFS_UNSAFE` 并消除并发读写竞态）。
- **图片预算、用量存储与上游解析边界加固（`lib/shared/{images,usage-store,quota-client,checkin-client,upstream-http,request,model-catalog,model-response}.js`）**：
  - `images.js` 保留单次附件读取与 Base64 编码缓存，并按实际推入 `nativeImages` 的发送份数累加 8 MiB 预算与卸载基数，确保与真实 CLI 载荷严格一致；
  - `usage-store.js` 启动按体积阈值与过期裁剪落差触发压缩避免高频重启撞破 16 MiB、修复 `legacyFile` 超限归档路径、剥离 `query({ now })` 的破坏性 `pruneInMemory(now)`、修复反序日期丢首尾天与 `image-offload` 误计入 `errorCalls`、保留 `USAGE_UNSAFE_PATH` 及修复 DST/跨天小时桶；
  - `quota-client.js` 翻页失败直接返回失败不再伪装 `ok: true` 截断余额；`checkin-client.js` 全面迁移至 `timedFetch`、预检超时早退并拒绝国际版 `/v2/report` 空 `{}` 假成功；`upstream-http.js` 加固 `readBoundedJson` reader 释放、chunk 类型拷贝与读体超时；
  - `request.js` 扩展内联图片 data URI 正则覆盖 RFC 2397 MIME 参数与换行折行 Base64；`model-catalog.js` 收紧倍率正则排除字母粘连、为 `401` 补词边界、`ABORTED` 不入 60s 冷却与已退出进程不建冗余 `cleanupTimer`；`model-response.js` 严格校验原生结构化 `text`/`toolCalls` 类型、为 `canonicalValue` 增加 32 层深度守卫并阻止多代码块跨块误剥离 markdown fence。
- **回归测试与全仓门禁（`test/v271-backend-hardening.test.js`）**：
  - 新增 8 组专项回归测试覆盖上述全部 P0/P1/P2 修复点，同步更新 `test/v262-runtime-convergence.test.js` 与 `test/cli-credentials.test.js`；重建前端产物并全量通过 `npm run check:all`、`npm run test:strict` 与 `npm pack --dry-run`。

## 2.7.0 - 2026-12-08

### 前端设置页模块化拆分、交互性能与文案工程化加固（代码审计第二轮 · P2/P3）
- **设置页模块化拆分与页签渲染隔离（`src/client/{40-settings-shell,41-tab-connection,42-tab-models,43-tab-accounts,44-tab-usage,45-tab-logs}.js`）**：
  - 移除原 2,013 行单文件 `40-settings-page.js`，按壳层与业务页签拆分为 6 个模块文件，全部 5 个页签组件采用 `React.memo` 隔离并下沉各自独占状态与异步请求，消除搜索过滤、用量切换与日志浏览触发的跨页签全树重渲染；
  - 解除 `/status` 轮询 `useEffect` 对 `action` 的依赖，改为 `actionRef` + 动态递归 `setTimeout`，操作起止不再销毁重建轮询或中止在途请求；
  - `src/client/50-entry.js` 优化 `useRegionReadiness`，用渐进 4 次重试与 30s 焦点/可见性冷却抑制单区域用户切屏探测风暴；
  - `ConnectionTab` 展示 `status.setup.installDiagnostics` 结构化诊断详情并优先消费服务端 `status.installationGuide`；`lib/shared/region-index.js` 在 `/accounts` `add` 响应体返回 `addedAccountId`，前端按 ID 精准对齐 `prepareLogin`；`30-feedback.js` 附件条目改用唯一 `id` 作为 React `key`。
- **词表完善、错误指引齐备与项目文档对齐（`locales/*`、`docs/*`、`scripts/check-locales.mjs`）**：
  - 新增 `fix_TOOL_CALL_INVALID`、`fix_ACCOUNT_STORE_INVALID`、`fix_ACCOUNT_UNKNOWN`、`fix_KEEPALIVE_FAILED`、`fix_CLI_REFRESH_FAILED`、`fix_QUOTA_STORE_INVALID`、`fix_QUOTA_STORE_INVALID_KEY` 及 `setupDiagnostics` 双语词条，同步扩展 `check-locales.mjs` 错误码正则识别多参 `fail()` 与回退表达式；
  - 修正双区 `usageNote`（90 天本地持久化）、`intro` / `subtitle`（按需刷新）并补全国际版 `usageTotals` 的 `{read}` 缓存命中占位符；将 `30-feedback.js` 中双语报告模板/标题迁入 `locales/feedback.{zh,en}.json`；
  - 同步更新 `docs/cn/工具适配范围.md` & `TOOL_COMPATIBILITY.en.md`（双区与 24 MiB 图片流）、`docs/intl/多账号使用指南.md` & `ACCOUNT_GUIDE.en.md`（国内/国际双区差异）与 `docs/RELEASE.md`。
- **CI 门禁、构建与发布脚本加固（`.github/workflows/ci.yml`、`scripts/{client-build-shared,build-client,build-client-locales,sync-version,release}.mjs`）**：
  - 抽取公共共享模块 `scripts/client-build-shared.mjs` 消除双构建脚本重复定义；CI 补充根层 `lib/*.js` 与 `test/*.js` 语法检查以及 `npm pack --dry-run` 门禁；
  - `sync-version.mjs` 增加插件文档上下文与围栏代码块识别避免误改第三方版本；`release.mjs` 统一关闭 `core.quotePath` 防止中文路径转义、前置只读门禁与白名单增补 `src/client/`。
- **UI/脚本测试覆盖与发布验证（`test/v270-ui-engineering.test.js` 等）**：
  - 新增 React UI 渲染交互与工程脚本隔离沙箱测试，修复 `test/v236-fixes.test.js` 脆弱切片并同步对齐既有测试断言；`npm run check:all`（104 条错误指引与 385 词表全齐）与 `npm run test:strict`（`474 / 474`）全量通过。

## 2.6.2 - 2026-12-08

### 双区主控收敛、热重载隔离与 CLI/协议健壮性（代码审计第二轮 · P1/P2）
- **双区主控收敛与热重载生命周期隔离（`lib/shared/region-index.js`、`lib/shared/{region-controllers,diagnostics}.js`、`lib/{cn,intl}/{index,request}.js`）**：
  - 抽取双区共享主控工厂 `createRegionPlugin`，将 `runtimeStatus`、`accountUsage`、`accountLastUsed`、`activeCliChecks`、`quota` 与 `concurrencyGate` 收敛进 `apply(ctx, config)` 实例私有闭包，结合 `mergeSignals(controller.signal, options.signal)` 与 `slot.isCurrent()` 代际隔离，卸载或热重载时立即中止在途子进程且不再跨代际误扣 `activeCalls`；清理冗余死文件 `lib/{cn,intl}/text-envelope.js`；
  - 统一双区能力：将 `assertReady` 移出并发槽位排队区、对称导出并接入纯文本 `20 MiB` (`assertCliInputBudget`) 与图片流 `24 MiB` (`makeImageStreamInput`) 门禁以及 `sanitizeRequestDiagnostics` 透传、统一失败调用记账、`perModel` 设 `256` 项上限、`setup` 保留 `installDiagnostics`、`?checkCli=1` 按 `[cliPath, configDir, accountId]` 维度独立 5s 节流，并将多账号故障转移 `failover` 上限扩展至最多 `16` 个账号。
- **CLI 运行时、进程封装与跨平台凭据加固（`lib/shared/{cli-runtime,cli-process,cli-image-process,cli-credentials,account-helpers,account-maintenance,accounts}.js`、`lib/intl/cli-image-process.js`）**：
  - `ensureCli` 剥离 `accountHome`/`accountId` 按全局安装并放开 `win32/arm64` 走 `npm`，安装完成后同步清空 `clearCliCache()` 与 `clearCliInvocationCache()`；在 `access()` 前拦阻 `UNC_PATH_RE` 与控制字符（防止向恶意共享发 SMB 探测，保留普通缺失路径返回 `CLI_NOT_FOUND`）；`inspectCli` 缓存命中前复检 `access`/`stat`；
  - 启用代理时保留合理局部 `NO_PROXY` 并仅剥离全局通配绕过（`*`/`.`/`0.0.0.0/0`）；`login.ps1` 增加清空 `NODE_TLS_REJECT_UNAUTHORIZED`；
  - `cli-process.js` 补齐 `stderr` 16 MiB 熔断与 `sliceTailSafeUtf16`；`cli-image-process.js` 预取消走 `hooks.onAbort` 补全诊断并在 `startDrain()` 同步清零 `firstByteTimer`；国际版延迟到 `onFinish` 无错分支设定 `'natural-close'`，避免坏尾帧场景覆盖 `'adapter-error'`；
  - `cli-credentials.js` 增加 auth 目录与父级符号链接防护，并将同区精确 `domain` 匹配排在无 `domain` 记录之前；`account-maintenance.js` 并行预检设备授权且调度保活跳过末项后的无效 `1050ms` 空等。
- **请求预算、图片去重、模型目录/解析与上游 HTTP（`lib/shared/{images,request,prompt-rewrite,request-audit,model-catalog,model-response,quota-client,upstream-http,net}.js`、`locales/guidance.{zh,en}.json`）**：
  - `images.js` 按唯一 `attachmentId` 去重累计 `imageBytes` 与 `imageBase64Bytes`，防止同一附件多次引用虚增体积预算并减少重复 `Buffer` 包装拷贝；
  - `request.js` 扩展 `inlineImageDataUriStats` 扫描 `options.system` 与 `reasoning`/`toolCalls`，对不可序列化负载抛 `REQUEST_INVALID` 并补齐 `fix_REQUEST_INVALID` 双语指引，`toolsBytes` 与 `promptBytes` 严格对齐恒等；`prompt-rewrite.js` 与 `request-audit.js` 系统范围覆盖 `developer` 角色；
  - `model-catalog.js` 兼容无末尾换行 `stdout` 尾帧并使用 `sliceTailSafeUtf16`，支持前后缀倍率解析并排除分辨率误判，缓存键接入 `accountId` 且支持跨 tick 的 `{ force: true }` 排队刷新；`model-response.js` 引入规范键序指纹 (`canonicalValue`)、对 5 层外包末轮字符串执行终态解包、放宽 `unrelated` 深度至 `24` 并收紧 `function(?:_?call|s)?` 正则；
  - `quota-client.js` 支持计费接口自动翻页（最多 `10` 页）汇总全部礼包；`upstream-http.js` 提供 `timedFetch` 在请求结束后释放长寿命 `signal` 监听器及定时器并保留 `readError` 读流报错；`net.js` 延迟按需拼接代理响应正文减少内存占用。
- **回归测试与全仓门禁（`test/v262-runtime-convergence.test.js`）**：
  - 新增 8 项定向测试覆盖热重载隔离、多账号 `failover`、`ensureCli`/UNC 防护、重复图片去重、目录尾帧与规范指纹、翻页与监听清理；同步调整源码检查断言至 `region-index.js`，全仓严格测试 `468 / 468` 及 `npm run check:all` 全部通过。

## 2.6.1 - 2026-12-07

### 高危安全、文件锁死锁与稳定性修复（代码审计第二轮 · P0/P1）
- **日志脱敏 ReDoS 防护与诊断存储安全（`lib/shared/request-audit.js`、`lib/shared/diagnostics.js`）**：
  - 修复邮箱与 Base64 正则的二次方 ReDoS 回溯风险（补充负向边界），扩充 PEM 私钥、Basic 认证及常见云/代码托管密钥脱敏规则；`buildRequestSample` 按字节截断时保留合法 UTF-16 代理对边界；
  - `maskSampleSecrets` 覆盖转义 JSON 字符串凭证与 `x-refresh-token` / `x-access-token` / `x-api-key` 等敏感请求头；`recordRequestSample` 增加写盘前二次脱敏与 128 KiB 体积门限；`clear()` 同步清理 `requests/*.json` 与计数；读取损坏日志时自动以 `renameWithRetry` 归档 `.corrupt-*.bak`。
- **账号锁防死锁与持久化数据完整保护（`lib/shared/{atomic-fs,accounts,usage-store,model-prefs,quota-store}.js`）**：
  - 新增 `readFileWithRetry` 处理 Windows 杀软短锁瞬态错误；`accounts.js` 补全锁释放指数退避与 inode（`lockIno`）校验、在 `acquireLock` 接入 `renameWithRetry`、`add()` 使用 `.staging-<uuid>` 提交后原子改名以消除异常中止遗留空目录导致的死锁、`failover()` 仅路由有效且凭证未损坏账号并暴露 `activeCalls(id)`；
  - `usage-store.js` 为 `compactDisk()` 引入 `14 MiB` 字节上限尾部裁剪，并在 `USAGE_READ_FAILED`（含 `pendingCorruptArchive`）及 `USAGE_FILE_TOO_LARGE` 后安全归档恢复；`model-prefs.js` 增加 `mtimeMs + size` 外部修改感知、损坏前备份与 `MODEL_PREFS_UNSAFE` 拒写保护；`quota-store.js` 新增 `readStrict` 区分真实 I/O 异常与 `ENOENT`/`SyntaxError`，提供 CAS `clear` 与跨进程 `.refresh-<key>.lock` 互斥锁 `refreshWithLock`。
- **签到、保活与配额状态机并发收敛（`lib/shared/{checkin-client,region-controllers,account-maintenance}.js`、`lib/{cn,intl}/index.js`）**：
  - `parseGrowthHeatmap` 合法接受 `{ cells: [] }` 空热力图响应，保留 `{}` 失败契约；
  - `region-controllers.js` 为 `currentQuotaEpoch` 维护跨 `detach()` 的 `generation` 代际计数，在 `adoptLegacyGrant` 与 `quotaPoll` 加入代际校验及 `invalidateCache(key)` 接口防止并发断连后的陈旧写回；
  - `account-maintenance.js` 收敛连续拒绝阈值（`rejectLimit = 3`）并在失效时联动清理缓存，独立追踪 `cliDate` 调度状态，使用订阅计数 `attachSharedAbort` 隔离外部取消信号，保留设备与 CLI 各自失败上下文并在双区入口接入按账号粒度的 `getActiveCalls(key)` 守卫。
- **本地 HTTP 鉴权与代理 SSRF 防护（`lib/shared/{local-http,net}.js`、`lib/{cn,intl}/index.js`）**：
  - `trustedLocalRequest` 对所有 `http.IncomingMessage`、携带 `socket` 属性的请求对象及 `requireRemoteAddress: true` 选项强制核验本机回环地址；`readLocalJson` 超限时立即中止迭代器并销毁底层流；
  - `net.js` 扩充 IPv4 `192.0.0.0/24` 及 IPv6 `::ffff:0:0:0/96`、`64:ff9b:1::/48` 私网段拦截与跨源重定向 DNS Rebinding 检测，禁止非法非空 `proxyUrl` 静默降级直连，跨源重定向剥离请求体与敏感头，修复 IP 字面量 `tls.connect` 主机参数并统一请求头大小写去重，`probeRegionConnectivity` 将 `>= 500`/网络故障统一判为失败并对代理凭据脱敏。
- **回归测试安全网（`test/v261-security-stability.test.js`）**：
  - 新增 13 项定向测试覆盖上述安全与稳定性修复点，全仓严格测试 `460 / 460` 全部通过，`npm run check:all` 全部通过。

## 2.6.0 - 2026-12-06

### 架构重构、前端模块化与按需反馈改造（代码审计波次 4 · P2：C-01 ~ C-14）
- **前端模块化拆树、组件收敛与按需反馈打包器（`src/client/*`、`scripts/build-client.mjs`、`lib/client.js`、`locales/cn.{zh,en}.json`）**：
  - 将 4,300+ 行单文件前端拆分为 `src/client/{00-header,10-helpers,20-primitives,30-feedback,40-settings-page,50-entry}.js` 6 个清晰模块树，新增零依赖构建器 `scripts/build-client.mjs`（支持原子写盘与 `--check` 门禁）产出完全自包含的单文件 `lib/client.js`，并纳入 `npm run check:all` 与发版白名单；
  - `useScopedStyles` 将引用计数同步存入 DOM `el.dataset.cbRefs`，防止多实例或热重载并存时旧闭包误删共享 `<style>`；抽离 `<SwitchRow />` 收敛 8 组重复功能开关、抽离 `<InlineRename />` 收敛两份账号内联重命名表单；
  - 将 `createFeedbackKit` 改造为懒单例 `getFeedbackKit()`（首屏正常态不再急切分配 CRC32 表与打包闭包），并在日志页底部提供默认收起的「展开反馈打包器」按需挂载入口；清理全部前端死常量、死样式与死组件。
- **后端解耦与公共抽象（`lib/shared/upstream-http.js`、`lib/shared/account-helpers.js`、`lib/shared/{quota-client,checkin-client,cli-runtime,accounts}.js`、`lib/{cn,intl}/{cli-runtime,accounts}.js`）**：
  - 抽取 `lib/shared/upstream-http.js` 统一上游请求 UA、头净化、带超时信号合成、2 MiB 响应限流与计费通用头，消除 `quota-client.js` 与 `checkin-client.js` 重复代码；
  - 抽取无状态 `lib/shared/account-helpers.js` 彻底消除 `cli-runtime` ↔ `accounts` 的 ESM 循环依赖与延迟闭包，`accountInvocationForm` 严检 `node.exe` 仅允许单一官方入口参数，`lastCliVerdict` 移入 `createAccountStore` 实例内消除跨实例状态污染。
- **后端缓存、流式加载、解析与健壮性优化（`lib/shared/{cli-invocation,cli-runtime,usage-store,net,model-catalog,diagnostics,text-envelope,model-response,rotation,quota-store,cli-process,model-prefs}.js`、`lib/{cn,intl}/{index,request}.js`）**：
  - 为 `cliInvocation` 与 `resolveCli` 增加 30s TTL 短缓存及轻量 `access` 自动失效回退；`ensureCli` 失败附带两阶段 `installDiagnostics`；`queryModelCatalog` 保留尾部 16 KiB `stderr` 参与 `CLI_LOGIN_REQUIRED` 分类；
  - `usage-store` 启动改为流式 `readline` 加载、写盘/压缩成功后自动清除瞬态 `USAGE_WRITE_FAILED`、严格拒绝 `2026-02-31` 等溢出日期；
  - `net.js` 的 `openHttpConnectTunnel` 显式设 `agent: false`、`probeViaProxy` 改为精确 `Buffer.byteLength` 计数；`diagnostics` 分离 `storageError` 与 `sampleStorageError` 且双区 `status()` 统一 `await logs.ready`；`text-envelope` 改为切片数组拼接、`model-response` 缓存首次 `JSON.parse` 结果；补齐 `rotation` 与 `quota-store` 入参防御及跨平台目录，清理后端不可达分支与死导出。
- **工程门禁与回归测试（`package.json`、`scripts/{sync-version,release}.mjs`、`test/v260-p2-refactor.test.js`）**：
  - 默认 `npm test` 与 `test:all` 移除 `--test-force-exit` 对齐严格模式；`release.mjs` 补齐 `build-client --check` 与本地旧 `.tgz` 堆积提示；新增 12 组波次 4 专项回归测试，全量严格测试 447 / 447 项全部通过。

## 2.5.7 - 2026-12-06

### 性能治理、双区行为收敛与工程护栏加固（代码审计波次 3 · P1：B-13 ~ B-19）
- **前端渲染性能、Toast 状态机与安全加固（`lib/client.js`）**：
  - `useFormSnapshot` 改用 `React.useCallback` 稳定订阅与快照引用；`/status` 轮询与操作回包统一经 `applyStatus` 序列化摘要去重，内容未变时不再触发 10s 全树重绘；使用 `React.useMemo` 缓存原始日志 JSON、用量统计派生数据以及反馈面板大日志/附件脱敏预览；
  - 将全部 10+ 处裸 `setNotice(...)` 收口至 `showOk`/`showError`/`showInfo`/`clearNotice`，移除死状态 `toastDismissed` 并以 `noticeSeq` 确保重复操作重新触发 4.5s 自动消失计时，彻底消除成功提示沿用红色错误样式的污染；
  - 抽象统一 `SafeExternalLink` 组件（强制校验 `https://` 并附带 `rel="noopener noreferrer"`）覆盖 `toolCoverageUrl`、`installationGuide`、`accountGuideUrl` 与官网外链；CLI 路径 `<code title>` 改为展示脱敏短路径；扩充 `createFeedbackKit().redact()` 覆盖 PEM 私钥、`Basic` Auth、JWT、URL 账密/敏感查询参数以及 Windows/macOS/Linux 用户目录名。
- **后端内存、正则、I/O 与双区行为收敛（`lib/shared/{images,request,request-audit,cli-image-process,model-catalog,diagnostics}.js`、`lib/{cn,intl}/{index,images}.js`）**：
  - `images.js` 附件缓存不再持有原始 `Uint8Array` 降低大图峰值内存，并新增 `countRetainedImageBlocks`；`request.js` 移除 `visited.delete(value)` 杜绝 DAG 指数级重复遍历，合并 `rewriteSystemScope`/`scanIdentities` 与 `buildRequestSample` 扫描；`request-audit.js` 优化电话号码正则消除多项式回溯；
  - `cli-image-process.js` 与 `model-catalog.js` 的 JSONL 行切分改为单趟游标 $O(N)$ 扫描，且 `runJsonlChildProcess` 支持分段数组写入 `stdin`；`diagnostics.js` 支持微任务合并写盘与可选 `flushDelayMs` 定时防抖，接入 `renameWithRetry` 并提供 `flush()` 在导出、清空与卸载时强制落盘；
  - 双区行为收敛：国内版仅在存在未卸载图片块时拉取 ACP 目录；双区 `imageBase64 === false` 按实际未卸载图数一次性返回 `offloadImages`；国际版消除重复 `assertInlineImageDataUriBudget`、统一中文配置目录错误文案并在成功路径 `recordCall` 补齐 `processDiagnostics`。
- **国际化护栏与工程辅助脚本加固（`scripts/{check-locales,sync-version,build-client-locales,check-links}.mjs`、`locales/{cn,intl}.{zh,en}.json`）**：
  - `check-locales.mjs` 扩展扫描 `translate()` 与三元键，迁出 `lib/client.js` 全部 22 处 `isZh ?` 硬编码文案入词表，清理 32 个历史死键并补齐 6 个国内版缺失公共键（全仓 383 键双语对齐、零候选死键）；
  - `sync-version.mjs` 仅忽略 lockfile `ENOENT` 并直接导入 `ACCOUNT_CLI_VERIFIED_VERSIONS`；`build-client-locales.mjs` 升级为显式 `@locales-start/@locales-end` 边界定位与临时文件 `renameWithRetry` 原子写盘；`check-links.mjs` 从 `package.json` 动态派生仓库前缀并跳过 Markdown 围栏/行内代码块。
- **回归测试安全网**：同步更新 3 处旧版 Toast 源码断言，新增 [test/v257-p1-perf-fixes.test.js](test/v257-p1-perf-fixes.test.js)，全量严格测试 435 / 435 项全部通过。

## 2.5.6 - 2026-12-06

### 并发一致性、跨平台持久化与安全纵深加固（代码审计波次 2 · P1：B-01 ~ B-12）
- **跨流程令牌单飞互斥与持久层原子写加固（`lib/shared/atomic-fs.js`、`lib/shared/quota-store.js`、`lib/shared/accounts.js`、`lib/shared/model-prefs.js`、`lib/shared/usage-store.js`）**：
  - 新增共享 `renameWithRetry` 为全持久层补齐 Windows 杀软短锁（`EPERM`/`EBUSY`/`EACCES`）指数退避重试；`model-prefs` 改为按 Windows / macOS / Linux 平台分流目录；
  - `quota-store` 提供进程级按 `(storeRoot, key)` 串行化刷新锁 `refreshWithLock` 与支持 `expectedRefreshToken` 的 CAS `clear()`，统一收口签到、保活与配额读取的设备授权刷新，彻底防止并发旋转令牌被 401 分支误删；
  - `accounts.mutate()` 改为在独立草稿上变更并待原子重命名成功后再提交内存状态与副作用，`add()` 写盘失败自动回滚新建空 UUID 目录防止锁死；`login.ps1` 版本校验在 `WaitForExit` 前启动 `ReadToEndAsync()` 彻底消灭 >4 KiB 管道死锁；`failover()` 过滤跨区/加密/过期凭据且 `snapshot()` 合并单次扫盘并仅展示未过期耗尽时间。
- **子进程排空、并发门控与凭据边界修复（`lib/shared/cli-image-process.js`、`lib/shared/region-controllers.js`、`lib/shared/cli-credentials.js`）**：
  - `runJsonlChildProcess` 先置 `settled = true` 并清理定时器/监听再 `try/catch` 调用 `hooks.onFinish`，进入 `startDrain` 立即停止总超时，`stderr` 补齐 16 MiB 熔断与 UTF-16 代理对安全截断；
  - `region-controllers` 并发门控引入生命周期 `generation` 隔离卸载重入；`readAccountQuota` 在途复用校验 `epoch` 与 `force` 标记；`removeAccount` 按 `${id}|` 前缀彻底清理 `quotaLoggedAt` 与 `quotaEpoch`；
  - `cli-credentials` 在 `localOnly` 默认目录禁止认领无 `domain` 模糊记录；秒级 `expiresAt` 续期写盘保持原单位而返回值统一规范为毫秒级；Windows 并发单飞键小写归一化并补齐 `flag: 'wx'` 与错误脱敏。
- **网络代理、本地 HTTP、环境隔离与维护调度加固（`lib/shared/net.js`、`lib/shared/local-http.js`、`lib/shared/cli-runtime.js`、`lib/cn/accounts.js`、`lib/shared/{account-maintenance,checkin-client,quota-client}.js`、`lib/{cn,intl}/index.js`）**：
  - `net.js` 在 `unshift` 粘包前暂停 socket、完善 `probeViaProxy` 协议/端口 `Host`/连接清理、`createProxyFetch` 完整兼容 `Headers` 实例与二进制 body、SSRF 补齐 NAT64/6to4/Teredo 及 `x-api-key`/`x-access-token`/`x-domain` 跨源头剥离；
  - `local-http.js` 强校验 `req.socket.remoteAddress` 回环地址、`Sec-Fetch-Site`、默认端口规范化与 `readLocalJson` 10s 超时/超限排空；
  - `cliEnv`/`isolatedAccountEnv` 剥离第三方云/AI 密钥、`NODE_OPTIONS`、`NODE_TLS_REJECT_UNAUTHORIZED` 与代理场景 `NO_PROXY`；CN 统一开启 `checkInvocationInAssertReady: true`；`inspectCli`/`checkCli` 使用引用计数取消避免单方取消连坐他人；
  - `account-maintenance` 保留设备续期成功态防 CLI 顺延重复刷盘、将纯设备授权账号纳入批量维护并加 `ticking` 重入锁；`checkin-client` 与 `quota-client` 限制直连响应 ≤2 MiB、补齐无 `AbortSignal.any` 超时合成、严校验国际版返回体防假成功、CN Step 1 401 短路并补齐 `fix_CHECKIN_UNAUTHORIZED` 双语指引、按区域隔离授权跳转域。
- **回归测试安全网**：新增 [test/v256-p1-fixes.test.js](test/v256-p1-fixes.test.js)，全量严格测试 425 / 425 项全部通过。

## 2.5.5 - 2026-12-06

### 高危安全与稳定性热修（代码审计波次 1 · P0 全部 8 项）
- **防止宿主进程崩溃与用量数据异常（`lib/shared/model-catalog.js`、`lib/shared/usage-store.js`、`lib/shared/cli-process.js`）**：
  - `queryModelCatalog` 解析 JSONL 行时校验非数组对象并包裹异常兜底，防止 `null`/原始值行在 `stdout` 事件回调中触发 `uncaughtException`；
  - `usage-store` 裁剪改用 `Date.now()` 避免异常未来时间戳清空 90 天历史，并引入 `writeSeq`/`compactedSeq` 序号消除跨 500 条并发压缩时的磁盘重复双写；
  - `cli-process` 将活跃子进程集合与 `exit` 钩子提升为进程级单例，Windows 退出前同步执行 `taskkill /T /F` 防止孤儿孙进程泄漏。
- **PowerShell 注入防护、先脱敏后截断与 CLI 安全加固（`lib/shared/accounts.js`、`lib/shared/diagnostics.js`、`lib/shared/cli-runtime.js`、`lib/{cn,intl}/index.js`）**：
  - `quotePs` 与 `loginCommand` 遇到 PowerShell 5.1 Unicode 智能单引号（U+2018–U+201B）或换行时改用 Base64 运行时解码，拒绝 `\0`；`cli.version` 先 `.trim()`；`login.ps1` 改用独占临时文件 + 原子 `rename` 写入；
  - `diagnostics.sample` 调整为**先脱敏后截断**（超长样本保留 8 KiB 安全重叠边际），补齐 JWT、`Basic` Auth、URL 内嵌账密、敏感查询参数、PEM 私钥与无引号键值脱敏，全链路线性无回溯防 ReDoS；
  - `resolveCli`/`inspectCli` 拒绝 UNC 路径与非官方可执行文件名；`ensureCli` 调整为优先走官方 npm 托管前缀安装，无 npm 时再回退受控 HTTPS 脚本并支持 `installerSha256` 摘要校验；双区主控严格校验 `selectedModel`/`effort`/`tool.name` 防 CLI Flag 注入，并补齐 `CLI_PATH_INVALID`/`CLI_ARGUMENT_INVALID` 双语指引。
- **前端锚点修复与异步竞态治理（`lib/client.js`）**：修复账号概览 4 格指标带锚点 ID 缺少区域后缀导致跳转失效的问题；为 `/status` 轮询增加单调序号、15s 超时与上轮中止防止旧响应回退；统一托管全部延迟定时器与 `IssueFeedback` 卸载清理，补齐异步 `mountedRef` 保护、`useEffect` 依赖与 `cancelAdd` 失败分支守卫。
- **发布链路单一真值源改造（`scripts/release.mjs`、`.github/workflows/release.yml`）**：本地发版默认仅负责版本同步、校验、白名单暂存、提交并推 tag，Release 与精确版本 `.tgz` 上传交由 CI 单一链路执行（保留 `--local-release` 应急开关）；补齐 GitHub API 30s 超时、`SHA256SUMS.txt` 行尾精确去重与 CI `concurrency` 锁。
- **回归测试安全网**：新增 [test/v255-p0-fixes.test.js](test/v255-p0-fixes.test.js)，全量严格测试 416 / 416 项全部通过。

## 2.5.4 - 2026-12-06

### 修复 DSH 暗色主题下主按钮白底白字与图表全白缺陷（`lib/client.js`）
- **强调色与宿主纯白变量解耦**：DSH 桌面端暗色主题下 `--dsw-alias-brand-primary` 解析为纯白 `#fff`，导致绑定该变量的主操作按钮（白底白字）、`Switch` 开关（白轨白钮）、分日用量趋势柱图、模型 Token 构成图及配额/上下文进度条全部呈纯白不可辨。现将主交互色 `T_BRAND` 固定为 `#2563eb`、图表与进度条数据色 `T_ACCENT` 固定为 `#3b82f6`，在亮/暗双主题下均保持清晰稳定的对比度。

## 2.5.3 - 2026-12-06

### 真实数据密度、词表收口与微交互打磨（去模板化三期 · `lib/client.js`）
- **用量页双语文案全面词表收口**：将用量页 25 处残留的硬编码 `isZh ? ... : ...` 分支全部切换回标准双语词表 `t('usage*')`，统一复用 `locales/cn.{zh,en}.json` 既有词条，消除硬编码双语分叉。
- **全页字阶、圆角与状态色最终对齐**：消除最近调用与日志控制台残留的 `14.5px` / `10px` 旧字阶与圆角，统一为 `13.5px` 紧字距小节标题与 `6px` 锐利列表项；将反馈页优先级圆点及事件列表收敛至统一语义色与 1px 细边框；日志过滤激活态与 `<footer>` 页脚边界进一步收口。

## 2.5.2 - 2026-12-06

### 核心页面去模板化布局重构（去模板化二期 · `lib/client.js`）
- **消灭机械等宽 KPI 方框墙**：在作用域 CSS 中引入响应式 `.cb-metric-strip` 紧凑指标条（1px 竖线分隔，窄屏自动退化为 2 列），重构连接页 3 项 CLI 元数据、账号页 4 项概览跳转带、用量页 5 项核心汇总与日志页 4 项诊断计数，彻底消除“卡片套等宽方框”的模板感。
- **用量页非对称主次仪表盘**：引入 `.cb-split-asymmetric`（1.85:1 主次双栏，窄视口自动单列堆叠），左主栏聚焦分时段趋势柱状图与模型 Token 构成图，右次栏承载独立的缓存命中率焦点卡与失败原因分布。
- **账号配额主次排版与表格密度收紧**：重构 `creditPanel` 配额数字层级（大号等宽剩余额度突出，总额/已用作为次级行内元数据紧随其后），为当前激活账号增加左侧 `2px` 主强调色标识；收紧模型与用量表格单元格内边距（`7px 8px`）与弱化次级表头字阶，清理功能开关区冗余内联分隔样式。

## 2.5.1 - 2026-12-06

### 前端视觉基底与克制设计规范重建（去模板化一期 · `lib/client.js`）
- **中性灰阶与单一主强调色令牌**：重建 `.cb-ui` 作用域 CSS 变量与设计令牌（`T_LINE`/`T_LINE_STRONG`/`T_SUBTLE`/`T_SOFT`/`T_BRAND`），彻底移除顶栏 CB 徽标与配额进度条的蓝紫渐变，将用量堆叠条与状态指示从高饱和多色收敛为克制的单强调色 + 低饱和语义色阶。
- **锐利圆角与 1px 细线层级**：收紧圆角阶梯（容器 `8px`、控件/子块 `6px`、微标 `4px`），移除卡片厚重投影并统一 `fieldRowStyle` / `switchRowStyle` / `creditPackages` 为 `1px solid` 细线，消除虚实混杂分隔线；版本号降级为无框等宽灰字。
- **基础原语与克制微交互**：移除全局 `button:hover` 的 `filter: brightness(1.08)`、强制描边与 `scale(0.99)` 按压缩放，改为按控件变体精确区分的 `110ms` 背景/边框过渡；重构 `Chip`（4px 细框微标）、`Segmented`（无阴影细框分段器）、`EmptyState`（去除图标套框）、`Hint`（弱化无框信息字形）与 `Switch`（更利落的 34×20 比例）。

## 2.5.0 - 2026-12-04

### 双区核心模块下沉 `lib/shared/` 架构重构（L1 Batch 2）
- **诊断存储下沉（`lib/shared/diagnostics.js`）**：抽离 `createDiagnosticsModule` 参数化工厂，统一双区脱敏、请求样本落盘、2 MiB 超大文件自动归档与并发写队列，保留各自区域摘要与隐私字段配置。
- **响应解析与错误分类下沉（`lib/shared/cli-response.js`）**：抽离 `CodeBuddyCliError`、`isRecord`、`unknownFailureMessage`、`failureNotice`、`finalResult` 与 `buildNoticePatterns`，消除双区正则规则表重复维护。
- **JSONL 图片子进程生命周期下沉（`lib/shared/cli-image-process.js`）**：抽离 `runJsonlChildProcess` 统一管理 spawn、总超时/首帧超时、stdout 行切分与大小熔断、stderr 截取、drain 排空与进程树终止，保留双区独立诊断状态机。
- **配额控制器与并发门控下沉（`lib/shared/region-controllers.js`）**：抽离 `createQuotaController` 与 `createConcurrencyGate`，消除 `lib/{cn,intl}/index.js` 中约 620 行重复配额状态机、epoch 竞态防护、旧授权迁移与并发槽位调度逻辑。
- **全量严格验证**：`npm run check:all` 与 `npm run test:strict`（408 / 408）全量通过。

## 2.4.4 - 2026-12-04

### 后端边缘健壮性与性能优化（P2）
- **双区路由与诊断对齐（`lib/{cn,intl}/index.js`、`lib/intl/cli-response.js`、`lib/{cn,intl}/diagnostics.js`）**：`preflight` 增加 `firstByteTimeoutMs < timeoutMs` 交叉校验；`dispose` 清空 `quotaInFlight` 与 `legacyAdoptInFlight`；国际版 `accounts.begin` 延后至获取并发槽位之后避免排队期间锁定账号，`readResult` 显式保留真实诊断 `reason`；`diagnostics` 启动超 2 MiB 时先原子归档为 `.oversized-*.bak` 防止后续写入静默清空历史记录。
- **共享存储、运行时与时间边界收口（`lib/shared/*`）**：
  - `account-maintenance.js`：`keepaliveAccount` 单飞复用支持补跑 `allowCliRefresh`，`startScheduler` 入口检查 `signal?.aborted` 并清理 `abort` 监听；
  - `model-prefs.js`：落盘成功后再更新内存 `hidden` 消除脏读窗口；`model-catalog.js`：`snapshot()` 改为只读查询不污染/驱逐缓存，ACP 响应处理完 `id === 2` 后立即 `break`；
  - `local-http.js`：`readLocalJson` 捕获 `SyntaxError` 统一抛出 `invalidError`；`request.js` 过滤 `JSON.stringify` 返回 `undefined` 的字段并兜底非数组 `tools`；
  - `cli-runtime.js`：`resolveCli` 校验 `stat().isFile()` 防止误匹配目录，`ensureCli` 透传 `maxResponseBytes: 256 * 1024`；`cli-process.js`：`stderr` 回调增加 `if (settled) return`；
  - `images.js`：限制 `attachmentId` 控制字符与 `]` 并在 `versions` 缓存 Base64 结果；`quota-client.js`：`billingBody()` 统一按 UTC+8 格式化；`usage-store.js`：`resolveWindow` 改用 `Date#setDate` 消除跨夏令时 1 小时偏移，`record()` 压缩判断移入串行队列内部消除高频重复全量压缩。

### 门禁统一与自动化测试安全网
- **严格测试门禁统一（`scripts/release.mjs`、`.github/workflows/release.yml`）**：发布链路与 CI 统一使用无 `--test-force-exit` 的严格测试模式。
- **补齐核心测试盲区**：新增 [test/v244-backend.test.js](test/v244-backend.test.js)、[test/scripts.test.js](test/scripts.test.js) 与 [test/v241-ui.test.js](test/v241-ui.test.js)，全量严格测试 408 项全部通过。

## 2.4.3 - 2026-12-04

### 前端交互修复与 UI/UX 细节收口（`lib/client.js`）
- **Toast 色调隔离与窄屏适配**：新增 `showInfo` / `clearNotice` 并监听 `notice` 清空时自动复位 `noticeTone`（不再受限于局部状态残留）；Toast `maxWidth` 调整为 `min(460px, calc(100vw - 40px))` 避免窄屏溢出。
- **只读模式与异步竞态修复**：`textInput` 补齐 `disabled: busy || !!action || readOnly` 防止只读态编辑死锁；`loadBalances` 改为单行即时更新消除跨账号批量覆盖竞态；`Hint` 按钮阻止 `<summary>` 冒泡并监听滚动/缩放重测定位；日志加载/清空/收起接入递增 `logSeq` 防错位撑开，空日志时正确展示 `logConsoleEmpty`；`exportCallsCsv` 延迟 5s 释放 `ObjectURL`，`IssueFeedback.choosePictures` / `quotaAction` / `runMaintenance` 补齐 `mountedRef` 与 `response.ok` 防护。
- **性能与样式修复**：使用 `React.useCallback` 稳定 `LogTimelineEntry` 回调引用，修复 `React.memo` 失效；`.cb-ui button:not(:disabled):hover` 补 `!important` 解决内联边框覆盖问题；为 `SettingsLauncher` 与未就绪早退页补齐 `.cb-ui` 类名；`useScopedStyles` 增加引用计数清理与热更新刷新；模型表头取消全选改为仅移除当前可见项；消除 4 处双区重复 DOM `id` 并清理死状态；用量页查询失败新增 `usageError` 提示条，Logs 页网络摘要补齐 `status?.proxyUrl`。

### 词表精简、错误指引补齐与工程脚本加固（`locales/`、`scripts/`、`docs/`）
- **补齐 25 项运行时错误码处置指引（`locales/guidance.{zh,en}.json`）**：扩展 `scripts/check-locales.mjs` 正则覆盖 `failure()` 与响应规则表错误码，补全 `CLI_INSUFFICIENT_BALANCE`、`CLI_CONTEXT_TOO_LARGE`、`CLI_ACCESS_DENIED`、`CLI_RATE_LIMITED`、`CLI_NETWORK_ERROR`、`ACCOUNT_*`、`CHECKIN_*` 等全部缺失 `fix_*` 指引。
- **词表去重与死词条清理**：清理 33 个无引用死词条，精简 `locales/intl.{zh,en}.json` 中 273 个与 `cn` 完全一致的重复键（仅保留 133 个区域覆盖键），将 `nativeOutput` 迁入基础词表并更新 `check-locales.mjs` 按合并后双区分别校验；同步更新 `accountValidation`（含 `2.185.0`）与 `proxyUrlHint`（含 `socks5h://`）。
- **工程脚本与文档同步**：`scripts/release.mjs` 前置校验 `CHANGELOG` 小节并检查资产 `DELETE` 204 状态；`scripts/build-client-locales.mjs` 兼容 CRLF 行尾；`scripts/check-links.mjs` 代码内链接剥离 `#anchor`/`?query`；同步更新 `README.md`、`README.en.md` 与 `docs/RELEASE.md`。

## 2.4.2 - 2026-12-04

### 高危安全与稳定性热修（P0）
- **代理连接隔离与隧道释放（`lib/shared/net.js`）**：`singleProxiedRequest` 显式禁用 `globalAgent`（`agent: false`）并在 `finish` 时统一销毁一次性隧道 `tunnelSocket`，彻底消除 Node 19+ `keepAlive` 连接池复用导致的隧道 Socket 泄漏、连接串用及静默绕过代理风险。
- **用量历史超大文件防覆盖保护加固（`lib/shared/usage-store.js`）**：引入独立 `pendingOversizedArchive` 标志（不被写错误覆写），冷启动检测到超大文件后首次写入即原子归档为 `.oversized-*.bak`，归档 `rename` 仅忽略 `ENOENT`，防止 16 MiB 历史用量文件被覆盖丢失。

### 后端并发、凭据与安全加固（P1）
- **双区错误码分类与首帧超时对齐（`lib/{cn,intl}/cli-response.js`、`lib/intl/cli-image-process.js`）**：双区 `cliOutputError` 补齐 `401/403/429` 的 `(?:(?:API\s+)?Error:\s*)?(?:HTTP\s+)?` 前缀识别，`failureNotice` 状态白名单扩展至 `400/401/402/403/429/502`；修复国际版 `firstByteTimer` 调用 `finish` 时将 `streamReason` 覆写为 `deadline` 的漂移缺陷。
- **并发槽位取消接力与账号移除竞态防护（`lib/{cn,intl}/index.js`）**：`acquireCallSlot` 在唤醒后遇外部取消时接力唤醒下一等待者，避免后续排队请求永久饥饿；`POST /accounts` `remove` 分支补齐磁盘授权令牌清理与 `quotaLoggedAt`/`legacyAdopted` 清理，并按账号 key 引入 `quotaEpoch` 阻断 `disconnect`/`remove` 与飞行中额度读取的写回竞态。
- **文件锁持有者校验、凭据并发续期互斥与脱敏扩展（`lib/shared/{accounts,cli-credentials,cli-runtime,checkin-client,quota-store,account-maintenance,net,request-audit}.js`）**：
  - `accounts.js` 锁文件写入随机 `token` 并在释放前校验持有者，写盘失败后重置 `lastMtimeMs`/`lastSize` 消除脏缓存；
  - `cli-credentials.js` 增加按文件维度的进程内 single-flight 互斥并在写回前复检 `.logged-out`；`inspectCli` 缓存键纳入 `Boolean(config.accountId)`；
  - `checkin-client.js` 严格校验 HTTP 2xx 与显式数值业务码；`quota-store.js` 增加按 key 写/删串行化队列；`account-maintenance.js` 遇 `QUOTA_REFRESH_REJECTED` 自动清理失效令牌；
  - `net.js` `openHttpConnectTunnel` 保留并 `unshift` 第 3 参数 `head`，SSRF 校验补齐 IPv6 `::/96`、`fec0::/10`、`ff00::/8`；`request-audit.js` 扩展 Bearer 字符集并新增标准三段式 JWT 脱敏。
- **回归测试覆盖**：新增 `test/v242-fixes.test.js`，全量严格测试 398 项全部通过。

## 2.4.1 - 2026-12-02

### 前端 UI/UX 全面升级（`lib/client.js`）
- **全局交互态与微动效**：新增 `useScopedStyles`（含无头环境能力检测兜底），为 `.cb-ui` 作用域下的按钮、输入框、下拉框、表格行与折叠面板补齐 `:hover`、`:active`、`:focus-visible`、焦点光环、禁用态、表格行悬停高亮、折叠箭头旋转（`.cb-caret`）及 `prefers-reduced-motion` 适配。
- **暗色对比度与危险操作层级**：优化 `T_BRAND`、`T_OK`、`T_WARN`、`T_DANGER` 语义色阶；移除 `Hint` 浮层刺眼的 `CanvasText` 边框；新增 `dangerButtonStyle` 区分账号移出和清空日志的二次确认按钮。
- **顶栏收敛与首屏空间释放**：将 `UnifiedSettingsPage` 区域切换器并入主标题栏右侧，移除外层独立分割 `<header>`；删除与导航重复的胶囊跳转行，将状态指示点与计数徽标直接融入 Tab 栏。
- **表单对齐与卡片视觉统一**：统一 `label()` 支持字段副说明文字，使 `firstByteTimeoutField`、`maxConcurrency`、`proxyUrlField` 恢复左右双栏对齐；统一卡片圆角为 `12px`，通过 `.cb-stack-rows > *:first-child` 消除首行双虚线叠加。
- **模型工具栏双排重构**：拆分为「状态分段 + 常驻批量操作」与「搜索框 + 能力筛选」两排，避免窄屏乱折行同时保持批量按钮常驻占位不抖动。
- **骨架屏、空状态与细节打磨**：新增 `Skeleton` 与 `EmptyState` 组件用于额度/日志加载及无匹配一键重置；用量加载增加 `opacity` 过渡；Toast 在存在未保存修改时动态避让（`bottom: 76`）；`Switch` 滑块改用 GPU `transform` 位移；趋势柱状图改用 Flex 柱条消除 SVG 拉伸变形；`Hint` 按钮通过 `::after` 扩展点击热区。

## 2.4.0 - 2026-12-02

### 双区架构去重与工程化升级
- **前端双语词表全量迁移（F5）**：将 `lib/client.js` 中 26+ 处硬编码中英文正则分支迁移至 `locales/cn.zh.json` 与 `locales/cn.en.json`（新增 28 个词表键），重新生成内联词表区块并通过 `npm run check:locales` 全量校验。
- **首批双区高频模块下沉至 `lib/shared/`（L1 Batch 1）**：将 `cli-runtime.js`、`cli-process.js`、`images.js`、`request.js` 4 对高度重复的双区模块抽离为参数化工厂（`createCliRuntimeModule`、`createCliProcessModule`、`createImagesModule`、`createRequestModule`），`lib/cn/` 与 `lib/intl/` 保留为薄封装并通过延迟包装函数消除 ESM 循环依赖 TDZ。
- **CI 严格测试与跨平台矩阵（L2）**：升级 `.github/workflows/ci.yml`，在 `ubuntu-latest` 与 `windows-latest` 双平台矩阵上执行无 `--test-force-exit` 的 `npm run test:strict` 及 `npm run check:all`。
- **回归测试覆盖**：新增 `test/v240-refactor.test.js`，全量严格测试 390 项全部通过。

## 2.3.7 - 2026-12-02

### 性能与生命周期收口
- **用量查询增量索引（`lib/shared/usage-store.js`）**：维护增量 `modelCounts`，使 `query()` 仅遍历命中时间窗口切片 `inTime`，消除每次查询对全量 5 万条记录的扫描。
- **插件热重载状态重置与缓存上限（`lib/{cn,intl}/index.js`、`lib/shared/model-catalog.js`、`lib/{cn,intl}/cli-runtime.js`、`lib/shared/account-maintenance.js`）**：在 `ctx.effect` 卸载清理回调中重置 `runtimeStatus` 并清空 `quotaState`、`quotaFailures`、`quotaLoggedAt`、`legacyAdopted` 与 `accountUsage`；为 `modelCatalog` 与 `inspectCache` 增加 32 条上限；移除账号时联动清理 `currentMaintenance` 缓存。
- **跨平台凭据目录与诊断细节（`lib/shared/cli-credentials.js`、`lib/shared/quota-client.js`、`lib/{cn,intl}/cli-image-process.js`）**：修复非 Windows 平台默认凭据目录仍拼接 `AppData/Local` 的问题；`packageExpiry` 对无时区字符串显式按东八区（`+08:00`）解析；首帧超时 `streamReason` 独立标记为 `first-byte-timeout`；`checkinAll`/`keepaliveAll` 睡眠等待后重检中止信号。

### 前端渲染与交互体验优化（`lib/client.js`、`locales/intl.*.json`）
- **日志检索与折叠列表性能优化**：日志搜索仅索引轻量元数据字段（跳过 256 KiB 失败采样文本）；日志时间线抽离 `LogTimelineEntry` 子组件并改为展开后惰性序列化 `JSON.stringify`；模型排序、启用计数与最大上下文窗口计算收进 `memoModels` 的 `useMemo`。
- **表单校验、防重与 Toast 分级**：数值输入框保留用户编辑草稿，避免清空输入框跳回 `0`；`save()` 增加 `firstByteTimeoutMs < timeoutMs` 交叉校验；账号页「刷新额度」按钮接入 `quotaBusy` 聚合禁用与加载态；Toast 区分错误（红色边框与 `role="alert"`）与成功提示。
- **响应式排版与无障碍（a11y）**：`fieldRowStyle` 与 `creditPanel` 支持窄屏自动折行不溢出；`Switch` 补齐键盘聚焦轮廓；`Hint` 弹窗改为真实高度定位并支持 `Esc`/外部点击关闭；主导航增加 `role="tablist"`/`role="tab"` 左右键切换；补全重命名框与本地化关闭按钮 `aria-label`。

## 2.3.6 - 2026-12-02

### 高危缺陷修复
- **用量历史防覆盖保护（`lib/shared/usage-store.js`）**：当 `usage-history.jsonl` 超出 `16 MiB` 上限跳过读取时，触发磁盘压缩前先将超大旧文件原子归档为 `.oversized-<timestamp>.bak`，避免历史数据被仅含新增量的小文件直接覆盖清空。
- **国际版未归类 CLI 失败映射修复（`lib/intl/cli-response.js`）**：`readResult` 正确排除 `noticeClass: 'unclassified'`，使未归类失败完整回落到 `unknownFailureMessage()` 并保留 `subtype`/`error_code` 与超上下文指引，不再误报非 JSON 输出兜底文案。
- **秒级 `expiresAt` 凭据过期误判修复（`lib/shared/cli-credentials.js`）**：`readCandidate` 统一将 `< 1e12` 的秒级时间戳换算为毫秒，解决部分 CLI 版本写入秒级过期时间导致签到与额度查询误判过期的问题。
- **本地路由顶层异常兜底（`lib/{cn,intl}/index.js`）**：为 `/actions` 与 `/diagnostics` 补齐顶层 `try/catch`，防止未预期异常导致本地 HTTP 响应挂死。
- **多账号过期锁接管竞态修复（`lib/shared/accounts.js`）**：`acquireLock` 接管过期锁时改用原子 `rename` 抢占后再删除，消除多进程并发 `unlink` 误删新锁的 TOCTOU 竞态。

### 安全性、稳定与文案修复
- **代理断流快速失败与边界校验收紧（`lib/shared/{net,quota-store,local-http}.js`、`lib/{cn,intl}/index.js`）**：`openHttpConnectTunnel` 与 `singleProxiedRequest` 补齐非 CONNECT 响应及半途断流监听；SSRF 校验新增 CGNAT（`100.64.0.0/10`）与多播/保留段（`>= 224`）拦截；`quota-store` 禁止 `..` 键名；`local-http` 兼容 `Content-Type` 大小写；`preflight` 校验 `configDir` 改用 `lstat` 拦截符号链接。
- **额度隔离与国际版预检诊断对齐（`lib/{cn,intl}/index.js`）**：`readAccountQuotaInner` 补传 `localOnly: !config?.accountId`；国际版 `streamWith` 预检失败按 `ABORTED` 区分 `info` 日志级别并补全 `[diagnostic-id:...]` 溯源标识。
- **前端指南误提示修复（`lib/client.js`）**：移除账号管理「查看多账号使用指南」展开区末尾误渲染的 `accountRemoved` 提示。

## 2.3.5 - 2026-11-30

### 稳定性与前端收口
- **前端全量请求超时与卸载中止（`lib/client.js`）**：将剩余 10 处裸 `fetch()`（`preflight`、`quotaAction`、`setup` 轮询、`checkCli`、`probeNetwork`、`accountAction`、`postAccounts`、`confirmAccountLogin`、`runMaintenance` 状态刷新、`logRequest`）统一接入 `fetchBounded` 超时保护与 `abortControllersRef` 组件卸载自动中止，补全 `mountedRef.current` 状态守卫。
- **安装轮询安全中止（`lib/client.js`）**：新增 `sleepBounded`，`setup()` 安装轮询循环在组件卸载时可立即退出，不再在后台继续轮询或触发已卸载组件的状态写入。

### 文档与工程卫生
- **六份核心文档校订（`docs/`）**：
  - 修正 `docs/安装与迁移.md` 与 `docs/MIGRATION.en.md` 中历史预览版本号被误同步的问题，移除残留的内部研发代号；
  - 全面对齐 `docs/intl/多账号使用指南.md` 与 `docs/intl/ACCOUNT_GUIDE.en.md` 至现行实现（裸模型 ID 路由、90 天持久化用量统计、`.info` 凭据读取用途说明、30 秒 + PID 存活探测的过期锁自动接管）；
  - 更新 `docs/cn/工具适配范围.md` 与 `docs/cn/TOOL_COMPATIBILITY.en.md` 中过时的旧版本与静态用例数表述。
- **死词条清理与跨平台构建卫生**：清理 `locales/intl.{zh,en}.json` 残留的 6 条旧 `guide*` 词条并重建客户端词表；`scripts/release.mjs` 打包改用 `cross-spawn` 移除 `shell: true` 消除 Node 24 `DEP0190` 弃用警告；新增 `.gitattributes` 统一跨平台行尾规范。

## 2.3.4 - 2026-11-29

### 安全加固（P0）
- **阻断带账密代理落盘 `login.ps1`（`lib/shared/accounts.js`、`lib/shared/net.js`）**：新增 `hasProxyCredentials()`，当 `proxyUrl` 内嵌 `username:password` 时禁止将明文代理凭据写入磁盘 `login.ps1` 脚本（运行时子进程内存环境仍正常注入），彻底兑现本地脚本零凭据承诺。
- **跨源重定向敏感头剥离与 SSRF/降级拦截（`lib/shared/net.js`）**：`createProxyFetch` 在跟随跨源 `3xx` 重定向时，除 `Authorization` 外同步剥离 `X-Refresh-Token`、`Cookie`、`Proxy-Authorization`、`X-User-Id`、`X-Enterprise-Id`、`X-Tenant-Id` 等全部鉴权与身份请求头；同时拦截 `https:` 向 `http:` 的降级跳转及跨源跳往本地回环/私网/链路本地地址（`127.0.0.0/8`、`169.254.0.0/16`、`::1` 等）。

### 稳定性与双区一致性修复（P1）
- **安装器代理接入与脚本校验（`lib/{cn,intl}/cli-runtime.js`）**：`ensureCli` 下载官方安装脚本时接入 `createProxyFetch(config.proxyUrl)`，并增加 UTF-8 合法性、空内容、二进制 `\0` 字节与网关 HTML 错误页拦截校验。
- **用量存储冷启动竞态与目录统一（`lib/shared/usage-store.js`）**：修复 `ready` 异步加载覆盖启动窗口期内存增量记录的竞态问题；将国内版用量目录统一对齐至 `dsh-codebuddy-cli-cn/usage`（自动无损读取并迁移旧 `dsh-codebuddy-cli/usage` 历史数据）；补齐目录与文件 `lstat` 符号链接拦截，并将时间窗口查询优化为 `O(log N)` 二分切片。
- **CLI 凭据续期优选逻辑修复（`lib/shared/cli-credentials.js`）**：修复 `refreshCliCredentialFile` 未消费 `localOnly` 参数及盲目 `break` 取首个 `.info` 文件的缺陷，改为按本区域名精确匹配优先、未过期优先排序选出最佳可续期凭据。
- **代理连接健壮性加固（`lib/shared/net.js`）**：修复代理用户名/密码含未编码 `%` 时 `decodeURIComponent` 抛出 `URIError` 的问题；为 `probeViaProxy` 完整透传 `AbortSignal` 并在中止/超时分支销毁底层隧道与 TLS Socket。
- **国内/国际双通道逻辑对齐与插件生命周期清理（`lib/{cn,intl}/*`）**：
  - 国际版 `cliOutputError` 补齐 `CLI_TOOL_PROTOCOL_ERROR` 原生工具误调识别规则；
  - 国际版预检 `ABORTED` 严格遵循 `logLevel` 控制并同步写入 `usage-store`；
  - 国际版诊断单次失败采样 `armCapture` 排除 `IMAGE_OFFLOAD_REQUIRED` 控制事件；
  - 国内版 `/status?checkCli=1` 补齐独立账号 `assertReady` 预检以正确更新 `accountError`；
  - 国际版 `outputSchema` 补齐原生 `StructuredOutput` 协议约束 `description`；
  - 双区 `index.js` 改为惰性初始化 `quotaStore`，并在插件卸载 `effect` 中排空并发等待队列 `slotWaiters`、重置计数器并刷盘释放 `usageStore`。
- **锁文件与发布工作流门禁对齐（`package-lock.json`、`.github/workflows/release.yml`）**：同步 `package-lock.json` 中 `engines.dsh` 与 `@deepseek-ai/dsh-*` 对等依赖版本范围至 `>=0.2.1-rc.2 <0.5.0-0`；CI `release.yml` 升级执行 `npm run check:all` 完整覆盖版本、词表与链接门禁。

### 性能与体验优化（P2）
- **前端细节修复与防护（`lib/client.js`、`locales/*`）**：修复【账号管理】底部「查看多账号使用指南」误渲染 `accountRemoved` 文案的问题，补齐双区完整指南外链；为设置页动作请求增加超时保护与卸载守卫，移除账号时同步清理前端余额/缓存状态；为 CSV 导出增加公式前缀（`=+\-@`）转义防护。
- **性能与工程瘦身**：`accounts.js` 增加基于 `mtimeMs + size` 的索引缓存与单次请求内 `route -> assertReady` 校验复用；`request.js` 内联图片扫描增加快速短路；`diagnostics.js` 补齐符号链接拦截、采样高敏凭据脱敏与按比例批量裁剪；`build-client-locales.mjs` 移除 `new Function` 改用纯 `JSON.parse`；双区 `model-catalog.js` 的 `clientVersion` 对齐 `PLUGIN_VERSION` 并将 `accountHome`、`proxyUrl` 纳入缓存键；清理 4 份词表中废弃的旧版 `guide*` 静态大段词条，精简客户端 bundle 体积。

## 2.3.3 - 2026-11-29

### 安全加固与稳定性修复
- **代理凭据脱敏（高危隐私修复）**：`lib/shared/net.js` 导出 `redactProxyUrl`，`lib/cn/index.js` 与 `lib/intl/index.js` 在 `/status` 返回 `proxyUrl` 前剥离嵌入的 `username:password`，防止带账密代理在状态接口与前端页面中明文泄露。
- **代理请求安全与稳定性加固（`lib/shared/net.js`）**：
  - `createProxyFetch` 跟随 `3xx` 重定向时强制校验目标协议仅允许 `http:` / `https:`，阻断非 HTTP 协议跳转。
  - 默认附加 `Accept-Encoding: identity`，避免上游返回压缩响应导致 Node 原生请求 JSON 解析失败。
  - 为代理响应体增加 `8 MiB` 上限与 `30s` 兜底超时，防止超大流 OOM 或黑洞代理永久挂起。
  - 为 SOCKS5 握手（`4 KiB`）与连通性探测响应头（`16 KiB`）增加缓冲上限，防止异常端口持续发垃圾数据耗尽内存。
- **SOCKS5 IPv6 目标支持**：`openSocks5Tunnel` 剥离 IPv6 字面量方括号并实现 RFC 1928 `ATYP=0x04`（16 字节 IPv6 编码，兼容压缩格式与 IPv4 映射格式）。
- **前端外链协议防御性校验**：`lib/client.js` 校验 `bal?.officialHome` 仅允许 `https://` 协议，否则回退内置官方地址。

## 2.3.2 - 2026-11-28

### 修复与体验优化
- **国际版词表修正**：修复 `locales/intl.zh.json` 与 `locales/intl.en.json` 中 `accountAdded`、`accountGuideSteps` 误写为 `Chinese Site` 的问题，统一更正为 `International Site`，并重建客户端词表。
- **零依赖 SOCKS5 / SOCKS5H 代理隧道**：`lib/shared/net.js` 实现基于 Node 原生 `net.connect` 的 RFC 1928 / RFC 1929 SOCKS5 握手（支持无鉴权与用户名/密码鉴权、IPv4 与域名 `ATYP=0x03`），使连通性探测 `probeRegionConnectivity` 以及 `createProxyFetch`（额度读取、设备授权、签到、续期）完整支持 `http://`、`https://`、`socks5://`、`socks5h://` 四种代理协议。
- **代理请求 3xx 重定向跟随**：`createProxyFetch` 新增最多 5 跳的 HTTP `301/302/303/307/308` 自动跟随（支持 `redirect: 'manual'`，跨源重定向自动剥离 `Authorization` 头）。
- **前端交互打磨（`lib/client.js`）**：
  - 账号内联「改备注」输入框自动聚焦（`autoFocus`）。
  - 账号行「改备注」与「移出列表」二次确认状态互斥，展开其一时自动收起另一项。
  - 修改 `proxyUrl` 输入框或点击「放弃修改」时自动清除旧的连通性探测结果 `netProbe`，避免过时测速误导。
  - 用量页「最近失败记录」卡片直接展示 `firstByteMs`（首包耗时 / 无首包总耗时）、`streamPhase` 与 `noticeClass`，便于快速区分死节点断流与长思考超时。

## 2.3.1 - 2026-11-28

- 修复：账号行内「改备注」及当前主账号「改备注」的确认/取消按钮文案不再误用「保存设置 / 取消移出」，统一改为清晰的「保存 / 取消」；同时将吸底未保存草稿条的取消按钮修正为「放弃修改」。
- 修复：右下角 Toast 短提示在 4.5 秒自动消失或手动关闭时直接清空 `notice`，彻底修复连续触发相同短提示（如连续点击「复制此条」或「保存」）第二次不再弹出的 Bug。
- 修复：`lib/shared/net.js` 的 `probeRegionConnectivity` 在填写 `socks5://` / `socks5h://` 代理时不再静默回落直连并误报 `viaProxy`，改为明确提示连通性探测仅支持 HTTP/HTTPS 代理（SOCKS5 仍正常注入 CLI 子进程）。
- 新增：`lib/shared/net.js` 新增零依赖 `createProxyFetch`，并将其接入双区余额读取、设备授权、每日签到与令牌续期（`lib/{cn,intl}/index.js`、`lib/shared/account-maintenance.js`），实现配置 `proxyUrl` 后全链路代理闭环。
- 修复：`lib/shared/account-maintenance.js` 中 `keepaliveAccount` 在活跃调用顺延 CLI 凭据续期时，若前一步设备授权续期已失败则保留失败结果而非覆盖为成功。
- 修复：`lib/{cn,intl}/cli-runtime.js` 与 `lib/shared/accounts.js` 注入自定义 `proxyUrl` 时先按大小写不敏感剔除原有 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`，避免 Windows 环境变量大小写冲突。
- 修复：双区 `cli-image-process.js` 支持动态 `channelLabel`（纯文本流式模式传入「CLI 流式通道」，不再硬编码提示「CLI 图片通道」）；国内版 `lib/cn/cli-process.js` 对齐国际版，在 `ABORTED` 时同步提取 `stderr` 中的 401/402/502 上游错误分类。

## 2.3.0 - 2026-11-28

- 变更（包名与产物命名）：包名与发布 tarball 统一由 `dsh-dkn-codebuddy-cli` 更名为 `dsh-codebuddy-cli`（本次产出 `dsh-codebuddy-cli-2.3.0.tgz`），同步更新 `package.json`、`cordis.patch.yml`、`lib/client.js`、`test/coexist.test.js` 与中英文文档；插件组件 ID（`llm-codebuddy-cli-cn` / `llm-codebuddy-cli-intl`）与提供方 ID 保持不变。
- 新增（第二档）：双区「首包/无响应提前超时（`firstByteTimeoutMs`）」看门狗（`lib/{cn,intl}/cli-process.js`、`lib/{cn,intl}/cli-image-process.js`）与可选「纯文本流式帧通道（`textStreamMode`）」实时探活开关（`lib/{cn,intl}/index.js`、`lib/client.js`），并在 `preflight` 新增第 5 项 `PREFLIGHT_FIRST_BYTE_TIMEOUT` 校验（同步更新 `locales/guidance.{zh,en}.json` 与 `test/{cn,intl}/model-visibility.test.js`）。
- 修复：双区 `/actions` 的 `probeNetwork` 入口补齐 `validProxyUrl()` 前置格式校验，非法代理地址立即返回 `PREFLIGHT_PROXY_URL` 而非模糊网络错误。
- 重构（第三档 Phase 1 后端去重）：将 5 个高重合双区模块下沉至 `lib/shared/` 参数化工厂（`lib/shared/local-http.js`、`lib/shared/model-prefs.js`、`lib/shared/model-response.js`、`lib/shared/model-catalog.js`、`lib/shared/accounts.js`），`lib/{cn,intl}/` 对应文件保留薄转发壳与原导出签名，消除 ~1200 行重复代码。
- 优化（第三档 Phase 1 前端性能 + 6 项体验打磨，`lib/client.js`）：
  1. 修复【日志查看】中 `ABORTED` 取消记录的状态圆点与徽章判断顺序 Bug，正确显示灰色圆点与中性「已取消 / CANCELLED」徽章；
  2. 右下角短提示 Toast 支持 4.5 秒自动消失（多行/长错误提示保留手动关闭）；
  3. 日志每条记录新增「复制此条」按钮并在 JSON 上方直显对应错误码排查指引；
  4. 当前正在使用的主账号卡片补齐「改备注」行内编辑，且重命名输入框支持 `Enter` 保存 / `Esc` 取消（保持行内无主按钮不变量）；
  5. 【连接配置】→「环境与安装」卡片同步展示当前生效的网络/代理状态，并在代理地址下方补充重新生成 `login.ps1` 的提示；
  6. 未保存草稿时支持 `Ctrl+S` / `Cmd+S` 一键保存，并为 `Chip` 补齐 `React.memo`、为模型筛选与日志过滤补齐 `React.useMemo` 以降低 10 秒轮询重渲染开销。

## 2.2.3 - 2026-11-28

- 优化（方案 A）：精简 DSH 模型 ID 显示，双区 `listModels()` 与 `resolveModel()` 直接返回简洁的裸模型 ID（例如 `codebuddy-cli-intl/deepseek-v4.1-flash`），不再拼接 36 位 `dshcbi-account:<uuid>:` 前缀；同时保留对历史会话旧前缀格式的向后兼容解析，无缝路由至当前选中的账号。
- 新增：可选自定义代理地址（`proxyUrl`），支持在【连接配置】→「高级连接与默认值」中按区域单独配置 `http://` / `https://` / `socks5://` 代理（如 `http://127.0.0.1:7897`），仅注入本区 CLI 子进程环境并联动「测试连通性」通过代理实测 TLS 连通。
- 新增：【日志查看】页增加「隐藏已取消」一键过滤按钮（实时显示取消条数），无需调整全局日志级别即可过滤 `ABORTED` 记录。
- 新增：独立账号备注重命名（`accounts.rename(id, label)`、双区 `/accounts` 路由 `rename` 动作及账号行内「改备注」编辑）。
- 优化：为前端 `/usage` 筛选查询与 `/diagnostics` 日志拉取补齐 `AbortController` 请求取消，避免快速切换筛选时并发请求积压；版本号同步回归标准 SemVer 格式 `2.2.3`。

## 2.2.02 - 2026-11-28

- 修复：双区响应解析（`lib/cn/cli-response.js`、`lib/intl/cli-response.js`）支持读取 CLI `2.185.0+` 结果帧中的 `errors` 与 `errors_info` 数组，并将 `502 Socket is closed`、`ETIMEDOUT`、`ECONNREFUSED`、`ENOTFOUND` 准确归类为 `CLI_NETWORK_ERROR`。
- 新增：官方服务连通性一键自检（`lib/shared/net.js` 的 `probeRegionConnectivity`、双区 `/actions` 路由 `probeNetwork` 及【连接配置】→「环境与安装」卡片「测试连通性」按钮），5 秒内即可探测 `www.codebuddy.ai` / `www.codebuddy.cn` 连通状态与耗时，快速定位代理节点黑洞。
- 修复：`lib/shared/usage-store.js` 在聚合 `failures` 分布与分桶 `errorCalls` 时排除 `controlClass === 'cancelled'` 的取消记录，避免主动取消挤占真实失败分布。
- 优化：移除 `lib/intl/index.js` 中 `resolveModel()` 相对国内版多出的一次 `accounts.assertReady()` 同步阻塞，切模型与解析模型与国内版对齐。
- 优化：前端（`lib/client.js`）正式消费后端暴露的 `status.accountError`，在顶部账号状态胶囊标红并在【账号管理】页展示错误码与排查指引。

## 2.2.01 - 2026-11-27

- 修复：国际版 `runProcess`（`lib/intl/cli-process.js`）在 `ABORTED` 及全部错误退出路径补齐 `processDiagnostics`（`channel`、`elapsedMs`、`stdoutBytes`、`stderrBytes`、`terminationInitiator`、`exitCode`、`exitSignal`），并在被取消前已产生 `stderr/stdout` 错误通知时提取 `noticeClass/noticeSource` 写入 `responseDiagnostics`，彻底消除取消/20s 超时场景的诊断盲区。
- 修复：国际版诊断存储（`lib/intl/diagnostics.js`）放宽 `exitCode` 至 32 位范围（兼容 Windows NTSTATUS 异常退出码），补充 `controlClass: 'cancelled' | 'image-offload'` 标记，将 `ABORTED` 从 `status().failures` 真实失败计数中剥离；同时仅在 `info` 及以上日志级别落盘 `ABORTED`，避免高频取消刷满 100 条诊断环。
- 优化：双区主通道（`lib/cn/index.js`、`lib/intl/index.js`）在无工具请求（`tools.length === 0`）时将 `--max-turns` 由 `4` 降至 `2`，并在 `spawn` 子进程前增加一次 `signal.aborted` 预检以减少无效进程拉起与强杀抖动；移除 `cliEnv()` 已内置环境变量的冗余覆盖。
- 修复：补齐国际版 `inspectCli` 的 `assertAccountInvocation` 多账号形态校验、在 `publicStatus()` 中对外暴露 `accountError`、将无 usage 的失败请求同步写入 `usage-store` 保持统计口径一致，并将官方 CLI `2.185.0` 纳入已核查版本列表（`lib/shared/cli-version.js`）。
- 优化：清理 `lib/shared/cli-credentials.js` 冗余分支，并为 `lib/shared/usage-store.js` 增加目录就绪标记避免每次追加写入重复调用 `mkdir`。

## 2.1.37 - 2026-11-24

- 优化：将 Token 用量筛选栏的「当前范围」说明收进信息小图标（`i`），顶部筛选栏恢复紧凑单行布局。
- 修复：Token 用量模型筛选下拉框与自定义日期控件补充主题自适应背景色，解决暗色主题下下拉菜单白底白字看不清的问题。

## 2.1.36 - 2026-11-24

- 修复：国际版图片流式通道（`lib/intl/cli-image-process.js`）在收到终态 `result` 帧前兼容重复的 `system/init` 初始化帧（对齐国内版逻辑），修复官方 CLI `2.185.0+` 带图请求偶发触发 `CLI_STREAM_INVALID (duplicate-init)` 被主动中断的问题。
- 新增：本地脱敏 Token 用量持久化存储（`lib/shared/usage-store.js`，国内版/国际版隔离，仅存元数据不含对话正文，自动滚动保留 90 天，DSH 重启不清零）与 `/usage` 多维聚合查询接口。
- 新增：「Token 用量」页顶部增加筛选栏，支持按 **今天 / 近 24 小时 / 近 7 天 / 近 30 天 / 自定义日期范围** 与 **模型** 组合查询；KPI 总览、按小时/按天分桶趋势图（可切换 Token / 次数 / 平均耗时）、失败原因分布、按模型明细表与调用记录/CSV 导出全部实时联动。

## 2.1.35 - 2026-11-21

- 修复：多账号签到与续期此前误读 `config.homeDir` 而非隔离目录 `config.accountHome`，导致国际版全部多账号报「未找到可用的登录凭据」及国内版副账号回退读取默认目录的问题。
- 优化：签到与续期汇总提示改为按账号逐行展示（含账号名、成功/失败计数与各账号结果），不再截断或丢失对应账号；CLI 凭据未开启写回开关时的提示更加明确。
- 优化：移除账号管理列表头上方重复的文字提示条，统一仅保留右下角弹框提示（支持多行展示并在重复操作时自动重新弹出）。

## 2.1.34 — 修复「一键签到 / 续期令牌」被 `/actions` 路由白名单拦截返回 400 的问题

- **修复 `/actions` 白名单遗漏**：将 `'checkin'` 与 `'keepalive'` 补入 `lib/cn/index.js` 与 `lib/intl/index.js` 的 `/actions` 入口动作白名单，解决点击「一键签到」或「续期令牌」始终返回 `400 invalid-action` 并在前端显示“操作未完成，请检查网络后重试”的 Bug；同时新增白名单回归单测防复发。
- **优化前端失败提示与空账号提示**：前端 `runMaintenance` 透出后端具体 `message / error` 而非一律回退网络错误文案，并在无可操作已登录账号时给出明确提示。

## 2.1.33 — 新增双区每日签到、Token 定时续期与可选明文 CLI 凭据原子写回

- **新增双区每日签到（`lib/shared/checkin-client.js`）**：国内版先查 `checkin-activity-status` 权威状态再领取 `/v2/billing/meter/daily-checkin`；国际版按东八区（UTC+8）检查 `/activity/growth/heatmap` 热力图，未点亮时向 `/v2/report` 单次上报数组形态的 `chat_request_send` 活跃信标（严格带 `userId`、剥离 `knowledgeId/knowledgeName` 且不重试）。
- **新增 Token 定时续期与可选明文 CLI `.info` 原子写回**：新增 `lib/shared/account-maintenance.js` 编排器与 `refreshCliCredentialFile`（四重安全门禁：跳过 `.logged-out`、符号链接、桌面端 `$wbEncrypted` 加密文件及跨区凭据；两段式快照防并发覆盖；保持原 `expiresAt` 毫秒/秒单位不变；活跃调用期间自动顺延；`tmp + rename` 原子写回）。
- **前端账号维护与功能开关**：在【账号管理】→「账号概览」头部新增「一键签到」与「续期令牌」按钮并在各账号行回显最新签到/续期状态；在【连接配置】→「功能开关」新增「每日自动签到」「Token 定时续期」「允许续期并写回明文 CLI 凭据」三项默认关闭的即时生效开关，全部定时器绑定 `ctx.effect` 清理。
- **新增 10 项专项单元测试**：`test/checkin-client.test.js` 与 `test/cli-credential-refresh.test.js` 全覆盖 UTC+8 日期、热力图双形态、CN 业务码分类、INTL 信标字段校验、`.info` 原子写回与并发快照冲突跳过。

## 2.1.32 — 默认模型仅列已启用项、优化可执行文件路径单行展示并更新中英文插件说明

- **「默认模型 ID」下拉框仅展示已启用模型**：过滤掉目录中已停用的模型，避免列表冗长（若已保存的模型当前处于停用或目录外自定义状态，仍保留为兼容项不丢失）；同时移除「高级连接与默认值（可选）」标题旁重复的 `可选` 标签。
- **修复「可执行文件」省略号 `…` 单独换行**：路径展示改为单行截断并附带完整路径 `title` 悬停提示，不再把 `…` 挤成独立一行。
- **全面更新中英文插件说明（`README.md` / `README.en.md`）**：替换早期独立版合并阶段的过时文案，准确反映当前统一配置页、多账号双栏概览、Token 6 卡片仪表盘、结构化默认展开日志与高级连接联动能力。

## 2.1.31 — 默认模型改为目录联动下拉选择、补充并发 0 说明及超时体量提示

- **默认模型改为目录联动下拉选择**：将【连接配置】→「高级连接与默认值」中的「默认模型 ID」由 `<datalist>` 文本输入框改为直接基于当前模型目录生成的 `<select>` 下拉框（首项跟随目录默认并展示当前默认 ID，保留已有目录外自定义 ID）；切换模型时若新模型不支持当前已选的推理强度，自动重置为「跟随模型默认值」，同时下拉框使用系统自适应背景色兼容浅/深色主题。
- **补充最大并发调用 `0` 说明**：在「最大并发调用」输入框下方明确标注 `0 表示不限制并发（可填 0–32，超限时本地排队等待）`。
- **新装默认超时提升至 5 分钟并附带超时体量提示**：将 CN/INTL 默认 `timeoutMs` 由 `180000` 调整为 `300000`（5 分钟）；当最近失败记录触发 `CLI_TIMEOUT` 时，在失败卡片中直接展示本次请求的 MiB 体量、消息条数与工具数，方便快速区分网络问题与大上下文超时。

## 2.1.30 — 修复浅色主题下分段控件选中态、模型吸顶表头与浮层变黑问题

- **浅色/深色主题自适应背景修复**：将分段控件（`Segmented`）、模型能力筛选激活态、模型目录吸顶表头（`thead`）、吸底保存条与右下角 Toast 中硬编码的深色回退值（`#12161f` / `#141821` / `#1f2937`）统一改为 CSS 系统自适应色 `var(--dsw-alias-background-primary, Canvas)`，与弹窗提示保持一致，彻底解决切换到浅色主题时选中按钮和表头变黑看不清的问题。

## 2.1.29 — 全站分段控件、环境三格卡、原生 CLI 提示收进图标及用量/日志独立多卡片重构

- **原生 `codebuddy.exe` 提示收进 `ⓘ` 图标**：移除【多账号管理】顶部的长条提示框，将原生 CLI 隔离提示放入 `ⓘ` 提示图标并紧跟在「每个账号单独登录…」说明文字之后。
- **全站统一分段控件（Segmented Control）**：新增通用 `Segmented` 组件并统一替换区域切换（国内版 / 国际版）、模型目录三态筛选（全部 / 已启用 / 已停用）、用量趋势维度切换（按耗时 / 按 Token）、日志记录级别与日志状态筛选。
- **连接与功能开关精简美化**：「环境与安装」卡片将状态徽章与操作按钮整合至头部、下方改为 3 列等宽信息格（可执行文件 / 版本 / 最近检查）；「功能开关」卡片头新增「切换即保存」微标签与开关行 1px 分隔线；折叠面板统一卡片式标题头、`可选` 标签与右侧 `▶` 指示箭头。
- **【Token 用量】独立 6 卡片重构**：拆分为「用量总览（6 格等宽对齐无孤儿卡）」「模型 Token 构成图」「最近调用趋势」「近期失败原因分布」「分模型明细」「最近调用（单行圆角卡片 + 失败诊断卡）」六张独立卡片。
- **【日志查看】独立 2 卡片重构**：拆分为「诊断日志概览与控制卡（右上角新增不含自动上传 / 不含正文隐私徽章）」与「普通日志列表卡（保持默认自动加载展开、彩色状态圆点与右侧徽章单行条）」。

## 2.1.28 — 全面打磨全站视觉布局、消除孤儿卡片与窄屏自适应

- **【Token 用量】消除孤儿卡片**：将顶部指标区重构为「左 3×2 指标卡网格 + 右侧竖跨两行的 64px 大号缓存命中率环形图卡片」（内嵌百分比与命中/输入比例），视觉方正对称。
- **【页面顶部】精简顶栏释放首屏空间**：将原先厚重的 4 格状态概览条收为页头下方的轻量内联状态胶囊（仍支持一键跳转对应板块），紧接清爽底部指示线 Tab 导航栏，释放约 70px 首屏高度。
- **【账号管理】轻量化摘要条 + 窄屏自适应 + 到期天数中文化**：将顶部 4 格摘要卡精简为一行紧凑跳转胶囊，突出下方重构后的「账号概览」大卡片；账号双栏网格改用 `repeat(auto-fit, minmax(260px, 1fr))` 以在窄窗口下自动折行；资源包到期倒计时按界面语言本地化为 `（剩 X 天）` / `(Xd)`。
- **【模型与倍率】长列表吸顶表头与批量操作高亮**：为模型表格增加限高滚动容器与 `position: sticky` 吸顶表头，并在勾选模型时实时高亮批量「启用 / 停用」按钮与已选数量。

## 2.1.27 — 统一其他账号行与账号概览视觉排版并去除资源包明细外框

- **其他账号行对齐「账号概览」设计**：将「其他账号」列表行升级为与顶部「账号概览」完全一致的左右双栏列宽（`minmax(240px, 1fr) minmax(290px, 1.15fr)`），左侧统一展示大号账号名 + 绿色「已登录」徽章、等宽 UID / 凭据有效期与左对齐「资源包明细」，右侧三数字子卡与蓝紫渐变进度条和上方卡片严格纵向对齐。
- **去掉「资源包明细」外边框**：移除「账号概览」左侧「资源包明细」折叠项的圆角外框与底色，与下方其他账号行保持简洁无框风格。

## 2.1.26 — 「账号概览」卡片视觉重构、缩小标识覆盖字号与修复 256 KiB 模型偏好超限测试

- **重构【账号管理】→「账号概览」卡片布局（方案 1）**：将「刷新额度」与「重新选择程序」整合至「账号概览」卡片头部右侧；主体改为左右对称双栏——左侧展示大号账号名 + 绿色「已登录」徽章、等宽 UID / 凭据有效期以及带圆角边框的「资源包明细」折叠框，右侧展示三张独立圆角数字子卡片（剩余积分 / 总额度 / 已用积分）、蓝紫渐变进度条，以及底行左对齐「剩余百分比 · 来源」与右对齐「打开官网查看用量 ↗」；底部用细分隔线沉底展示「本进程记录」脚注。下方其他账号行同步复用三数字子卡片与渐变进度条风格，并同步更新 `test/accounts-ui.test.js` 布局断言。
- **缩小「标识覆盖」审计回显字号**：将【连接与设置】→「功能开关」卡片中「覆盖标识」下方的改写与残留提示由大号提示块改为 `11.5px` 轻量弱化文字，视觉更协调。
- **修复模型偏好超限单测阈值**：同步将 `test/cn/model-visibility.test.js` 与 `test/intl/model-visibility.test.js` 中的超限样本由 `'x'.repeat(70000)` 更新为 `'x'.repeat(300000)`，与 `lib/{cn,intl}/model-prefs.js` 的 `MAX_FILE_BYTES = 262144`（256 KiB）对齐，保持超过 256 KiB 必判 `unsafe` 的严格判据。

## 2.1.25 — 用量图表提示中文化、国际版精简登录折叠块与标识覆盖审计归位

- **用量图表悬停提示本地化**：将「模型 Token 构成图」的 `uncached / cache / out` 与「最近调用趋势图」的 `in / out` 悬停提示按当前界面语言本地化，中文界面统一显示「未命中输入 / 缓存命中 / 输出」与「输入 / 输出」，英文界面保持原英文格式。
- **国际版隐藏冗余「首次登录或切换账号」模块**：在【连接与设置】快速配置卡片中仅对国内版渲染单账号「首次登录或切换账号」折叠块，国际版统一通过【多账号管理】完成登录与切换，同时保持双端词表校验完整通过。
- **「标识覆盖」审计回显移至功能开关卡片**：将最近一次调用的「标识覆盖」改写与残留提示从【日志查看】移至【连接与设置】→「功能开关」卡片的「覆盖标识」开关正下方，让开关配置与生效状态在同屏闭环呈现。

## 2.1.24 — 修正缓存命中率公式、重设计失败记录卡片、日志默认展开并移除日志页反馈模块

- **修正缓存命中率计算**：`status.usage.inputTokens` 已包含 `cacheReadTokens`，将公式从 `cacheReadTokens / (inputTokens + cacheReadTokens)` 修正为 `Math.min(100, Math.round((cacheReadTokens / inputTokens) * 100))`（例如 4.17M / 4.66M 现正确显示 89% 并高亮绿色）。
- **重设计「最近失败记录」并过滤国际版取消噪音**：国际版 `rememberFailure` 与国内版对齐，跳过 `ABORTED` 与 `IMAGE_OFFLOAD_REQUIRED` 避免手动取消刷屏；前端每条失败记录改为带红色左指示条的独立卡片，顶部展示错误码徽章、模型名、时间与一键「复制 ID」，正文展示清晰报错与排查指引，技术诊断详情默认折叠；同时修正 `intlResponseNote` 空字段导致的 `· ·` 断句。
- **日志控制台默认展示并移除日志页反馈模块（方案 A）**：进入【日志查看】板块时自动拉取并展开结构化日志时间线（新增「刷新日志」按钮，仍可手动收起）；移除【日志查看】底部的「问题反馈与取证包」折叠模块，同时保留底层导出与既有反馈测试兼容。

## 2.1.23 — 前端可视化仪表盘与结构化日志升级、单次请求序列化与深层稳定优化

- **后端性能与稳定性**：`request.js`（CN/INTL）改为单次分段序列化后拼装外层 JSON，消除 12 MiB 大请求的双倍 `JSON.stringify` CPU 与峰值内存开销；`accounts.js` `snapshot()` 仅在串行队列内拷贝状态快照，释放队列后再并发读取凭据与 `login.ps1`，解除对热路径 `route()` 的阻塞；`prepareLogin` 纳入 `serializedRead()` 并转义 `cli.version` 中的正则特殊字符；`diagnostics.js` `persist()` 改用随机 UUID 临时文件防并发踩踏；国际版 `cli-image-process.js` 补齐非 `StructuredOutput` 原生 `tool_use` 熔断；修复 `inspectCli` 共享去重内层 `catch` 的 `signal.aborted` 穿透及 `readAccountQuota` 换票成功后的重复写盘。
- **Token 用量页 SVG 仪表盘（零外部依赖）**：新增纯内联 SVG 缓存命中率环形图、按模型堆叠横向 Token 构成柱状图（未命中输入 / 缓存命中 / 输出）、最近 24 次调用趋势柱状图（支持一键切换「按耗时 ms / 按 Token」、按成功/失败/取消着色与悬停明细），以及近期失败原因分布条形图。
- **账号、模型、日志与全局交互优化**：账号额度面板新增剩余额度分段进度条与资源包使用率条+到期天数徽章；模型列表新增能力快捷筛选胶囊（图片 / 推理 / ≤1×）与上下文相对比例微条、高倍率（≥2×）提醒；日志控制台默认升级为可折叠结构化事件时间线（支持按状态与关键词筛选、切换原始 JSON、一键复制），补齐就绪态「导出详细日志 / 开启失败采集」与 `IssueFeedback` 的 `logTools`；新增未保存草稿吸底保存条、右下角可关闭轻量 Toast、顶部实时并发数徽标、`quotaAction` 序号防竞态以及窗口切后台（`visibilitychange`）暂停轮询。

## 2.1.22 — 修复子进程退出兜底、账号与换票竞态、国际版默认账号展示一致性及前端边界缺陷

- **子进程与资源清理**：将 `cli-image-process.js` 与 `model-catalog.js` 接入 `trackChild` 退出兜底并补齐 POSIX `detached: true` 进程组隔离；宿主 `exit` 回调改用同步强杀；`inspectCli` 并发去重改为按调用方独立响应 `AbortSignal` 并在安装完成后强制 `fresh: true`；`checkCli` 去重按 `(cliPath, configDir, accountId)` 分键。
- **并发与账号状态一致性**：修复国际版 `streamWith` 排队取消导致 `accounts.begin` 活跃计数永久泄漏；将 `accounts.js` 中 `assertReady`/`configForId`/`defaultAccountId` 纳入 `serializedRead()`，写完 `.lock` 后立即关闭句柄以防 Windows 占用阻碍死锁回收；`acquireCallSlot` 唤醒后复查 `signal.aborted`。
- **额度换票与存储加固**：修复 `readAccountQuota` 401/403 路径达到 3 次拒绝永不清理、新轮换 `refreshToken` 未及时落盘、并发无单飞及 `quotaDisconnect` 未清 `quotaFailures`；修复 `adoptLegacyGrant` 非默认账号永久锁死、并发跳过及误删 `legacy.json`；`quotaState.pending` 改为按账号分槽的 `Map`；`logQuotaFailure` 补齐 `at` 与 `accountId`；`quota-client.js` 补齐扁平响应 `expiryOf(body)` 回退、官方授权域名白名单及超时不重试；`quota-store.js` 拒绝非法 key 碰撞 `legacy.json` 并为 `clear()` 增加符号链接校验。
- **HTTP 与 CN/INTL 对齐**：`local-http.js` 与 `model-prefs.js` 上限提高至 256 KiB 以完整支持 500 个模型批量切换；国际版 `cli-response.js` 透出 `result` 帧内全部已知错误码（含 401/403/429）并放宽 32 位 Windows `exitCode`。
- **前端（`lib/client.js`）**：统一国际版隐藏默认账号口径（顶部状态条、已登录计数、概览条余额、`quotaRead`/`refreshAll` 全部跳过默认账号）；`loadBalances`/`quotaAction` 增加请求序号防旧响应覆盖新余额并合并批量状态更新；`foreignLink` 改用 `URL.hostname` 精确校验；`revealCliPath` 限定 `[data-region]` 作用域；`save()` 补上 `maxConcurrency` 整数范围 `0–32` 校验；修复 `accountGuide` 展开正文误显 `accountRemoved`、`multiplier` 未定义渲染 `×undefined`、数字 `expireAt` 渲染 `Invalid Date` 及国际版安装文档链接。

## 2.1.21 — 账号概览合并、国际版隐藏默认账号、授权链接区域提示

- 账号管理里那一块分组标题从「其他账号」改为「账号概览」：本区默认账号与各独立账号收在同一个模块里，按同一套行样式排（本来就共用 `rowBlock`，只是标题把两者分成两堆）。行序、分隔符、行内布局均未变。
- 国内版只留一个模块：原先「本区默认账号」大卡与「其他账号」列表合成同一张「账号概览」卡——当前账号的详情与其余账号的行都在这一张卡里（行容器仍保留 `id="cb-account-list"`，摘要区的滚动定位不变）。国内版的默认账号在这张卡里只保留一个「本区默认账号」标识，不再单列成一堆。
- 国际版不显示默认账号：共享那份 CLI 登录记录全机只有一份、只能属于一个区域，所以国际版既不在账号概览里给它一行，也不会在没有选中独立账号时展示它的身份与额度，只给一句「先新增账号并完成一次登录」的引导。
- 国际版词表与国内版对齐：此前 intl 两份词表比 cn 少 55 个账号/额度类键（`accountDefaultAccount`、`accountDefaultEmpty`、`accountIdentity*`、`quotaRemain`、`quotaTotal`、`quotaUsed`、`quotaAuthorize` 等），缺的地方会直接裸露键名——这才是「两区看起来不一样」的真正原因，与行是否隐藏无关。本次按 cn 的键值补齐（只增不改，intl 自有键全部保留），并把账号与额度相关键的文案统一为与国内版同源；`*Url` 与 http 开头的值不覆盖，避免国际版被指向国内版的使用指南。
- 授权链接的区域提示：上游返回的登录页 host 与本区 `chatBase` 不一致时（cn 应为 `www.workbuddy.cn`、intl 应为 `www.workbuddy.ai`），链接照常可用，但在其正下方加一行提示「上游返回的是另一区域的登录页，请核对域名后再授权」。**不新增错误码**，码表仍 44 条——属于上游行为，不该阻断，但也不能让人以为是我们传错了区域。
- 本版未做：单个账号备注的重命名（现标题为 `identity?.nickname || label`，已登录账号显示的是 CLI 名下昵称，改备注不可见，需另加 `rename(id, label)`、行内编辑与「备注优先」优先级，属独立一版）。
- 发布链路上的一次红灯也一并修掉：`test/cn/stream-facts.test.js` 那条「终端之后到达的重复结果仍须拒绝」把终端排空窗口写死为 15ms，而它靠 5ms 定时器在好结果之后再塞一帧——机器一忙，定时器被推迟过窗口，进程先按成功收敛，于是偶发 `Missing expected rejection`（同口径全量连跑三次全绿、单跑三次红一次）。现在 `run()` 的 `terminalDrainMs` 可传参（默认仍 15ms，其余调用行为不变），该用例显式放宽到 1000ms，让迟到帧必定落在窗口内；**断言与判据一字未改**，产品真接受重复终帧时它仍会红。
- 回归：328 项全绿（EPERM 归零）；`check:all` 全绿（版本一致、词表区块一致、205 个 `t()` 键中英齐备、44 个错误码指引齐全、10 个 Markdown 内部链接可达）。边界不变：桌面应用写的 `$wbEncrypted` 仍不解密，域外 token 不借用。

## 2.1.20 — 本区默认账号、授权记录随账号迁移、请求不再落到共享目录

- 「国内版与国际版只有一个区域能拿到默认登录」不是插件的 bug，而是官方 CLI 全机只有一份共享 auth 目录的必然结果：两个区域写同一个文件、最后登录者胜，谁后登录谁占位。这一版不再指望那份共享记录，改为给每个区域钉一个自己的默认账号：账号索引新增 `defaultAccountId`（cn 与 intl 各存各的，天然不冲突），`route()` 优先用它对应的隔离 home。
- 老索引没有这个字段时按 null 处理、不报错，字段里存了已不存在的 id 也忽略——一次升级不该把整页挡住。`select(id)`（界面上的「使用此账号」）同时写 `defaultAccountId`，一个概念、两处存储只为兼容旧索引；另加轻量读口 `defaultAccountId()`，让需要判断归属的调用方不必为此付一次 `snapshot()` 的真实文件 IO。
- 升级不会打断现有使用：本区没有默认账号时，请求仍照旧回落到共享 CLI 登录。原先设想的「没有默认账号就抛 `ACCOUNT_LOGIN_REQUIRED`」已撤回——它等于把默认登录整个砍掉，也会让所有未建隔离账号的安装（含全新安装与从无此字段的旧索引升级）立刻不可用；撤回后 7 条集成用例（两区 image-plugin / plugin / request-size-plugin / coexist / intl structured-output-plugin）恢复通过。
- 授权记录随账号迁移：`legacy.json` → `<accountId>.json`，access token 与到期时间原样保留，**不需要重新授权一次**。只在该账号确为本区默认账号、且目标文件尚不存在时执行；每进程每 key 只试一次，失败静默、旧文件保留、绝不阻断额度读取。
- 默认登录行改名为「本区默认账号」，状态改三态：有默认账号且记录可读→由身份行说明；有默认账号但记录不可读→「尚无本地登录凭据」；无默认账号→提示新增一个账号、完成一次登录、再点「使用此账号」。不再让这一行暗示全机那份共享记录属于本区。
- 词表：`cn.zh.json` / `cn.en.json` 新增 `accountDefaultAccount`、`accountDefaultEmpty`，生成块由 `build-client-locales` 重建，不手改。
- 测试按新契约改写：`test/{cn,intl}/accounts.test.js` 保留「无默认账号时回落到共享记录（`accountId === undefined`）」的断言，`test/model-name-display.test.js` 钉住新的三态表达式。
- 回归：328 项全绿（放宽权限后 EPERM 归零）；`check:all` 全绿（版本一致、词表区块一致、204 个 `t()` 键中英齐备、44 个错误码指引齐全、10 个 Markdown 内部链接可达）。边界不变：桌面应用写的 `$wbEncrypted` 仍不解密，域外 token 不借用。

## 2.1.19 — 账号页不再按凭据可读性拦额度读取、失效票自动换票、额度失败日志去重

- 「每次进来都要授权读取额度」的直接成因不是授权丢失，而是账号页在发请求前先按「CLI 凭据是否可读」筛了一遍：国内版默认登录的唯一记录是桌面应用写的 `$wbEncrypted` 加密信封，插件不解密，于是这一行被判不可读、**根本不会发出 `quotaRead`**，面板直接写死「授权读取额度」。本机那份 `expiresAt` 到 2026-12-17、`reusable_now` 为真的授权一直躺在 `dsh-codebuddy-cli-cn\quota\legacy.json` 里没被用上，诊断日志里 `QUOTA_*` 至今 0 条也印证服务端从未被问过。现在账号页对每一行都发一次 `quotaRead`：服务端无可用记录时立刻返回类型化原因、不联网，既便宜又一定收敛到终态。
- `pathError` 的行仍然跳过：隔离目录异常属于真·不可用，服务端在任何读取之前就拒绝，界面照旧说明路径问题而不挂额度面板。
- 复用存下的 access token 读额度时若被计费端判 401/403，现在会先用 refreshToken 换一次新票再读，只有换票也被明确拒绝才计一次失效。之前一张被判失效的旧票只能干等 3 次计数，期间额度一直读不到。
- 额度失败日志（2.1.17 引入）加按「账号 + 错误码」5 分钟冷却：诊断存储只保留最新 100 条，拆掉闸门后重复失败会把真实的模型调用记录挤出环形缓冲。
- 回归：328 项测试全绿；`test/model-name-display.test.js` 中断言旧闸门存在的那一条按新契约改写为「不得再按 `blocked[row.id]` 拦截」，并新增两区「失效票换票一次」的源码级断言。

## 2.1.18 — 默认登录只认本区，跨区身份不再显示

- 国内版默认登录行会念出国际账号的昵称与邮箱（页面上那句「本机可读的登录记录属于另一个区域（www.codebuddy.ai 的 fsdj7452@gmail.com）」），根因是 2.1.15 把凭据选择改成了「可读优先、区域其次」：当时为了让一行别再同时说「尚无本地登录凭据」和「登录记录是加密格式」，它跨区取了国际那份明文。方向错了——默认登录是全机唯一一份记录，两个区域共用同一个 auth 目录，跨区取到的必然是另一个账号。
- `inspectCliCredential` 新增 `localOnly` 口径：为真时只在本区记录里选（含桌面应用写的加密记录），域外记录连 uid、昵称、域名都不返回；本区一条都没有就直接判「本区没有凭据」。两侧 `identityOf` 增参，`defaultLogin` 传 `localOnly: true`；独立账号仍读各自的隔离目录，行为不变。
- 效果：国内版页面不再出现国际账号的任何信息，国际版同理。本区只有加密记录时如实说「登录记录是加密格式（由桌面应用写入），这里读不到」；本区什么都没有时说「尚无本地登录凭据」。两种说法不再互斥，也不再跨区点名。
- 默认登录行的额度面板在 `CLI_CREDENTIAL_*` 情形下不再重复左侧身份行那句话，只留按钮与官网入口——同一行把同一件事说两遍，只是噪音。
- 测试：新增「默认登录只报本区」用例——域外有明文、本区无记录时必须判 `CLI_CREDENTIAL_MISSING`，且序列化结果里不得出现域外 token、域名与 uid；本区只有加密记录时仍如实报 `CLI_CREDENTIAL_ENCRYPTED` 且 `foreignRegion` 为 false。

## 2.1.17 — 授权令牌复用、失败分型保留授权、额度失败入日志

- 默认账号「每次打开都要重新授权」的根因不是凭据被清掉，而是每次读额度都硬要刷一次票：`quota-store` 原来只存 `refreshToken`，于是每次打开页面都先 `POST /v2/plugin/auth/token/refresh`，一旦上游回的不是 401/403 就既拿不到额度、又不留任何痕迹，界面上看起来就像从未授权。盘上实测也印证了这一点——`%LOCALAPPDATA%\dsh-codebuddy-cli-cn\quota\legacy.json` 一直在（`source=device`、uid `b2090505`、refreshToken 1606 字符）。
- 设备授权现在同时保存它签发的 access token 与该 token 的到期时间（仅 `source=device`；`source=cli` 仍然不得携带任何 token），两侧 `readAccountQuota` 在 token 未过期（留 60 秒余量）时直接复用它读额度，只有确实过期才换票。新增 `expiryOf()` 统一解析上游三种到期形状（epoch 毫秒 / epoch 秒 / 只有 `expiresIn`），无法确信在未来的时间戳报 0，让上层按短命 token 处理而不是盲信。写盘只在记录确有变化时发生，避免每开一次页面就写一次磁盘。
- 授权失败不再「一次就抹掉」：只有**明确拒绝**（刷新返回 401/403，或计费读 401/403）才计一次失效，连续 3 次才清除本地记录并提示重新授权；网络失败、5xx、404、响应形状不符一律保留文件、只提示，并带回「第 N/3 次」。之前一次被拒就 `clear()`，等于每被拒一次用户就得多点一次浏览器授权。
- 额度失败码现在会写进诊断日志：`quotaRead` / `quotaRefresh` 走 `handleQuotaAction` 这个唯一漏斗，失败即落一条 `state:'error'`、`model:'quota'`、`errorCode:'QUOTA_*'` 的条目。此前 `grep QUOTA_*` 在日志里零命中，「读不到额度也查不出为什么」。同时两区 `diagnostics.record()` 的采样条件排除 `QUOTA_*`：额度失败没有模型负载，不该消耗用户手动 arm 的那一次请求采样。
- 凭据选择顺序改为「未过期优先于区域」：同为本区未过期时仍按区域挑，但一条过期记录不再压过另一个区域的**新鲜**记录。域外记录的 token 依旧清空、只如实告知账号与域名，绝不借用。
- 国际版状态路由 `?checkCli=1` 不再 `catch {}` 全吞 `assertReady` 的错误：探测仍不会返回 500（原意保留），但错误码留在 `runtimeStatus.accountError`，界面上能看出「这个账号没登录」或「CLI 版本不认」。
- 两侧 `serializedRead` 增加 5 秒等待上限：读仍与写共用同一条队列（不会读到写一半的 index），但写锁长期占用时调用方快速返回 `ACCOUNT_STORE_BUSY`，不再把 `route()` 这条每请求热路径无限拖住。
- `package-lock.json` 的 `version` 由 `1.0.5` 对齐到当前版本（`name` 是小写 npm 包名，保持不动）。
- 回归：327 项测试全绿；`test/quota.test.js` 中「access token 绝不落盘」的旧断言按新口径重写——device 记录允许携带 accessToken 与到期时间，但 `describe()` 仍不回吐任何 token，`source=cli` 携带 token 必须被拒绝。

## 2.1.16 — 修复账号管理全黑崩溃、Bun 子进程堆积与前端/并发缺陷

- 修复国内/国际版点击「账号管理」时因 `creditPanel` 在 `const guidance` 初始化前同步调用导致的 `ReferenceError` 页面全黑崩溃；修复默认登录模式下 `cliEnv` 缺失 `DISABLE_AUTOUPDATER`、`DISABLE_TELEMETRY`、`CODEBUDDY_DISABLE_AUTO_MEMORY`、`CODEBUDDY_CODE_DISABLE_BACKGROUND_TASKS` 且 `inspectCli`/`checkCli` 缺少去重缓存导致 Windows 下堆积大量 Bun/`bash.exe` 子进程的问题，并补齐活动子进程退出清理。
- 修复前端 `CodeBuddySettingsPage` 在早期 `return` 之后调用 `useRef`/`useEffect` 导致的 React Hook 顺序崩溃；修复 `maxConcurrency` 误套用 `timeoutMs` 的 `15000–600000` 输入范围；按 `[data-region]` 作用域修复国际版页内锚点跳转失效；在就绪态日志板块补回日志导出、清空确认与可折叠的 `IssueFeedback` 入口；暂停隐藏区域的后台状态轮询以减少无意义开销。
- 修复国内/国际两区 `acquireCallSlot` 并发上限双倍计数（实际并发减半）并支持排队期间响应取消；为 `accounts.js` 读写操作串行化并增加 `.lock` 过期与失效 PID 自动回收；补齐国际版独立账号 `--setting-sources ''` 隔离、`GET /status?checkCli=1` 未登录不返 500 及延迟获取 `ctx.attachments`。
- 修复国际版 `cli-process.js` 取消/超限未立即结束 Promise、POSIX 平台按进程组终止子进程防孤儿进程残留、`cli-image-process.js` 定时器 `.unref()` 与尾帧竞态、`local-http.js` 严格 Host 校验与 64 KiB Buffer UTF-8 解码、`quotaState.pending` 绑定 `accountId`、`images.js` 零拷贝与越界防护、`model-prefs.js` 并发加载去重及 failover 独立 `callId`。
- 修复 `quota-client.js` 外部 `signal` 绕过 20 秒超时与合并资源包保留最早过期时间、`cli-invocation.js` `%dp0%` 路径拼接、`cli-credentials.js` 优先选用未过期凭据、`prompt-rewrite.js` 重叠正则重复计数、`request-audit.js` 截断超字节上限，以及 `scripts/sync-version.mjs` 对 `.tgz` 版本号的漏检并同步修正文档版本与下载链接。
- 仓库改名为 `dsh-codebuddy-cli`：`git remote`、`package.json` 的 `repository.url` / `homepage` / `bugs`、两份 README 的下载链接、四份词表里的指南与适配范围链接、`check-links.mjs` 的仓库前缀，全部指向新地址。包名 `dsh-dkn-codebuddy-cli` 与 tarball 文件名保持不变（npm 包名一改就装不上），CHANGELOG 历史正文保留旧名以免失真。
- 额度行的「本机可读的登录记录属于另一个区域（`{domain}` 的 `{nickname}`）」把占位符原样显示了出来：`CLI_CREDENTIAL_FOREIGN_REGION` 走的是纯 `t()` 查表，而该词条带两个占位符。现在改为 `translate()` 按名插值（英文词条是反序 `{nickname} at {domain}`，所以不能按位置传）。
- 设备授权状态下「我已完成授权」出现两次：已有授权链接时，下面那行只留官网入口。同时把那一处的「复制登录命令」改为「复制授权链接」（新增中英 `copyAuthLink` 词条）——那里复制的是浏览器授权链接，不是 CLI 登录命令。
- `maxConcurrency` 的界面范围原为 0–64，而两侧 `configOf` 都夹取 0–32，填 33–64 会静默按 32 生效。界面收到 0–32，与服务端同界，不再出现「填了却被悄悄改小」。
- 国际版独立账号的 `--setting-sources` 已按账号隔离改为空值（不读用户级配置源），`test/intl/account-plugin.test.js` 的旧断言同步改为空串；cn 侧一直是这条规则，本次两侧一致。
- 回归：327 项测试全绿（含新增的凭据域外记录、模型名去账号前缀、区域复探与不可读行终态用例）。

## 2.1.15 — 默认登录凭据可读优先、区域复探、模型名去掉账号前缀

- 国内版默认登录显示「查询不到」的真因不是读取逻辑坏了，是盘上的记录换了：`%LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth` 下三份记录里，只有 `Tencent-Cloud.coding-copilot.info` 是明文，但它的域名已属国际版（`www.codebuddy.ai`）；国内版域名那份 `workbuddy-desktop.info` 是桌面应用写的 `$wbEncrypted` 加密信封。读取器原先是「先按域名筛本区域、再从池子里挑第一条可读的」，本区域池里只剩加密那一条就永不回落，于是界面上「尚无本地登录凭据」和「登录记录是加密格式」同时出现。
- 现在改成「可读优先、区域其次」：本区域只有加密记录时，不再直接判加密，而是继续找盘上可读的那条；若它属于另一个区域，返回新终态 `CLI_CREDENTIAL_FOREIGN_REGION` 并如实说明是哪个账号、哪个域，同时**把它的 token 清空**——国际版的 token 绝不用于国内版的额度读取。解密桌面凭据仍然不做。
- 同一行不再说两句互斥的话：记录存在时标题下不再写「尚无本地登录凭据」，原因交给身份行（加密 / 过期 / 缺失 / 属另一区域）。
- 「正在读取额度…」不再永远转：没有可用凭据的行现在直接写入终态原因，额度面板显示原因与处置，而不是停在加载态等一个不会来的结果。
- 国际版启用/停用没效，问题不在判定条件而在时机：区域探测只在页面挂载时跑一次，依赖的 `regions` 数组在启动时创建、永不变化，所以启用后按钮不出现、停用后也不消失，两个方向都失效。现在挂载探一次，并在窗口获得焦点、页面重新可见时复探；对未就绪区域做 10 次 × 3 秒的有上限重试，不会长期轮询。
- DSH 模型选择器里的模型名不再带「[账号 1] 」前缀，只显示模型名本身。账号归属仍由模型 id 携带（`accountModelId` 拼接、`parseAccountModel` 解析），所以路由、账号隔离与额度归属完全不变；两个账号下的同一模型在列表里显示同名，靠 id 区分。
- 四处随之失实的文案同步改掉：账号页说明、换号说明里的「账号是模型名的一部分」改成「账号属于模型 id、不进入显示名」，使用指南第 5 步改成「选择该账号的模型（模型名不带账号备注）」，`ACCOUNT_MODEL_REQUIRED` 的错误文案与错误码速查同步。
- 词表：中英各新增 `accountIdentityFOREIGN_REGION` 与 `fix_CLI_CREDENTIAL_FOREIGN_REGION`，生成块由 `build-client-locales` 重建，未手改。
- 测试：`cli-credentials` 增加「本区只有加密记录、域外有明文记录」的用例并断言域外 token 不外借；码表断言扩到五个码；新增 `model-name-display` 回归（源码级钉住显示名不带账号、id 仍带账号、区域复探与不可读行终态）。回归 327 项全绿。
- 途中修掉一处我自己引入的渲染缺陷：区域复探的监听原先无条件调用 `window.addEventListener`，而合成渲染环境只有 `__ModuleLoader__`、没有该方法，导致三条账号页与区域用例抛错。现在只在 `window`/`document` 存在且 `addEventListener` 是函数时才挂监听与卸载，宿主真实页面行为不变。

## 2.1.14 — 表头一行放齐两个动作、国际版切换器真的出现、失败原因不再一律推给登录与额度

- 「刷新额度」与「重新选择程序」移到「多账号管理」表头的同一行，作为表头动作。之前它们挂在标题下面自成一行，看起来像页面正文的一部分，而这两件事（刷新全部账号、换掉 CLI 入口）本来就是页级动作。附带效果是那句「刷新所有账号的额度：默认登录行与每个已登录账号各读一次。」不再常驻页面，改为按钮的悬浮提示。
- 国际版切换按钮一直不出现，原因是区域探测要求状态载荷里带一个它从来没有的字段：探测读 `status === 'ready'`，而状态接口返回的是 provider、模型目录、账号、用量这一整套，没有 `status`。所以只要国际版没被识别成可用，切换器就只剩国内版。现在改成「这个区域的状态路由能应答，就说明该区域的 provider 已经启用」，探测条件里也认 provider 字段。误判方向仍然是安全的：区域没启用时路由不存在，请求不成功即判为不可用。
- 报错文案不再把三种完全不同的失败都说成「请检查登录状态、模型权限或额度」。当 CLI 自己把原因隐去（它会在内部标记 error_summary_omitted，结果帧里只留 subtype 与一个内部错误码）时，文案现在把这两个事实写出来，并说明最常见的原因是本次对话超过模型上下文上限，也可能是登录状态或模型权限异常。诊断 ID 与日志路径照旧。
- 顺带补了一条分类：CLI 报 `prompt is too long … tokens > … maximum` 时，无论前面是否带 `400`、是否被 `[Error: …]` 或 `API Error: …` 包着，都归到「本次对话超过模型输入上下文上限」，并提示新建对话或压缩历史后重试，而不是让人反复重试同一份过长请求。
- 关于「切到其他账号报 CLI_REQUEST_FAILED」：查了诊断记录与官方 CLI 自己的日志，两个账号（默认登录的「刘文杰」与「账号 1」的「不过醒梦一场」）都失败在同一种请求上，凭据、额度、域名均正常。真实原因是那次请求的上下文已经超过模型上限（CLI 日志记着 1,449,991 token > 1,048,576 maximum），与切换账号无关。换账号不会改变这一点，新建对话才会。
- 回归：322 项测试全绿（新增「状态载荷只报 provider 也算该区域可用」「CLI 隐去原因时文案带 subtype 与 error_code」「没有 400 前缀的上下文超限同样归类」）。
## 2.1.13 — 刷新额度提到页首一次刷全部、自动换号移到功能开关、去掉重复的状态与用量

- 「刷新额度」从每个账号里收回到账号页顶部，与「重新选择程序」同一行，一次刷新所有账号：默认登录行与每个已登录账号各读一次。行里不再有刷新按钮——同一种动作出现四五次，既占地方又让人以为每行读的是不同的东西。
- 刷新仍然逐行回话：每一行在自己的额度下面写「已于 HH:mm:ss 刷新。」或失败原因，所以一次点下去能看出哪个账号读到了、哪个没读到。
- 「自动换号」开关从账号页搬到连接配置页的「功能开关」，与请求改写、采样、图片内联那几个开关放在一起：它是关于怎么调用的设置，不属于任何一个账号。账号页顶部状态条的「自动换号」格仍然显示当前状态，点击会切到连接配置页并定位到这个开关。
- 其他账号行不再重复两处信息：一是标题下那行单独的「已登录」（身份行本来就写着「已登录：<昵称> · <uid> · 凭据有效至 …」），二是「本进程记录：请求 N 次 · 输入 X / 输出 Y Token；不代表官方扣费或余额。」这句用量。用量只在「当前账号」卡片里出现一次。
- 回归：317 项测试全绿（新增「一次刷新覆盖所有账号并与重新选择程序同排」「自动换号开关在功能开关里、切换即保存」「账号行不再出现刷新按钮与重复的用量行」；渲染回归改为断言页面上只有一个刷新按钮、点它之后每一行原地出现刷新时间）。
## 2.1.12 — 其他账号与当前账号同一套排版、状态条显示账号名

- 其他账号的每一行改成和「当前账号」卡片同一套结构：左边标题、状态、已登录身份、本进程用量，右边一组额度数字加「刷新额度」主按钮、官网链接与资源包明细。之前行内只有一行小字「剩余 N 分」和一个灰色刷新按钮，所以同一种东西看起来是两样。现在额度面板是同一段渲染，行与卡片天然同色同排版。
- 「刷新额度」在所有位置都是同一个蓝色主按钮：额度面板只有一个主操作，行的其他按钮（使用此账号、移出列表）保持次要样式，这样每块仍然只有一个主操作。
- 顶部状态条的「当前账号」原来读的是插件里的占位名（「账号 1」），现在优先显示官方登录记录里的昵称（例如「刘文杰」），只有还没登录时才退回占位名。
- 没有可用凭据的行不再挂额度面板：它的额度本来就无从读取，面板只会一直停在「正在读取额度…」。这种行只留自己的按钮与生成登录命令的修复路径。
- 当前账号卡片也补上刷新回话（原来只有行里有），刷新成功或失败都在这块原地说明。
- 回归：316 项测试全绿（账号形状断言改为「行与卡片共用同一段额度渲染、行内按钮全为次要样式、两列布局只定义一次」，新增「顶部状态条优先用官方昵称」；渲染回归断言已登录行各自刷新额度、未登录行不出现加载中的额度、点刷新后原地出现刷新时间）。
## 2.1.11 — 账号行与默认登录行同一套排版、刷新额度给回话

- 其他账号的行改成与「默认 CLI 登录」行同一套排版（同样的行内边距、同样的标题与状态块、同样的额度与按钮位置），只是多出「刷新额度」与「移出列表」两个按钮。之前两种行各写了一套间距，所以看起来像两种东西。
- 「刷新额度」点了像没反应，原因有两层：一是它原来要等这一行的额度已经读出来才允许点（额度没读出来时这个按钮是禁用的），二是就算点成功了，唯一的反馈是页面顶部的提示和一组通常没变化的数字——人正看着账号区，看不到顶部，就以为按钮坏了。现在：按钮不再依赖已有额度（读不到额度时它正是修复手段），按下时按钮文字变成「刷新中…」，成功后在这行原地写「已于 HH:mm:ss 刷新。」，失败则在这行原地写原因（凭据过期、网络不通等），不再只把话放在页面顶部。
- 模型目录那句「支持文本与标准图片附件（单次最多 5 张，单张 ≤ 2 MiB）」连同旁边的「查看工具与返回内容适配范围」与说明图标一起降为 12px 弱化文字，按脚注处理，不再和正文一样大。
- 回归：316 项测试全绿（新增 1 项：新增账号行与默认登录行必须共用同一套行间距、刷新按钮不得依赖已有额度、刷新中与刷新结果必须有词；渲染回归新增「点刷新后行内出现刷新时间与刚读到的数字」）。
## 2.1.10 — 模型页工具栏合并、账号行去掉菜单

- 模型页去掉「已启用 / 已停用」两个筛选按钮：它们只是把表格筛成两半，和搜索框、和每行的启用开关功能重复。腾出的位置放原来「选中之后才出现」的批量操作（停用选中 / 启用选中 / 清空）。
- 批量操作改为常驻同一位置、未选中时禁用：按钮位置固定，就不会在指针底下随选中状态重排。
- 已启用模型自动置顶：表格永远先列已启用的，点列头排序只在「已启用」与「已停用」两组内部进行，不会把停用的翻到上面。
- 账号行去掉「更多操作」菜单：一个账号的操作不再藏一层。行上直接给「使用此账号」「刷新额度」「移出列表」三个按钮，移出仍是两步确认（先确认、可取消）。
- 登录成功的账号只保留身份行、本进程用量与资源包明细，不再显示「生成官方登录命令」「复制登录命令」——命令是没登录时的修复路径，登录后出现只会让人以为还要再登一次。当前账号卡同样只在未登录时给命令。
- 「资源包明细」下沉到每一行（含默认登录行）：卡片与行共用同一段渲染，展开后仍是逐包的剩余 / 总量与到期时间；「断开授权」只在该额度来自设备授权时出现在明细里。
- 词表：删除「更多操作」、两个筛选标签与两个批量计数按钮的文案（中英两对词表同步删除，没有死键）。
- 回归：315 项测试全绿（账号渲染回归重写为按行驱动：无菜单、已登录行无命令、未登录行有命令、移出两步确认可取消；模型页断言已启用置顶与批量按钮常驻）；版本一致、词表区块一致、199 个 `t()` 键中英齐备、43 个错误码处置指引齐全、10 个 Markdown 文件内部链接可达。
## 2.1.9 — 新增账号改成一步、模型目录按参考稿重排、去掉后台自动同步

- 新增账号改成一步：点「新增账号」直接生成官方登录命令，不再先填备注。原因是官方登录会把账号名称写进 CLI 自己的登录记录（`account.nickname`），插件每行本来就读得到，所以让人先编一个名字是多余的。现在插件先占一个临时名（「账号 1」「账号 2」…，避开已占用的名字），登录成功后界面一律优先显示官方昵称，临时名只在还没登录时出现。
- 删除「使用默认 CLI 登录」按钮：它在当前就是默认登录时永远是禁用态，点了也没反应，留着只会让人以为坏了。要切回默认登录，用其他账号列表里的「默认 CLI 登录」那一行。
- 账号备注不再常驻展示，输入框与按钮收进新增卡自己：点「新增账号」才展开命令、复制、取消与「我已登录，刷新」。取消时如果这个账号其实已经登录成功，只收起面板、不删除；没登录成功才把这条临时记录删掉，不留空壳。
- 没登录成功时页面不出现「其他账号」这张卡（列表为空时不再渲染占位文案）。正在添加的那个账号也不会在列表里重复出现。
- 模型目录页按参考稿重排：标题行右侧是「{total} 个 · 已启用 {enabled}」计数、「更新于 {time}」与刷新按钮；下面一排是「全部 / 已启用 / 已停用」三个可点的筛选标签加搜索框；表格列不变；页脚一行给出「共 N 个模型 · 已选 N 个 · 已停用 N 个」与「倍率来自官方目录，实际扣费以官方为准。」。批量操作（停用选中 / 启用选中 / 清空）改成选中之后才出现的操作条，没选中时不占位。
- 去掉后台自动同步：删掉每 15 分钟一次的定时刷新与「自动同步模型目录」开关，也删掉页面上那句「每 15 分钟自动同步，也可手动刷新…」。取模型仍按过期时间按需刷新，用户随时可以点刷新按钮。定时器与开关一并从国内版与国际版移除，避免留下一个点了没用的设置项。
- 词表：新增占位名、登录引导、三个筛选标签与计数等键；删除自动同步相关键与已经不再渲染的旧键（中英两对词表同步删除，没有死键）。
- 回归：314 项测试全绿（新增 9 项：模型页 6 项布局与「无后台定时器」回归、账号页 3 项一步式新增回归）；版本一致、词表区块一致、198 个 `t()` 键中英齐备、43 个错误码处置指引齐全、10 个 Markdown 文件内部链接可达。
## 2.1.8 — 修复账号菜单黑屏、账号页视觉按参考稿收敛

- 修复：在账号管理页点任一账号的「更多操作」，整页黑屏。根因是该行的身份行函数 `identityLine` 定义在被调用的位置之后（`ReferenceError: Cannot access 'identityLine' before initialization`），React 渲染抛错后整页卸载；折叠态因条件短路从不执行那段代码，所以不点就不崩。这与 2.1.7 的 `readOnly` 是同一类错误——渲染路径上的声明顺序，靠肉眼很难看出来。现在把定义上移到使用点之前。
- 补上这类回归：新增 `test/accounts-render.test.js`，先把页面切到账号管理，再真的点开「更多操作」，断言展开后的身份行、生成登录命令、移出列表都渲染出来。已反向验证过——同一份测试跑在 2.1.7 的代码上会复现 `Cannot access 'identityLine' before initialization`，跑在修复后的代码上通过，所以它不是摆设。
- 视觉收敛（按参考稿的组件规则，颜色仍全部走 DSH 主题令牌，未引入外部 CSS 或字体，深色模式不受影响）：
  - 卡片统一为「细线边框 + 12px 圆角 + 用一条分隔线切开的头部 + 带内边距的主体」，头部放标题与徽章，主体放内容，不再每张卡各写一套间距。
  - 额度数字按参考稿的度量排版：11.5px 弱化标签、17px 等宽数字（表格数字对齐）、单位后置小字，右侧对齐；来源小字紧贴数字下方。
  - 徽章统一 10.5px、4px 圆角、细线边框、弱化文字；当前账号卡最多两个徽章。
  - 页首四格状态条收进一张卡片，格间用细线分隔，格内是弱化标签 + 稍大的值，整格可点跳转。
  - 原生 exe 的提示条改为提示块样式（左侧 3px 竖条 + 浅底 + 8px 圆角），与普通文本行区分开，避免被当成又一段说明。
  - 其他账号列表的行去掉各自的内边距，改为卡片内行 + 行间细线（首行不画线），行标题 14px，与参考稿的列表观感一致。
  - 自动换号卡改为「标题与开关同处头部、说明在主体」，开关仍在原位即时保存。
- 回归：305 项测试全绿（新增 1 项渲染回归）；版本一致、词表区块一致、201 个 `t()` 键中英齐备、43 个错误码处置指引齐全、10 个 Markdown 文件内部链接可达。

## 2.1.7 — 原生 codebuddy.exe 放行、账号管理页按参考稿重排

- 修复：装了官方原生版 CLI（`codebuddy.exe`）时，添加账号被「多账号隔离目前仅验证官方 npm 版 CLI」挡下，登录命令也生成不出来。原生 exe 现在与 npm 版一样放行。隔离只依赖文档化目录，原生 exe 若不认隔离目录，该账号只会显示「无凭据」——fail-closed，不会借用别的账号；页面此时给一条提示和「重新选择程序」按钮，可直接跳到连接配置里换回 npm 版。只有既不是官方 npm 入口、也不是官方原生 exe 的入口（例如任意 `node.exe` 跑自定义脚本）才继续阻止。
- 账号管理页按参考稿重排，顺序固定为：页首四格状态条 → 当前账号卡 → 其他账号列表 → 新增账号卡 → 自动换号卡 → 使用指南折叠条。四格分别是当前账号、已登录账号数、剩余积分、自动换号状态，点哪一格就滚到对应卡片。
- 当前账号卡：左上备注与最多两个徽章、已登录身份与凭据有效期；右上三个数字（剩余 / 总额 / 已用，等宽字体、单位后置）与一行来源小字；主操作只留「刷新额度」一个实心按钮，「打开 CodeBuddy 官网查看用量」降为文字链接，资源包明细默认收起，断开授权只在设备授权来源且展开明细时出现。
- 其他账号：一行一个账号，行内只留「使用此账号」一个实心按钮，其余操作（生成官方登录命令、移出列表）收进「⋯」菜单；一个账号只显示一条状态（无凭据 / 已登录），额度直接显示在行上，不再需要展开才知道剩多少。
- 新增账号卡移到列表末尾，备注输入与两个按钮同一水平行；自动换号独立成卡，切换即保存并回显已保存。
- 文案按参考稿改写：页首说明改为「每个账号单独登录；选中后在 DSH 模型选择器里选带该备注的模型。」；自动换号副标题改为「只在额度不足时让位」；「账号之间不自动轮换」的旧说法从隐私说明里删掉，改由开关卡自己说明。
- 回归：304 项测试全绿，其中新增 6 项账号页布局回归（卡片顺序、每卡单一主操作、每行单条状态、开关即存、Token 用量措辞、独立积分区块已删除）。

## 2.1.6 — 账号管理真正可用：默认登录一等化、额度按账号挂载、额度耗尽时让位

- 修复「账号管理页没有作用」的两个根因。其一，版本闸门是精确白名单（只认 `2.174.0` 与 `2.177.0`），用户把 CLI 升到 `2.178.1` 后整页拒绝服务——看起来就是加不了账号。其二，默认 CLI 登录不是一等条目，页面空着只剩一句「使用默认 CLI 登录」。
- 版本闸门改为「形状核查 + 下限」：`2.174.0` 及以上放行，已实测 `2.174.0` / `2.177.0` 记为已验证，更高版本带 `unverified` 标记照常使用；形状不合法（`2.177.0-beta.1`）或低于下限仍然阻止调用。`snapshot().cliVerdict` 把判定结果如实交给界面，不再靠版本列表猜。
- 默认 CLI 登录成为只读首条：显示 CLI 当前登录的昵称、uid 前 8 位、凭据到期时间，并在它下面挂自己的额度。每个隔离账号同样显示自己的 CLI 身份。
- 额度读取不再只依赖浏览器设备授权：CLI 自己已经登录过，本地 `*.info` 是明文 JSON，直接用它的 access token 查账单——**登录即授权**，不需要再点一次浏览器授权。access token 在有效期内复用、过期就提示重新登录；**refresh token 绝不读出、绝不用来刷新**，因为上游轮换可能把 CLI 自己的登录挤下线。桌面端写的 `$wbEncrypted` 加密信封会被识别为加密并退回设备授权，不做解密猜测。
- 额度按账号隔离：设备授权记录只存 refresh token（目录 `0o700`、文件 `0o600`、原子写），CLI 来源的记录**只存身份、不存任何 token**（`source` 字段区分，混搭的记录直接拒写）。界面明确标注额度来源是「CLI 登录」还是「设备授权」，只在设备授权时才出现「断开」。
- 账号间让位：宿主把账号钉在模型 ID 里，逐请求轮询会连带毁掉 prompt cache 与 CLI 会话热度，所以不做轮询，改为**粘性 + 仅额度耗尽时让位一次**：只有当上游返回额度类错误（`CLI_INSUFFICIENT_BALANCE` / HTTP 402）且本次尚未输出任何 token 时，才把该账号标记耗尽（10 分钟冷却）并换到下一个有凭据的账号；其它错误一律原样抛出，换号只会重复失败并掩盖真实原因。页面有开关（默认关）。
- 界面：删除「用量与额度」里独立的「积分余额」区块（内容已并入各账号行，避免两处数字打架）；「用量与额度」改名「Token 用量」。
- 未实现（如实记录）：真正的会话级轮询。适配器的请求参数里没有会话标识，无法把「同一会话固定用同一账号」这件事做对；在没有会话标识的前提下轮询，等于每轮都可能换账号，缓存与上下文都会被打断。因此本版只做额度耗尽时的让位。
- 新增 `lib/shared/cli-credentials.js`（只读解析、绝不回吐 refresh token）、`lib/shared/cli-version.js`（形状 + 下限判定）、`lib/shared/rotation.js`（粘性顺序与耗尽过滤）；新增 4 对 `CLI_CREDENTIAL_*` 处置指引（缺指引仍然发布前硬失败）。
- 测试 281 → 298：新增凭据解析（缺失/登出标记/加密信封/过期与时钟偏移/区域域名互不借用/垃圾文件忽略/不含 refresh token 与手机号）、版本判定（已验证/更高放行/低于下限与非法形状拒绝/数值比较）、让位策略（只有额度错误才让位、粘性顺序、全耗尽返回 null）。

## 2.1.5 — 兼容区间放宽、只读网络事实与文档归位

- engines 放宽：`engines.dsh` 与 7 个 `@deepseek-ai/*` peerDependencies 的上限由 `<0.3.0-0` 放宽到 `<0.5.0-0`。**下限 `>=0.2.1-rc.2` 保持不变**——降低下限等于给更老的宿主开门，没有验证依据；而收紧上限正是上次宿主小版本前进就被 cordis 判为不兼容、静默禁用的根因，那样的静默失败不该重演。
- 新增只读网络事实：`lib/shared/net.js` 读取进程实际生效的代理（`HTTPS_PROXY` / `https_proxy` / `HTTP_PROXY` / `ALL_PROXY`）、`NODE_EXTRA_CA_CERTS`、`NODE_USE_ENV_PROXY` 与 Node 主版本，并给出四态判定：`proxy-active`（代理生效）、`proxy-inert`（配了代理但 Node 24 起未设 `NODE_USE_ENV_PROXY=1`，值在却仍直连）、`ca-only`、`direct`。
- 代理地址中的凭据一律剥除，只保留协议与主机名；该模块零网络 IO、零存储，不写日志。诊断区新增一行「网络：代理 … · 自定义 CA … · Node …」，说明挂在同一行的内联图标上。
- 为什么不做成配置开关：Node 内置 fetch 不读 `HTTPS_PROXY`，自定义 CA 必须在进程启动前由 `NODE_EXTRA_CA_CERTS` 指定。两者都是进程级事实，插件开关无法改变它们，只能如实显示——这正是企业网或 TLS 抓包网关下「为什么请求走不通」最需要的一条信息。
- 文档归位：删除 `docs/cn/多账号使用指南.md` 与 `docs/cn/ACCOUNT_GUIDE.en.md` 两份 0.4.0 时期旧副本。它们写着「安装 0.4.0 安装包」「DSH 0.2.1-rc.2 及以上、0.3.0 之前」，版本与约束均已失效，且全仓零引用（`accountGuideUrl` 两处均指向 `docs/intl/`）。保留会误导，故删除；git 历史可回滚。
- 未实现（如实记录）：启动兼容性自检。宿主版本在运行时没有可读来源——`app.asar` 内层被 DSH 的 `PATH_RESTRICTED` 拒读，PATH 上 `dsh --version` 指向 npm 全局 CLI 而非桌面端宿主，profile 内 `@deepseek-ai/` 只有 cosmokit 与 schemastery；`cordis_inspect_list` 亦确认宿主只暴露 Service / Event / Config / Tool / Slots / Theme 六类只读侦察，没有版本方法。因此不写一个显示猜测版本号的「自检」。
- 说明：并发退避（`maxConcurrency` + 排队闸）与脱敏审计（`lib/shared/request-audit.js`）分别在 2.1.1 与第 3 批已完成，本版不重复。

## 2.1.4 — 额度门控上线（路线 A 设备授权，真实数据 + 严格降级）

- 新增：额度区可读取官方账号的真实额度。走官方客户端的设备授权流程（`/v2/plugin/auth/state` → 浏览器确认 → 轮询 `/v2/plugin/auth/token` → `/v2/plugin/login/account` 取身份），再用该身份查询 `get-user-resource`，展示剩余 / 总额 / 已用与资源包明细。
- 严格降级：未授权、授权过期、网络失败、接口拒绝、账号下无资源包——任一情况都只显示一句诚实话 + 「授权读取额度」+ 官网入口，**绝不渲染 0 / 0**，那会被读成额度耗尽。
- 同名资源包合并：账号里可能有几十条同名的签到裂变包，逐条渲染会变成一屏 100% 进度条，把真正在消耗的那条挤到看不见；现按包名合并、按周期到期升序，并标注合并组数。
- `CycleCapacity*` 优先、`Capacity*` 仅作回退；上游 `TotalDosage` 与各包容量之和不是同一量，明确不参与总额计算（否则会显示错数字）。
- 凭据：只持久化 refreshToken / uid / domain（目录 0o700、文件 0o600、原子写），access token 每次重新换取、不落盘、不打印、不回浏览器；「断开授权」一键删除本地记录；刷新被拒（401/403）时自动清除并提示重新授权。授权按当前选中账号隔离，一个账号的额度不会显示给另一个账号。
- 新增 12 对 `QUOTA_*` 错误处置指引；`check-locales` 对新增错误码继续做「缺指引即发布前失败」的硬校验。
- 新增 `test/quota.test.js`：同名合并、cycle/capacity 优先级与钳制、空账号列表与「真的没额度」的区分、`TotalDosage` 不参与总额、非 404 不重试另一条路径、刷新被拒返回可清除型错误、存储中不含 access token。
- 能力边界（如实记录）：`credentialPresent()` 只判断 CLI 登录凭据文件存在且非空、不解析内容，因此无法把「本次授权的账号」与「CLI 当前账号」做硬比对。实现改为按账号 key 隔离存储，界面文案只声明「额度来自本次设备授权对应的账号」，不宣称已比对通过。
- 风险：这是逆向非官方接口（复刻官方客户端设备授权 + 冒充其请求头身份），接口随时可能变；因此额度只做成可选增强，读不到就干净隐藏，不是硬依赖。

## 2.1.3 — 功能开关标题与用量统计缓存命中格

- 调整：「覆盖标识」区块标题改为「功能开关」（中英同步）。该区块现已承载四项开关——覆盖标识、采集脱敏请求样本、自动同步模型目录、图片自动转 Base64，旧标题只覆盖其中一项，容易让人以为其余开关在别处。区块内「覆盖标识」开关本身的文案、说明与独立即时保存路径均未改动。
- 新增：用量区统计条在「输入 tokens」与「输出 tokens」之间增加「缓存命中」格，取本进程累计的缓存命中 token。该值与按模型表新增的「缓存命中」列同源（服务端聚合），顺序与表头一致。
- 版本口径：自本版起不再规划 1.2.0，后续按 2.1.4、2.1.5 顺延。

## 2.1.2 — 诊断叙事收进日志、累计与按模型加缓存命中、说明浮层改为视口夹取

- 修复：设置页小图标浮层的白底白字。浮层背景原用 `background-primary` 令牌并回退固定白色，而文字继承主题色（深色主题下即白），令牌不匹配就是白底白字；现改为成对的系统色 `Canvas` / `CanvasText`，结构上不再可能出现。
- 修复：浮层被容器裁掉。原为 `position: absolute` 挂在图标下展开，祖先任一 `overflow`（模型表横向滚动、卡片、折叠区）都会裁剪，靠近右边缘还会溢出视口；现改为 `position: fixed`，打开时按图标实际位置定位、左右按视口夹取、下方空间不足自动上翻。
- 用量区默认视图去掉成功时的诊断叙事（诊断 ID、CLI 进程诊断、原生结果事实、结果诊断、封装文本与其余尺寸、总耗时），失败时的错误码、处置指引、诊断 ID 与进程诊断全部保留；完整诊断仍在日志区与导出日志里。
- 累计用量行与按模型消耗表新增「缓存命中」：`addPerModel` 增收 `cacheReadTokens`（此前只收输入与输出两个数，缓存命中未进每模型桶），cn 与 intl 两侧调用点同步传入，表中新增一列。
- 测试：`test/hint.test.js` 的「浮层必须脱流」守卫由 `absolute` 升级为 `fixed`（意图不变：脱流才不闪烁），并新增「必须使用 Canvas/CanvasText 成对配色」断言。

## 2.1.1 — 反馈页井号与未就绪区域修复，新增并发上限、日志级别、自动同步与图片内联开关

- 修复：反馈页每个字段标题与分节标题前的字面 `#` 改为 7px 彩色圆点（保留 `data-feedback-priority` 与等级说明）；三个层级标签不再挤成一行，改为三行网格；中英 `feedbackRequired` 说明同步改为「红/黄/灰圆点」说法。
- 修复：未配置国际版时不再渲染整页「运行配置尚未就绪」。只有 `/status` 报 `ready` 的区域才出现在区域切换器与面板里，国内版兜底常驻，当前区域消失时自动回落；新增用例钉住「未就绪区域不渲染」。
- 新增：最大并发调用上限（0 为不限制，超出后新请求排队而非同时压向官方服务）、日志级别（仅失败 / 全部调用 / 调试）、自动同步模型目录、图片自动转 Base64。四项均可独立即时保存，全部以 `.default().volatile()` 追加，旧配置不失配。
- 自动同步关闭后，请求路径、启动预取与 15 分钟定时器三条自动刷新路径都不再拉目录；图片内联关闭时带图请求以「图片需走离线通道」提示，不静默丢图。
- 诊断区新增日志级别控件与日志控制台标题 / 空态；设置页词表中英各增 17 键，由 `build-client-locales` 重新生成内联区块。

## 2.1.0 — 用量增强：今日调用、按模型消耗统计、最近调用与 CSV 导出

- **今日调用（按日分桶）**：`lib/cn|intl/index.js` 的 `runtimeStatus` 新增 `today = { date, calls, inputTokens, outputTokens }`，由已有的 `recordCall()` 在同一点累加；跨天首次调用即重置为新一天（本地日期键 `YYYY-MM-DD`）。不新增存储格式、不发额外网络请求。
- **按模型消耗统计**：新增 `perModel` 映射（每模型 `calls` / `inputTokens` / `outputTokens`），在 `usage` 里按「输入+输出」降序输出。**诚实取舍**：积分没有官方换算公式，硬用倍率相乘会造出假数字，所以界面只展示真实调用数、真实 token 与目录倍率，**不显示「估算积分」**。
- **最近调用（环形缓冲 20 条）**：新增 `recentCalls`，只保留有界字段（时间、模型、状态、耗时、token、工具数、错误码），不保留任何回复正文；`usage.recentCalls` 直接暴露给页面。
- **导出 CSV**：用量页新增「导出 CSV」按钮，在页面内用 `Blob` 生成（含表头、RFC 风格引号转义、按日期命名），**不新增服务端接口、不上传任何内容**；无调用记录时按钮禁用。
- **账号最近使用**：新增进程内 `accountLastUsed` 映射，`accounts[].lastUsedAt` 随状态返回；账号行卡在用量摘要下显示「最近使用 {time}」。刻意**不写回磁盘的账号索引**，避免改动既有存储格式。
- **界面**：用量区统计格由四格增为五格（本进程调用 / 今日调用 / 输入 tokens / 输出 tokens / 失败），新增「按模型消耗统计」表与「最近调用」列表（每行带状态 chip，错误行显示错误码）。
- **词表**：新增 `todayCalls`、`perModelTitle`、`perModelEmpty`、`recentCallsTitle`、`exportCsv`、`lastUsed`、`colCalls` 七个键；同时删除被我放弃的 `perModelEstimate` 死键，不留悬空词条。
- 测试：`test/cn|intl/model-visibility.test.js` 在既有 status 调用后追加断言——`usage.today.calls` 为数字、`usage.today.date` 初始为空串、`usage.perModel` 与 `usage.recentCalls` 初始为空数组。
- **已知覆盖边界（如实说明）**：三个计数器自增只由 `recordCall()` 驱动，而它需要真实或伪造 CLI 的流式调用才能进入；本批断言的是「字段已暴露且形状正确」，计数累积尚未端到端覆盖。
- 验证：生成块一致、四个改动文件 `node --check` 通过、162 个 `t()` 键中英齐备、35 个错误码处置指引齐全、12 个 Markdown 内部链接全部可达；回归 **270 通过 0 失败**。

## 2.0.0 — 设置页按设计稿重做视觉与交互（UI 重构里程碑）

- **视觉语言整体重做**：按设计稿复刻顶栏（CB 方块标识 + 标题 + 副标题 + 版本胶囊 + 超时提示）、卡片化信息区、下划线式页签、iOS 风格开关、chip 状态徽标、170px 标签列字段行、深色日志框观感。新增 `Card` / `Field` / `Chip` / `Switch` 四个可复用组件，与一组设计令牌常量（`T_TEXT` / `T_MUTED` / `T_LINE` / `T_SOFT` / `T_BRAND` / `T_OK` / `T_WARN`）。
- **主题一致**：设计稿写死浅色调色板，本实现全部映射到 DSH 主题令牌（`--dsw-alias-label-primary` / `label-secondary` / `border-primary` / `background-primary` / `background-secondary` 等，并带浅色回退），因此深色模式同样可读；不采用硬编码色值。
- **状态条**：原三项大号 KPI 卡片改为一行四格紧凑状态条（CLI 状态 / 已启用 ÷ 总数 / 当前账号 / 本进程调用），每格带状态圆点、粗体值与右侧提示，点击仍可直达对应页签。
- **页签与卡片头**：`SectionHeading` 升级为卡片头栏（负外边距贴住卡片顶边、单条分隔线、14px/600 标题 + 15px 图标），连接页、模型页、账号页、用量页、额度区、诊断区一次性获得统一的卡片头结构。
- **字段行**：`label()` 由「标签在上、控件在下」改为设计稿的 `.frow` 形态（左侧 170px 灰色标签列、右侧值区），高级连接中的 `cliPath` / `configDir` / `model` / `effort` / `timeoutMs` 五处直接受益。
- **功能开关**：客户端标识覆盖与脱敏请求样本采集两项由单行 checkbox 改为「标题 + 说明 + 右侧 iOS 开关」的行式布局，各自仍独立即时保存，说明文字仍走可展开的信息徽标。
- **信息图标**：`Hint` 触发器由 16px 描边 SVG 改为设计稿的 15px「i」圆形徽标；浮层仍是 `position: absolute` + `display: open ? 'block' : 'none'`，`aria-expanded`、内容常驻渲染树、悬停不闪烁三项性质保持不变（`test/hint.test.js` 契约继续成立）。
- **模型页**：状态列改为 chip，新增第 8 列「启用」开关（每行独立启停）；**保留**列头排序、表头全选、批量停用/启用、撤销上一步与搜索框（只留搜索一个筛选入口，不加回状态筛选 chip）。
- **连接页主卡**：改为「状态 chip + 重新检测（次按钮）+ 一键配置（主按钮）」+「可执行文件 / 版本」两行字段，主次按钮层级与设计稿一致。
- **账号区**：每个独立环境由纯文本块改为行卡（边框圆角 + 名称 + 「当前」chip + 登录状态 chip + 单行用量摘要），按钮组保持在下方，字段来源未变（`id` / `label` / `createdAt` / `credentialsPresent` / `activeCalls` / `usage`）。
- **用量与诊断**：用量区新增四格统计（本进程调用 / 输入 tokens / 输出 tokens / 失败），诊断区四格指标改用统一 `.stat` 样式（12px 灰标签 + 20px 加粗数值 + 描边浅底）。额度区改为按钮式官网入口，文案继续如实说明「额度需去官网查看」。
- **单文件内部模块化（原计划 2B）**：在 `lib/client.js` 内部按职责分区并加注释（词表 / 浏览器 helper / 视图组件），**保持 `window.__ModuleLoader__.load` 自包含单文件、零 import**，测试的 `vm.runInContext(readFile(...))` 加载方式不变。
- **未引入任何新后端字段**：额度类（已用百分比 / 剩余额度 / 周期重置日 / 套餐等级）本版一律不接，界面不出现假进度条、假百分比或假重置日；「按模型额度分摊」改为后续批次的「按模型消耗统计」课题。
- **词表**：新增 `timeoutChip`、`modelEnable`、`usageInput`、`usageOutput`、`statFailures`、`cliExecutable`、`cliVersionLabel` 七个键，生成块由 `scripts/build-client-locales.mjs` 重建。
- 验证：生成块一致、`node --check lib/client.js` 通过、158 个 `t()` 键中英齐备、35 个错误码处置指引齐全、12 个 Markdown 内部链接全部可达、版本一致性检查通过；回归 cn 119 / intl 108 / root 43 = **270 通过 0 失败**。

## 1.1.7 — 模型页排序与批量撤销、保存前预检、错误码处置指引（第 4 批）

- **修复悬停闪烁**：`Hint` 的说明正文原先是流内列布局，悬停展开时撑高外层 `span`，父行 `alignItems:center` 随之把 16px 图标重新居中、滑出光标，触发 `mouseleave`→关闭→滑回→`mouseenter`→再展开的死循环。改为：外层 `span` 是恒定 `position:relative` 的 16×16 盒子，正文改成 `position:absolute` 浮层（`top:100%`、`zIndex:60`、`maxWidth:320`），展开不再改变外层尺寸；`onMouseEnter/onMouseLeave` 移到外层，移入浮层不关闭。`aria-expanded`、`display: open ? 'block' : 'none'` 与内容常驻渲染树保持不变。`test/hint.test.js` 新增「浮层必须脱离文档流、悬停 handler 必须在外层」的回归断言。
- **⑩ 模型页增强（只做排序 + 批量撤销）**：模型目录表头「模型 / 状态 / 倍率 / 上下文」四列可点击排序，循环 升序→降序→取消，`th` 带 `aria-sort`，排序只作用于当前搜索可见列表 `shown`；不新增筛选/分组/导入导出（上一批刚删掉状态筛选下拉，避免再加回隐性歧义）。批量「停用选中 / 启用选中」成功后记录 `lastBatch`，工具行出现「撤销上一步」按钮，反向调用 `toggleModelBatch(ids, !enabled, false)` 且不再记录，用后按钮消失。新键 `undoBatch`、`sortHint` 仅加 `cn.zh/en`，国际版经 `commonZh` 合并继承。
- **⑪ 保存前自动预检（preflight）**：`lib/cn|intl/index.js` 的 action 白名单加 `preflight`，校验**即将保存的草稿**而非已存配置——`configOf()` 读取时会把 `timeoutMs` 静默夹到 [15000,600000]，越界值若不在此拦截就会被提交、直到请求期才暴露。三项检查：`timeoutMs` 须为 15000–600000 的安全整数（否则 `PREFLIGHT_TIMEOUT_RANGE`）；`cliPath` 非空时 `resolveCli` 必须命中（否则 `CLI_NOT_FOUND`）；`configDir` 非空时必须是已存在且可写的目录（否则 `PREFLIGHT_CONFIG_DIR`）；空值记 `skipped` 不算失败。客户端 `save()` 在有改动时先 POST `preflight`，`ok===false` 则定位首个失败项、弹出「保存前检查未通过：{item}（{code}）」并**保持 dirty、不提交**；通过才 `commit`。不新增按钮。
- **⑫ 错误码处置指引**：新增 `locales/guidance.zh.json` / `guidance.en.json`（cn/intl 共用一张 `fix_<CODE>` 表，43 键），覆盖 `lib/` 中以错误码形式抛出/返回的 35 个 CODE 及客户端兜底码。`scripts/build-client-locales.mjs` 增 guidance 两块生成区；`scripts/check-locales.mjs` 增守护——扫描 `lib/` 收集所有错误码，任一码在中英指引里缺 `fix_CODE` 即发布前硬失败。客户端把 guidance 并入两区词典，`guidance(code)` 查表（缺键回退空串、不泄漏裸键），在最近一次失败、历史失败明细与被预检拦下的保存三处渲染对应处置建议。
- 测试：`test/cn|intl/model-visibility.test.js` 各补 preflight 用例（超时越界 / CLI 不存在 / 配置目录非目录 / 合法 / 空值跳过）；新增 `test/guidance.test.js`（两区注册 + 三处渲染 + 键形与中英非空）；`test/hint.test.js` 补闪烁回归。
- 验证：生成块一致、版本一致、155 个 `t()` 键中英齐备、35 个错误码处置指引齐全、12 个 Markdown 内部链接全部可达；回归 cn 119 / intl 108 / root 43 = **270 通过 0 失败**。

## 1.1.6 — 工具栏常显与用量页留白修正（第 4 批收尾）

- 模型目录区把「停用选中 / 启用选中 / 清空 / 搜索框」移到表格上方的常显工具行：按钮不再只在勾选后才出现（未选中时禁用并回落到通用文案），搜索框也回到这个工具行，与列表紧邻。
- 删除状态筛选下拉框及其 4 个词条（`filterState`、`filterAllCount`、`filterEnabledCount`、`filterDisabledCount`）。现在只有一个筛选入口（搜索框），表头全选复选框选中的就是当前可见列表，不再存在「下拉筛掉一半、全选却选了另一半」这类隐性歧义。
- 相邻两枚图标合并成一枚：截图说明与隐私提示、账号使用步骤与错误说明、默认模型与超时说明各合并为单个图标，正文用空格拼接；同时保持 `aria-expanded` 与内容常驻渲染树。
- 用量与额度页去掉半屏空白：原 `auto-fit` 双列网格在右列（账号/失败明细）无内容时会整列留空，改为单列纵向排布。
- 验证：生成块一致、版本一致、词表键中英齐备、仓库内链接全部可达；回归 cn 119 / intl 108 / root 40 = 267 通过 0 失败。

## 1.1.5 — 说明文字再收敛：内联图标不再单独成行（第 4 批收尾）

- 两条带能力与计费口径的说明改回**常显**：`toolNote`（模型目录以当前 CLI 返回结果为准，账号权限由官方判断）与 `creditsNote`（倍率来自本次 CLI 返回的官方目录，×0 表示标记免费）。它们承载「谁能用」「怎么算钱」，不该藏在图标后面。
- `setupNote` 与 `cliCheckNote` 合并成**一枚**图标，挂在「环境与安装」标题同一行；`SectionHeading` 新增 `hint` 槽位，区块级说明一律随标题渲染。
- **所有内联图标不得单独成行**：账号区三条说明合并挂「账号」标题行；覆盖标识与采集脱敏样本两条挂各自开关行；额度与诊断挂各自标题行；高级连接两条挂折叠标题行；目录说明挂「目录已就绪」状态行；图片说明挂「工具适配范围」链接行；反馈页各条挂各自标签行。同时删掉上一版遗留的一处重复渲染（多账号指南的图标在 summary 与正文各出现一次）。
- 状态条「已启用 / 总数」改用实时计算的 `enabledCount` 与 `models.length`，不再由 `models.length - hiddenModels.size` 推导，避免两者漂移。
- 用量那条长说明（累计输入含未缓存/缓存命中/缓存写入、重启后清零）不再单独成段，压进「累计请求 N 次 · 累计输入…」那一行的行尾图标。
- 测试：`test/hint.test.js` 判定规则改为可验证的形式——渲染某条折叠文案的那一行，除 `Hint` 外必须还有至少一个 `h()` 调用，否则判红；常显清单加入 `toolNote` 与 `creditsNote`；新增「启用数必须动态计算」用例。
- 验证：生成块一致、版本一致、152 个 `t()` 键中英齐备、12 个 Markdown 内部链接全部可达；回归 cn 119 / intl 108 / root 40 = 267 通过 0 失败。

## 1.1.4 — 设置页按新设计改版（第 4 批视觉重做）

- 顶部改为紧凑双层：`CodeBuddy` 标题 + 内联说明图标，右侧 `v1.1.x · 超时 Ns` 胶囊，下面一行副标题（新键 `subtitle`）；原先单独占一行的版本提示并入该胶囊。
- 三张大号 KPI 卡片改为一行四项状态条：CLI 状态 / 已启用 ÷ 总数 / 当前账号 / 本进程调用；每项可点击直达对应页签，当前页高亮。数值全部来自既有 status 字段，不新增后端接口。
- **说明文字的呈现方式重做**：上一版那个 22px 带边框的 `?` 圆钮被废弃，改成 16px 内联信息图标（默认 45% 透明度、展开时高亮，与标题或开关同一行），正文仍在同一卡片内以 12.5px 小字展开。`aria-expanded`、`display: open ? 'block' : 'none'` 与 29 处调用签名保持不变，因此 `test/hint.test.js` 的契约继续有效，不必为了改版把测试改绿。
- 模型目录工具栏单行化：标题 + 数量胶囊 + 刷新 + 状态筛选（全部 / 已启用 N / 已停用 N）+ 搜索框。状态筛选与搜索共用同一个 `shown`，表头全选复选框仍只作用于 `shown`，所以「全选只作用于当前筛选结果」这条既有约定不变。
- 批量操作只在勾选后出现（浮在表头上方的浅色条），独立的「全选 / 清空」大按钮移除，表头首列改为全选复选框（`aria-label` 仍为 `selectAll`）。
- 图片与预算那段长说明压成一行 `支持文本与标准图片附件（单次最多 5 张，单张 ≤ 2 MiB） · 工具适配范围 ▸`，全文仍收在紧邻的说明图标里。
- 连接页顺序调整为：环境与安装 → 请求行为开关（覆盖标识 / 采集脱敏样本，各自独立即时保存）→ 高级连接与默认值（默认折叠，只放低频参数）；低频参数不再挡在两个开关前面。
- 用量与诊断：诊断统计由纯文本改为四格指标条（已保存 / 失败 / 详细样本 / 脱敏样本），并删掉与新格子重复的那行文字及其词条 `rewriteAuditSample`；用量区改为两栏（本进程统计 / 历史与异常），窄屏自动堆叠。
- 词表：`locales/cn.zh.json` / `cn.en.json` 各补 14 键、删 1 键，生成块由 `scripts/build-client-locales.mjs` 重建。
- 验证：生成块一致、版本一致、152 个 `t()` 键中英齐备、12 个 Markdown 内部链接全部可达；回归 cn 119 / intl 108 / root 38 = 265 通过 0 失败。

## 1.1.3 — 默认模型兜底与说明文字收起（第 4 批）

- **默认模型兜底**（替代原来的「停用前会话预警」）：`lib/cn|intl/index.js` 的 `stream()` 计算 `selectedModel` 时改为兜底链——请求模型 → 配置的默认模型 → （仅当请求模型确实被停用时）目录中首个已启用模型 → CLI 默认；只是不在目录里的 id 一律原样透传，因为 CLI 可能接受目录快照之外的别名或模型。触发时写入 `runtimeStatus.modelFallback = { requested, used, at }`，并在状态接口的 `usage` 中暴露，界面在使用量区显示一行「请求 X → 实际 Y」。
- 边界如实说明：`session/model-unavailable` 由 DSH 宿主在发送前抛出（插件 `lib/` 全量 grep 0 命中），该请求到不了适配器，因此「会话停在已停用模型上被拒」这一层插件救不了；兜底覆盖的是仍会到达插件的隐藏/失效/账号变体模型 id。这句也已写进界面文案。
- 默认模型保留为**自由文本 + 目录建议**的原生组合框（`datalist`）：改成闭式下拉会砍掉「手输目录外 id」这条路，而这条能力必须保住；同一条理由也决定了请求期兜底链只拒绝被停用的 id。
- **说明文字收起**：新增 `Hint` 组件（`?` 圆钮，悬停展开、点击钉住，`aria-expanded` 同步）。29 处规则/背景类长说明（`intro`、`setupNote`、`cliCheckNote`、`accountNote`、`accountValidation`、`accountPrivacy`、`accountGuideSteps`、`accountGuideErrors`、`modelNote`、`timeoutHelp`、`rewriteClientNamesNote`、`captureRequestSamplesNote`、`catalogNote`、`imagesHelp`、`creditsNote`、`usageNote`、`balanceNote`、`logsNote`、`toolNote`、`regionNote`、`pageEntryHint` 与反馈页 8 条）收进 `?`；状态、结果、错误与会变的值（`saved`/`saving`/`saveFailed`、`saveFirst`、`accountUnsupported`、`feedbackReadOnly`、`channelUnavailable`、`logsStatus`、`rewriteAudit`、`catalogReady/Stale/Empty`、`modelsSelectionStatus`、`requestSize*`、`budgetNote`、`active` 等）仍常显。内容块始终挂在渲染树里（只切 `display`），读屏与既有读树断言不受影响。
- 词表：`locales/cn.zh.json` / `cn.en.json` 各补 2 键（`hintShow`、`modelFallbackNotice`）；本批一度新增又随组合框回退而删除的 `defaultModel` / `defaultModelFollow` 两键已一并清除，不留死键。

## 1.1.2 — 真实请求样本与标识覆盖审计（第 3 批）

- 新增 `lib/shared/request-audit.js`：把「系统提示范围」抽成可审计样本——`systemScopeTexts()` 只取 `envelope.system` 与 `role === 'system'` 的消息正文（用户、助手、工具消息一律不进样本），`redactText()` 按「最具体优先」遮盖 `sk-/pk-/rk-` 密钥、Bearer、data URI、≥64 字符长串、邮箱、长数字与 UUID 后再截断（先脱敏后截断，避免把密钥切成半截），`buildRequestSample()` 输出 ≤64 KiB 的结构化样本并附 `includesUserContent: false` 与 `identities` 统计。
- `lib/shared/prompt-rewrite.js` 新增 `scanIdentities()`：复用现有 4 条替换表与同一个 `looksLikePath()`，把命中分成 `guarded`（紧跟在路径分隔符后、属于 `D:\\DeepSeek Harness\\resources\\...` 这类合法运行时路径）与 `uncovered`（真正漏覆的文本）。**替换表本身一条都没改**，不在未验证的功能上叠加未验证的改动。
- `lib/cn|intl/request.js`：新增审计块 `rewrite = { enabled, hits, residual }`，`residual` 在**改写后的**系统范围上计算；`captureRequestSamples === true` 时另附 `requestSample`。两者都与 `diagnostics` 并列返回、不混入其中——`diagnostics` 的既有契约是「只放扁平数值」，`test/cn|intl/request.test.js` 有断言守着这条，本批因此特意没有改动那条断言。
- `lib/cn|intl/index.js`：新增配置 `captureRequestSamples`（默认关、`.volatile()`），样本交给 `recordRequestSample()` 落盘并从 per-call diagnostics 中摘除。
- `lib/cn|intl/diagnostics.js`：新增 `recordRequestSample()`——独立 `logs/requests/<ts>-<id>.json`、原子写、目录 0o700 / 文件 0o600、单份 ≤64 KiB、只保留最近 20 份；`status()` 增 `requestSamples`；`report().privacy` 增 `requestSamplesOnDisk` 并保持 `includesRequests: false`（导出不夹带样本）。同时修掉一个会让审计失效的问题：`summary()` 的 diagnostics 白名单会丢掉 `rewrite`，现在两侧都显式保留。
- 界面：`【连接配置】→ 覆盖标识` 下方新增默认关闭的「采集脱敏请求样本」勾选框（独立即时保存，与「覆盖标识」同形，不需要展开高级连接表单、也不需要按它的保存）；诊断日志区新增两行只读审计——本次改写命中数与插件可见范围内仍未覆盖的身份文本数（合法运行时路径不计），以及磁盘上已有脱敏样本数。
- 词表：`locales/cn.zh.json` / `cn.en.json` 各补 5 键，生成块由 `scripts/build-client-locales.mjs` 重建。
- 边界如实写进界面文案：CLI 在 OAuth 分支自己写入的身份段不经过插件，**任何样本都抓不到**；本批能验证的是「真实 `makeRequest` 输出现状 + 插件可见范围内的残留审计」，不是「逐请求检测 CLI 侧未覆盖段」。
- 测试：新增 `test/request-audit.test.js`（pathGuard 不计漏覆、脱敏先于截断、样本只含系统范围、64 KiB 上限、`makeRequest` 端到端、开关默认关、关闭时零改写）。

## 1.1.1 — 发布链路脚本化与词表外置（第 1、2 批）

- 新增 `scripts/sync-version.mjs`：版本号以 `package.json` 为唯一权威源，同步 `lib/shared/version.js`、`lib/client.js` 的内联常量，以及 README 与两份迁移文档；`--check` 模式下扫描 `lib/`、`test/`、`scripts/` 与 README/`package.json`，发现任何非当前版本的字面量即 exit 1，把「漏改一处就红」变成发布前的确定性失败。
- 版本号收口：`lib/cn/index.js`、`lib/cn/diagnostics.js`、`lib/intl/index.js`（两处）、`lib/intl/diagnostics.js` 与 `lib/client.js`（两处）不再写死版本字符串；服务端统一 `import { PLUGIN_VERSION }`，客户端 bundle 不能 `import`，改由同步脚本改写其 factory 顶部的内联常量。
- 新增 `scripts/release.mjs`：一条命令完成 bump → 版本同步校验 → `node --check` → 三批回归 → `npm pack` → `SHA256SUMS` → 单次提交 → 推送 `main` → 打/移 tag → 建 Release → 上传资产 → 自校验，并提供 `--dry-run`。tag 一律用**显式 lease 值**推送（`--force-with-lease=refs/tags/<tag>:<远端 sha>`），不再用 `-f`，也不再先 `fetch --tags --force`（那正是此前 `stale info` 失败的根因）。
- 发布判定口径固定：只以 GitHub 资产接口返回的 `size` 与 `digest` 判定成功；`releases/download/...` 直连成功与否只记录不阻塞，输出里明确标注「本机链路不可达 ≠ 资产缺失」。
- 新增 `scripts/changelog-section.mjs`：按版本抽取 CHANGELOG 小节作为 Release 正文，本地脚本与 CI 同源，避免两套口径。
- 新增 `.github/workflows/ci.yml`（push/PR：语法检查 + 三批回归 + 版本一致性校验）与 `.github/workflows/release.yml`（push `v*` tag：先校验 tag 版本 == 包内 version == CHANGELOG 小节，再打包并建 Release、上传资产）。
- 测试桩收口：新增 `test/helpers/schemastery-stub.mjs`，11 个测试文件不再各自复制一份 schemastery 桩（此前新增一个 `boolean` 字段曾让 9 个文件同时 `TypeError`）。
- `package.json` 的 `scripts` 固化 `--test-force-exit --test-timeout=60000`（治「跑完不退出」与「挂住变静默」），并新增 `test:all`、`check`、`release` 三个入口。
- 本批不发版：版本号保持当前值，下一批（计划下一次功能变更）再出包。

- **第 2 批：词表外置与两个检查器。** `lib/client.js` 里 6 张词表（国内版中英 195/195 键、国际版中英 247/247 键、反馈面板中英 73/73 键）改为由 `locales/*.json` 生成的内联区块，`locales/` 成为唯一手写来源；新增 `scripts/build-client-locales.mjs`（导出 / 重建 / `--check`，含 round-trip 深等断言，保证生成块与 JSON 逐键一致）。产物仍是 `__ModuleLoader__.load` 自包含单文件、零 import，测试的 `vm.runInContext(readFile(...))` 加载方式不变。
- 新增 `scripts/check-locales.mjs`：每个 `t('x')` 的键必须在中英两份词表里都存在，三对词表的键集合必须完全一致；无引用键只提示不失败（`t(region.id)` 这类动态键无法静态解析）。这条检查的直接动机是删掉 `modelVisibilityNote` 后 `t('feedbackGroup')` 的渲染仍留着、会在「运行配置未就绪」状态露出空串。
- 新增 `scripts/check-links.mjs`：Markdown 内部相对链接与代码内 `blob/main/...` 仓库内链接必须可达，外链只记录不判失败（离线或网络抖动不该让 CI 变红）。上线即抓到两个真死链——`docs/cn/工具适配范围.md` 与 `docs/cn/TOOL_COMPATIBILITY.en.md` 里的 `../README.md`、`../README.en.md` 解析成不存在的 `docs/README.md`，已改为 `../../`。
- `scripts/release.mjs` 增「词表与链接检查」步骤（排在回归之后、打包之前，护栏不进发布链路等于没有）；`.github/workflows/ci.yml` 增同名步骤；`package.json` 增 `check:locales` / `check:links` / `check:all` / `locales` 四个入口。
- 验证：生成块一致性、`t()` 键与中英键集合、仓库内链接、语法检查全部通过；回归 cn 119 / intl 108 / root 26（含 3 条检查器用例）= **253 通过 0 失败**；`release.mjs 1.1.1 --dry-run` 走完 11 步 exit 0。
- 本批未含组件拆分（2B）：`lib/client.js` 仍是单文件，拆分需改为「源码分片 + 拼接生成」并先处理测试里对源码字符串的断言。

## 1.1.0 — 清理他人痕迹，对外可见名统一为 CodeBuddy

- 对外可见名统一：`package.json` 的 `displayName`、侧栏入口名、四个中英页面标题、反馈包 README 与 ZIP 文件名中的 `DKN`/`dsh-DKN-codebuddy` 全部改为 `CodeBuddy`（ZIP 前缀改为 `dsh-codebuddy-feedback-`）。
- 内部标识一律未动，因此不出会话、不掉本地数据：包名 `dsh-dkn-codebuddy-cli`、`cordis.patch.yml` 的两行 `name`、client bundle id 与 `BUNDLE_NAME`、locale 命名空间、provider id `codebuddy-cli-cn/intl`、前缀 `llm-codebuddy-cli-cn/intl`、存储目录 `%LOCALAPPDATA%\dsh-codebuddy-cli-{cn,intl}` 保持不变。
- 删除原始维护者的 QQ 群反馈渠道：`report.json` 的 `support` 字段、反馈 ZIP 内 README 的中英两句、以及 `feedbackIntro`/`feedbackDownloaded`/`feedbackGroup` 等词条中的群号与「群主」表述；`docs/问题反馈.md`、`docs/ISSUE_REPORT.en.md` 随反馈页签早已移除一并删除。
- 清理死链与死键：删除指向已删文档的 `guideFull`/`guideFullUrl`（中英 × 国内/国际共 8 条），并让国际侧「工具与返回内容适配范围」链接不再被改写为不存在的 `docs/intl/` 路径。
- 两份迁移文档版本对齐到当前版本（`安装与迁移：1.1.0` / `Install and migrate — 1.1.0`），并去掉「整合版」措辞。
- 仓库清理：删除 0.3.5/0.3.9/0.4.0/0.4.2/1.0.1/1.0.3/1.0.4 七个历史安装包，`releases/SHA256SUMS.txt` 只保留 1.0.5 起的校验值。
- 本地测试同步：`test/feedback.test.js` 不再断言群号，改为断言不存在 `support` 字段，并跟随新的 ZIP 文件名前缀。
- Visible names are now `CodeBuddy`: displayName, sidebar entry, the four page titles and the feedback bundle naming no longer contain `DKN`. Internal ids, provider ids and storage directories are deliberately unchanged so existing sessions and local data keep working. The original maintainer's QQ group support channel is removed from the report payload, the bundle README and the locale strings, and the two orphan feedback documents are deleted. Dead `guideFull` keys are gone and the International compatibility link no longer points at a nonexistent path. Both migration documents now target 1.1.0, and the seven pre-1.0.5 packages were removed from `releases/`.

## 1.0.9 — 覆盖标识独立成块，移除模型页停用提示

- 【覆盖标识】从「高级连接与默认值（可选）」折叠块中拆出，成为【连接配置】页内的**独立区块**（区块标题「覆盖标识」+ 独立说明），不再随该折叠块一起被折叠。
- 该开关改为**即时保存**：勾选/取消即写入 DSH 配置并生效，不需要展开折叠块，也不需要按它的「保存」；新增 `saveRewrite()` 单独提交 `rewriteClientNames`，并把该字段从高级连接表单的变更键列表中移除，避免两条保存路径互相干扰。
- 删除模型目录页那句「取消勾选后，该模型不再出现在 DSH 模型选择器，也不能用它给会话发送消息……」提示及其词条 `modelVisibilityNote`（中英各一条），保留「共 {total} 个模型 · 已选 {selected} 个 · 已停用 {hidden} 个」状态行。
- 验证：8 个改动文件 `node --check` 通过，回归 250/250（cn 119 / intl 108 / root 23）零失败。
- The **Cover identity** switch is now its own section on the Connection page instead of living inside the collapsed connection block, and it saves immediately when toggled. The old model-page note (`modelVisibilityNote`) is removed in both locales; the model count status line stays.

## 1.0.8 — 模型批量启用/停用 + 系统提示「覆盖标识」

- 模型目录页改为**批量工具栏**：`停用选中` / `启用选中` / `全选` / `清空` + 筛选输入框；表格首列改为选择复选框，新增「状态」列显示已启用 / 已停用，停用行降透明度（列数 5→7）。
- `全选` 只作用于**当前筛选结果**，不会选中被筛掉的模型；按钮文字带选中计数（`停用选中（3）`）。
- 服务端 `setModelVisibility` 接受 `{ ids, enabled }`（继续兼容单条 `{ id, enabled }`），校验数组非空、≤500、逐条合法与去重。
- 批次护栏按**整体判定**：若整批生效后目录里一个可见模型都不剩，则整批拒绝并返回 `409 MODEL_VISIBILITY_LAST`；「启用」永不被该护栏拦住（否则目录全隐藏后无法恢复）。
- 偏好存储新增 `setHiddenMany(ids, enabled)`：一次计算、一次原子落盘、返回 `changedIds`；批量操作只发一次 `llm/models-updated` + `llm/adapters-updated`，模型选择器不再连闪。
- 【连接配置】最下方新增**覆盖标识**开关（默认开启）：在 `makeRequest` 组装完信封后，仅对 `system` 与 `role === 'system'` 的内容做大小写不敏感替换——`You are Claude Code, Anthropic's official CLI for Claude` → `You are WorkBuddy, a coding agent`，`Anthropic's official CLI for Claude` / `Claude Code` / `DeepSeek Harness` → `WorkBuddy`；按长串优先、幂等，并跳过形如 `D:\DeepSeek Harness\...` 的路径片段；用户 / 助手 / 工具消息按原引用返回，逐字不改。
- 国内版与国际版的目标名同为 **WorkBuddy**（workbuddy.cn / workbuddy.ai），因此 cn 与 intl 共用一份替换表。CLI 自身在 OAuth 分支写入的身份段不经过插件，不在覆盖范围内。
- Batch enable/disable for the model catalog: a toolbar with Disable selected / Enable selected / Select all / Clear plus a filter box, a selection column and a Status column. Select all applies to the current filter only, and a batch is validated as a whole (a batch that would leave no visible model is rejected atomically; enabling is never blocked). `setHiddenMany` persists once and the catalog is announced once. A new **Cover identity** switch in Connection rewrites client self-names inside the system prompt only (case-insensitive, longest match first, idempotent, path fragments such as `D:\DeepSeek Harness\...` are skipped); user, assistant and tool content is returned by reference and never modified. Both regions target **WorkBuddy**.

## 1.0.7 — 移除「问题反馈」「使用指南」两个页签

- 配置页导航收窄为**连接配置 / 模型目录 / 账号管理 / 用量与额度**四项；移除「问题反馈」与「使用指南」整块界面（含 `IssueFeedback` 面板与指南 9 条子项）。
- 新增独立**日志查看**页签（导航第五项，图标 `logs`，词条 `navlogs` 中英各一条）：只保留「查看普通日志 / 收起日志」，复用既有只读接口，不再提供样本采集、导出与清空等写操作。
- 删除已无入口的 4 份文档：`docs/cn|intl/使用与故障处理指南.md`、`docs/cn|intl/USER_GUIDE.en.md`，并移除 README 中对应链接与「问题反馈」段落。
- `IssueFeedback` / `createFeedbackKit` 子系统代码保留（仍被 `test/feedback.test.js` 直接引用），仅摘除界面入口。
- Remove the **Report an issue** and **Help** tabs; navigation is now Connection / Models / Accounts / Usage. A read-only diagnostic-log block (view only) replaces the feedback page log tools. Delete the four unreferenced guide documents and their README links.

## 1.0.6 — 模型启用/禁用

- 侧栏“模型”表格新增**启用**勾选列：取消勾选后，该模型不再出现在 DSH 模型选择器，也不能用它给会话发送消息；已停在该模型上的会话需重新选择。
- 偏好保存在 `%LOCALAPPDATA%\dsh-codebuddy-cli-{cn,intl}\preferences\index.json`（原子写、拒绝符号链接与超大文件）；偏好文件损坏时降级为“未隐藏任何模型”，不会让整个模型目录消失。
- 服务端在 `listModels` 中按偏好过滤，并在切换后发出 `llm/models-updated`，选择器无需重载页面即可刷新；隐藏按基础模型 ID 记录，多账号共享同一份清单。
- 护栏：不能停用最后一个可见模型（返回 `MODEL_VISIBILITY_LAST`）；若目录变化导致全部模型都被隐藏，自动回退为完整列表，避免提供方从选择器中消失。
- 语义提醒：DSH 在发送前会用 `listModels` 校验选择，因此“停用”同时意味着“禁止用该模型发送”，页面已给出明确提示。
- Add an **Enabled** checkbox per model in the sidebar table. Unchecked models leave the DSH picker and cannot be used to send messages; the choice persists in `%LOCALAPPDATA%\dsh-codebuddy-cli-{cn,intl}\preferences\index.json`. Filtering happens in `listModels` and emits `llm/models-updated`, so the picker refreshes without a reload. The last visible model cannot be disabled, and a fully hidden catalog falls back to the complete list.

## 1.0.5 — DSH 0.2.2-rc.3 兼容

- 修正版本门禁：`engines.dsh` 与 7 个 DSH peer 依赖由逐版本枚举改为区间 `>=0.2.1-rc.2 <0.3.0-0`，覆盖 0.2.2-rc.2 / rc.3，并预留 rc.4 / rc.5；0.3.0 及以上仍不放行。
- 根因：DSH 自 0.2.1-alpha.3 起由 `engines.dsh` 独占判定（`peerDependencies` 被忽略），旧区间最大只到 0.2.2-rc.1，导致 `cordis.patch.yml` 的两行在启动时被静默禁用。
- 代码零改动：抽取 app.asar 内 0.2.2-rc.3 宿主源码逐项核对 LlmAdapter / StreamChunk / 模型目录 / attachments / webServer / locale / layout / slots / configForms 契约，均与现有实现一致。
- README、README.en、多账号使用指南、ACCOUNT_GUIDE.en 的版本声明同步更新。
- Fix the version gate: `engines.dsh` and the seven DSH peer ranges now use `>=0.2.1-rc.2 <0.3.0-0`. No source changes were required; the host API surface used by the plugin is unchanged in 0.2.2-rc.3.

## 1.0.4 — DSH 0.2.2-rc.1 兼容

- engines.dsh与7个DSH peer依赖增加精确0.2.2-rc.1支持，保留已有rc.2–rc.5支持。
- 依据官方npm实际发布包核对模型、工具、附件、配置表单与侧栏协议；保持原区域/账号/图片请求逻辑。GitHub对应版本标签尚未出现，不将alpha源码作为rc.1依据。
- Add explicit DSH 0.2.2-rc.1 support while retaining the previously supported 0.2.1 release candidates. Audit the actual official npm artifacts rather than treating GitHub alpha sources as rc.1. Actual desktop acceptance remains pending.

## 1.0.3 — DSH rc.5 兼容

- 兼容声明补齐DSH 0.2.1-rc.4与rc.5，保留rc.2/rc.3。全部DSH peer依赖同步声明。
- 对照官方rc.3/rc.5完整源码核对模型、附件、配置、侧栏和布局接口；本插件使用的接口无实现变化，区域调用、图片和账号策略沿用1.0.2。
- Add explicit DSH 0.2.1-rc.4/rc.5 compatibility while retaining rc.2/rc.3. Audited official source contracts; installed desktop rc.5 acceptance remains pending.

## 1.0.2 — 多账号 CLI 兼容

- 国内与国际多账号管理增加官方 npm/Node CLI 2.177.0，保留2.174.0兼容；其他版本仍需核查。
- 登录脚本绑定生成时检测到的CLI版本，运行时版本变化需重新生成命令。
- 移除多账号标题中的预览标记，保留真实双账号登录、刷新与扣费归属未验收说明。
- Support official npm/Node CLI 2.177.0 alongside 2.174.0 for both regions. Pin generated sign-in scripts to the inspected version; keep real dual-account sign-in, refresh and billing validation limits explicit.

## 1.0.1 — 反馈流程优化 / reporting workflow

- 必填精简为问题简述、实际结果、上下文截图；所有输入分为红色#必填、黄色#最好填、普通色#可选，非必填材料缺失只作证据提示、不阻止生成。
- 日志随反馈页进入自动读取，导出前更新快照；日志查看/导出/失败采集集中到反馈页，不必先导出再选择本地文件。
- 保留可选本地诊断JSON替换，核验格式/大小/区域及重复ID；旧文件无区域时需确认，替换与自动源互斥，可一键恢复。新诊断导出标记区域。
- 原生长下拉改为页面内可搜索记录列表，优先显示故障、可展开其他记录；跟随深浅主题，避免浅色文字叠在白色弹层上。
- 国内国际分别保留表单、日志来源和材料。原模型、工具、账号、图片处理策略及旧1.0.0固定包保留；本地验证不代表实际DSH宿主验收或GitHub发布。
- Require only a summary, actual result and context screenshot. Mark required/recommended/optional with red/yellow/normal #. Collect logs automatically and integrate existing log tools. Support validated, region-safe local JSON replacement without merging sources.
- Replace the native popup with a searchable, theme-aware in-page list. Preserve independent regional drafts and inference/tool behavior.

## 1.0.0 — 本地整合版 / local unified build

- 整合版新名称 dsh-DKN-codebuddy cli，包名 dsh-dkn-codebuddy-cli，版本从1.0.0重新开始；旧独立插件、固定安装包及提供方/账号/日志兼容标识不改名。
- 配置页新增“问题反馈”板块，两区域分别填写描述、选择诊断事件、附上下文截图和脱敏对话/工具日志；强制补齐必要文字和截图，无法取得ID时可说明原因。
- 预览并确认后本地生成ZIP，包含问题说明、版本/安全配置摘要、匹配调用、近期诊断、用户材料及SHA-256清单；明示缺失、旧版本和仍在运行的调用，不把其他日志当作本次故障。
- 原始失败样本需主动选择且只附精确ID匹配的已有样本，含图请求原始回复仍排除；不自动采集、重试、读凭据或上传，模型与工具执行逻辑不变。
- 截图本地解码后重新编码PNG移除元数据，提供文本常见密钥遮盖、附件大小限制和逐项确认；图片像素及其他隐私仍需用户自行检查打码。
- 页面和反馈包提示加入QQ群1095591284，联系群主私发。本轮仅本地打包，未安装到用户DSH或发布GitHub，本条不代表已上线。
- Add regional issue-report forms with required context screenshots, reproduction details, exact diagnostic-ID matching and explicit evidence gaps. Locally prepare a reviewable ZIP with hashes, safe runtime facts, recent diagnostics and user-selected supplements.
- Raw samples require explicit opt-in and the exact event, excluding image replies. Preserve inference/tool execution. Strip screenshot metadata, mask common text secrets on a best-effort basis, and require review before download. Join QQ group 1095591284 to contact the owner; no automatic upload.

## 0.4.4 — 本地合并预览 / local unified preview

- 国内0.4.3与国际0.2.2合并为一个安装包，保留两个提供方及原配置入口ID。
- 一个侧栏配置入口，国内/国际页内切换；六个功能板块统一布局，区域草稿、账号动作、目录、用量、诊断与导出各自独立。
- 共用相同的CLI启动定位、文字恢复及用量归一化模块。保留两区域图片流/解析策略、账号目录/模型前缀及20/24MiB输入限制。
- 国内默认调用和生成的登录命令不继承外部国际配置目录；使用过该环境变量的用户可显式恢复原配置目录。不修改系统环境或用户登录文件。
- 补齐国际诊断字段的专用展示、控制事件统计、24MiB说明及带区域的日志导出文件名。
- Combine the China 0.4.3 settings UI and existing regional adapters in one package, preserving separate providers/configuration identities, caches, statistics, diagnostics, image protocols and account namespaces.
- Reuse three identical pure helpers; retain region-specific transport logic. Prevent inherited foreign config directories in default China calls/login commands, with explicit migration guidance.
- Add same-process isolation tests and unified browser fixtures. Actual installed DSH/profile/session migration and official model calls remain unverified; this is not a GitHub publication or a fix for unresolved upstream incidents.
