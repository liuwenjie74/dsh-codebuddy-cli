window.__ModuleLoader__.load({
  id: 'dsh-codebuddy-cli',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement
    // 与 package.json 的 version 保持一致，由 scripts/sync-version.mjs 改写，请勿手改。
    const PLUGIN_VERSION = '3.2.4'
    const ACCOUNT_CLI_VERSION = "2.174.0 / 2.177.0 / 2.185.0 / 2.191.3"
    const ACTION_PATH = '/plugins/dsh-codebuddy-cli-cn/actions'
    const DIAGNOSTICS_PATH = '/plugins/dsh-codebuddy-cli-cn/diagnostics'
    const ACCOUNTS_PATH = '/plugins/dsh-codebuddy-cli-cn/accounts'
    // ---- 1. locale tables (generated from locales/*.json; never hand-edited) ----
    // @locales-start:localeZh
    const localeZh = {
      // 由 locales/cn.zh.json 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs
      "accountAdd": "新增账号",
      "accountAdded": "独立环境已创建。生成登录命令，在新的 PowerShell 窗口运行；选择 Chinese Site 并核对账号，登录后退出 CLI，再刷新模型。",
      "accountAddTitle": "新增账号",
      "accountAutoLabel": "账号 {count}",
      "accountCancel": "取消移出",
      "accountConfirmRemove": "确认移出（保留本地登录数据）",
      "accountCreditsLeft": "剩余 {credits} 分",
      "accountDefaultAccount": "本区默认账号",
      "accountDefaultEmpty": "本区尚未设置默认账号：新增一个账号、完成一次登录，再点「使用此账号」。插件不会改用其他区域或共享目录里的登录记录。",
      "accountExhausted": "额度不足，暂停至 {time}",
      "accountGuide": "查看多账号使用指南",
      "accountGuideErrors": "ACCOUNT_LOGIN_REQUIRED：完成该环境的官方登录；ACCOUNT_MODEL_INVALID：重新选择该账号的模型；ACCOUNT_CLI_UNVERIFIED：CLI 版本未核查；ACCOUNT_IN_USE：先切换并等待结束。401 请在对应独立环境内 /login。环境备注不代表已核验身份。",
      "accountGuideLink": "打开完整的多账号指南",
      "accountGuideSteps": "1. 新增独立环境；2. 生成并在新的 PowerShell 窗口运行登录命令；3. 选择 Chinese Site，核对目标身份，登录后退出；4. 选择条目并刷新模型；5. 在会话中选择该账号的模型（模型名不带账号备注）。首次逐个授权，不要复制凭据或把令牌发到反馈中。",
      "accountGuideUrl": "https://github.com/liuwenjie74/dsh-codebuddy-cli/blob/main/docs/intl/多账号使用指南.md",
      "accountIdentity": "已登录：{nickname} · {uid} · 凭据有效至 {time}",
      "accountIdentityENCRYPTED": "登录记录是加密格式（由桌面应用写入），这里读不到；请用 npm 版 CLI 登录该账号。",
      "accountIdentityEXPIRED": "登录凭据已过期，请重新登录后再读取额度。",
      "accountIdentityFOREIGN_REGION": "本机可读的登录记录属于另一个区域（{domain} 的 {nickname}），不会用于读取本区额度；请在本环境登录本区账号，或点「设备授权」。",
      "accountIdentityMISSING": "该账号还没有登录记录，请先运行登录命令。",
      "accountIdentityUNREADABLE": "登录记录读取失败，无法确认账号身份。",
      "accountIdentityUNSAFE": "检测到凭据目录包含符号链接，已拒绝读取以保护账号安全。",
      "copyAuthLink": "复制授权链接",
      "accountLabel": "账号备注",
      "accountLegacy": "使用默认 CLI 登录",
      "accountLoginCancel": "取消",
      "accountLoginDone": "我已登录，刷新",
      "accountLoginGenerating": "正在生成官方登录命令…",
      "accountLoginNotYet": "还没检测到登录记录，完成官方登录后再点一次。",
      "accountLoginStart": "官方登录命令已生成。在 PowerShell 里运行它完成登录，回来点「我已登录，刷新」。",
      "accountNativeNotice": "当前使用的是原生 codebuddy.exe。多账号隔离依赖它读取隔离目录；若该账号登录后仍显示没有本地登录凭据，请改用 npm 版 codebuddy.cmd。",
      "accountNoCredential": "尚无本地登录凭据",
      "accountNote": "每个账号单独登录；选中账号后，DSH 模型选择器里显示的就是该账号的模型（模型名不带账号备注）。",
      "accountOff": "关",
      "accountOn": "开",
      "accountOverviewTitle": "账号概览",
      "quotaAuthForeignRegion": "注意：上游返回的是另一区域的登录页，请核对域名后再授权。",
      "accountPathError": "隔离目录异常，已阻止调用",
      "accountPickProgram": "重新选择程序",
      "accountPrepare": "生成官方登录命令",
      "accountPrivacy": "插件不导入或复制日常登录凭据。新增、选择账号不会自动发送模型问题；登录命令需要手动运行。",
      "accountReadOnly": "只读",
      "accountRemove": "移出列表",
      "accountRemoved": "已移出列表。本地官方登录数据保留，已有会话将明确失败，不会改用其他账号。",
      "accountRotation": "额度耗尽时自动换号",
      "accountRotationNote": "账号属于模型 id、不进入显示名，逐次轮流调用会重写会话前缀、增加开销，因此这里不做轮流。开启后仅当所选账号返回额度不足，下一次请求才换到有登录凭据的其他账号，并记录一次切换；关闭时任何失败都原样报错。",
      "accountRotationToggle": "只在额度不足时让位",
      "accountSelected": "已选中",
      "accountStatusSignedIn": "已登录",
      "accountsTitle": "多账号管理",
      "accountStoreError": "账号列表读取失败，已阻止模型调用；请保留本地数据并查看指南。",
      "accountSummaryCurrent": "当前账号",
      "accountSummaryRotation": "自动换号",
      "accountSummarySigned": "已登录账号",
      "accountUnsupported": "当前系统未验证多账号隔离，请继续使用默认 CLI 登录。",
      "accountUsage": "本进程记录：请求 {calls} 次 · 输入 {input} / 输出 {output} Token；不代表官方扣费或余额。",
      "accountUse": "使用此账号",
      "accountValidation": "多账号要求 Windows / 官方 CLI 2.174.0 及以上（npm 版 codebuddy.cmd 或官方安装包里的 codebuddy.exe；已实测 {versions}，更高版本带警告放行）。路径隔离与自动测试已验证。",
      "actionFailed": "操作未完成，请检查网络后重试。",
      "active": "当前正在处理 {count} 个请求",
      "armCapture": "采集下一次失败回复",
      "batchSaved": "已保存 {count} 个模型的启用状态。",
      "budgetDetail": "本地大小检查：{stage} · {actual} / {limit} 字节；本次在模型调用前拒绝。",
      "budgetEnvelope": "文字请求封装",
      "budgetInput": "CLI 编码输入",
      "cancelCapture": "取消详细采集",
      "cancelClear": "取消",
      "captureRequestSamples": "采集脱敏请求样本",
      "captureRequestSamplesNote": "开启后，每次请求把「系统提示范围」另存为一份脱敏样本，写入诊断目录下的 requests 子目录：只含系统提示与 system 消息，不含用户、助手与工具消息。密钥、Bearer、data URI、长串、邮箱、长数字与 UUID 会先行遮盖，单份上限 64 KiB，只保留最近 20 份。CLI 自己在 OAuth 分支写入的身份段不经过插件，任何样本都抓不到。切换即时生效，保存在 DSH 配置里。",
      "captureRequestSamplesToggle": "启用：把每次请求的系统提示范围（已脱敏、已截断）另存到诊断目录，默认关闭",
      "catalogEmpty": "尚未获取模型目录，请完成 CLI 配置和登录后刷新。",
      "catalogStale": "刷新未成功，暂时显示上次目录。{message}",
      "clearLogs": "清空日志",
      "clearSelection": "清空",
      "cliAvailable": "CLI 程序可启动：{version}",
      "cliCheckNote": "此检查仅运行版本命令，不验证账号登录、网络连通性或模型响应。模型目录可刷新也不等于模型调用成功。",
      "cliExecutable": "可执行文件",
      "cliPath": "CLI 路径（留空自动检测）",
      "cliUnavailable": "CLI 程序检查失败（{code}），请点击“一键配置 CLI”或检查路径。",
      "cliVersionLabel": "版本",
      "configDir": "登录配置目录（可选）",
      "confirmClear": "确认清空全部日志和详细样本",
      "context": "上下文",
      "closeNotice": "关闭提示",
      "copied": "已复制",
      "copiedLoginCommand": "已复制登录命令",
      "copyLogin": "复制登录命令",
      "creditsNote": "倍率来自官方目录，实际扣费以官方为准。",
      "detecting": "正在查找并检查 CLI…",
      "diagnosticId": "诊断 ID：{id}（可在导出日志中查找）",
      "disableSelected": "停用选中",
      "effort": "默认推理强度",
      "efforts": "推理强度",
      "enabled": "启用",
      "enableSelected": "启用选中",
      "exportCsv": "导出 CSV",
      "exportDetailed": "导出详细日志（含原始回复）",
      "exportLogs": "导出普通日志",
      "followDefault": "跟随模型默认值",
      "hideLogs": "收起日志",
      "hintShow": "显示说明",
      "imageBase64": "图片自动转 Base64",
      "imageBase64Note": "开启后图片附件会内联进请求（Base64）。关闭后不再内联，带图请求会以「图片需走离线通道」提示，避免把图片塞进过大的请求体。切换即时生效，保存在 DSH 配置里。",
      "imageBase64Toggle": "关闭后带图请求改走离线通道提示",
      "images": "图片输入",
      "imagesHelp": "支持用户图片和 DSH 工具返回的标准图片附件，包括桌面、窗口、区域、浏览器截图。两类图片共用 5 张请求预算，每张转换后 ≤2 MiB、最长边 ≤1920；历史超预算由 DSH 记录卸载。工具只返回路径、网址或原始 Base64 时不会自动读图。累计超过 32,768 个字符的标准内联图片 data URI 会在提交模型请求前拦截，建议改用 DSH 图片附件。模型原生图片生成未适配。含图片请求不采集失败原文；图片、Base64 不进入反馈日志。",
      "imagesNo": "未声明",
      "imagesShort": "支持文本与标准图片附件（单次最多 5 张，单张 ≤ 2 MiB）",
      "imagesYes": "图片",
      "inspect": "检查 CLI 程序",
      "inspectBusy": "检查中…",
      "installationGuide": "官方安装指南",
      "installing": "正在安装官方 CLI，请稍候…",
      "intro": "使用官方 CodeBuddy CLI，把国内或国际站账号额度用于 DSH 中选择的模型。模型目录和积分倍率按需刷新同步，工具由 DSH 执行。",
      "lastFailed": "最近一次请求失败：{code}",
      "lastUsed": "最近使用 {time}",
      "logConsoleEmpty": "当前还没有可显示的诊断日志。",
      "logConsoleTitle": "日志控制台",
      "loginHelp": "在 PowerShell（macOS/Linux 使用终端）中粘贴运行，按官方流程登录国内账号，然后点击“刷新模型与倍率”。若提示 401，请在 CLI 中执行 /login 重新登录。",
      "loginMissing": "先完成 CLI 自动配置，再获取登录命令。",
      "loginAccountMissing": "当前选中的独立账号尚未生成登录命令，请前往「账号管理」页签生成专属登录命令。",
      "loginTitle": "首次登录或切换账号",
      "logLevel": "日志级别",
      "logLevelDebug": "调试",
      "logLevelError": "仅失败",
      "logLevelInfo": "全部调用",
      "logLevelNote": "日志级别只影响诊断日志的写入量：仅失败只记失败请求，全部调用记录每次调用，调试目前与全部调用相同（保留给更细的诊断）。它不改变请求内容，也不影响模型输出。",
      "logsExported": "已生成日志下载，请确认文件已保存；分享前先检查内容。",
      "logsFailed": "日志操作失败，请重试。",
      "logsNote": "普通日志自动保存在本机，最多保留 100 次调用、总计 2 MiB，重启后仍可查看。包含版本、模型、耗时、用量和结构统计；不含请求正文、回复正文、登录凭据或配置路径。不会自动上传。",
      "logsTitle": "诊断日志与问题反馈",
      "maxConcurrency": "最大并发调用",
      "metricEntries": "已保存",
      "metricFailures": "失败",
      "metricSamples": "详细样本",
      "metricSamplesRedacted": "脱敏样本",
      "model": "默认模型 ID（可选）",
      "modelDisabled": "已停用",
      "modelEnable": "启用",
      "modelEnabled": "已启用",
      "modelFallbackNotice": "本次请求的模型不可用，已自动改用默认模型：请求 {requested} → 实际 {used}。停用某模型后，正停在该模型上的既有会话仍需重新选择模型。",
      "modelName": "模型 / ID",
      "modelNote": "实际使用 DSH 会话中选择的模型；这里仅作为未指定模型时的默认值，也可填写未列出的模型 ID。",
      "models": "模型目录",
      "modelsEnabledChip": "{total} 个 · 已启用 {enabled}",
      "modelsSelectionStatus": "共 {total} 个模型 · 已选 {selected} 个 · 已停用 {hidden} 个",
      "modelsTabAll": "全部 {count}",
      "modelState": "状态",
      "modelsUpdatedAt": "更新于 {time}",
      "modelVisibilityFailed": "启用状态保存失败，请重试。",
      "modelVisibilityLast": "至少保留一个可用模型；请先启用其他模型。",
      "multiplier": "积分倍率",
      "nativeDetail": "原生结果事实：structured_output 存在 {present} · 类型 {type} · 终态 type=result {valid} · subtype 类别 {subtype}。",
      "navaccounts": "账号管理",
      "navconnection": "连接配置",
      "navlogs": "日志查看",
      "navmodels": "模型目录",
      "navusage": "Token 用量",
      "inheritedCliAuthEnvWarning": "检测到父进程存在外部 CODEBUDDY/ANTHROPIC 认证或网关环境变量；默认登录模式会继承这些变量，若出现异常 401 或跨区串扰，请检查系统环境或切换为独立账号。",
      "networkFacts": "网络：代理 {proxy} · 自定义 CA {ca} · Node {node}",
      "networkHint": "此处优先显示当前区域配置的代理（proxyUrl），未配置时显示当前进程继承的环境变量值（HTTPS_PROXY / https_proxy / HTTP_PROXY / ALL_PROXY）；Node 24 起内置 fetch 还需 NODE_USE_ENV_PROXY=1 才会走环境变量代理。自定义 CA 来自 NODE_EXTRA_CA_CERTS，必须指向 PEM 文件且在启动 DSH 之前设置。显示「未配置」表示未配置代理，出站请求将直连。",
      "noEffort": "模型默认",
      "noMatches": "没有匹配的模型。",
      "noMatchingLogs": "没有匹配的日志记录。",
      "noNormalization": "无需处理",
      "notChecked": "正在等待 CLI 程序检查",
      "noticeDetail": "固定错误类别 {classification} · 命中来源 {source}；未知类别不能确定根因。",
      "noUsage": "尚未通过 DSH 发起模型请求。插件不会自动发送测试问题。",
      "openHome": "打开 CodeBuddy 官网查看用量",
      "openPage": "打开 CodeBuddy 配置",
      "pageEntryHint": "配置已移至左侧栏的 CodeBuddy 独立页面。",
      "pageSections": "配置板块",
      "parseAmbiguous": "多个结果，无法确定",
      "parseArguments": "工具参数不合法",
      "parseCalls": "toolCalls 不是数组",
      "parseEmpty": "模型结果为空",
      "parseEnvelope": "根结构不符合协议",
      "parseIncomplete": "JSON 未闭合，可能截断",
      "parsePlainText": "纯文本答复（未执行工具）",
      "parseSyntax": "JSON 语法不合法",
      "parseText": "text 字段缺失或类型错误",
      "parseUnknownTool": "工具未声明",
      "parseValid": "结构有效",
      "perModelEmpty": "当前筛选范围内还没有调用记录。",
      "preflightFailed": "保存前检查未通过：{item}（{code}）。请修正后再保存。",
      "quickSetup": "CLI 自动配置",
      "quotaAuthorize": "授权读取额度",
      "quotaAuthorizeHint": "已生成授权链接，请复制到浏览器打开并确认授权；完成后回来点「我已完成授权」。",
      "quotaCompleteAuth": "我已完成授权",
      "quotaDisconnect": "断开授权",
      "quotaDisconnected": "已断开授权，本地保存的凭据已删除。",
      "quotaEmpty": "账号下没有可用的资源包。",
      "quotaExpire": "到期 {time}",
      "quotaFailed": "额度读取失败，请重试或去官网查看。",
      "quotaLoading": "正在读取额度…",
      "quotaNotAuthorized": "尚未授权读取额度。额度由官方账号决定，可授权后直接读取，或去官网查看。",
      "quotaPackages": "资源包明细（同名已合并，共 {count} 类）",
      "quotaRefresh": "刷新额度",
      "quotaRefreshAllNote": "刷新所有账号的额度：默认登录行与每个已登录账号各读一次。",
      "quotaRefreshedAt": "已于 {time} 刷新。",
      "quotaRemain": "剩余积分",
      "quotaSourceCli": "来自该账号的 CLI 登录",
      "quotaSourceDevice": "来自浏览器授权",
      "quotaTotal": "总额度",
      "quotaUnavailable": "额度暂时读取不到，请稍后重试或去官网查看。",
      "quotaUnit": "分",
      "quotaUsed": "已用积分",
      "recentCallsTitle": "最近调用",
      "recentFailures": "最近失败记录（最多 5 条，重启后清空）",
      "refreshing": "正在检测模型…",
      "refreshModels": "刷新模型与倍率",
      "responseDetail": "结果诊断：{reason} · 返回类型 {type} · {bytes} 字节 · 兼容处理 {normalized}。基础诊断不含正文。",
      "rewriteAudit": "标识覆盖：本次改写 {hits} 处；插件可见范围内仍有 {residual} 处身份文本未被覆盖（合法运行时路径不计）。",
      "rewriteClientNames": "覆盖标识",
      "rewriteClientNamesNote": "开启后，请求体系统提示里的客户端自称统一替换为 WorkBuddy，大小写不敏感，只作用于系统提示范围；用户消息即使提到这些名字也不会被改动。CLI 自己写入身份段（OAuth 分支）不在覆盖范围内。切换即时生效，保存在 DSH 配置里，重启后仍然有效。",
      "rewriteClientNamesToggle": "启用：把系统提示里的客户端自称统一改为 WorkBuddy",
      "rewriteTitle": "功能开关",
      "save": "保存设置",
      "saved": "设置已保存",
      "saveFailed": "保存失败，请重试",
      "saveFirst": "有未保存的设置，请先保存后再执行检测或配置。",
      "saving": "保存中…",
      "searchModels": "搜索模型名称或 ID",
      "selectAll": "全选",
      "selectColumn": "选择",
      "settings": "高级连接与默认值（可选）",
      "setup": "一键配置 CLI",
      "setupBusy": "配置中…",
      "setupDiagnostics": "安装诊断明细：npm ({npm}) / 脚本 ({script})",
      "setupNote": "先查找本机安装；未安装时优先通过本机 npm 托管安装 @tencent-ai/codebuddy-code@latest（支持 Windows x64/arm64、macOS 和 Linux），无可用 npm 或安装失败时回退官方安装脚本（Windows 仅限 x64），无需手填用户名或安装路径。",
      "setupReady": "CLI 已配置，版本 {version}。",
      "sidebarEntry": "CodeBuddy",
      "sizeUnknown": "未记录",
      "sortHint": "点击排序：升序 → 降序 → 目录原序",
      "statFailures": "失败",
      "streamDetail": "流式结构诊断：原因 {reason} · 阶段 {phase} · 帧 {index}/{total}（{bytes} 字节）· init {init} / result {final} · 最后帧 {last} · 终止发起方 {origin} · 已观察 close {closed} · 截止 {deadline}。",
      "streamReasonCancelled": "请求被取消",
      "streamReasonDeadline": "达到总时限",
      "streamReasonDuplicateInit": "重复初始化帧",
      "streamReasonError": "收到错误帧",
      "streamReasonExit": "CLI 非零退出",
      "streamReasonFirstByte": "首帧超时（无上游响应）",
      "streamReasonJson": "JSON 解析失败",
      "streamReasonMissingInit": "关闭前缺少初始化帧",
      "streamReasonMissingResult": "关闭前缺少最终结果",
      "streamReasonMultiple": "出现多个最终结果",
      "streamReasonNativeTool": "误调用原生工具",
      "streamReasonNone": "无流错误",
      "streamReasonPartialTail": "尾帧不完整",
      "streamReasonPermission": "收到权限控制帧",
      "streamReasonPostResult": "最终结果后序列冲突",
      "streamReasonShape": "帧结构无效",
      "streamReasonSpawn": "CLI 启动失败",
      "streamReasonTooLarge": "输出超出上限",
      "subtitle": "用官方 CodeBuddy 账号额度驱动 DSH 模型，目录与倍率按需同步。",
      "timeoutChip": "超时 {seconds}s",
      "timeoutDetail": "CLI 进程诊断：耗时 {seconds} 秒 · 标准输出 {stdout} 字节 · 诊断输出 {stderr} 字节；这些大小不代表模型生成进度。",
      "timeoutHelp": "这是启动 CLI 到整次调用结束的总时限，包含模型处理和 CLI 退出。复杂任务可设为 300000–600000（5–10 分钟）；超时后不会自动重试。",
      "timeoutMs": "单次调用超时（毫秒）",
      "title": "CodeBuddy CLI（国内版）",
      "toolCoverage": "查看工具与返回内容适配范围",
      "toolCoverageUrl": "https://github.com/liuwenjie74/dsh-codebuddy-cli/blob/main/docs/cn/工具适配范围.md",
      "toolNote": "模型目录以当前国内 CLI 返回结果为准，账号权限由官方判断。插件传递文本和标准图片附件，工具由 DSH 执行。",
      "undoBatch": "撤销上次批量",
      "unknown": "官方未提供",
      "usage": "Token 用量统计",
      "usageCache": "缓存命中",
      "usageInput": "输入 tokens",
      "usageNote": "累计输入包含未缓存、缓存命中和缓存写入，每项只计一次；不是单条提问的字数，也不代表积分扣费。用量统计本地持久化保存，默认保留最近 90 天（重启不丢失）。",
      "usageOutput": "输出 tokens",
      "usageTotals": "累计请求 {calls} 次 · 累计输入（含缓存）{input} · 缓存命中 {read} · 累计输出 {output} Token",
      "viewLogs": "查看普通日志",
      "autoCheckin": "每日自动签到",
      "autoCheckinToggle": "开启后按东八区窗口自动签到（国内版每日签到 / 国际版活跃信标）",
      "autoCheckinNote": "默认关闭。国内版在东八区 9:00 / 21:00 检查并领取每日签到；国际版在 8:00 / 12:00 / 16:00 / 20:00 检查热力图并在未点亮时上报单次活跃信标（次日凌晨自动发放奖励积分）。当日已完成会自动跳过。",
      "autoTokenKeepalive": "Token 定时续期",
      "autoTokenKeepaliveToggle": "每日东八区 22:00 自动续期已保存的设备授权令牌",
      "autoTokenKeepaliveNote": "默认关闭。默认仅续期插件自身保存的设备授权令牌，不会改动官方 CLI 的磁盘登录文件；若需同时续期官方 CLI 明文凭据，请显式开启下方开关。",
      "allowCliCredentialRefresh": "允许续期并写回明文 CLI 凭据",
      "allowCliCredentialRefreshToggle": "续期时同步刷新并原子写回明文 CLI .info 登录文件",
      "allowCliCredentialRefreshNote": "默认关闭。开启后仅作用于明文 .info 文件，自动跳过桌面端加密凭据（$wbEncrypted）与跨区文件，且在无活跃 CLI 调用时采用两段式快照校验原子写回，避免与官方 CLI 冲突。",
      "checkinAll": "一键签到",
      "checkinBusy": "签到中…",
      "checkinDone": "签到完成：{msg}",
      "keepaliveAll": "续期令牌",
      "keepaliveBusy": "续期中…",
      "keepaliveDone": "续期完成：{msg}",
      "firstByteTimeoutLabel": "首包/无响应超时",
      "firstByteTimeoutField": "首包/无响应超时（毫秒，可选）",
      "firstByteTimeoutHint": "0 表示关闭；填 15000–600000（推荐国际版 45000–60000），在无首包/无上游响应帧时提前中止，避免死等总超时。",
      "firstByteTimeoutConflict": "首包/无响应超时必须小于总超时毫秒数，否则不会提前触发。",
      "proxyUrlLabel": "代理地址",
      "proxyUrlField": "CLI 代理地址（可选）",
      "proxyUrlHint": "留空时继承系统环境；填写后仅注入本区 CLI 子进程与连通性探测（支持 http:// / https:// / socks5:// / socks5h://）。修改代理后，如需登录脚本走新代理请重新生成登录命令。",
      "maxConcurrencyHint": "0 表示不限制并发（可填 0–32，超限时本地排队等待）",
      "probeNetworkBtn": "测试连通性",
      "probeNetworkBusy": "测速中…",
      "probeNetworkFailed": "连通性探测请求失败，请稍后重试。",
      "probeReachable": "连通正常 · {ms} ms (HTTP {status})",
      "probeTimeout": "连接超时 ({ms} ms)",
      "probeUnreachable": "连接失败 ({ms} ms)",
      "lastCheckedLabel": "最近检查",
      "accountErrorTitle": "当前账号状态异常 ({code})",
      "validUntilLabel": "凭据有效至",
      "renameBtn": "改备注",
      "renameSaveBtn": "保存",
      "renameCancelBtn": "取消",
      "autoSavedChip": "切换即保存",
      "textStreamTitle": "纯文本流式帧通道（实时探活）",
      "textStreamToggle": "开启后纯文本请求改走 stream-json 逐帧解析，可实时捕获 init 阶段与网络异常，配合首包超时避免死节点干等",
      "textStreamLabel": "纯文本流式帧通道",
      "discardChanges": "放弃修改",
      "quotaDaysLeft": "（剩 {days} 天）",
      "quotaPctLeft": "剩余 {pct}% · ",
      "logsTruncatedNote": "仅展示最近 {shown} 条，共 {total} 条",
      "maintBatchHead": "成功 {ok} / 失败 {fail}",
      "maintBatchItem": "{icon} {name}：{msg}",
      "usageLoading": "查询中…",
      "usageRefresh": "刷新",
      "usageTimeRangeAria": "时间范围",
      "usageRangeToday": "今天",
      "usageRange24h": "24小时",
      "usageRange7d": "7天",
      "usageRange30d": "30天",
      "usageRangeCustom": "自定义",
      "usageFilterModelAria": "按模型筛选",
      "usageAllModels": "全部模型",
      "usageDateRange": "自定义日期：",
      "usageStartDateAria": "开始日期",
      "usageEndDateAria": "结束日期",
      "usageTo": "至",
      "usageOverview": "用量总览",
      "usageCallsInRange": "范围内调用",
      "usageSucceededCalls": "成功调用",
      "usageCacheHit": "缓存命中率",
      "usageBreakdownTitle": "模型 Token 构成图",
      "usageLegendUncached": "未命中输入",
      "usageLegendCache": "缓存命中",
      "usageLegendOutput": "输出",
      "usageTrendHourly": "分时段用量趋势（按小时）",
      "usageTrendDaily": "分日用量趋势（按天）",
      "usageTrendMetricAria": "趋势维度",
      "usageTrendByTokens": "按 Token",
      "usageTrendByCalls": "按次数",
      "usageTrendByDuration": "按平均耗时",
      "usageFailureBreakdown": "范围内失败原因分布",
      "usageCallsUnit": "次",
      "usageQueryFailed": "用量查询失败，当前展示为上次缓存数据",
      "logCancelledChip": "已取消",
      "logCopyEntry": "复制此条",
      "logLoadingLabel": "正在加载日志…",
      "nativeOutput": "原生 JSON Schema",
      "usageTokensPair": "输入 {input} / 输出 {output}",
      "usageScope24h": "近 24 小时",
      "usageScope7d": "近 7 天",
      "usageScope30d": "近 30 天",
      "usageScopeModel": " · 模型：{model}",
      "usageScopeAllModels": " · 全部模型",
      "usageScopeNote": "当前范围：{range}{model}（本地保存最近 {days} 天，重启不清零）",
      "usageBucketTooltip": "{key} · 调用 {calls} 次（失败 {errors}）· 输入 {input} / 输出 {output} · 平均耗时 {avg}ms",
      "usagePeakTokens": "峰值：{val} tokens（悬停柱条看明细）",
      "usagePeakCalls": "峰值：{val} 次（悬停柱条看明细）",
      "usagePeakDuration": "峰值：{val} ms（悬停柱条看明细）",
      "usageModelBarTitle": "{model}：未命中输入 {uncached}，缓存命中 {cache}，输出 {out}",
      "usageCountTimes": "{count} 次",
      "usageRecentFiltered": "{title}（当前筛选 {count} 条）",
      "copyIdBtn": "复制 ID",
      "failureRequestSize": "本次请求体量：{mb} MiB · {msgs} 条消息 · {tools} 个工具（上下文较大时建议调大超时或压缩会话）",
      "failureFirstByte": "首包耗时 {sec}s",
      "failureNoFirstByte": "无首包 · 总耗时 {sec}s",
      "failureStreamPhase": "阶段 {phase}",
      "failureNoticeClass": "上游分类 {cls}",
      "technicalDiagnostics": "技术诊断详情",
      "logsBadgeLocalOnly": "不含自动上传",
      "logsBadgeNoBodies": "不含请求与回复正文",
      "logsRefreshBtn": "刷新日志",
      "logsRecentCount": "最近 {count} 条",
      "logsFilterAria": "日志筛选",
      "logsFilterAll": "全部",
      "logsFilterError": "失败",
      "logsFilterCancelled": "取消",
      "logsFilterOffload": "图片卸载",
      "logsCancelledHidden": "已隐藏取消 ({count})",
      "logsHideCancelled": "隐藏已取消 ({count})",
      "logsFilterPlaceholder": "按模型 / 错误码 / ID 筛选",
      "logsTimelineView": "结构化视图",
      "logsRawJsonView": "原始 JSON",
      "logsCopyJson": "复制 JSON",
      "structuredFacts": "structured_output：{present}（{type}）；result 类型{resultType}；终态 subtype：{subtype}。",
      "outcomeTotals": "本地事件统计（重启后清零）：取消 {cancelled} 次 · DSH 图片卸载请求 {offloads} 次（建议卸载 {images} 张） · 请求历史中已卸载图片 {history} 张。卸载请求不代表 DSH 已执行。",
      "factReported": "已返回",
      "factMissing": "缺失",
      "factYes": "有效",
      "factNo": "无效",
      "openFeedbackTool": "展开反馈打包器",
      "hideFeedbackTool": "收起反馈打包器",
      "switchGroupRequest": "对话与传输行为",
      "switchGroupAutomation": "账号自动化",
      "switchGroupDiagnostics": "诊断与样本采集",
      "usageAllHealthy": "当前范围内零失败，调用运行正常",
      "feedbackDropHint": "点击选择文件或拖拽到此处",
      "notConfigured": "未配置",
      "accountLoginConfirmed": "已确认账号登录，正在刷新额度…",
      "resetFilters": "重置筛选",
      "logsLoadFailed": "日志加载失败，请点击重试。",
      "viaProxy": "经由 {proxy}",
      "modelCapabilitiesAria": "模型能力筛选",
      "feedbackScreenshotAlt": "问题上下文截图 {index}",
      "feedbackFileItem": "{path} · {bytes} 字节 · SHA256 {sha}",
      "historyTrimTitle": "历史工具结果裁剪",
      "historyTrimToggle": "开启后按固定阶梯步长裁剪超出保留窗口的历史工具输出文本，控制输入体量并保护 Prompt Cache",
      "historyTrimNote": "默认开启。仅裁剪早于保留窗口的 tool 文本消息（保留头尾与截断标注，跳过图片占位块），并按步长 8 对齐裁剪边界以避免每轮击穿上游缓存。",
      "maxContextWindowLabel": "上下文窗口上限",
      "maxContextWindowField": "上下文窗口上限封顶（tokens，可选）",
      "maxContextWindowHint": "默认 200000；0 表示关闭封顶并透传 CLI 上报值，正数范围 16000–2000000（仅对已知上下文窗口的模型生效）。",
      "keepRecentTrimLabel": "裁剪保留消息数",
      "keepRecentTrimField": "历史裁剪保留消息数",
      "keepRecentTrimHint": "完整保留最近 N 条消息不裁剪（范围 4–200，默认 12）。",
      "maxToolResultCharsLabel": "工具结果字符上限",
      "maxToolResultCharsField": "历史工具结果字符上限",
      "maxToolResultCharsHint": "超过保留窗口的历史 tool 文本按头尾摘要保留的最大字符数（范围 200–50000，默认 2000）。"
    }
    // @locales-end:localeZh
    // @locales-start:localeEn
    const localeEn = {
      // 由 locales/cn.en.json 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs
      "accountAdd": "Add account",
      "accountAdded": "Isolated environment created. Prepare its sign-in command and run it in a new PowerShell window. Choose Chinese Site, verify the account, exit the CLI after sign-in, then refresh models.",
      "accountAddTitle": "Add an account",
      "accountAutoLabel": "Account {count}",
      "accountCancel": "Cancel removal",
      "accountConfirmRemove": "Confirm removal (keep local sign-in data)",
      "accountCreditsLeft": "{credits} credits left",
      "accountDefaultAccount": "Default account (this region)",
      "accountDefaultEmpty": "No default account in this region yet: add an account, sign in once, then press \"Use this account\". The plugin will not borrow another region's record or the shared sign-in file.",
      "accountExhausted": "Out of credits until {time}",
      "accountGuide": "Multiple-account guide",
      "accountGuideErrors": "ACCOUNT_LOGIN_REQUIRED: sign in in that environment. ACCOUNT_MODEL_INVALID: choose that account's model. ACCOUNT_CLI_UNVERIFIED: unverified CLI version. ACCOUNT_IN_USE: switch and wait. For 401, use official /login in the corresponding environment. Labels do not establish verified identities.",
      "accountGuideLink": "Open the full account guide",
      "accountGuideSteps": "1. Add an environment. 2. Prepare and run its command in a new PowerShell window. 3. Choose Chinese Site, verify the identity, then exit after sign-in. 4. Select the entry and refresh models. 5. Select that account's model in the conversation (model names carry no account label). Authorize accounts separately; never copy credentials or send tokens with feedback.",
      "accountGuideUrl": "https://github.com/liuwenjie74/dsh-codebuddy-cli/blob/main/docs/intl/ACCOUNT_GUIDE.en.md",
      "accountIdentity": "Signed in: {nickname} · {uid} · valid until {time}",
      "accountIdentityENCRYPTED": "The sign-in record is encrypted (written by the desktop app) and cannot be read here; sign this account in with the npm CLI.",
      "accountIdentityEXPIRED": "The sign-in credential expired. Sign in again, then read the credits.",
      "accountIdentityFOREIGN_REGION": "The readable sign-in record belongs to another region ({nickname} at {domain}) and is never used for this region's credits; sign in to this region's account here, or use the device authorisation.",
      "accountIdentityMISSING": "This account has no sign-in record yet. Run its login command first.",
      "accountIdentityUNREADABLE": "The sign-in record could not be read, so the identity is unconfirmed.",
      "accountIdentityUNSAFE": "Refused to read the sign-in credential because its directory contains a symbolic link.",
      "copyAuthLink": "Copy authorisation link",
      "accountLabel": "Account label",
      "accountLegacy": "Use default CLI sign-in",
      "accountLoginCancel": "Cancel",
      "accountLoginDone": "I have signed in, refresh",
      "accountLoginGenerating": "Generating the official sign-in command…",
      "accountLoginNotYet": "No login record yet. Finish the official sign-in, then press again.",
      "accountLoginStart": "The official sign-in command is ready. Run it in PowerShell, then come back and press the button below.",
      "accountNativeNotice": "This is the native codebuddy.exe. Account isolation relies on it honouring the isolated directories; if an account still shows no local sign-in after logging in, switch to the npm codebuddy.cmd.",
      "accountNoCredential": "No local sign-in credential",
      "accountNote": "Sign in to each account separately; once one is selected, the DSH model picker shows that account's models under their plain model names.",
      "accountOff": "Off",
      "accountOn": "On",
      "accountOverviewTitle": "Account overview",
      "quotaAuthForeignRegion": "Note: the upstream sign-in page belongs to the other region; check the domain before authorising.",
      "accountPathError": "Invalid isolation directory; requests blocked",
      "accountPickProgram": "Choose another program",
      "accountPrepare": "Prepare official sign-in command",
      "accountPrivacy": "The plugin does not import or copy your everyday credentials. Adding or selecting an account does not send model prompts; run sign-in commands manually.",
      "accountReadOnly": "Read-only",
      "accountRemove": "Remove from list",
      "accountRemoved": "Removed from the list. Official local sign-in data is retained. Existing conversations fail explicitly instead of switching accounts.",
      "accountRotation": "Switch accounts when credits run out",
      "accountRotationNote": "The account is part of the model id, so rotating on every request would rewrite the conversation prefix and cost more than it saves. When enabled, only an insufficient-credits answer moves the next request to another account that has a sign-in, and one switch is recorded; when disabled, every failure is reported as-is.",
      "accountRotationToggle": "Yields only when credits run out",
      "accountSelected": "Selected",
      "accountStatusSignedIn": "Signed in",
      "accountsTitle": "Multiple accounts",
      "accountStoreError": "Account list could not be read. Requests are blocked; preserve local data and see the guide.",
      "accountSummaryCurrent": "Current account",
      "accountSummaryRotation": "Auto switch",
      "accountSummarySigned": "Signed in",
      "accountUnsupported": "Multiple-account isolation is unverified on this platform. Continue using the default CLI sign-in.",
      "accountUsage": "This process: {calls} requests · input {input} / output {output} tokens; not official billing or remaining credits.",
      "accountUse": "Use this account",
      "accountValidation": "Multi-account mode requires Windows and official CLI 2.174.0 or newer (npm codebuddy.cmd or installer codebuddy.exe; verified on {versions}, newer versions pass with a warning). Path isolation and automated tests are verified.",
      "actionFailed": "The action failed. Check your network and retry.",
      "active": "{count} request(s) active",
      "armCapture": "Capture next failed reply",
      "batchSaved": "Saved the enabled state for {count} models.",
      "budgetDetail": "Local size check: {stage} · {actual} / {limit} bytes; refused before this model invocation.",
      "budgetEnvelope": "Text envelope",
      "budgetInput": "Encoded CLI input",
      "cancelCapture": "Cancel detailed capture",
      "cancelClear": "Cancel",
      "captureRequestSamples": "Capture redacted request samples",
      "captureRequestSamplesNote": "When on, each request saves one redacted sample of its system-prompt scope under the requests subfolder of the diagnostics directory: system prompt and system messages only, never user, assistant or tool messages. Keys, Bearer tokens, data URIs, long blobs, emails, long numbers and UUIDs are masked first; each sample is capped at 64 KiB and only the newest 20 are kept. The identity block the CLI writes itself in its OAuth branch never passes through this plugin, so no sample can capture it. The switch takes effect immediately and is stored in the DSH configuration.",
      "captureRequestSamplesToggle": "Apply: save the system-prompt scope of each request (redacted and size-capped) to the diagnostics folder; off by default",
      "catalogEmpty": "No model catalog yet. Set up and sign in to the CLI, then refresh.",
      "catalogStale": "Refresh failed; showing the previous catalog. {message}",
      "clearLogs": "Clear logs",
      "clearSelection": "Clear",
      "cliAvailable": "CLI executable starts: {version}",
      "cliCheckNote": "This runs the version command only. It does not verify sign-in, network connectivity or model responses. Catalog discovery is not a model-call test.",
      "cliExecutable": "Executable",
      "cliPath": "CLI path (blank: auto-detect)",
      "cliUnavailable": "CLI executable check failed ({code}). Run setup or check its path.",
      "cliVersionLabel": "Version",
      "configDir": "Login configuration directory (optional)",
      "confirmClear": "Confirm clearing all logs and samples",
      "context": "Context",
      "closeNotice": "Dismiss notice",
      "copied": "Copied",
      "copiedLoginCommand": "Sign-in command copied",
      "copyLogin": "Copy sign-in command",
      "creditsNote": "Rates come from the official catalog; official billing is authoritative.",
      "detecting": "Finding and checking CLI…",
      "diagnosticId": "Diagnostic ID: {id} (search for this in exported logs)",
      "disableSelected": "Disable selected",
      "effort": "Default reasoning effort",
      "efforts": "Reasoning efforts",
      "enabled": "Enabled",
      "enableSelected": "Enable selected",
      "exportCsv": "Export CSV",
      "exportDetailed": "Export detailed logs (raw replies)",
      "exportLogs": "Export basic logs",
      "followDefault": "Use model default",
      "hideLogs": "Hide logs",
      "hintShow": "Show explanation",
      "imageBase64": "Inline images as Base64",
      "imageBase64Note": "When on, image attachments are inlined into the request as Base64. When off, nothing is inlined and a request that carries images reports an offload requirement instead, so an oversized body is never built silently. The switch takes effect immediately and is stored in the DSH configuration.",
      "imageBase64Toggle": "When off, requests with images fall back to the offload hint",
      "images": "Image input",
      "imagesHelp": "User images and standard DSH tool image attachments are supported, including desktop, window, region and browser captures. Both share a 5-image request budget, each converted to ≤2 MiB and longest edge ≤1920; DSH records historical offloading. A path, URL or raw Base64 returned as text is not loaded automatically. Standard inline image data URIs exceeding 32,768 characters in total are blocked before the model request; reattach through DSH. Native model image generation is not adapted. Raw failure samples are disabled for image requests; images and Base64 are excluded from feedback logs.",
      "imagesNo": "Not declared",
      "imagesShort": "Text and standard image attachments (up to 5 per request, 2 MiB each)",
      "imagesYes": "Images",
      "inspect": "Check CLI executable",
      "inspectBusy": "Checking…",
      "installationGuide": "Official installation guide",
      "installing": "Installing the official CLI…",
      "intro": "Use your official CLI credits for models selected in DSH across China and International channels. Models and credit multipliers refresh on demand; DSH executes tools.",
      "lastFailed": "Last request failed: {code}",
      "lastUsed": "Last used {time}",
      "logConsoleEmpty": "No diagnostic logs recorded yet.",
      "logConsoleTitle": "Log console",
      "loginHelp": "Paste into PowerShell (Terminal on macOS/Linux), complete official China-region sign-in, then refresh models. For a 401 error, run /login inside the CLI to sign in again.",
      "loginMissing": "Set up the CLI first to obtain its sign-in command.",
      "loginAccountMissing": "No sign-in command has been generated for the selected isolated account yet. Open the Accounts tab to generate its dedicated sign-in command.",
      "loginTitle": "Sign in or switch account",
      "logLevel": "Log level",
      "logLevelDebug": "Debug",
      "logLevelError": "Failures only",
      "logLevelInfo": "All calls",
      "logLevelNote": "The level only changes how much diagnostics get written: failures records failed calls only, all calls records every call, and debug currently matches all calls (reserved for finer diagnostics). It never changes the request payload or the model output.",
      "logsExported": "Log download prepared. Check that the file was saved and review it before sharing.",
      "logsFailed": "Log operation failed. Try again.",
      "logsNote": "Basic logs stay on this computer across restarts, bounded to 100 calls and 2 MiB. They include versions, models, timing, usage and structural summaries, without request/reply bodies, login credentials or configuration paths. Nothing is uploaded automatically.",
      "logsTitle": "Diagnostic logs and feedback",
      "maxConcurrency": "Max concurrent calls",
      "metricEntries": "Records",
      "metricFailures": "Failures",
      "metricSamples": "Detailed samples",
      "metricSamplesRedacted": "Redacted samples",
      "model": "Default model ID (optional)",
      "modelDisabled": "Disabled",
      "modelEnable": "Enabled",
      "modelEnabled": "Enabled",
      "modelFallbackNotice": "The requested model was unavailable, so the default model was used: requested {requested} → used {used}. A session already sitting on a disabled model still has to pick another model.",
      "modelName": "Model / ID",
      "modelNote": "The DSH conversation model takes priority. This is a fallback; unlisted model IDs can also be entered.",
      "models": "Model catalog",
      "modelsEnabledChip": "{total} models · {enabled} enabled",
      "modelsSelectionStatus": "{total} models · {selected} selected · {hidden} disabled",
      "modelsTabAll": "All {count}",
      "modelState": "Status",
      "modelsUpdatedAt": "updated {time}",
      "modelVisibilityFailed": "Failed to save the enabled state. Try again.",
      "modelVisibilityLast": "Keep at least one model enabled; enable another model first.",
      "multiplier": "Credit multiplier",
      "nativeDetail": "Native result facts: structured_output present {present} · type {type} · terminal type=result {valid} · subtype class {subtype}.",
      "navaccounts": "Accounts",
      "navconnection": "Connection",
      "navlogs": "Logs",
      "navmodels": "Models",
      "navusage": "Token usage",
      "inheritedCliAuthEnvWarning": "Detected external CODEBUDDY/ANTHROPIC auth or base-URL environment variables in the parent process. Default sign-in mode inherits them; check your environment or switch to an isolated account if you see unexpected 401 or cross-region behavior.",
      "networkFacts": "Network: proxy {proxy} · custom CA {ca} · Node {node}",
      "networkHint": "Shows this region's configured proxyUrl first, falling back to inherited process variables (HTTPS_PROXY / https_proxy / HTTP_PROXY / ALL_PROXY). From Node 24 on, built-in fetch also requires NODE_USE_ENV_PROXY=1 for env proxies. Custom CA comes from NODE_EXTRA_CA_CERTS (PEM file set before DSH starts). \"None\" means no proxy is configured and requests go direct.",
      "noEffort": "Model default",
      "noMatches": "No matching models.",
      "noMatchingLogs": "No matching log entries.",
      "noNormalization": "None",
      "notChecked": "Waiting for CLI executable check",
      "noticeDetail": "Fixed notice class {classification} · source {source}; unknown does not establish a root cause.",
      "noUsage": "No DSH model request yet. The plugin does not send test prompts automatically.",
      "openHome": "Open CodeBuddy usage page",
      "openPage": "Open CodeBuddy settings",
      "pageEntryHint": "Settings now have a dedicated CodeBuddy page in the left sidebar.",
      "pageSections": "Settings sections",
      "parseAmbiguous": "Multiple ambiguous results",
      "parseArguments": "Invalid tool arguments",
      "parseCalls": "toolCalls is not an array",
      "parseEmpty": "Empty result",
      "parseEnvelope": "Invalid root structure",
      "parseIncomplete": "Unclosed JSON, possibly truncated",
      "parsePlainText": "Plain-text reply (no tools executed)",
      "parseSyntax": "Invalid JSON syntax",
      "parseText": "Missing or invalid text",
      "parseUnknownTool": "Undeclared tool",
      "parseValid": "Valid protocol",
      "perModelEmpty": "No calls recorded in the selected range yet.",
      "preflightFailed": "Pre-save check failed: {item} ({code}). Fix it and save again.",
      "quickSetup": "Automatic CLI setup",
      "quotaAuthorize": "Authorise quota access",
      "quotaAuthorizeHint": "Open the generated link in your browser and confirm; then come back and press \"I have authorised\".",
      "quotaCompleteAuth": "I have authorised",
      "quotaDisconnect": "Disconnect",
      "quotaDisconnected": "Authorisation removed and the stored credential deleted.",
      "quotaEmpty": "This account has no usable packages.",
      "quotaExpire": "Expires {time}",
      "quotaFailed": "Reading quota failed. Retry or check the official site.",
      "quotaLoading": "Reading credits…",
      "quotaNotAuthorized": "Quota access is not authorised. Credits belong to the official account: authorise to read them here, or check the official site.",
      "quotaPackages": "Package breakdown ({count} merged groups)",
      "quotaRefresh": "Refresh quota",
      "quotaRefreshAllNote": "Refreshes every account: the default sign-in row and each signed-in account is read once.",
      "quotaRefreshedAt": "Refreshed at {time}.",
      "quotaRemain": "Credits remaining",
      "quotaSourceCli": "From this account's CLI sign-in",
      "quotaSourceDevice": "From browser authorisation",
      "quotaTotal": "Total credits",
      "quotaUnavailable": "Quota is temporarily unavailable. Retry later or check the official site.",
      "quotaUnit": "credits",
      "quotaUsed": "Credits used",
      "recentCallsTitle": "Recent calls",
      "recentFailures": "Recent failures (up to 5, cleared on restart)",
      "refreshing": "Discovering models…",
      "refreshModels": "Refresh models and rates",
      "responseDetail": "Result: {reason} · type {type} · {bytes} bytes · normalization {normalized}. Basic diagnostics contain no reply content.",
      "rewriteAudit": "Identity coverage: {hits} rewritten in this request; {residual} identity text(s) still uncovered within the plugin-visible scope (legitimate runtime paths are not counted).",
      "rewriteClientNames": "Cover identity",
      "rewriteClientNamesNote": "When on, client self-names in the request system prompt are replaced with WorkBuddy, case-insensitively, in the system prompt only; a user message that mentions these names is left untouched. The identity the CLI writes itself (OAuth branch) is out of scope. The switch takes effect immediately and is stored in the DSH configuration.",
      "rewriteClientNamesToggle": "Apply: rewrite client self-names in the system prompt to WorkBuddy",
      "rewriteTitle": "Feature switches",
      "save": "Save settings",
      "saved": "Settings saved",
      "saveFailed": "Could not save settings. Try again.",
      "saveFirst": "Save your pending changes before checking or configuring the CLI.",
      "saving": "Saving…",
      "searchModels": "Search model name or ID",
      "selectAll": "Select all",
      "selectColumn": "Select",
      "settings": "Connection and defaults",
      "setup": "Set up CLI",
      "setupBusy": "Setting up…",
      "setupDiagnostics": "Setup diagnostics: npm ({npm}) / script ({script})",
      "setupNote": "Checks for an existing installation first; otherwise installs @tencent-ai/codebuddy-code@latest via npm (Windows x64/arm64, macOS, and Linux), falling back to the official installer script (Windows x64 only) when npm is unavailable or fails, without entering a user-specific path.",
      "setupReady": "CLI configured, version {version}.",
      "sidebarEntry": "CodeBuddy",
      "sizeUnknown": "Not recorded",
      "sortHint": "Click to sort: ascending → descending → catalog order",
      "statFailures": "Failures",
      "streamDetail": "Stream structure facts: reason {reason} · phase {phase} · frame {index}/{total} ({bytes} bytes) · init {init} / result {final} · last {last} · termination {origin} · close observed {closed} · deadline {deadline}.",
      "streamReasonCancelled": "Request cancelled",
      "streamReasonDeadline": "Request deadline reached",
      "streamReasonDuplicateInit": "Duplicate init frame",
      "streamReasonError": "Error frame received",
      "streamReasonExit": "CLI exited nonzero",
      "streamReasonFirstByte": "First-byte timeout (no upstream response)",
      "streamReasonJson": "JSON parse failed",
      "streamReasonMissingInit": "Init frame missing at close",
      "streamReasonMissingResult": "Final result missing at close",
      "streamReasonMultiple": "Multiple final results",
      "streamReasonNativeTool": "Unexpected native tool call",
      "streamReasonNone": "No stream error",
      "streamReasonPartialTail": "Truncated tail frame",
      "streamReasonPermission": "Permission control frame received",
      "streamReasonPostResult": "Conflicting sequence after result",
      "streamReasonShape": "Invalid frame shape",
      "streamReasonSpawn": "CLI failed to start",
      "streamReasonTooLarge": "Output limit exceeded",
      "subtitle": "Drive DSH models with your official CodeBuddy account quota; catalog and rates sync on demand.",
      "timeoutChip": "Timeout {seconds}s",
      "timeoutDetail": "CLI process diagnostics: {seconds}s · stdout {stdout} bytes · stderr {stderr} bytes. Byte counts do not measure model generation progress.",
      "timeoutHelp": "Total deadline from CLI startup to process exit, including model processing. Complex tasks may need 300000–600000 ms (5–10 minutes). Timeouts are not retried automatically.",
      "timeoutMs": "Request timeout (ms)",
      "title": "CodeBuddy CLI (China)",
      "toolCoverage": "Tool and result compatibility",
      "toolCoverageUrl": "https://github.com/liuwenjie74/dsh-codebuddy-cli/blob/main/docs/cn/TOOL_COMPATIBILITY.en.md",
      "toolNote": "Models come from the current China CLI; account permissions are enforced by the official service. This plugin sends text and standard image attachments; DSH executes tools.",
      "undoBatch": "Undo last batch",
      "unknown": "Not provided",
      "usage": "Token usage analytics",
      "usageCache": "Cache hits",
      "usageInput": "Input tokens",
      "usageNote": "Input includes uncached, cache-read and cache-write tokens, counted once. This is not the latest question length or billed credits. Usage counters are persisted locally and retained for 90 days across restarts.",
      "usageOutput": "Output tokens",
      "usageTotals": "{calls} cumulative requests · {input} total input (including cache) · {read} cache hits · {output} total output tokens",
      "viewLogs": "View basic logs",
      "autoCheckin": "Daily auto check-in",
      "autoCheckinToggle": "Run daily check-in (China) or active bonus beacon (International) on UTC+8 schedule",
      "autoCheckinNote": "Off by default. China checks in at 09:00 / 21:00 UTC+8; International checks the UTC+8 heatmap at 08:00 / 12:00 / 16:00 / 20:00 and sends a single activity beacon when unlit (bonus pack granted next morning). Already-completed accounts are skipped.",
      "autoTokenKeepalive": "Scheduled token keepalive",
      "autoTokenKeepaliveToggle": "Refresh stored device-authorisation tokens daily at 22:00 UTC+8",
      "autoTokenKeepaliveNote": "Off by default. Refreshes only plugin-stored device grants without touching official CLI login files unless the plaintext CLI refresh switch below is explicitly enabled.",
      "allowCliCredentialRefresh": "Allow plaintext CLI credential refresh",
      "allowCliCredentialRefreshToggle": "Refresh and atomically write back plaintext CLI .info login files",
      "allowCliCredentialRefreshNote": "Off by default. Only touches plaintext .info files for the current region (skips encrypted desktop records), avoids active CLI calls, and uses two-phase snapshot verification before atomic write-back.",
      "checkinAll": "Check in",
      "checkinBusy": "Checking in…",
      "checkinDone": "Check-in finished: {msg}",
      "keepaliveAll": "Refresh token",
      "keepaliveBusy": "Refreshing…",
      "keepaliveDone": "Keepalive finished: {msg}",
      "firstByteTimeoutLabel": "First-byte timeout",
      "firstByteTimeoutField": "First-byte / stall timeout (ms, optional)",
      "firstByteTimeoutHint": "0 disables; set 15000–600000 ms (e.g. 45000–60000) to fail fast when no upstream output arrives.",
      "firstByteTimeoutConflict": "First-byte timeout must be smaller than the total timeout.",
      "proxyUrlLabel": "Proxy URL",
      "proxyUrlField": "CLI proxy URL (optional)",
      "proxyUrlHint": "Leave empty to inherit the system environment; when set, it is injected only into this region's CLI subprocesses and connectivity probes (supports http://, https://, socks5://, and socks5h://). Regenerate login commands after changing proxy settings.",
      "maxConcurrencyHint": "0 = unlimited concurrency (0–32; excess calls queue locally)",
      "probeNetworkBtn": "Test network",
      "probeNetworkBusy": "Testing…",
      "probeNetworkFailed": "Connectivity probe failed; please retry.",
      "probeReachable": "Reachable · {ms} ms (HTTP {status})",
      "probeTimeout": "Timed out ({ms} ms)",
      "probeUnreachable": "Unreachable ({ms} ms)",
      "lastCheckedLabel": "Last checked",
      "accountErrorTitle": "Active account check failed ({code})",
      "validUntilLabel": "Valid until",
      "renameBtn": "Rename",
      "renameSaveBtn": "Save",
      "renameCancelBtn": "Cancel",
      "autoSavedChip": "Auto-saved",
      "textStreamTitle": "Stream-JSON channel for text",
      "textStreamToggle": "Use stream-json framing for text requests to observe init/upstream phases and fail fast on stalled nodes",
      "textStreamLabel": "Stream-JSON channel for text",
      "discardChanges": "Discard",
      "quotaDaysLeft": " ({days}d)",
      "quotaPctLeft": "{pct}% left · ",
      "logsTruncatedNote": "Showing latest {shown} of {total} entries",
      "maintBatchHead": "{ok} succeeded / {fail} failed",
      "maintBatchItem": "{icon} {name}: {msg}",
      "usageLoading": "Loading…",
      "usageRefresh": "Refresh",
      "usageTimeRangeAria": "Time range",
      "usageRangeToday": "Today",
      "usageRange24h": "24h",
      "usageRange7d": "7d",
      "usageRange30d": "30d",
      "usageRangeCustom": "Custom",
      "usageFilterModelAria": "Filter by model",
      "usageAllModels": "All models",
      "usageDateRange": "Date range:",
      "usageStartDateAria": "Start date",
      "usageEndDateAria": "End date",
      "usageTo": "to",
      "usageOverview": "Usage overview",
      "usageCallsInRange": "Calls",
      "usageSucceededCalls": "Succeeded",
      "usageCacheHit": "Cache hit",
      "usageBreakdownTitle": "Token breakdown by model",
      "usageLegendUncached": "Uncached in",
      "usageLegendCache": "Cache read",
      "usageLegendOutput": "Output",
      "usageTrendHourly": "Hourly usage trend",
      "usageTrendDaily": "Daily usage trend",
      "usageTrendMetricAria": "Trend metric",
      "usageTrendByTokens": "Tokens",
      "usageTrendByCalls": "Calls",
      "usageTrendByDuration": "Avg ms",
      "usageFailureBreakdown": "Failure breakdown",
      "usageCallsUnit": "calls",
      "usageQueryFailed": "Usage query failed; showing previously cached data",
      "logCancelledChip": "CANCELLED",
      "logCopyEntry": "Copy entry",
      "logLoadingLabel": "Loading logs…",
      "nativeOutput": "Native JSON Schema",
      "usageTokensPair": "in {input} / out {output}",
      "usageScope24h": "Last 24h",
      "usageScope7d": "Last 7d",
      "usageScope30d": "Last 30d",
      "usageScopeModel": " · Model: {model}",
      "usageScopeAllModels": " · All models",
      "usageScopeNote": "Scope: {range}{model} (stored locally for {days} days across restarts)",
      "usageBucketTooltip": "{key} · {calls} calls ({errors} failed) · in {input} / out {output} · avg {avg}ms",
      "usagePeakTokens": "Peak: {val} tokens (hover for details)",
      "usagePeakCalls": "Peak: {val} calls (hover for details)",
      "usagePeakDuration": "Peak: {val} ms (hover for details)",
      "usageModelBarTitle": "{model}: uncached {uncached}, cache {cache}, out {out}",
      "usageCountTimes": "{count} x",
      "usageRecentFiltered": "{title} ({count})",
      "copyIdBtn": "Copy ID",
      "failureRequestSize": "Request size: {mb} MiB · {msgs} messages · {tools} tools (consider raising timeout or compacting history)",
      "failureFirstByte": "First byte {sec}s",
      "failureNoFirstByte": "No first byte · {sec}s total",
      "failureStreamPhase": "Phase {phase}",
      "failureNoticeClass": "Notice {cls}",
      "technicalDiagnostics": "Technical diagnostics",
      "logsBadgeLocalOnly": "Local only",
      "logsBadgeNoBodies": "No message bodies",
      "logsRefreshBtn": "Refresh logs",
      "logsRecentCount": "{count} recent",
      "logsFilterAria": "Log filter",
      "logsFilterAll": "All",
      "logsFilterError": "Errors",
      "logsFilterCancelled": "Cancelled",
      "logsFilterOffload": "Offload",
      "logsCancelledHidden": "Cancelled hidden ({count})",
      "logsHideCancelled": "Hide cancelled ({count})",
      "logsFilterPlaceholder": "Filter model / code / ID",
      "logsTimelineView": "Timeline view",
      "logsRawJsonView": "Raw JSON",
      "logsCopyJson": "Copy JSON",
      "structuredFacts": "structured_output: {present} ({type}); result type {resultType}; final subtype: {subtype}.",
      "outcomeTotals": "Local event counts (reset on restart): {cancelled} cancellations · {offloads} DSH image-offload requests ({images} images requested) · {history} already-offloaded images in request history. A request does not confirm DSH completed it.",
      "factReported": "present",
      "factMissing": "missing",
      "factYes": "valid",
      "factNo": "invalid",
      "openFeedbackTool": "Open feedback bundler",
      "hideFeedbackTool": "Hide feedback bundler",
      "switchGroupRequest": "Conversation & transport",
      "switchGroupAutomation": "Account automation",
      "switchGroupDiagnostics": "Diagnostics & sampling",
      "usageAllHealthy": "Zero failures in this range",
      "feedbackDropHint": "Click to choose or drop files here",
      "notConfigured": "None",
      "accountLoginConfirmed": "Account sign-in confirmed. Refreshing credits…",
      "resetFilters": "Reset filters",
      "logsLoadFailed": "Failed to load logs. Please retry.",
      "viaProxy": "via {proxy}",
      "modelCapabilitiesAria": "Filter by model capabilities",
      "feedbackScreenshotAlt": "Context screenshot {index}",
      "feedbackFileItem": "{path} · {bytes} bytes · SHA256 {sha}",
      "historyTrimTitle": "Trim historical tool outputs",
      "historyTrimToggle": "Trim older tool text beyond the recent window in fixed step batches to shrink input payloads and protect prompt cache",
      "historyTrimNote": "Enabled by default. Only trims tool text older than the keep-recent window (keeps head and tail with a truncation notice, skipping image placeholder blocks), aligned to step 8 to avoid busting upstream cache every turn.",
      "maxContextWindowLabel": "Max context window",
      "maxContextWindowField": "Context window cap (tokens, optional)",
      "maxContextWindowHint": "Default 200000; 0 disables capping and passes through the CLI-reported value, positive range 16000–2000000 (applies only when the model reports a context window).",
      "keepRecentTrimLabel": "Keep recent messages",
      "keepRecentTrimField": "Messages kept untrimmed",
      "keepRecentTrimHint": "Keep the most recent N messages completely untrimmed (range 4–200, default 12).",
      "maxToolResultCharsLabel": "Tool result char limit",
      "maxToolResultCharsField": "Max chars per historical tool result",
      "maxToolResultCharsHint": "Maximum characters kept (head + tail summary) for trimmed historical tool text (range 200–50000, default 2000)."
    }
    // @locales-end:localeEn
    // @locales-start:intlLocaleZh
    const intlLocaleZh = {
      // 由 locales/intl.zh.json 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs
      "title": "CodeBuddy CLI（国际版）",
      "intro": "通过官方 CodeBuddy CLI 原生 JSON Schema 输出接入国际版模型。模型目录和积分倍率按需刷新同步；DSH 继续管理对话与工具执行。",
      "loginHelp": "在 PowerShell（macOS/Linux 使用终端）中粘贴运行，输入 /login，选择 International Site 并完成登录，然后点击“刷新模型与倍率”。若提示 401，请重新执行官方登录流程。",
      "accountAdded": "独立环境已创建。生成登录命令，在新的 PowerShell 窗口运行；选择 International Site 并核对账号，登录后退出 CLI，再刷新模型。",
      "accountGuideSteps": "1. 新增独立环境；2. 生成并在新的 PowerShell 窗口运行登录命令；3. 选择 International Site，核对目标身份，登录后退出；4. 选择条目并刷新模型；5. 在会话中选择该账号的模型（模型名不带账号备注）。首次逐个授权，不要复制凭据或把令牌发到反馈中。",
      "configDir": "配置目录（留空使用 ~/.dsh-codebuddy-cli-intl）",
      "streamDetail": "流诊断：{reason} · 阶段 {phase} · 解析 {stage} · 帧 {index}/{count}（{bytes} 字节）· init/result {inits}/{results} · 最近帧 {frame} · 终止 {terminator} · close 已观察 {closed} · 到达时限 {deadline}。",
      "responseDetail": "结果诊断：{mode} · {reason} · 最终记录 {finals} 条 · 返回类型 {type} · 兼容处理 {normalized}。{facts} {notice}基础诊断不含正文。",
      "parseValid": "结构有效",
      "parseIncomplete": "JSON 未闭合，可能被截断",
      "parseSyntax": "CLI 输出不是有效 JSON",
      "parseAmbiguous": "多个协议片段存在歧义",
      "parseFinalCount": "最终结果记录不是唯一一条",
      "parseCalls": "toolCalls 结构错误",
      "parseArguments": "工具参数必须是对象",
      "parseOutputMissing": "缺少 structured_output",
      "parseNativeResult": "收到原生最终结果",
      "parseNotice": "CLI 错误提示",
      "parseOutputInvalid": "CLI 输出无有效结果",
      "parseDeadline": "调用到达总时限",
      "parseStreamError": "CLI 返回错误帧",
      "parsePermissionFrame": "CLI 请求交互权限",
      "parseResultBeforeInit": "最终结果早于初始化帧",
      "parsePostResult": "最终结果后出现额外帧",
      "noticeDetail": "提示分类：{classification} · 来源：{source}。",
      "streamReasonNone": "无流错误",
      "streamReasonJson": "JSON 解析失败",
      "streamReasonShape": "帧结构无效",
      "streamReasonDuplicateInit": "重复初始化帧",
      "streamReasonPostResult": "最终结果后序列冲突",
      "streamReasonResultBeforeInit": "结果早于初始化",
      "streamReasonMultiple": "出现多个最终结果",
      "streamReasonError": "收到错误帧",
      "streamReasonPermission": "收到权限控制帧",
      "streamReasonMissingInit": "关闭前缺少初始化帧",
      "streamReasonMissingResult": "关闭前缺少最终结果",
      "streamReasonExit": "CLI 非零退出",
      "streamReasonDeadline": "达到总时限",
      "streamReasonFirstByte": "首帧超时（无上游响应）",
      "streamReasonCancelled": "请求被取消",
      "streamReasonTooLarge": "输出超出上限",
      "streamReasonSpawn": "CLI 启动失败",
      "streamPhaseAwait": "等待初始化",
      "streamPhaseInit": "已初始化",
      "streamPhaseResult": "已收到最终结果",
      "streamPhaseDrain": "终态排空",
      "streamPhaseClosed": "进程已关闭",
      "parseStageLine": "换行帧",
      "parseStageTail": "无换行尾帧",
      "parseStageNone": "无",
      "frameNone": "无",
      "frameInit": "初始化",
      "frameSystem": "系统帧",
      "frameAssistant": "assistant 帧",
      "frameResult": "result 帧",
      "frameError": "error 帧",
      "frameControl": "权限控制帧",
      "frameOther": "其他帧",
      "frameMalformed": "无法解析帧",
      "terminatorNone": "尚未终止",
      "terminatorAdapter": "解析器主动停止",
      "terminatorDrain": "终态排空停止",
      "terminatorDeadline": "总时限停止",
      "terminatorCancel": "外部取消",
      "terminatorChildError": "子进程错误",
      "terminatorClose": "自然关闭",
      "terminatorSpawn": "启动失败",
      "noticeNone": "无匹配提示",
      "noticeUnknown": "未分类提示",
      "noticeContext": "上下文限制",
      "noticeBalance": "余额不足",
      "noticeAuth": "鉴权",
      "noticeAccess": "服务拒绝访问",
      "noticeRate": "频率限制",
      "noticeLocalPermission": "本地权限",
      "noticeNetwork": "网络连接",
      "noticeSourceStderr": "标准错误",
      "noticeSourceStdout": "标准输出",
      "noticeSourceAssistant": "assistant 文本帧",
      "noticeSourceError": "error 帧",
      "noticeSourceResult": "result 帧",
      "noticeSourceMixed": "多个输出通道",
      "factObject": "对象",
      "factArray": "数组",
      "factString": "字符串",
      "factNumber": "数字",
      "factBoolean": "布尔值",
      "factNull": "null",
      "factUndefined": "undefined",
      "subtypeSuccess": "成功",
      "subtypeError": "错误",
      "subtypeOther": "其他",
      "subtypeMissing": "未提供",
      "usageNote": "累计输入包含未缓存、缓存命中和缓存写入，每项只计一次；不是单条提问的字数，也不代表积分扣费。适配器每次启动一个 CLI 进程，但 CLI 内部结构化处理可能包含多轮，实际用量以官方明细为准。用量统计本地持久化保存，默认保留最近 90 天（重启不丢失）。",
      "budgetEnvelope": "文字封装",
      "budgetDetail": "本机大小检查：{stage} · {actual} / {limit} 字节；请求在启动 CLI 模型调用前被拒绝，未提交给模型。",
      "toolNote": "模型目录和图片能力以当前国际 CLI 返回结果为准，账号权限由官方判断。图片请求经 CLI 原生图片输入；CLI 业务工具仍关闭，DSH 负责执行工具。",
      "accountDefaultEmpty": "国际版不显示默认账号：请新增一个账号，在新的 PowerShell 窗口中完成一次登录后再使用；国际版不会借用另一区域的登录记录。",
      "quotaRefreshAllNote": "刷新所有已登录独立账号的额度：每个已登录账号各读一次。"
    }
    // @locales-end:intlLocaleZh
    // @locales-start:intlLocaleEn
    const intlLocaleEn = {
      // 由 locales/intl.en.json 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs
      "title": "CodeBuddy CLI (International)",
      "intro": "Connect international models through the official CodeBuddy CLI native JSON Schema output. Models and credit multipliers refresh on demand; DSH manages conversations and tool execution.",
      "loginHelp": "Paste into PowerShell (Terminal on macOS/Linux), run /login, choose International Site and complete sign-in, then refresh models. Repeat official sign-in for a 401 error.",
      "accountAdded": "Isolated environment created. Prepare its sign-in command and run it in a new PowerShell window. Choose International Site, verify the account, exit the CLI after sign-in, then refresh models.",
      "accountGuideSteps": "1. Add an environment. 2. Prepare and run its command in a new PowerShell window. 3. Choose International Site, verify the identity, then exit after sign-in. 4. Select the entry and refresh models. 5. Select that account's model in the conversation (model names carry no account label). Authorize accounts separately; never copy credentials or send tokens with feedback.",
      "configDir": "Configuration directory (default: ~/.dsh-codebuddy-cli-intl)",
      "streamDetail": "Stream diagnostics: {reason} · phase {phase} · parse {stage} · frame {index}/{count} ({bytes} bytes) · init/results {inits}/{results} · last frame {frame} · termination {terminator} · close observed {closed} · deadline reached {deadline}.",
      "responseDetail": "Result: {mode} · {reason} · {finals} final record(s) · type {type} · normalization {normalized}. {facts} {notice} Basic diagnostics contain no reply content.",
      "parseValid": "Valid structure",
      "parseIncomplete": "Unclosed JSON, possibly truncated",
      "parseSyntax": "CLI output is not valid JSON",
      "parseAmbiguous": "Ambiguous protocol fragments",
      "parseFinalCount": "Final result record is not unique",
      "parseCalls": "Invalid toolCalls structure",
      "parseArguments": "Tool arguments must be an object",
      "parseOutputMissing": "Missing structured_output",
      "parseNativeResult": "Native final result received",
      "parseNotice": "CLI notice",
      "parseOutputInvalid": "CLI output has no valid result",
      "parseDeadline": "Request deadline reached",
      "parseStreamError": "CLI error frame",
      "parsePermissionFrame": "CLI requested interactive permission",
      "parseResultBeforeInit": "Result before init frame",
      "parsePostResult": "Extra frame after final result",
      "noticeDetail": "Notice class: {classification} · source: {source}.",
      "streamReasonNone": "No stream error",
      "streamReasonJson": "JSON parse failed",
      "streamReasonShape": "Invalid frame shape",
      "streamReasonDuplicateInit": "Duplicate init frame",
      "streamReasonPostResult": "Conflicting sequence after result",
      "streamReasonResultBeforeInit": "Result before init",
      "streamReasonMultiple": "Multiple final results",
      "streamReasonError": "Error frame received",
      "streamReasonPermission": "Permission control frame received",
      "streamReasonMissingInit": "Init frame missing at close",
      "streamReasonMissingResult": "Final result missing at close",
      "streamReasonExit": "CLI exited nonzero",
      "streamReasonDeadline": "Request deadline reached",
      "streamReasonFirstByte": "First-byte timeout (no upstream response)",
      "streamReasonCancelled": "Request cancelled",
      "streamReasonTooLarge": "Output limit exceeded",
      "streamReasonSpawn": "CLI failed to start",
      "streamPhaseAwait": "Waiting for init",
      "streamPhaseInit": "Initialized",
      "streamPhaseResult": "Final result received",
      "streamPhaseDrain": "Draining terminal output",
      "streamPhaseClosed": "Process closed",
      "parseStageLine": "Newline frame",
      "parseStageTail": "Unterminated tail frame",
      "parseStageNone": "None",
      "frameNone": "None",
      "frameInit": "Init",
      "frameSystem": "System frame",
      "frameAssistant": "Assistant frame",
      "frameResult": "Result frame",
      "frameError": "Error frame",
      "frameControl": "Permission control frame",
      "frameOther": "Other frame",
      "frameMalformed": "Unparseable frame",
      "terminatorNone": "Not terminated",
      "terminatorAdapter": "Adapter stopped process",
      "terminatorDrain": "Terminal drain stopped process",
      "terminatorDeadline": "Deadline stopped process",
      "terminatorCancel": "External cancellation",
      "terminatorChildError": "Child process error",
      "terminatorClose": "Natural close",
      "terminatorSpawn": "Spawn failure",
      "noticeNone": "No matching notice",
      "noticeUnknown": "Unclassified notice",
      "noticeContext": "Context limit",
      "noticeBalance": "Insufficient balance",
      "noticeAuth": "Authentication",
      "noticeAccess": "Service access denied",
      "noticeRate": "Rate limit",
      "noticeLocalPermission": "Local permission",
      "noticeNetwork": "Network connection",
      "noticeSourceStderr": "stderr",
      "noticeSourceStdout": "stdout",
      "noticeSourceAssistant": "assistant text frame",
      "noticeSourceError": "error frame",
      "noticeSourceResult": "result frame",
      "noticeSourceMixed": "multiple output channels",
      "factObject": "object",
      "factArray": "array",
      "factString": "string",
      "factNumber": "number",
      "factBoolean": "boolean",
      "factNull": "null",
      "factUndefined": "undefined",
      "subtypeSuccess": "success",
      "subtypeError": "error",
      "subtypeOther": "other",
      "subtypeMissing": "not provided",
      "usageNote": "Input includes uncached, cache-read and cache-write tokens, counted once. This is not the latest question length or billed credits. The adapter starts one CLI process per request, while structured processing inside the CLI may involve multiple rounds; official usage details are authoritative. Usage counters are persisted locally and retained for 90 days across restarts.",
      "budgetEnvelope": "Text envelope",
      "budgetDetail": "Local size check: {stage} · {actual} / {limit} bytes; the request was refused before starting the CLI model invocation and was not submitted to the model.",
      "toolNote": "Models and image capabilities come from the current international CLI catalog; account permissions are enforced by the official service. Image requests use the CLI native image input. CLI business tools remain disabled and DSH executes tools.",
      "accountDefaultEmpty": "The international build shows no default account: add an account, complete one sign-in in a new PowerShell window, then use it. Another region's record is never borrowed.",
      "quotaRefreshAllNote": "Refreshes every signed-in account: each signed-in account is read once."
    }
    // @locales-end:intlLocaleEn

    // ---- 2. browser-side helpers (no imports: the bundle stays self-contained) ----
    function useFormSnapshot(form) {
      // 稳定订阅与快照回调引用，防止每次重渲染导致 useSyncExternalStore 反复退订重订
      const subscribe = React.useCallback(
        (listener) => typeof form?.subscribe === 'function' ? form.subscribe(listener) : () => {},
        [form]
      )
      const getSnapshot = React.useCallback(
        () => typeof form?.getSnapshot === 'function' ? form.getSnapshot() : form?.state,
        [form]
      )
      return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    }
    function translate(t, key, values = {}) {
      return t(key).replace(/\{(\w+)\}/gu, (_, name) => String(values[name] ?? ''))
    }
    function formatTime(value) {
      try {
        const d = new Date(value)
        return Number.isNaN(d.getTime()) ? String(value ?? '') : d.toLocaleString()
      } catch {
        return String(value ?? '')
      }
    }
    function redactUserPath(value) {
      return String(value ?? '')
        .replace(/([A-Za-z]:(?:\\{1,2}|\\?\/)Users(?:\\{1,2}|\\?\/))([^\\/\s"'<>|]+)/giu, '$1<user>')
        .replace(/((?:\\?\/)(?:Users|home)(?:\\?\/))([^\\/\s"'<>|]+)/gu, '$1<user>')
    }
    async function copyText(text) {
      const value = String(text ?? '')
      if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
        try { await navigator.clipboard.writeText(value); return } catch { /* 降级到 execCommand */ }
      }
      if (typeof document === 'undefined' || !document.createElement || !document.body) {
        throw new Error('clipboard-unavailable')
      }
      const area = document.createElement('textarea')
      area.value = value
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.left = '-9999px'
      area.style.top = '0'
      area.style.opacity = '0'
      document.body.appendChild(area)
      try {
        area.focus()
        area.select()
        const ok = typeof document.execCommand === 'function' && document.execCommand('copy')
        if (!ok) throw new Error('copy-failed')
      } finally {
        area.remove()
      }
    }
    function isStatus(value) {
      return !!value && typeof value === 'object' && typeof value.activeCalls === 'number'
        && !!value.usage && typeof value.usage.calls === 'number' && !!value.cliCheck && typeof value.cliCheck.state === 'string'
    }
    // ---- design tokens ------------------------------------------------------
    // 克制的双主题中性灰阶 + 单一主强调色体系：
    // 优先绑定 DSH 宿主主题 Token，并用低透明中性灰做安全回退，保证亮/暗模式一致清晰。
    const T_TEXT = 'var(--dsw-alias-label-primary, inherit)'
    const T_MUTED = 'var(--dsw-alias-label-secondary, #71717a)'
    const T_OK = 'var(--dsw-alias-status-success, #16a34a)'
    const T_WARN = 'var(--dsw-alias-status-warning, #d97706)'
    const T_DANGER = 'var(--dsw-alias-status-danger, #dc2626)'
    const rowStyle = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }
    const switchTextStyle = { flex: 1, minWidth: 0, display: 'grid', gap: 2 }
    const switchTitleStyle = { fontWeight: 500, fontSize: 13, color: T_TEXT }
    const switchSubStyle = { color: T_MUTED, fontSize: 12, lineHeight: 1.45 }
    // 注入作用域 CSS：由 src/client/styles/*.css 编译期拼接内联，零外部依赖
    const CB_STYLE_ID = 'dsh-codebuddy-ui-styles'
    // 由 src/client/styles/*.css 生成，请勿手改；改样式请编辑样式模块后运行 npm run build:client
    const CB_CSS = ".cb-ui {\n--cb-text: var(--dsw-alias-label-primary, CanvasText);\n--cb-muted: var(--dsw-alias-label-secondary, #71717a);\n--cb-bg-surface: color-mix(in oklab, var(--dsw-alias-label-primary, #64748b) 3.5%, var(--dsw-alias-background-primary, Canvas));\n--cb-bg-elevated: var(--dsw-alias-background-primary, Canvas);\n--cb-bg-well: color-mix(in oklab, var(--dsw-alias-label-primary, #64748b) 6%, transparent);\n--cb-bg-hover: color-mix(in oklab, var(--dsw-alias-label-primary, #64748b) 9.5%, transparent);\n--cb-border: var(--dsw-alias-border-primary, color-mix(in oklab, var(--dsw-alias-label-primary, #64748b) 16%, transparent));\n--cb-border-subtle: color-mix(in oklab, var(--cb-border) 58%, transparent);\n--cb-border-strong: color-mix(in oklab, var(--dsw-alias-label-primary, #64748b) 28%, transparent);\n--cb-brand: #2563eb;\n--cb-accent: #3b82f6;\n--cb-brand-soft: color-mix(in oklab, var(--cb-brand) 12%, transparent);\n--cb-brand-border: color-mix(in oklab, var(--cb-brand) 30%, transparent);\n--cb-accent-ring: color-mix(in oklab, var(--cb-brand) 24%, transparent);\n--cb-ok: var(--dsw-alias-status-success, #16a34a);\n--cb-ok-soft: color-mix(in oklab, var(--cb-ok) 12%, transparent);\n--cb-ok-border: color-mix(in oklab, var(--cb-ok) 28%, transparent);\n--cb-warn: var(--dsw-alias-status-warning, #d97706);\n--cb-warn-soft: color-mix(in oklab, var(--cb-warn) 12%, transparent);\n--cb-warn-border: color-mix(in oklab, var(--cb-warn) 30%, transparent);\n--cb-danger: var(--dsw-alias-status-danger, #dc2626);\n--cb-danger-soft: color-mix(in oklab, var(--cb-danger) 11%, transparent);\n--cb-danger-border: color-mix(in oklab, var(--cb-danger) 32%, transparent);\n--cb-radius-sm: 6px;\n--cb-radius-md: 10px;\n--cb-radius-pill: 999px;\n--cb-control-h: 32px;\n--cb-control-h-sm: 26px;\n--cb-shadow-sm: 0 1px 2px rgba(0, 0, 0, .06);\n--cb-shadow-card: 0 1px 2px rgba(0, 0, 0, .05), 0 0 0 1px color-mix(in oklab, var(--cb-border) 25%, transparent);\n--cb-shadow-float: 0 14px 36px rgba(0, 0, 0, .18), 0 2px 8px rgba(0, 0, 0, .08);\n--cb-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;\n}\n.cb-ui [data-region=\"intl\"],\n.cb-ui [data-region=\"intl\"] .cb-ui {\n--cb-brand: #0284c7;\n--cb-accent: #0ea5e9;\n--cb-brand-soft: color-mix(in oklab, var(--cb-brand) 12%, transparent);\n--cb-brand-border: color-mix(in oklab, var(--cb-brand) 30%, transparent);\n--cb-accent-ring: color-mix(in oklab, var(--cb-brand) 24%, transparent);\n}\n@media (forced-colors: active) {\n.cb-ui,\n.cb-ui [data-region=\"intl\"],\n.cb-ui [data-region=\"intl\"] .cb-ui {\n--cb-bg-surface: Canvas;\n--cb-bg-elevated: Canvas;\n--cb-bg-well: Canvas;\n--cb-bg-hover: Canvas;\n--cb-border: ButtonBorder;\n--cb-border-subtle: ButtonBorder;\n--cb-border-strong: CanvasText;\n--cb-brand: Highlight;\n--cb-accent: Highlight;\n--cb-shadow-sm: none;\n--cb-shadow-card: none;\n--cb-shadow-float: none;\n}\n}\n.cb-ui {\ncolor: var(--cb-text);\nfont-size: 13px;\nline-height: 1.5;\n-webkit-font-smoothing: antialiased;\n}\n.cb-ui button,\n.cb-ui input,\n.cb-ui select,\n.cb-ui textarea,\n.cb-ui summary {\nfont: inherit;\ncolor: inherit;\ntransition: background-color .13s ease-out, border-color .13s ease-out, color .13s ease-out, box-shadow .13s ease-out, opacity .13s ease-out;\n}\n.cb-ui button {\nbackground-color: transparent;\n}\n.cb-ui button:disabled {\nopacity: .42;\ncursor: not-allowed;\n}\n.cb-ui :is(button, input, select, textarea, summary, a, [tabindex]):focus-visible {\noutline: 2px solid var(--cb-brand);\noutline-offset: 2px;\n}\n.cb-ui .cb-btn {\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\ngap: 6px;\nmin-height: var(--cb-control-h);\npadding: 0 12px;\nborder-radius: var(--cb-radius-sm);\nborder: 1px solid var(--cb-border-strong);\nbackground-color: var(--cb-bg-elevated);\ncolor: var(--cb-text);\nfont-size: 12.5px;\nfont-weight: 500;\nline-height: 1.25;\ncursor: pointer;\nwhite-space: nowrap;\nbox-shadow: var(--cb-shadow-sm);\n}\n.cb-ui .cb-btn:hover:not(:disabled) {\nbackground-color: var(--cb-bg-hover);\nborder-color: var(--cb-border-strong);\n}\n.cb-ui .cb-btn:active:not(:disabled) {\nopacity: .86;\n}\n.cb-ui .cb-btn-sm {\nmin-height: var(--cb-control-h-sm);\npadding: 0 9px;\nfont-size: 12px;\n}\n.cb-ui .cb-btn-primary {\nbackground-color: var(--cb-brand);\nborder-color: var(--cb-brand);\ncolor: #fff;\nbox-shadow: 0 1px 2px rgba(0, 0, 0, .14);\n}\n.cb-ui .cb-btn-primary:hover:not(:disabled) {\nbackground-color: color-mix(in oklab, var(--cb-brand) 88%, #000);\nborder-color: color-mix(in oklab, var(--cb-brand) 88%, #000);\n}\n.cb-ui .cb-btn-danger {\nbackground-color: var(--cb-danger-soft);\nborder-color: var(--cb-danger-border);\ncolor: var(--cb-danger);\nbox-shadow: none;\n}\n.cb-ui .cb-btn-danger:hover:not(:disabled) {\nbackground-color: color-mix(in oklab, var(--cb-danger) 18%, transparent);\nborder-color: var(--cb-danger);\n}\n.cb-ui .cb-btn-ghost {\nbackground-color: transparent;\nborder-color: transparent;\ncolor: var(--cb-muted);\nbox-shadow: none;\n}\n.cb-ui .cb-btn-ghost:hover:not(:disabled) {\nbackground-color: var(--cb-bg-hover);\nborder-color: var(--cb-border-subtle);\ncolor: var(--cb-text);\n}\n.cb-ui .cb-btn-danger-ghost {\nbackground-color: transparent;\nborder-color: transparent;\ncolor: var(--cb-danger);\nbox-shadow: none;\n}\n.cb-ui .cb-btn-danger-ghost:hover:not(:disabled) {\nbackground-color: var(--cb-danger-soft);\nborder-color: var(--cb-danger-border);\n}\n.cb-ui .cb-input,\n.cb-ui .cb-select,\n.cb-ui .cb-textarea {\nwidth: 100%;\nbox-sizing: border-box;\nborder-radius: var(--cb-radius-sm);\nborder: 1px solid var(--cb-border-strong);\nbackground-color: var(--cb-bg-elevated);\ncolor: var(--cb-text);\nfont-size: 13px;\nline-height: 1.4;\n}\n.cb-ui .cb-input,\n.cb-ui .cb-select {\nmin-height: var(--cb-control-h);\npadding: 5px 10px;\n}\n.cb-ui .cb-textarea {\npadding: 8px 10px;\nresize: vertical;\n}\n.cb-ui select.cb-select {\npadding-inline-end: 24px;\ncursor: pointer;\n}\n.cb-ui :is(input:not([type=\"checkbox\"]):not([type=\"radio\"]), select, textarea):focus {\nborder-color: var(--cb-brand);\nbox-shadow: 0 0 0 3px var(--cb-accent-ring);\noutline: 2px solid transparent;\n}\n.cb-ui .cb-chip {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\npadding: 2px 8px;\nborder-radius: var(--cb-radius-sm);\nborder: 1px solid var(--cb-border);\nbackground-color: var(--cb-bg-well);\ncolor: var(--cb-text);\nfont-size: 11.5px;\nfont-weight: 500;\nline-height: 1.45;\nwhite-space: nowrap;\n}\n.cb-ui .cb-chip-ok {\nbackground-color: var(--cb-ok-soft);\nborder-color: var(--cb-ok-border);\ncolor: var(--cb-ok);\n}\n.cb-ui .cb-chip-warn {\nbackground-color: var(--cb-warn-soft);\nborder-color: var(--cb-warn-border);\ncolor: var(--cb-warn);\n}\n.cb-ui .cb-chip-danger {\nbackground-color: var(--cb-danger-soft);\nborder-color: var(--cb-danger-border);\ncolor: var(--cb-danger);\n}\n.cb-ui .cb-chip-brand {\nbackground-color: var(--cb-brand-soft);\nborder-color: var(--cb-brand-border);\ncolor: var(--cb-brand);\n}\n.cb-ui .cb-chip-dot {\nwidth: 6px;\nheight: 6px;\nborder-radius: 50%;\nbackground-color: currentColor;\nflex: 0 0 auto;\n}\n.cb-ui .cb-hint-btn {\nposition: relative;\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\nwidth: 17px;\nheight: 17px;\npadding: 0;\nborder-radius: 50%;\nborder: 1px solid transparent;\nbackground-color: transparent;\ncolor: var(--cb-muted);\ncursor: pointer;\nline-height: 0;\n}\n.cb-ui .cb-hint-btn::after {\ncontent: '';\nposition: absolute;\ninset: -5px;\n}\n.cb-ui .cb-hint-btn:hover:not(:disabled),\n.cb-ui .cb-hint-btn[aria-expanded=\"true\"] {\nbackground-color: var(--cb-bg-hover);\nborder-color: var(--cb-border-strong);\ncolor: var(--cb-text);\n}\n.cb-ui details > summary {\nlist-style: none;\n}\n.cb-ui details > summary::-webkit-details-marker {\ndisplay: none;\n}\n.cb-ui details > summary .cb-caret,\n.cb-ui details > summary .cb-chevron {\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\ncolor: var(--cb-muted);\ntransition: transform .16s ease-out, color .13s ease-out;\n}\n.cb-ui details[open] > summary .cb-caret,\n.cb-ui details[open] > summary .cb-chevron {\ntransform: rotate(90deg);\ncolor: var(--cb-text);\n}\n.cb-ui .cb-mono {\nfont-family: var(--cb-mono);\nfont-variant-numeric: tabular-nums;\n}\n.cb-ui .cb-num {\nfont-variant-numeric: tabular-nums;\n}\n.cb-ui a.cb-link {\ncolor: var(--cb-brand);\ntext-decoration: none;\nfont-weight: 500;\n}\n.cb-ui a.cb-link:hover {\ntext-decoration: underline;\n}\n@media (prefers-reduced-motion: reduce) {\n.cb-ui * {\ntransition: none !important;\nanimation: none !important;\n}\n}\n.cb-ui .cb-shell {\nheight: 100%;\nbox-sizing: border-box;\noverflow-y: auto;\npadding: var(--dsh-frame-top-clearance, 20px) clamp(16px, 3vw, 38px) 40px;\ncolor: var(--cb-text);\n}\n.cb-ui .cb-container {\ndisplay: grid;\ngap: 18px;\nmax-width: 1120px;\nmargin: 0 auto;\nmin-width: 0;\n}\n.cb-ui .cb-header {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 16px;\nflex-wrap: wrap;\npadding-bottom: 2px;\n}\n.cb-ui .cb-header-brand {\ndisplay: flex;\nalign-items: center;\ngap: 12px;\nmin-width: 0;\n}\n.cb-ui .cb-brand-mark {\nwidth: 36px;\nheight: 36px;\nborder-radius: var(--cb-radius-md);\nflex: 0 0 auto;\ndisplay: flex;\nalign-items: center;\njustify-content: center;\nbackground: linear-gradient(135deg, var(--cb-brand), var(--cb-accent));\ncolor: #fff;\nbox-shadow: 0 3px 10px color-mix(in oklab, var(--cb-brand) 32%, transparent);\n}\n.cb-ui .cb-title {\nmargin: 0;\nfont-size: 18px;\nfont-weight: 650;\nletter-spacing: -.022em;\nline-height: 1.25;\n}\n.cb-ui .cb-subtitle {\nmargin: 0;\nfont-size: 12.5px;\ncolor: var(--cb-muted);\nline-height: 1.45;\n}\n.cb-ui .cb-version-tag {\ndisplay: inline-flex;\nalign-items: center;\npadding: 1px 7px;\nborder-radius: var(--cb-radius-pill);\nbackground-color: var(--cb-bg-well);\nborder: 1px solid var(--cb-border-subtle);\nfont-family: var(--cb-mono);\nfont-size: 11px;\ncolor: var(--cb-muted);\nfont-variant-numeric: tabular-nums;\n}\n.cb-ui .cb-header-meta {\ndisplay: flex;\nalign-items: center;\ngap: 10px;\nflex-wrap: wrap;\n}\n.cb-ui .cb-tabs {\ndisplay: flex;\ngap: 4px;\nborder-bottom: 1px solid var(--cb-border);\noverflow-x: auto;\noverflow-y: hidden;\nscrollbar-width: none;\npadding-bottom: 0;\n}\n.cb-ui .cb-tabs::-webkit-scrollbar {\ndisplay: none;\n}\n.cb-ui .cb-tab {\nposition: relative;\ndisplay: inline-flex;\nalign-items: center;\ngap: 7px;\npadding: 9px 13px 11px;\nborder: 0;\nborder-radius: var(--cb-radius-sm) var(--cb-radius-sm) 0 0;\nbackground-color: transparent;\ncolor: var(--cb-muted);\nfont-size: 13px;\nfont-weight: 500;\nwhite-space: nowrap;\ncursor: pointer;\n}\n.cb-ui .cb-tab::after {\ncontent: \"\";\nposition: absolute;\nleft: 10px;\nright: 10px;\nbottom: 0;\nheight: 0;\nborder-bottom: 2px solid transparent;\n}\n.cb-ui .cb-tab:hover:not(:disabled):not([aria-selected=\"true\"]) {\nbackground-color: var(--cb-bg-well);\ncolor: var(--cb-text);\n}\n.cb-ui .cb-tab[aria-selected=\"true\"] {\ncolor: var(--cb-brand);\nfont-weight: 600;\n}\n.cb-ui .cb-tab[aria-selected=\"true\"]::after {\nborder-bottom-color: var(--cb-brand);\n}\n.cb-ui .cb-tab-badge {\nfont-size: 11px;\npadding: 1px 6px;\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-bg-well);\ncolor: var(--cb-muted);\nfont-variant-numeric: tabular-nums;\nline-height: 1.35;\n}\n.cb-ui .cb-tab[aria-selected=\"true\"] .cb-tab-badge {\nbackground-color: var(--cb-brand-soft);\ncolor: var(--cb-brand);\n}\n.cb-ui .cb-seg {\ndisplay: inline-flex;\nalign-items: center;\nbackground-color: var(--cb-bg-well);\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-sm);\npadding: 2px;\ngap: 2px;\nflex-wrap: wrap;\n}\n.cb-ui .cb-seg-btn {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\npadding: 4px 10px;\nborder-radius: 4px;\nborder: 1px solid transparent;\nbackground-color: transparent;\ncolor: var(--cb-muted);\nfont-size: 12px;\nfont-weight: 500;\nline-height: 1.35;\nwhite-space: nowrap;\ncursor: pointer;\n}\n.cb-ui .cb-seg-btn:hover:not(:disabled):not([aria-pressed=\"true\"]) {\ncolor: var(--cb-text);\n}\n.cb-ui .cb-seg-btn[aria-pressed=\"true\"] {\nbackground-color: var(--cb-bg-elevated);\nborder-color: var(--cb-border-strong);\ncolor: var(--cb-text);\nfont-weight: 600;\nbox-shadow: var(--cb-shadow-sm);\n}\n.cb-ui .cb-seg-has-dot::before {\ncontent: \"\";\nwidth: 7px;\nheight: 7px;\nborder-radius: 50%;\nbackground: var(--cb-seg-dot, var(--cb-brand));\nflex: 0 0 auto;\n}\n.cb-ui .cb-card {\nbackground-color: var(--cb-bg-surface);\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-md);\nbox-shadow: var(--cb-shadow-card);\noverflow: hidden;\n}\n.cb-ui .cb-section {\nbackground-color: var(--cb-bg-surface);\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-md);\nbox-shadow: var(--cb-shadow-card);\npadding: 16px 18px;\ndisplay: grid;\ngap: 14px;\nmin-width: 0;\n}\n.cb-ui .cb-section-plain {\nbackground: transparent;\nborder: none;\nbox-shadow: none;\npadding: 0;\ndisplay: grid;\ngap: 16px;\nmin-width: 0;\n}\n.cb-ui .cb-card-hd {\npadding: 12px 18px;\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nflex-wrap: wrap;\nfont-size: 14px;\nfont-weight: 600;\nletter-spacing: -.012em;\ncolor: var(--cb-text);\nborder-bottom: 1px solid var(--cb-border-subtle);\nborder-radius: calc(var(--cb-radius-md) - 1px) calc(var(--cb-radius-md) - 1px) 0 0;\nbackground-color: color-mix(in oklab, var(--cb-bg-elevated) 55%, transparent);\n}\n.cb-ui .cb-section > .cb-card-hd {\nmargin: -16px -18px 0;\n}\n.cb-ui .cb-card-hd-icon {\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\nwidth: 24px;\nheight: 24px;\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-brand-soft);\ncolor: var(--cb-brand);\nflex: 0 0 auto;\n}\n.cb-ui .cb-card-hd-actions {\nmargin-left: auto;\ndisplay: inline-flex;\nalign-items: center;\ngap: 8px;\nflex-wrap: wrap;\n}\n.cb-ui .cb-details-card {\nbackground-color: var(--cb-bg-surface);\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-md);\nbox-shadow: var(--cb-shadow-card);\noverflow: hidden;\n}\n.cb-ui .cb-details-summary {\ncursor: pointer;\npadding: 13px 18px;\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nfont-size: 13.5px;\nfont-weight: 600;\ncolor: var(--cb-text);\nuser-select: none;\n}\n.cb-ui .cb-details-summary:hover {\nbackground-color: var(--cb-bg-hover);\n}\n.cb-ui .cb-details-body {\npadding: 4px 18px 16px;\nborder-top: 1px solid var(--cb-border-subtle);\ndisplay: grid;\ngap: 10px;\n}\n.cb-ui .cb-metric-strip {\ndisplay: grid;\ngrid-auto-flow: column;\ngrid-auto-columns: minmax(0, 1fr);\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-md);\nbackground-color: var(--cb-bg-surface);\nbox-shadow: var(--cb-shadow-card);\noverflow: hidden;\n}\n.cb-ui .cb-metric-item {\npadding: 12px 15px;\nmin-width: 0;\ndisplay: grid;\ngap: 3px;\nalign-content: start;\n}\n.cb-ui .cb-metric-item:not(:first-child) {\nborder-left: 1px solid var(--cb-border-subtle);\n}\n.cb-ui button.cb-metric-item {\nborder-top: none;\nborder-right: none;\nborder-bottom: none;\nborder-radius: 0;\ntext-align: left;\ncursor: pointer;\nbackground-color: transparent;\n}\n.cb-ui button.cb-metric-item:hover:not(:disabled) {\nbackground-color: var(--cb-bg-hover);\n}\n.cb-ui .cb-metric-label {\nfont-size: 11.5px;\ncolor: var(--cb-muted);\nfont-weight: 500;\n}\n.cb-ui .cb-metric-value {\nfont-size: 19px;\nfont-weight: 650;\nletter-spacing: -.02em;\nline-height: 1.2;\nfont-variant-numeric: tabular-nums;\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.cb-ui .cb-stack-rows > *:first-child {\nborder-top: none;\npadding-top: 2px;\n}\n.cb-ui .cb-group-label {\nfont-size: 11px;\nfont-weight: 650;\nletter-spacing: .04em;\ntext-transform: uppercase;\ncolor: var(--cb-muted);\npadding: 10px 0 4px;\n}\n.cb-ui .cb-group-label:first-child {\npadding-top: 2px;\n}\n.cb-ui .cb-switch-row {\ndisplay: flex;\nalign-items: flex-start;\ngap: 14px;\npadding: 11px 0;\nborder-top: 1px solid var(--cb-border-subtle);\n}\n.cb-ui .cb-switch-row:first-child,\n.cb-ui .cb-group-label + .cb-switch-row {\nborder-top: none;\n}\n.cb-ui .cb-table-wrap {\ncontainer-type: inline-size;\noverflow-x: auto;\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-md);\nbackground-color: var(--cb-bg-elevated);\n}\n.cb-ui .cb-table {\nwidth: 100%;\nmin-width: 680px;\nborder-collapse: separate;\nborder-spacing: 0;\nfont-size: 12.5px;\n}\n.cb-ui .cb-table thead th {\nposition: sticky;\ntop: 0;\nz-index: 2;\nbackground-color: var(--cb-bg-surface);\nborder-bottom: 1px solid var(--cb-border);\npadding: 9px 12px;\ntext-align: left;\nfont-size: 11.5px;\nfont-weight: 600;\ncolor: var(--cb-muted);\nwhite-space: nowrap;\n}\n.cb-ui .cb-table thead th.cb-th-num,\n.cb-ui .cb-table tbody td.cb-td-num {\ntext-align: right;\nfont-variant-numeric: tabular-nums;\n}\n.cb-ui .cb-table tbody td {\npadding: 10px 12px;\nvertical-align: middle;\nborder-bottom: 1px solid var(--cb-border-subtle);\n}\n.cb-ui .cb-table tbody tr:last-child td {\nborder-bottom: none;\n}\n.cb-ui .cb-table tbody tr:hover td {\nbackground-color: var(--cb-bg-well);\n}\n.cb-ui .cb-table tbody tr.cb-row-disabled td:not(.cb-td-action) {\nopacity: .56;\n}\n@container (max-width: 720px) {\n.cb-ui .cb-table {\nmin-width: 620px;\n}\n.cb-ui .cb-table thead th,\n.cb-ui .cb-table tbody td {\npadding: 8px 9px;\nfont-size: 12px;\n}\n}\n.cb-ui .cb-avatar {\nwidth: 34px;\nheight: 34px;\nborder-radius: 50%;\nflex: 0 0 auto;\ndisplay: inline-flex;\nalign-items: center;\njustify-content: center;\nfont-size: 13px;\nfont-weight: 650;\nbackground-color: var(--cb-brand-soft);\ncolor: var(--cb-brand);\nborder: 1px solid var(--cb-brand-border);\n}\n.cb-ui .cb-avatar-sm {\nwidth: 28px;\nheight: 28px;\nfont-size: 11.5px;\n}\n.cb-ui .cb-avatar-warn {\nbackground-color: var(--cb-warn-soft);\ncolor: var(--cb-warn);\nborder-color: var(--cb-warn-border);\n}\n.cb-ui .cb-avatar-ok {\nbackground-color: var(--cb-ok-soft);\ncolor: var(--cb-ok);\nborder-color: var(--cb-ok-border);\n}\n.cb-ui .cb-save-bar {\nposition: sticky;\nbottom: 14px;\nz-index: 20;\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 12px;\nflex-wrap: wrap;\npadding: 10px 16px;\nborder-radius: var(--cb-radius-md);\nborder: 1px solid var(--cb-brand-border);\nborder-left: 3px solid var(--cb-brand);\nbackground-color: color-mix(in oklab, var(--cb-bg-elevated) 90%, transparent);\nbackdrop-filter: blur(12px);\nbox-shadow: var(--cb-shadow-float);\n}\n.cb-ui .cb-toast {\nposition: fixed;\nright: 20px;\nz-index: 40;\nmax-width: min(460px, calc(100vw - 40px));\nmax-height: 280px;\noverflow-y: auto;\ndisplay: flex;\nalign-items: flex-start;\ngap: 10px;\npadding: 10px 14px;\nborder-radius: var(--cb-radius-md);\nborder: 1px solid var(--cb-border-strong);\nbackground-color: color-mix(in oklab, var(--cb-bg-elevated) 94%, transparent);\nbackdrop-filter: blur(12px);\ncolor: var(--cb-text);\nbox-shadow: var(--cb-shadow-float);\nfont-size: 12.5px;\nline-height: 1.5;\ntransition: bottom .15s ease-out;\n}\n.cb-ui .cb-toast-ok {\nborder-color: var(--cb-ok-border);\nborder-left: 3px solid var(--cb-ok);\n}\n.cb-ui .cb-toast-error {\nborder-color: var(--cb-danger-border);\nborder-left: 3px solid var(--cb-danger);\n}\n.cb-ui .cb-toast-info {\nborder-left: 3px solid var(--cb-brand);\n}\n.cb-ui .cb-dropzone {\nposition: relative;\ndisplay: flex;\nalign-items: center;\njustify-content: center;\ngap: 8px;\npadding: 12px 14px;\nborder-radius: var(--cb-radius-sm);\nborder: 1.5px dashed var(--cb-border-strong);\nbackground-color: var(--cb-bg-well);\ncolor: var(--cb-muted);\nfont-size: 12.5px;\ncursor: pointer;\ntext-align: center;\n}\n.cb-ui .cb-dropzone:hover,\n.cb-ui .cb-dropzone:focus-within {\nborder-color: var(--cb-brand);\nbackground-color: var(--cb-brand-soft);\ncolor: var(--cb-text);\n}\n.cb-ui .cb-dropzone:focus-within {\noutline: 2px solid var(--cb-brand);\noutline-offset: 2px;\n}\n.cb-ui .cb-dropzone input[type=\"file\"] {\nposition: absolute;\ninset: 0;\nopacity: 0;\ncursor: pointer;\nwidth: 100%;\nheight: 100%;\n}\n.cb-ui .cb-empty {\ndisplay: grid;\njustify-items: center;\ngap: 8px;\npadding: 28px 18px;\ntext-align: center;\ncolor: var(--cb-muted);\n}\n@keyframes cb-shimmer {\n0% { opacity: .42 }\n50% { opacity: .78 }\n100% { opacity: .42 }\n}\n.cb-ui .cb-skeleton {\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-bg-well);\nanimation: cb-shimmer 1.4s ease-in-out infinite;\n}\n.cb-ui .cb-footer {\npadding-top: 12px;\nborder-top: 1px solid var(--cb-border-subtle);\nfont-size: 11.5px;\ncolor: var(--cb-muted);\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 12px;\nflex-wrap: wrap;\n}\n@media (max-width: 640px) {\n.cb-ui .cb-metric-strip {\ngrid-auto-flow: row;\ngrid-template-columns: repeat(2, minmax(0, 1fr));\n}\n.cb-ui .cb-metric-item:not(:first-child) {\nborder-left: none;\n}\n.cb-ui .cb-metric-item {\nborder-top: 1px solid var(--cb-border-subtle);\n}\n.cb-ui .cb-metric-item:nth-child(2n) {\nborder-left: 1px solid var(--cb-border-subtle);\n}\n.cb-ui .cb-metric-item:nth-child(-n+2) {\nborder-top: none;\n}\n.cb-ui .cb-metric-item:last-child:nth-child(odd) {\ngrid-column: 1 / -1;\n}\n.cb-ui .cb-toast-with-bar {\ntransform: translateY(-42px);\n}\n}\n.cb-ui .cb-conn-env-bar {\ndisplay: grid;\ngrid-template-columns: repeat(auto-fit, minmax(170px, 1fr));\ngap: 10px;\n}\n.cb-ui .cb-conn-env-cell {\npadding: 10px 12px;\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-bg-elevated);\nborder: 1px solid var(--cb-border-subtle);\ndisplay: grid;\ngap: 3px;\nmin-width: 0;\n}\n.cb-ui .cb-conn-meta-row {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 10px;\nflex-wrap: wrap;\npadding-top: 10px;\nborder-top: 1px solid var(--cb-border-subtle);\nfont-size: 12px;\ncolor: var(--cb-muted);\n}\n.cb-ui .cb-form-grid {\ndisplay: grid;\ngrid-template-columns: repeat(2, minmax(0, 1fr));\ngap: 12px 18px;\n}\n@media (max-width: 640px) {\n.cb-ui .cb-form-grid {\ngrid-template-columns: 1fr;\n}\n}\n.cb-ui .cb-form-item {\ndisplay: grid;\ngap: 5px;\nalign-content: start;\nmin-width: 0;\n}\n.cb-ui .cb-form-label {\nfont-size: 12px;\nfont-weight: 500;\ncolor: var(--cb-muted);\ndisplay: flex;\nalign-items: center;\ngap: 5px;\n}\n.cb-ui .cb-toolbar {\ndisplay: grid;\ngap: 10px;\npadding: 10px 12px;\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-bg-elevated);\nborder: 1px solid var(--cb-border-subtle);\n}\n.cb-ui .cb-toolbar-row {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 10px;\nflex-wrap: wrap;\n}\n.cb-ui .cb-acct-card {\nbackground-color: var(--cb-bg-surface);\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-md);\nbox-shadow: var(--cb-shadow-card);\npadding: 16px 18px;\ndisplay: grid;\ngap: 14px;\n}\n.cb-ui .cb-acct-current {\nborder-color: var(--cb-brand-border);\n}\n.cb-ui .cb-acct-grid {\ndisplay: grid;\ngrid-template-columns: repeat(auto-fit, minmax(260px, 1fr));\ngap: 16px 22px;\nalign-items: start;\n}\n.cb-ui .cb-credit-panel {\npadding: 13px 15px;\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-bg-elevated);\nborder: 1px solid var(--cb-border-subtle);\ndisplay: grid;\ngap: 8px;\n}\n.cb-ui .cb-acct-list-card {\nbackground-color: var(--cb-bg-surface);\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-md);\nbox-shadow: var(--cb-shadow-card);\noverflow: hidden;\n}\n.cb-ui .cb-acct-row {\npadding: 14px 18px;\ndisplay: grid;\ngap: 12px;\n}\n.cb-ui .cb-acct-row:not(:first-child) {\nborder-top: 1px solid var(--cb-border-subtle);\n}\n.cb-ui .cb-usage-bar {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 10px;\nflex-wrap: wrap;\n}\n.cb-ui .cb-split-asymmetric {\ndisplay: grid;\ngrid-template-columns: minmax(0, 1.85fr) minmax(250px, 1fr);\ngap: 16px;\nalign-items: stretch;\n}\n.cb-ui .cb-chart-wrap {\nposition: relative;\nwidth: 100%;\nmin-height: 152px;\n}\n.cb-ui .cb-chart-bar {\ntransition: opacity .12s ease-out;\ncursor: pointer;\n}\n.cb-ui svg .cb-chart-bar:hover,\n.cb-ui svg .cb-chart-bar:focus-visible {\nopacity: 1;\n}\n.cb-ui .cb-chart-tip {\nposition: absolute;\ntop: 4px;\nright: 4px;\nz-index: 5;\npointer-events: none;\npadding: 6px 10px;\nborder-radius: var(--cb-radius-sm);\nborder: 1px solid var(--cb-border-strong);\nbackground-color: color-mix(in oklab, var(--cb-bg-elevated) 95%, transparent);\nbox-shadow: var(--cb-shadow-sm);\nfont-size: 11.5px;\nline-height: 1.4;\nfont-variant-numeric: tabular-nums;\n}\n.cb-ui .cb-model-usage-list {\ndisplay: grid;\ngap: 10px;\n}\n.cb-ui .cb-model-usage-row {\ndisplay: grid;\ngap: 5px;\npadding: 9px 11px;\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-bg-elevated);\nborder: 1px solid var(--cb-border-subtle);\n}\n.cb-ui .cb-ring-card {\ndisplay: grid;\ngap: 12px;\nalign-content: start;\n}\n.cb-ui .cb-log-toolbar {\ndisplay: flex;\nalign-items: center;\njustify-content: space-between;\ngap: 10px;\nflex-wrap: wrap;\n}\n.cb-ui .cb-log-group {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nflex-wrap: wrap;\n}\n.cb-ui .cb-log-list {\nborder: 1px solid var(--cb-border);\nborder-radius: var(--cb-radius-md);\nbackground-color: var(--cb-bg-elevated);\noverflow: hidden;\n}\n.cb-ui .cb-log-entry {\nborder-bottom: 1px solid var(--cb-border-subtle);\n}\n.cb-ui .cb-log-entry:last-child {\nborder-bottom: none;\n}\n.cb-ui .cb-log-summary {\ncursor: pointer;\npadding: 9px 13px;\ndisplay: grid;\ngrid-template-columns: 10px 144px minmax(110px, 1fr) 72px minmax(96px, auto) minmax(0, auto) 16px;\nalign-items: center;\ngap: 10px;\nfont-size: 12.5px;\nmin-width: 0;\n}\n.cb-ui .cb-log-summary > * {\nmin-width: 0;\n}\n.cb-ui .cb-log-summary .cb-chip {\nmax-width: 180px;\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.cb-ui .cb-log-summary:hover {\nbackground-color: var(--cb-bg-well);\n}\n.cb-ui .cb-log-detail {\npadding: 0 13px 12px 33px;\ndisplay: grid;\ngap: 8px;\n}\n.cb-ui .cb-tier-legend {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nflex-wrap: wrap;\npadding: 8px 12px;\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-bg-elevated);\nborder: 1px solid var(--cb-border-subtle);\nfont-size: 12px;\ncolor: var(--cb-muted);\n}\n.cb-ui .cb-fb-block {\npadding: 13px 15px;\nborder-radius: var(--cb-radius-sm);\nbackground-color: var(--cb-bg-elevated);\nborder: 1px solid var(--cb-border-subtle);\ndisplay: grid;\ngap: 10px;\n}\n.cb-ui .cb-fb-block-title {\nmargin: 0;\nfont-size: 13px;\nfont-weight: 600;\ncolor: var(--cb-text);\n}\n@media (max-width: 900px) {\n.cb-ui .cb-log-summary {\ngrid-template-columns: 10px minmax(0, 1fr) minmax(0, auto) 16px;\n}\n.cb-ui .cb-log-col-hide-sm {\ndisplay: none;\n}\n}\n@media (max-width: 760px) {\n.cb-ui .cb-split-asymmetric {\ngrid-template-columns: minmax(0, 1fr);\n}\n}"
    let cbStyleRefs = 0
    function useScopedStyles() {
      React.useEffect(() => {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function' || typeof document.createElement !== 'function' || !document.head?.appendChild) return
        cbStyleRefs += 1
        let el = document.getElementById(CB_STYLE_ID)
        if (!el) {
          el = document.createElement('style')
          el.id = CB_STYLE_ID
          el.textContent = CB_CSS
          document.head.appendChild(el)
        } else if (el.textContent !== CB_CSS) {
          el.textContent = CB_CSS
        }
        // 将引用计数同步存入 DOM dataset，多实例或热重载并存时防止旧闭包误删共享 <style>
        if (el.dataset) el.dataset.cbRefs = String((Number(el.dataset.cbRefs) || 0) + 1)
        return () => {
          cbStyleRefs = Math.max(0, cbStyleRefs - 1)
          const node = document.getElementById(CB_STYLE_ID)
          if (node?.dataset) {
            const nextRefs = Math.max(0, (Number(node.dataset.cbRefs) || 1) - 1)
            node.dataset.cbRefs = String(nextRefs)
            if (nextRefs === 0) node.remove?.()
            return
          }
          if (cbStyleRefs === 0) document.getElementById(CB_STYLE_ID)?.remove?.()
        }
      }, [])
    }
    function Skeleton({ height = 16, width = '100%', style }) {
      return h('div', { 'aria-hidden': true, className: 'cb-skeleton', style: { height, width, ...style } })
    }
    function EmptyState({ icon = 'models', title, actionLabel, onAction }) {
      return h('div', { className: 'cb-empty' },
        h('span', { style: { display: 'inline-flex', opacity: .55 } }, h(Icon, { kind: icon, size: 20 })),
        h('span', { style: { fontSize: 12.5 } }, title),
        actionLabel && onAction ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: onAction }, actionLabel) : null)
    }
    // 复用功能开关行组件：收敛连接配置页的开关行结构
    function SwitchRow({ title, subtitle, hint, checked, disabled, switchLabel, onChange }) {
      return h('div', { className: 'cb-switch-row' },
        h('div', { style: switchTextStyle },
          h('strong', { style: switchTitleStyle }, title),
          h('span', { style: switchSubStyle }, subtitle)),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 } },
          hint ?? null,
          h(Switch, { checked, disabled, label: switchLabel ?? title, onChange })))
    }
    // 复用账号内联重命名表单组件：收敛当前账号卡与列表行的两份重复实现
    function InlineRename({ value, onChange, onSave, onCancel, placeholder, ariaLabel, saveLabel, cancelLabel, disabled, compact = false }) {
      const btnCls = compact ? 'cb-btn cb-btn-sm' : 'cb-btn'
      return h(React.Fragment, null,
        h('input', {
          type: 'text',
          className: 'cb-input',
          autoFocus: true,
          maxLength: 40,
          'aria-label': ariaLabel,
          value,
          onChange: (e) => onChange(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter') { e.preventDefault(); if (!disabled && value.trim()) onSave() }
            else if (e.key === 'Escape') onCancel()
          },
          placeholder,
          style: { width: 136, minHeight: compact ? 26 : 30, padding: '3px 8px', fontSize: 12 }
        }),
        h('button', { type: 'button', className: `${btnCls} cb-btn-primary`, disabled: disabled || !value.trim(), onClick: onSave }, saveLabel),
        h('button', { type: 'button', className: `${btnCls} cb-btn-ghost`, onClick: onCancel }, cancelLabel))
    }
    const Chip = React.memo(function Chip({ tone = 'plain', dot = false, children }) {
      const safeTone = ['ok', 'warn', 'danger', 'brand', 'plain'].includes(tone) ? tone : 'plain'
      return h('span', { className: `cb-chip cb-chip-${safeTone}` },
        dot ? h('span', { className: 'cb-chip-dot', 'aria-hidden': true }) : null,
        children)
    })
    function AvatarBadge({ name = '', tone = 'brand', small = false }) {
      const glyph = String(name || '?').trim().slice(0, 1).toUpperCase() || '?'
      const cls = `cb-avatar${small ? ' cb-avatar-sm' : ''}${tone === 'ok' ? ' cb-avatar-ok' : tone === 'warn' ? ' cb-avatar-warn' : ''}`
      return h('span', { className: cls, 'aria-hidden': true }, glyph)
    }
    function Chevron({ size = 12 }) {
      return h('span', { className: 'cb-chevron cb-caret', 'aria-hidden': true }, h(Icon, { kind: 'chevron', size }))
    }
    // iOS-style switch. The native checkbox stays inside so aria labels, keyboard
    // focus and render-tree assertions all keep working exactly as before.
    function Switch({ checked, disabled, onChange, label }) {
      const [focused, setFocused] = React.useState(false)
      return h('label', { style: { position: 'relative', display: 'inline-flex', width: 34, height: 20, flex: '0 0 auto', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? .45 : 1 } },
        h('input', {
          type: 'checkbox', checked: checked === true, disabled: disabled === true, 'aria-label': label,
          onFocus: () => setFocused(true),
          onBlur: () => setFocused(false),
          onChange: (event) => onChange(event.target.checked),
          style: { position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, cursor: 'inherit' }
        }),
        h('i', { style: { position: 'absolute', inset: 0, boxSizing: 'border-box', borderRadius: 999, border: `1px solid ${checked === true ? 'var(--cb-brand)' : 'var(--cb-border-strong)'}`, background: checked === true ? 'var(--cb-brand)' : 'var(--cb-bg-well)', transition: 'background .14s ease-out, border-color .14s ease-out', outline: focused ? '2px solid var(--cb-brand)' : 'none', outlineOffset: 2 } }),
        h('i', { style: { position: 'absolute', top: 3, left: 3, boxSizing: 'border-box', width: 14, height: 14, borderRadius: '50%', background: '#fff', border: '1px solid var(--cb-border-strong)', boxShadow: '0 1px 2px rgba(0,0,0,.18)', transform: checked === true ? 'translateX(14px)' : 'translateX(0)', transition: 'transform .14s ease-out' } }))
    }
    function Notice({ children }) {
      return h('p', { style: { margin: 0, color: 'var(--dsw-alias-label-secondary, inherit)', lineHeight: 1.5 } }, children)
    }
    // Long rule/background explanations used to be laid out as body text, which
    // buried the controls. They now sit behind a small inline info glyph placed
    // next to its own heading or switch: hover opens it, clicking pins it. The
    // body stays mounted and only `display` and `aria-expanded` flip, so
    // assistive technology and render-tree assertions still see the text, and a
    // touch device without hover can still open it by tapping.
    function Hint({ label, children }) {
      const [pinned, setPinned] = React.useState(false)
      const [hover, setHover] = React.useState(false)
      const [placement, setPlacement] = React.useState({ left: 12, top: 12, width: 320 })
      const anchor = React.useRef(null)
      const popoverRef = React.useRef(null)
      const leaveTimerRef = React.useRef(null)
      const hintId = typeof React.useId === 'function' ? React.useId() : undefined
      const open = pinned || hover
      React.useEffect(() => () => {
        if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
      }, [])
      const openHover = () => {
        if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
        setHover(true)
      }
      const closeHover = () => {
        if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current)
        leaveTimerRef.current = setTimeout(() => { leaveTimerRef.current = null; setHover(false) }, 120)
      }
      const measure = () => {
        const box = anchor.current?.getBoundingClientRect?.()
        const vw = Number(globalThis.innerWidth) || 1024
        const vh = Number(globalThis.innerHeight) || 768
        const width = Math.min(320, Math.max(200, vw - 24))
        const popHeight = Math.max(80, Number(popoverRef.current?.offsetHeight) || 160)
        if (!box) return { left: 12, top: 12, width }
        const left = Math.max(12, Math.min(Math.round(box.left), vw - width - 12))
        const below = Math.round(box.bottom) + 6
        const fits = below + popHeight + 12 <= vh
        return { left, top: fits ? below : Math.max(12, Math.round(box.top) - popHeight - 6), width }
      }
      const useIsoLayoutEffect = typeof document !== 'undefined' ? React.useLayoutEffect : React.useEffect
      useIsoLayoutEffect(() => { if (open) setPlacement(measure()) }, [open])
      React.useEffect(() => {
        if (!open || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
        const update = () => setPlacement(measure())
        window.addEventListener('resize', update, { passive: true })
        window.addEventListener('scroll', update, { capture: true, passive: true })
        return () => {
          window.removeEventListener('resize', update)
          window.removeEventListener('scroll', update, { capture: true })
        }
      }, [open])
      React.useEffect(() => {
        if (!open || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return
        // 无障碍可关闭浮层规范：无论是点击固定还是键盘聚焦/悬停展开，均支持按 Escape 关闭提示浮层
        const onKey = (e) => { if (e.key === 'Escape') { setPinned(false); setHover(false) } }
        const onDown = (e) => { if (pinned && anchor.current && !anchor.current.contains?.(e.target)) setPinned(false) }
        document.addEventListener('keydown', onKey)
        if (pinned) document.addEventListener('pointerdown', onDown)
        return () => {
          document.removeEventListener('keydown', onKey)
          if (pinned) document.removeEventListener('pointerdown', onDown)
        }
      }, [open, pinned])
      return h('span', {
        ref: anchor,
        style: { display: 'inline-flex', alignItems: 'center', position: 'relative', verticalAlign: 'middle' },
        onMouseEnter: openHover,
        onMouseLeave: closeHover
      },
        h('button', {
          type: 'button',
          className: 'cb-hint-btn',
          onClick: (e) => {
            e.preventDefault(); e.stopPropagation(); setPinned((value) => !value)
            if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
            setHover(false)
          },
          onFocus: openHover,
          onBlur: () => {
            if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
            setHover(false)
          },
          'aria-expanded': open ? 'true' : 'false',
          ...(hintId ? { 'aria-controls': hintId } : {}),
          'aria-label': label,
          title: label,
          // 柔和圆形信息图标：默认低调灰阶，悬停或固定展开时显现柔和底色与描边。
          style: { fontSize: 11, fontWeight: 600 }
        }, h(Icon, { kind: 'info', size: 13 })),
        h('div', {
          ref: popoverRef,
          ...(hintId ? { id: hintId } : {}),
          role: 'tooltip',
          style: { display: open ? 'block' : 'none', position: 'fixed', left: placement.left, top: placement.top,
            zIndex: 9999, width: placement.width, maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10,
            border: '1px solid var(--cb-border-strong)', background: 'var(--cb-bg-elevated)', color: 'var(--cb-text)',
            boxShadow: 'var(--cb-shadow-float)', fontSize: 12, lineHeight: 1.55 }
        }, h(Notice, null, children)))
    }

    const iconPaths = {
      brand: 'M8 9l3 3-3 3m5 0h3M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
      connection: 'M8 3v4m8-4v4M6 7h12v3a6 6 0 0 1-12 0V7m6 9v5',
      models: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
      accounts: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8m8 .13a4 4 0 0 1 0 7.75',
      usage: 'M4 20h16M7 16V9m5 7V4m5 12v-5',
      feedback: 'M21 11a8 8 0 0 1-8 8H7l-4 3V9a7 7 0 0 1 7-7h3a8 8 0 0 1 8 9ZM8 8h8M8 12h5',
      diagnostics: 'M8 3h8l4 4v14H4V3h4m8 0v5h4M8 12h8m-8 4h5',
      logs: 'M4 6h16M4 12h10M4 18h7',
      help: 'M12 17h.01M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
      chevron: 'm9 6 6 6-6 6',
      info: 'M12 16v-4m0-4h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
      check: 'M20 6 9 17l-5-5',
      alert: 'M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z',
      upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2'
    }
    // ---- 3. view components ----
    function Icon({ kind = 'connection', size = 18 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false }, h('path', { d: iconPaths[kind] || iconPaths.connection }))
    }
    // 统一外链安全组件：强制校验 https:// 协议并附带 noopener noreferrer，拦截 javascript:/data: 等危险协议
    function SafeExternalLink({ href, style, className, children }) {
      if (typeof href !== 'string' || !/^https:\/\//iu.test(href.trim())) {
        return h('span', { style, className }, children)
      }
      return h('a', { href: href.trim(), target: '_blank', rel: 'noopener noreferrer', style, className: className || 'cb-link' }, children)
    }
    function SectionHeading({ kind, children, hint, actions }) {
      return h('h3', { className: 'cb-card-hd' },
        h('span', { className: 'cb-card-hd-icon' }, h(Icon, { kind, size: 14 })), children, hint ?? null,
        actions ? h('span', { className: 'cb-card-hd-actions', style: { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8 } }, actions) : null)
    }
    function SettingsSection({ active, group, children, style, className, ...props }) {
      return h('section', { ...props, className: className || 'cb-section', hidden: active !== group, 'data-settings-group': group, style: { ...style, ...(active !== group ? { display: 'none' } : {}) } }, children)
    }
    function SettingsDetails({ active, group, ...props }) {
      return h('div', { hidden: active !== group, style: { display: active === group ? 'block' : 'none', minWidth: 0 } }, h('details', props))
    }
    function SettingsLauncher({ t, openPage, view }) {
      useScopedStyles()
      if (view === 'summary') return t('intro')
      return h('div', { className: 'cb-ui cb-card', style: { ...rowStyle, margin: 16, padding: '12px 14px', justifyContent: 'space-between' } },
        h('div', { style: { ...rowStyle, gap: 8 } },
          h('span', { className: 'cb-card-hd-icon' }, h(Icon, { kind: 'brand', size: 14 })),
          h('span', { style: { fontWeight: 500 } }, t('sidebarEntry')),
          h(Hint, { label: t('hintShow') }, t('pageEntryHint'))),
        h('button', { type: 'button', className: 'cb-btn cb-btn-primary cb-btn-sm', onClick: openPage }, t('openPage')))
    }

    function Segmented({ options, value, onChange, disabled, ariaLabel }) {
      return h('div', { role: 'group', 'aria-label': ariaLabel, className: 'cb-seg' },
        ...options.map((opt) => {
          const on = opt.value === value
          return h('button', {
            key: opt.value,
            type: 'button',
            className: opt.dotColor ? 'cb-seg-btn cb-seg-has-dot' : 'cb-seg-btn',
            style: opt.dotColor ? { '--cb-seg-dot': opt.dotColor } : undefined,
            disabled: disabled || opt.disabled,
            'aria-pressed': on,
            onClick: () => onChange(opt.value)
          }, opt.label)
        }))
    }
    const LogTimelineEntry = React.memo(function LogTimelineEntry({ entry, t, formatTime, guidance, onCopyNotice, onCopyFail }) {
      const [expanded, setExpanded] = React.useState(false)
      const rawJson = React.useMemo(() => expanded ? JSON.stringify(entry, null, 2) : '', [expanded, entry])
      const dotColor = entry.controlClass ? T_MUTED : entry.state === 'error' ? T_DANGER : T_OK
      return h('details', {
        className: 'cb-log-entry',
        onToggle: (e) => setExpanded(Boolean(e.currentTarget?.open))
      },
        h('summary', { className: 'cb-log-summary' },
          h('span', { style: { width: 7, height: 7, borderRadius: '50%', background: dotColor, justifySelf: 'center' } }),
          h('span', { className: 'cb-num cb-log-col-hide-sm', style: { color: T_MUTED, fontSize: 11.5, whiteSpace: 'nowrap' } }, entry.at ? formatTime(entry.at) : '—'),
          h('code', { className: 'cb-mono', style: { fontSize: 12, color: T_TEXT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, entry.model || t('unknown')),
          h('span', { className: 'cb-num cb-log-col-hide-sm', style: { color: T_MUTED, fontSize: 12, textAlign: 'right' } }, entry.durationMs !== undefined ? `${entry.durationMs}ms` : '—'),
          h('span', { className: 'cb-num cb-log-col-hide-sm', style: { color: T_MUTED, fontSize: 11.5, textAlign: 'right', whiteSpace: 'nowrap' } },
            (entry.inputTokens !== undefined || entry.outputTokens !== undefined)
              ? translate(t, 'usageTokensPair', { input: entry.inputTokens ?? 0, output: entry.outputTokens ?? 0 })
              : '—'),
          entry.controlClass === 'cancelled'
            ? h(Chip, { tone: 'plain' }, t('logCancelledChip'))
            : entry.errorCode
              ? h(Chip, { tone: 'warn', dot: true }, entry.errorCode)
              : h(Chip, { tone: 'ok', dot: true }, 'OK'),
          h(Chevron, { size: 12 })),
        expanded ? h('div', { className: 'cb-log-detail' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
            entry.errorCode && entry.controlClass !== 'cancelled' && guidance(entry.errorCode)
              ? h('span', { style: { fontSize: 12, color: T_MUTED, flex: 1, minWidth: 160 } }, guidance(entry.errorCode))
              : h('span', { style: { flex: 1 } }),
            h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: async () => { try { await copyText(rawJson); onCopyNotice() } catch { onCopyFail() } } }, t('logCopyEntry'))),
          h('pre', { className: 'cb-input cb-mono', style: { margin: 0, maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11.5, padding: '8px 10px' } }, rawJson)) : null)
    })
    // @locales-start:feedbackZh
    const feedbackZh = {
      // 由 locales/feedback.zh.json 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs
      "feedbackTierrequired": "必填",
      "feedbackTierrecommended": "最好填（可展开补充）",
      "feedbackTieroptional": "可选（可展开补充）",
      "feedbackLogSource": "日志与诊断（自动获取）",
      "feedbackAutoLoading": "正在自动读取当前区域日志，不影响填写问题…",
      "feedbackAutoReady": "已自动获取当前区域日志；生成时会再读取最新快照，不需要选择本地日志。",
      "feedbackReplaceLogs": "使用本地诊断 JSON 替换（可选）",
      "feedbackLocalNote": "仅接受插件导出的诊断 JSON，最大 4 MiB。不会合并到自动日志；替换前会检查内容及区域。普通对话导出或工具日志请放在文字补充附件中。",
      "feedbackLocalConfirm": "此旧日志未记录区域；我确认它来自当前所选区域。",
      "feedbackLocalPreview": "待替换的诊断记录数：",
      "feedbackApplyLocal": "应用本地日志替换",
      "feedbackLocalActive": "当前使用手动替换的本地日志，不会混入自动日志。",
      "feedbackUseAuto": "恢复自动获取日志",
      "feedbackLocalFailed": "无法读取此文件：请选择有效的插件诊断 JSON（最大 4 MiB），不接受凭据文件。原日志来源保持不变。",
      "feedbackLocalWrongRegion": "这份日志标记的区域与当前页面不一致，已拒绝替换。",
      "feedbackEventSearch": "搜索时间、模型、错误或诊断 ID",
      "feedbackShowAll": "显示成功、取消与其他记录",
      "feedbackNoEvents": "没有符合条件的诊断记录。",
      "feedbackLogTools": "日志工具：查看、导出与失败采集（可选）",
      "feedbackLogToolsNote": "这些工具操作当前区域正在运行的插件日志，不会修改导入的本地文件。",
      "feedbackTitle": "问题反馈与取证包",
      "feedbackIntro": "填写问题经过并附上错误前后的上下文截图，生成 ZIP 后自行保存。不会自动上传或发送消息；本页草稿只在当前页面内存中保留。",
      "feedbackPrivacy": "请先遮挡截图中的密钥、手机号、私人消息等内容。导出时会移除截图文件元数据并尝试遮盖常见文本密钥，但无法自动识别所有隐私，尤其是图片中的文字。不要上传登录二维码、验证码、恢复码或凭据文件。",
      "feedbackRefresh": "刷新自动日志",
      "feedbackEvent": "选择对应调用（请核对时间、模型和诊断 ID）",
      "feedbackEventNone": "手动填写诊断 ID / 无对应记录",
      "feedbackReady": "诊断快照已获取。其他调用仅为上下文，不会当作同一次故障。",
      "feedbackNoLogs": "未能读取诊断服务，可继续反馈；包内将注明证据缺失。",
      "feedbacktitle": "问题简述（至少 6 个字）",
      "feedbackoccurredAt": "问题发生时间（本地时间）",
      "feedbackdshVersion": "DSH 版本（在“关于”中查看；无法查看请写未知）",
      "feedbackmodel": "出错会话选择的模型与区域",
      "feedbacksessionId": "DSH 会话 ID（如果有）",
      "feedbackdiagnosticId": "报错中的 diagnostic-id（如果有）",
      "feedbackmissingReason": "缺少 ID 或其他材料的原因",
      "feedbacksteps": "复现步骤（从什么状态，做了什么）",
      "feedbackexpected": "预期结果",
      "feedbackactual": "实际结果（至少 5 个字）",
      "feedbackerrorText": "完整报错原文（无报错请注明；不要只写“失败”）",
      "feedbacktool": "涉及的工具/插件名称，以及是否已执行（不涉及请写无）",
      "feedbackcontext": "前后文补充：长历史/图片数量与来源、工作区、是否换模型或账号等；不要粘贴密钥",
      "feedbackfrequency": "出现频率及同样操作能否复现",
      "feedbacknetwork": "网络/代理使用情况（不知道请写未知，不要提供代理密码）",
      "feedbackworkaround": "已尝试的方法及其结果（可选）",
      "feedbackRequired": "红色圆点：必填，简述、实际结果和截图。黄色圆点：最好填；灰色圆点：可选，后两类留空也能生成。日志会自动获取，无需先选本地文件。",
      "feedbackReviewStep": "预览并生成反馈包",
      "feedbackScreenshots": "上下文截图（必需，1–6 张；错误位置及前后消息）",
      "feedbackScreenshotNote": "PNG / JPEG / WebP，每张原文件及转换后的 PNG 均不超过 5 MiB，合计不超过 20 MiB，单张不超过 1600 万像素。请在上传前自行打码。",
      "feedbackRemove": "移除",
      "feedbackImageFailed": "截图无效或超过限制。请裁剪、缩小或另存为 PNG/JPEG/WebP 后重新选择。",
      "feedbackAttachments": "追加已脱敏的 DSH 对话导出 / 工具日志（可选）",
      "feedbackAttachmentNote": "最多 3 个 txt/md/json/log 文本文件，合计 4 MiB。请仅选择相关片段；不得选择认证配置或凭据文件。它们不会被当作插件自动验证的事实。",
      "feedbackAttachmentFailed": "补充文件无效、不是 UTF-8 文本或超过限制，请重新选择。",
      "feedbackDetail": "附加此前主动采集的原始失败回复（可能包含私人内容）",
      "feedbackDetailNote": "默认只含普通诊断。不自动开启采集；如需原始回复，请在上方日志工具栏点击「采集下一次失败回复」后再安全复现。含图片请求的原始回复始终不采集。",
      "feedbackPrepare": "检查材料并预览反馈包",
      "feedbackBusy": "正在整理材料…",
      "feedbackInvalid": "请补全或检查：",
      "feedbackFailure": "反馈包生成失败；草稿仍保留。请检查材料大小后重试，或手动导出普通日志。",
      "feedbackPreview": "反馈包预览（用户补充与自动证据分开保存）",
      "feedbackGaps": "仍缺少的证据 / 注意事项",
      "feedbackConsent": "我已检查以下文本内容、全部截图及补充文件，确认可分享；自动脱敏不保证覆盖所有隐私。",
      "feedbackDownload": "生成并下载反馈 ZIP",
      "feedbackDownloaded": "已发起 ZIP 下载（保存位置由浏览器或 DSH 决定）。请确认文件已保存。",
      "feedbackNoMatch": "此诊断 ID 未匹配到当前区域日志；不会用其他记录替代。",
      "feedbackReadOnly": "运行配置尚未就绪，反馈仍可填写；自动配置证据可能缺失。",
      "feedbackPreviewNote": "下载使用此次预览时冻结的证据。修改描述、材料或采集选项会要求重新预览。截图与补充文件请逐一检查。",
      "feedbackFileList": "包内文件与 SHA-256 校验",
      "feedbackRegion": "反馈区域：",
      "feedbackDraftConfig": "有未保存的配置草稿。反馈包只记录运行配置，不会把草稿当成实际配置。",
      "feedbackGapBounded": "普通诊断仅保留有限近期调用，不是完整会话或全部历史。",
      "feedbackGapVersionMismatch": "配置页和运行端版本不同。",
      "feedbackGapStatusUnavailable": "运行状态不可读取，配置或版本信息可能缺失。",
      "feedbackGapNoMatch": "未找到完全匹配的诊断事件，其他调用只供参考。",
      "feedbackGapRecommended": "最好填写的材料未提供",
      "feedbackGapNoSession": "未提供 DSH 会话 ID。",
      "feedbackGapNoReport": "诊断服务不可用，没有采集到本次日志事实。",
      "feedbackGapStorage": "诊断日志存储异常",
      "feedbackGapNoSample": "未附原始 CLI 回复；必要时可在诊断日志中主动开启一次失败采集后安全复现，含图请求不采集原始回复。",
      "feedbackGapNoSupplements": "未附对话导出或额外工具/CLI 日志，现有材料未必能证明根因。",
      "feedbackGapActiveCalls": "取证时仍有请求在运行，其最终结果可能尚未记录。",
      "feedbackGapEventVersion": "所选故障记录与当前运行版本不同，不应假定使用同一版本代码。",
      "feedbackHeadingtitle": "问题",
      "feedbackHeadingoccurredAt": "发生时间（用户本地时间）",
      "feedbackHeadingdshVersion": "DSH 版本",
      "feedbackHeadingmodel": "用户确认的会话模型",
      "feedbackHeadingsessionId": "会话 ID",
      "feedbackHeadingdiagnosticId": "诊断 ID",
      "feedbackHeadingmissingReason": "缺失原因",
      "feedbackHeadingsteps": "复现步骤",
      "feedbackHeadingexpected": "预期",
      "feedbackHeadingactual": "实际",
      "feedbackHeadingerrorText": "完整报错",
      "feedbackHeadingtool": "相关工具和执行状态",
      "feedbackHeadingcontext": "上下文补充",
      "feedbackHeadingfrequency": "复现频率",
      "feedbackHeadingnetwork": "网络及代理情况",
      "feedbackHeadingworkaround": "已尝试的方法",
      "feedbackNotProvided": "未提供",
      "feedbackReportTitle": "CodeBuddy 问题反馈",
      "feedbackReportMeta": "报告",
      "feedbackReportLimitsTitle": "证据边界",
      "feedbackReportNoUpload": "本取证包完全在本地生成，不会自动上传。",
      "feedbackReportDisclaimer": "诊断事件仅按精确 ID 匹配，其他调用不能作为同一次故障的依据；取消与图片卸载属于控制事件，不一定代表产品故障。包内不采集登录凭据、账号备注、登录命令、代理配置或原始图片路径。文本脱敏能力有限，请在分享前逐一检查截图与补充材料；此报告不保证能独立定位根因或还原全部历史。"
    }
    // @locales-end:feedbackZh
    // @locales-start:feedbackEn
    const feedbackEn = {
      // 由 locales/feedback.en.json 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs
      "feedbackTierrequired": "Required",
      "feedbackTierrecommended": "Recommended (expand to add)",
      "feedbackTieroptional": "Optional (expand to add)",
      "feedbackLogSource": "Logs and diagnostics (automatic)",
      "feedbackAutoLoading": "Reading this region’s logs automatically. You can keep writing…",
      "feedbackAutoReady": "Current-region logs loaded automatically; a fresh snapshot is read at export. No local file is needed.",
      "feedbackReplaceLogs": "Replace with local diagnostic JSON (optional)",
      "feedbackLocalNote": "Plugin diagnostic exports only, up to 4 MiB. The replacement is validated and never merged with automatic logs. Add conversation exports or tool logs as text supplements instead.",
      "feedbackLocalConfirm": "This legacy file has no region metadata. I confirm it belongs to the selected region.",
      "feedbackLocalPreview": "Diagnostic entries ready to replace: ",
      "feedbackApplyLocal": "Apply local log replacement",
      "feedbackLocalActive": "Using manually replaced local logs; automatic logs are not mixed in.",
      "feedbackUseAuto": "Restore automatic logs",
      "feedbackLocalFailed": "Invalid plugin diagnostic JSON, credential file or size over 4 MiB. The previous log source is unchanged.",
      "feedbackLocalWrongRegion": "This log declares a different region; replacement was rejected.",
      "feedbackEventSearch": "Search time, model, error or diagnostic ID",
      "feedbackShowAll": "Show successes, cancellations and other records",
      "feedbackNoEvents": "No matching diagnostic records.",
      "feedbackLogTools": "Log tools: view, export and failure capture (optional)",
      "feedbackLogToolsNote": "These tools operate on the running region’s diagnostics, not on imported files.",
      "feedbackTitle": "Issue report and evidence bundle",
      "feedbackIntro": "Describe the issue and attach screenshots showing the error and surrounding messages. Download the ZIP and save it. Nothing is uploaded or messaged automatically. Drafts exist only in this page’s memory.",
      "feedbackPrivacy": "Mask secrets and private information in screenshots first. Screenshot metadata is removed and common text secrets are masked on a best-effort basis. Image pixels are not automatically redacted. Never attach login QR codes, verification or recovery codes, or credential files.",
      "feedbackRefresh": "Refresh automatic logs",
      "feedbackEvent": "Select the matching call (check time, model and ID)",
      "feedbackEventNone": "Enter diagnostic ID manually / no matching record",
      "feedbackReady": "Diagnostic snapshot loaded. Other calls are context only, not the same incident.",
      "feedbackNoLogs": "Diagnostics are unavailable. You can still report; the bundle will record the evidence gap.",
      "feedbacktitle": "Issue summary (at least 6 characters)",
      "feedbackoccurredAt": "When it happened (local time)",
      "feedbackdshVersion": "DSH version (About; enter unknown if unavailable)",
      "feedbackmodel": "Model and region selected in the failed conversation",
      "feedbacksessionId": "DSH session ID, if available",
      "feedbackdiagnosticId": "Diagnostic ID from the error, if available",
      "feedbackmissingReason": "Why an ID or other evidence is unavailable",
      "feedbacksteps": "Reproduction steps",
      "feedbackexpected": "Expected result",
      "feedbackactual": "Actual result (at least 5 characters)",
      "feedbackerrorText": "Full error text (state no error if none)",
      "feedbacktool": "Tool/plugin names and whether they already executed (or none)",
      "feedbackcontext": "Context: long history, image count and sources, workspace, model/account changes. Do not paste secrets.",
      "feedbackfrequency": "Frequency and reproducibility",
      "feedbacknetwork": "Network/proxy use (or unknown; no proxy passwords)",
      "feedbackworkaround": "Attempts and results (optional)",
      "feedbackRequired": "Red dot: required -- summary, actual result and screenshots. Yellow dot: recommended. Grey dot: optional. Only required fields block export. Logs are collected automatically.",
      "feedbackReviewStep": "Review and create the bundle",
      "feedbackScreenshots": "Context screenshots (required, 1–6)",
      "feedbackScreenshotNote": "PNG/JPEG/WebP. Each source and converted PNG: at most 5 MiB; total: 20 MiB; at most 16 million pixels per image. Mask private pixels before attaching.",
      "feedbackRemove": "Remove",
      "feedbackImageFailed": "Invalid or oversized image. Resize/crop or save as PNG/JPEG/WebP and select again.",
      "feedbackAttachments": "Attach redacted DSH conversation exports / tool logs (optional)",
      "feedbackAttachmentNote": "Up to 3 UTF-8 txt/md/json/log files, 4 MiB total. Related excerpts only; no credential files. These are user-supplied evidence, not automatically verified facts.",
      "feedbackAttachmentFailed": "Invalid, oversized or non-UTF-8 text attachment. Please select again.",
      "feedbackDetail": "Include previously captured raw failure replies (may contain private content)",
      "feedbackDetailNote": "Basic diagnostics only by default. Capture is never enabled automatically. Use the “Capture next failed reply” button in the Logs toolbar above before a safe reproduction if needed. Raw replies for image requests remain excluded.",
      "feedbackPrepare": "Check materials and preview bundle",
      "feedbackBusy": "Preparing evidence…",
      "feedbackInvalid": "Complete or check: ",
      "feedbackFailure": "Could not create the bundle. Your draft remains. Check sizes and retry, or export basic logs.",
      "feedbackPreview": "Bundle preview (user descriptions and automatic evidence are separated)",
      "feedbackGaps": "Evidence gaps / limitations",
      "feedbackConsent": "I reviewed all text, screenshots and supplements and agree to share them. Automatic redaction may miss private content.",
      "feedbackDownload": "Create and download feedback ZIP",
      "feedbackDownloaded": "ZIP download requested; the browser or DSH controls where it is saved. Confirm it was saved.",
      "feedbackNoMatch": "This ID is not in this region’s logs. Other calls will not be substituted.",
      "feedbackReadOnly": "Runtime configuration is not ready. You can still report; configuration evidence may be missing.",
      "feedbackPreviewNote": "The download uses the evidence frozen for this preview. Editing the description, materials or capture option requires a new preview. Inspect all screenshots and supplements.",
      "feedbackFileList": "Included files and SHA-256 checksums",
      "feedbackRegion": "Report region: ",
      "feedbackDraftConfig": "Unsaved configuration draft exists. The bundle records the runtime configuration, not the draft.",
      "feedbackGapBounded": "Basic diagnostics retain only bounded recent calls, not the full conversation or history.",
      "feedbackGapVersionMismatch": "Settings UI and runtime versions differ.",
      "feedbackGapStatusUnavailable": "Runtime status was unavailable; configuration and version facts may be incomplete.",
      "feedbackGapNoMatch": "No matching diagnostic event. Nearby calls are context only; do not infer a matching request from their order.",
      "feedbackGapRecommended": "Recommended evidence not provided:",
      "feedbackGapNoSession": "DSH session ID not provided.",
      "feedbackGapNoReport": "Diagnostic service was unavailable; no diagnostic facts were collected.",
      "feedbackGapStorage": "Diagnostic storage error:",
      "feedbackGapNoSample": "Raw CLI reply not included. Enable existing one-failure capture before a safe reproduction only if needed; image replies are excluded.",
      "feedbackGapNoSupplements": "No DSH conversation export or additional tool/CLI log was supplied. Screenshots and the user description may not prove a root cause.",
      "feedbackGapActiveCalls": "There were active requests during collection; their final results may not yet be recorded.",
      "feedbackGapEventVersion": "Selected event and current runtime versions differ; do not assume they used the same code.",
      "feedbackHeadingtitle": "Issue",
      "feedbackHeadingoccurredAt": "Local time",
      "feedbackHeadingdshVersion": "Version",
      "feedbackHeadingmodel": "Model",
      "feedbackHeadingsessionId": "Session",
      "feedbackHeadingdiagnosticId": "Diagnostic",
      "feedbackHeadingmissingReason": "Missing evidence",
      "feedbackHeadingsteps": "Steps",
      "feedbackHeadingexpected": "Expected",
      "feedbackHeadingactual": "Actual",
      "feedbackHeadingerrorText": "Error",
      "feedbackHeadingtool": "Tools",
      "feedbackHeadingcontext": "Context",
      "feedbackHeadingfrequency": "Frequency",
      "feedbackHeadingnetwork": "Network",
      "feedbackHeadingworkaround": "Attempts",
      "feedbackNotProvided": "Not provided",
      "feedbackReportTitle": "Issue report",
      "feedbackReportMeta": "Report",
      "feedbackReportLimitsTitle": "Evidence limits",
      "feedbackReportNoUpload": "This bundle is created locally; nothing is automatically uploaded.",
      "feedbackReportDisclaimer": "The diagnostic event is matched only by the exact ID. Other calls are not proof of the same failure. Cancellation and image offload are control events, not necessarily product failures. No login credentials, account labels, login commands, proxy configuration or original image paths are read. Text redaction is limited; inspect every file and screenshot before sharing. Screenshot pixels and manually supplied conversation exports may contain private content. This report does not guarantee a root cause or a complete historical record."
    }
    // @locales-end:feedbackEn
    // Self-contained browser helpers: no filesystem scan, model request or external upload.
    function createFeedbackKit() {
      const encoder = new TextEncoder()
      const MAX_ARCHIVE = 32 * 1024 * 1024
      const textKeys = ['title', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'missingReason', 'steps', 'expected', 'actual', 'errorText', 'tool', 'context', 'frequency', 'network', 'workaround']
      const limits = { title: 160, context: 16000, steps: 8000, expected: 4000, actual: 8000, errorText: 16000 }
      const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu
      const clean = (v, max = 2000) => typeof v === 'string' ? v.slice(0, max) : ''
      function inspectImage(bytes, type) {
        // Bound decoded dimensions before asking the browser to allocate a bitmap.
        let width, height
        const text = (at, length) => String.fromCharCode(...bytes.subarray(at, at + length))
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        if (type === 'image/png' && bytes.length >= 24 && bytes[0] === 137 && text(1, 7) === 'PNG\r\n\x1a\n' && text(12, 4) === 'IHDR') {
          width = view.getUint32(16); height = view.getUint32(20)
        } else if (type === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216) {
          let at = 2
          while (at + 3 < bytes.length) {
            if (bytes[at++] !== 255) throw Error('jpeg marker')
            while (bytes[at] === 255) at++
            const marker = bytes[at++]
            if (marker === 217 || marker === 218) break
            if (marker === 1 || marker >= 208 && marker <= 215) continue
            if (at + 2 > bytes.length) break
            const length = view.getUint16(at)
            if (length < 2 || at + length > bytes.length) throw Error('jpeg segment')
            if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 8) {
              height = view.getUint16(at + 3); width = view.getUint16(at + 5); break
            }
            at += length
          }
        } else if (type === 'image/webp' && bytes.length >= 30 && text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
          const chunk = text(12, 4)
          if (chunk === 'VP8X') {
            width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16); height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16)
          } else if (chunk === 'VP8L' && bytes[20] === 47) {
            width = 1 + bytes[21] + ((bytes[22] & 63) << 8); height = 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 15) << 10)
          } else if (chunk === 'VP8 ' && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) {
            width = view.getUint16(26, true) & 16383; height = view.getUint16(28, true) & 16383
          }
        }
        if (!(width > 0 && height > 0) || width * height > 16000000 || Math.max(width, height) > 8192) throw Error('image dimensions or format')
        return { width, height }
      }
      // 由 lib/shared/redact.js 生成，请勿手改；改脱敏规则请编辑该模块后运行 npm run build:client

      const PEM_BEGIN_RE = /^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/u
      const PEM_END_RE = /^-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----/u
      function redactPemPrivateKeys(text, { allowUnclosed = true, unclosedPlaceholder = '[REDACTED_PRIVATE_KEY]' } = {}) {
        if (typeof text !== 'string' || !text.includes('PRIVATE KEY')) return text
        const findNextPrivateBegin = (fromIndex) => {
          let scan = fromIndex
          while (scan < text.length) {
            const idx = text.indexOf('-----BEGIN ', scan)
            if (idx === -1) return null
            const mBegin = PEM_BEGIN_RE.exec(text.slice(idx, idx + 72))
            if (mBegin) return { index: idx, length: mBegin[0].length }
            scan = idx + 11
          }
          return null
        }
        const parts = []
        let cursor = 0
        let firstBeginHandled = false
        while (cursor < text.length) {
          const nextBegin = findNextPrivateBegin(cursor)
          const limit = nextBegin ? nextBegin.index : text.length
          if (allowUnclosed) {
            let searchEndFrom = cursor
            while (searchEndFrom < limit) {
              const endIdx = text.indexOf('-----END ', searchEndFrom)
              if (endIdx === -1 || endIdx >= limit) break
              const mEnd = PEM_END_RE.exec(text.slice(endIdx, endIdx + 70))
              if (mEnd) {
                parts.push('[REDACTED_PRIVATE_KEY]')
                cursor = endIdx + mEnd[0].length
                firstBeginHandled = true
                searchEndFrom = cursor
                continue
              }
              searchEndFrom = endIdx + 9
            }
          }
          if (!nextBegin) {
            parts.push(text.slice(cursor))
            break
          }
          parts.push(text.slice(cursor, nextBegin.index))
          let searchFrom = nextBegin.index + nextBegin.length
          let matchedEndAfter = -1
          while (searchFrom < text.length) {
            const endIdx = text.indexOf('-----END ', searchFrom)
            if (endIdx === -1) break
            const mEnd = PEM_END_RE.exec(text.slice(endIdx, endIdx + 70))
            if (mEnd) {
              matchedEndAfter = endIdx + mEnd[0].length
              break
            }
            searchFrom = endIdx + 9
          }
          if (matchedEndAfter !== -1) {
            parts.push('[REDACTED_PRIVATE_KEY]')
            cursor = matchedEndAfter
            firstBeginHandled = true
          } else if (allowUnclosed) {
            parts.push(unclosedPlaceholder)
            cursor = text.length
            firstBeginHandled = true
          } else {
            parts.push(text.slice(nextBegin.index))
            cursor = text.length
            break
          }
        }
        return firstBeginHandled || parts.length > 1 ? parts.join('') : text
      }
      const DATA_URI_RE = /data:[a-z0-9.+-]{1,32}\/[a-z0-9.+-]{1,64}(?:;[a-z0-9._-]{1,32}=[a-z0-9._+-]{1,64}){0,4};base64,[A-Za-z0-9+/]+(?:\r?\n[A-Za-z0-9+/]+)*={0,2}/giu
      const CLOUD_KEY_RE = /\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AKID[A-Za-z0-9]{24,}|LTAI[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[0-9]-[A-Za-z0-9-]{10,}|gl(?:pat|dt|rt)-[A-Za-z0-9_-]{16,}|(?:hf|npm|gsk|pplx|r8|sbp|ntn)_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|xai-[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9]{16,}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9_-]{16,}|ya29\.[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|PMAK-[A-Za-z0-9-]{20,}|lin_api_[A-Za-z0-9]{20,}|do[po]_v1_[a-f0-9]{32,}|dapi[a-f0-9]{32})\b/gu
      const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu
      const URL_CRED_RE = /\b((?:https?|socks5h?|socks4a?|ftp|wss?):\/\/)([^/\s:@"'<>]{1,128}(?::[^/\s@"'<>]{1,256})?)@/giu
      const QUERY_SECRET_RE = /([?&](?:access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|token|secret|password|passwd|auth|signature|sig|cookie|session(?:[_-]?id)?|sid|xsrf[_-]?token|csrf[_-]?token)=)[^&\s"'<>]+/giu
      const AUTH_HEADER_KV_RE = /((?:\\?["']?(?:proxy[_-]?authorization|authorization)\\?["']?)\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|(?:\\?"|\\?'|")?\[REDACTED)(?:[A-Za-z][A-Za-z0-9._-]{0,23}[ \t]+)(?:[A-Za-z0-9_.-]+=(?:"[^"\r\n]*"|(?:[^\s,"'}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+)|(?:[^\s,;"'}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+)(?:[ \t]*,[ \t]*[A-Za-z0-9_.-]+=(?:"[^"\r\n]*"|(?:[^\s,"'}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+))*/giu
      const COOKIE_HEADER_RE = /((?:\\?["']?(?:set-cookie|x-cookie|cookie)\\?["']?)[ \t]*:[ \t]*)(?!(?:\\?"|\\?'|")?\[REDACTED\](?:\\?"|\\?'|")?(?=[ \t]*(?:[,}]|\r?\n|$)))(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|[^\s\r\n}][^\r\n}]*)/giu
      const COOKIE_EQ_RE = /((?<![?&A-Za-z0-9_-])(?:\\?["']?(?:set-cookie|x-cookie|cookie)\\?["']?)[ \t]*=[ \t]*)(?!(?:\\?"|\\?'|")?\[REDACTED\](?:\\?"|\\?'|")?(?=[ \t]*(?:[,&}]|\s|$)))(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|[^\s,;"'}\[\]]+(?:[ \t]*;[ \t]*[^\r\n}]*)?)/giu
      const KV_SECRET_RE = /((?:\\?["']?(?:access[_-]?token|refresh[_-]?token|auth[_-]?token|csrf[_-]?token|xsrf[_-]?token|api[_-]?key|apikey|x-refresh-token|x-access-token|x-api-key|x-auth-token|x-csrf-token|x-xsrf-token|x-cookie|x-token|proxy[_-]?authorization|authorization|set-cookie|cookie|client[_-]?secret|private[_-]?key|session[_-]?token|session[_-]?id|sessionid|jsessionid|phpsessid|connect\.sid|id[_-]?token|password|secret)\\?["']?)\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|(?:\\?"|\\?'|")?\[REDACTED)(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|(?:[^\s,;"'}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+)/giu
      const BARE_TOKEN_KV_RE = /((?<![A-Za-z0-9_-])\\?["']?token\\?["']?\s*[:=]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\]|(?:\\?"|\\?'|")?\[REDACTED)(?:\\"(?:[^"\\\r\n]|\\(?!").)*(?:\\"|\\?(?=\r?\n|$))|"(?:[^"\\\r\n]|\\.)*(?:"|\\?(?=\r?\n|$))|'(?:[^'\\\r\n]|\\.)*(?:'|\\?(?=\r?\n|$))|(?:[^\s,;"'&}\[\]]|\[REDACTED(?:_[A-Z0-9_]+)?\])+)/giu
      const SAFE_BARE_TOKEN_LITERALS = new Set(['null', 'true', 'false', 'undefined', 'none', 'missing', 'expired', 'invalid', 'empty'])
      const formatRedactedKv = (match, prefix) => (match.slice(prefix.length).startsWith('\\"') ? `${prefix}\\"[REDACTED]\\"` : `${prefix}"[REDACTED]"`)
      const PREFIX_KEY_8_RE = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/gu
      const PREFIX_KEY_12_RE = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}/gu
      const BEARER_STRICT_RE = /\bBearer\s+[A-Za-z0-9._~:+/=-]{8,}/giu
      const BEARER_LOOSE_RE = /\b(Bearer\s+)[A-Za-z0-9._~:+/-]+=*/giu
      const BASIC_STRICT_RE = /\bBasic\s+[A-Za-z0-9+/]{8,}={0,2}/giu
      const BASIC_LOOSE_RE = /\b(Basic\s+)[A-Za-z0-9+/]+=*/giu
      function redactCommonSecrets(text, { mode = 'sample' } = {}) {
        if (typeof text !== 'string' || !text) return text
        let output = text
        if (output.includes('PRIVATE KEY')) {
          output = redactPemPrivateKeys(output, { allowUnclosed: true })
        }
        if (mode === 'audit') {
          output = output
            .replace(PREFIX_KEY_8_RE, '[REDACTED_KEY]')
            .replace(CLOUD_KEY_RE, '[REDACTED_KEY]')
            .replace(BEARER_STRICT_RE, 'Bearer [REDACTED]')
            .replace(BASIC_STRICT_RE, 'Basic [REDACTED]')
        } else {
          output = output
            .replace(BEARER_LOOSE_RE, '$1[REDACTED]')
            .replace(BASIC_LOOSE_RE, '$1[REDACTED]')
            .replace(PREFIX_KEY_12_RE, '[REDACTED_KEY]')
            .replace(CLOUD_KEY_RE, '[REDACTED_KEY]')
        }
        if (output.includes('eyJ')) output = output.replace(JWT_RE, '[REDACTED_JWT]')
        if (output.includes('://')) output = output.replace(URL_CRED_RE, '$1[REDACTED]@')
        if (output.includes('=') && (output.includes('?') || output.includes('&'))) {
          output = output.replace(QUERY_SECRET_RE, '$1[REDACTED]')
        }
        if (/;base64,/iu.test(output)) output = output.replace(DATA_URI_RE, '[REDACTED_DATA_URI]')
        return output
          .replace(AUTH_HEADER_KV_RE, formatRedactedKv)
          .replace(COOKIE_HEADER_RE, formatRedactedKv)
          .replace(COOKIE_EQ_RE, formatRedactedKv)
          .replace(KV_SECRET_RE, formatRedactedKv)
          .replace(BARE_TOKEN_KV_RE, (match, prefix) => {
            const value = match.slice(prefix.length)
            const unquoted = value.replace(/^(?:\\?"|\\?')|(?:\\?"|\\?')$/gu, '')
            if (!unquoted || /^\d+$/u.test(unquoted) || /^\[REDACTED(?:_[A-Z0-9_]+)?\]$/u.test(unquoted)) return match
            if (value === unquoted && SAFE_BARE_TOKEN_LITERALS.has(unquoted.toLowerCase())) return match
            if (mode === 'audit' && value === unquoted && /^[A-Za-z0-9+/]{64,}={0,2}$/u.test(unquoted)) return match
            if (!(/[A-Za-z_\-./+=~!@#$%^&*]/u.test(unquoted) || unquoted.length >= 8)) return match
            return formatRedactedKv(match, prefix)
          })
      }
      function redact(text) {
        if (typeof text !== 'string' || !text) return ''
        let out = redactPemPrivateKeys(text, { allowUnclosed: true, unclosedPlaceholder: '[REDACTED_TRUNCATED_PRIVATE_KEY]' })
        out = redactCommonSecrets(out, { mode: 'sample' })
        // 复用 10-helpers.js 的 redactUserPath() 单一实现，脱敏本机用户目录中的操作系统用户名
        return redactUserPath(out)
      }
      const redactObject = value => typeof value === 'string' ? redact(value) : Array.isArray(value) ? value.map(redactObject) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactObject(item)])) : value
      const strings = (obj, keys, max = 128) => Object.fromEntries(keys.filter(k => typeof obj?.[k] === 'string').map(k => [k, clean(obj[k], max)]))
      function facts(obj) {
        if (!obj || typeof obj !== 'object') return {}
        // Only numbers, booleans and named diagnostic labels; never copy arbitrary nested strings.
        const labels = new Set(['channel', 'exitSignal', 'requestLimitStage', 'streamReason', 'streamPhase', 'parseStage', 'lastFrameClass', 'terminationInitiator', 'structuredOutputType', 'finalSubtypeClass', 'noticeClass', 'noticeSource', 'outputMode', 'inputType', 'valueType', 'textType', 'toolCallsType', 'reason'])
        const result = {}
        const numbers = new Set(('messageCount toolCount trimmedToolMessages trimmedChars promptBytes systemBytes messagesBytes toolsBytes schemaBytes envelopeOverheadBytes cliInputBytes requestLimitBytes requestActualBytes requestBytes streamInputBytes timeoutMs totalFrames imageCount offloadedImageCount imageBytes imageBase64Bytes inlineImageDataUriCount inlineImageDataUriChars stdoutBytes stderrBytes durationMs frameIndex frameCount frameBytes initCount resultCount exitCode characters bytes completeContainers validProtocolCandidates ignoredContainers duplicateProtocolCandidates openContainerDepth finalResultCount elapsedMs firstByteMs firstFrameMs lastFrameMs').split(' '))
        const flags = new Set(('firstFinalSeen closeObserved deadlineReached tailFrame resultTypePresent hasText hasToolCalls hasStructuredOutput resultTypeValid containerSummariesTruncated scanIncomplete scanBroken insideString incompleteTailIgnored').split(' '))
        for (const [key, value] of Object.entries(obj)) {
          if (numbers.has(key) && Number.isSafeInteger(value) && value >= 0) result[key] = value
          if (key === 'exitCode' && Number.isSafeInteger(value) && value >= -2147483648 && value <= 4294967295) result[key] = value
          if (flags.has(key) && typeof value === 'boolean') result[key] = value
          if (labels.has(key) && typeof value === 'string') result[key] = clean(value, 128).replace(/[^a-zA-Z0-9_.:/ -]/gu, '_')
        }
        if (Array.isArray(obj.normalizations)) result.normalizations = obj.normalizations.slice(0, 16).filter(x => typeof x === 'string').map(x => clean(x, 128).replace(/[^a-zA-Z0-9_.:/ -]/gu, '_'))
        if (Array.isArray(obj.containerSummaries)) result.containerSummaries = obj.containerSummaries.slice(0, 12).map(facts)
        return result
      }
      function logs(report, detailed) {
        const entries = (Array.isArray(report?.entries) ? report.entries : []).slice(-100).map(entry => {
          const result = { ...strings(entry, ['state', 'model', 'effort', 'errorCode', 'cliVersion', 'pluginVersion', 'controlClass']), diagnostics: facts(entry.diagnostics), processDiagnostics: facts(entry.processDiagnostics), responseDiagnostics: facts(entry.responseDiagnostics) }
          if (uuid.test(entry.id)) result.id = entry.id
          if (uuid.test(entry.accountId)) result.accountId = entry.accountId
          for (const key of ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls', 'offloadImages', 'offloadImagesRequested', 'historyOffloadedImages']) if (Number.isSafeInteger(entry[key]) && entry[key] >= 0) result[key] = entry[key]
          for (const key of ['imageRequest', 'captureAttempted', 'sampleAvailable', 'cancelled']) if (typeof entry[key] === 'boolean') result[key] = entry[key]
          if (detailed && entry.imageRequest !== true && entry.state === 'error' && typeof entry.sample?.head === 'string') result.sample = { ...strings(entry.sample, ['head', 'tail'], 262144), truncated: entry.sample.truncated === true, originalBytes: Number.isSafeInteger(entry.sample.originalBytes) ? entry.sample.originalBytes : null }
          return result
        })
        return { schemaVersion: 1, ...strings(report, ['pluginVersion', 'storageError']), exportedAt: Number.isSafeInteger(report?.exportedAt) ? report.exportedAt : null, environment: strings(report?.environment, ['platform', 'arch', 'nodeVersion']), entries }
      }
      function validate(form, pictures) {
        for (const [key, minimum] of Object.entries({ title: 6, actual: 5 })) if ((form[key] || '').trim().length < minimum) return key
        if (!pictures.length || pictures.length > 6) return 'screenshots'
        if (pictures.some(x => !(x.bytes instanceof Uint8Array) || x.bytes.length > 5 * 1024 * 1024) || pictures.reduce((sum, x) => sum + x.bytes.length, 0) > 20 * 1024 * 1024) return 'screenshots'
        return null
      }
      function importLogs(text, region) {
        if (encoder.encode(text).length > 4 * 1024 * 1024) throw Error('log-size')
        const data = JSON.parse(text)
        if (data?.schemaVersion !== 1 || !Array.isArray(data.entries) || data.entries.length > 100 || data.entries.some(x => !x || Array.isArray(x) || typeof x !== 'object' || !uuid.test(x.id))) throw Error('log-shape')
        if (new Set(data.entries.map(x => x.id.toLowerCase())).size !== data.entries.length) throw Error('log-duplicate-id')
        if (data.region !== undefined && data.region !== region || data.provider !== undefined && data.provider !== 'codebuddy-cli-' + region) throw Error('log-region')
        return { report: logs(data, true), regionVerified: data.region === region || data.provider === 'codebuddy-cli-' + region }
      }
      function safeStatus(status, config) {
        return { ...strings(status, ['provider', 'pluginVersion', 'responseMode', 'model', 'effort']),
          timeoutMs: Number.isSafeInteger(status?.timeoutMs) ? status.timeoutMs : null,
          activeCalls: Number.isSafeInteger(status?.activeCalls) ? status.activeCalls : null,
          cliCheck: { ...strings(status?.cliCheck, ['state', 'version', 'code']), checkedAt: Number.isSafeInteger(status?.cliCheck?.checkedAt) ? status.cliCheck.checkedAt : null },
          configuration: { ...strings(config, ['model', 'effort']), explicitCliPath: !!config?.cliPath, explicitConfigDirectory: !!config?.configDir, timeoutMs: Number.isSafeInteger(config?.timeoutMs) ? config.timeoutMs : null },
          accounts: { independentAccountSelected: !!status?.accounts?.selectedId, count: Array.isArray(status?.accounts?.accounts) ? status.accounts.accounts.length : null, supported: status?.accounts?.supported === true },
          catalog: { ...strings(status?.catalog, ['state']), modelCount: Array.isArray(status?.catalog?.models) ? status.catalog.models.length : null } }
      }
      const CRC32_TABLE = (() => {
        const table = new Uint32Array(256)
        for (let i = 0; i < 256; i += 1) {
          let c = i
          for (let j = 0; j < 8; j += 1) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
          table[i] = c >>> 0
        }
        return table
      })()
      async function archive(files) {
        const chunks = [], central = []
        let offset = 0, centralBytes = 0
        const crc = (bytes) => {
          let n = 0xffffffff
          for (let i = 0; i < bytes.length; i += 1) n = (n >>> 8) ^ CRC32_TABLE[(n ^ bytes[i]) & 0xff]
          return (n ^ 0xffffffff) >>> 0
        }
        for (const file of files) {
          if (!/^[a-zA-Z0-9_./-]+$/u.test(file.name) || file.name.includes('..') || file.name.startsWith('/')) throw Error('unsafe archive path')
          const name = encoder.encode(file.name), bytes = typeof file.data === 'string' ? encoder.encode(file.data) : file.data
          const checksum = crc(bytes), local = new Uint8Array(30 + name.length), a = new DataView(local.buffer)
          a.setUint32(0, 0x04034b50, true); a.setUint16(4, 20, true); a.setUint16(6, 0x800, true); a.setUint16(12, 33, true)
          a.setUint32(14, checksum, true); a.setUint32(18, bytes.length, true); a.setUint32(22, bytes.length, true); a.setUint16(26, name.length, true); local.set(name, 30)
          const dir = new Uint8Array(46 + name.length), b = new DataView(dir.buffer)
          b.setUint32(0, 0x02014b50, true); b.setUint16(4, 20, true); b.setUint16(6, 20, true); b.setUint16(8, 0x800, true); b.setUint16(14, 33, true)
          b.setUint32(16, checksum, true); b.setUint32(20, bytes.length, true); b.setUint32(24, bytes.length, true); b.setUint16(28, name.length, true); b.setUint32(42, offset, true); dir.set(name, 46)
          chunks.push(local, bytes); central.push(dir); offset += local.length + bytes.length; centralBytes += dir.length
          if (offset + centralBytes > MAX_ARCHIVE) throw Error('archive too large')
        }
        const end = new Uint8Array(22), d = new DataView(end.buffer)
        d.setUint32(0, 0x06054b50, true); d.setUint16(8, files.length, true); d.setUint16(10, files.length, true); d.setUint32(12, centralBytes, true); d.setUint32(16, offset, true)
        return new Blob([...chunks, ...central, end], { type: 'application/zip' })
      }
      // 非安全上下文（如局域网 HTTP）下 crypto.randomUUID / crypto.subtle 不可用时的纯 JS 降级实现
      function safeRandomId() {
        if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
        if (typeof globalThis.crypto?.getRandomValues === 'function') {
          const b = new Uint8Array(16)
          globalThis.crypto.getRandomValues(b)
          b[6] = (b[6] & 0x0f) | 0x40
          b[8] = (b[8] & 0x3f) | 0x80
          const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
          return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
        }
        return `fb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
      }
      function sha256HexFallback(bytes) {
        const K = [
          0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
          0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
          0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
          0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
          0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
          0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
          0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
          0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
        ]
        const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
        const len = bytes.length
        const bitLenHi = Math.floor((len * 8) / 0x100000000)
        const bitLenLo = (len * 8) >>> 0
        const paddedLen = Math.ceil((len + 9) / 64) * 64
        const buf = new Uint8Array(paddedLen)
        buf.set(bytes)
        buf[len] = 0x80
        const view = new DataView(buf.buffer)
        view.setUint32(paddedLen - 8, bitLenHi, false)
        view.setUint32(paddedLen - 4, bitLenLo, false)
        const w = new Uint32Array(64)
        const rotr = (x, n) => (x >>> n) | (x << (32 - n))
        for (let off = 0; off < paddedLen; off += 64) {
          for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4, false)
          for (let i = 16; i < 64; i += 1) {
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
          }
          let [a, b, c, d, e, f, g, hh] = H
          for (let i = 0; i < 64; i += 1) {
            const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
            const ch = (e & f) ^ ((~e) & g)
            const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0
            const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
            const maj = (a & b) ^ (a & c) ^ (b & c)
            const t2 = (S0 + maj) >>> 0
            hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0
          }
          H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0
          H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + hh) >>> 0
        }
        return H.map((x) => x.toString(16).padStart(8, '0')).join('')
      }
      async function sha256Hex(bytes) {
        if (typeof globalThis.crypto?.subtle?.digest === 'function') {
          const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes)
          return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
        }
        return sha256HexFallback(bytes)
      }
      async function prepare({ form, pictures, report, region, status, config, browser, detailed = false, attachments = [], logSource = 'automatic', localRegionConfirmed = false, logRegionEvidence = 'none' }) {
        const invalid = validate(form, pictures)
        if (invalid) throw Error(invalid)
        if (!['cn', 'intl'].includes(region)) throw Error('region')
        const user = Object.fromEntries(textKeys.map(key => [key, clean(form[key], limits[key] || 2000).trim()]))
        const diagnostics = logs(report, false)
        const target = user.diagnosticId ? diagnostics.entries.find(x => x.id?.toLowerCase() === user.diagnosticId.toLowerCase()) : null
        if (detailed && target) {
          const captured = logs(report, true).entries.find(x => x.id?.toLowerCase() === user.diagnosticId.toLowerCase())
          if (captured?.sample) target.sample = captured.sample
        }
        const gapPair = (key, extra = '') => extra ? `${feedbackZh[key]} / ${feedbackEn[key]} ${extra}` : `${feedbackZh[key]} ${feedbackEn[key]}`
        const gaps = [gapPair('feedbackGapBounded')]
        if (status?.pluginVersion && status.pluginVersion !== PLUGIN_VERSION) gaps.push(gapPair('feedbackGapVersionMismatch'))
        if (!status) gaps.push(gapPair('feedbackGapStatusUnavailable'))
        if (!target) gaps.push(gapPair('feedbackGapNoMatch'))
        for (const key of ['steps', 'errorText', 'occurredAt', 'dshVersion', 'model']) if (!user[key]) gaps.push(gapPair('feedbackGapRecommended', key))
        if (!user.sessionId) gaps.push(gapPair('feedbackGapNoSession'))
        if (!report) gaps.push(gapPair('feedbackGapNoReport'))
        if (diagnostics.storageError) gaps.push(gapPair('feedbackGapStorage', diagnostics.storageError))
        if (!detailed || !diagnostics.entries.some(x => x.sample)) gaps.push(gapPair('feedbackGapNoSample'))
        if (!attachments.length) gaps.push(gapPair('feedbackGapNoSupplements'))
        if (status?.activeCalls > 0) gaps.push(gapPair('feedbackGapActiveCalls'))
        if (target?.pluginVersion && status?.pluginVersion && target.pluginVersion !== status.pluginVersion) gaps.push(gapPair('feedbackGapEventVersion'))
        const id = safeRandomId(), at = new Date().toISOString()
        const document = { schemaVersion: 1, reportId: id, exportedAt: at, region,
          userProvided: user, automatic: { uiVersion: PLUGIN_VERSION, logSource: { kind: logSource === 'local-file' ? 'local-file' : 'automatic', localRegionConfirmed: logSource === 'local-file' && localRegionConfirmed, regionEvidence: ['file-metadata', 'user-confirmed'].includes(logRegionEvidence) ? logRegionEvidence : 'none' }, diagnosticCoverage: { retainedCalls: diagnostics.entries.length, earliestAt: diagnostics.entries.length ? Math.min(...diagnostics.entries.map(x => x.at).filter(Number.isFinite)) : null, latestAt: diagnostics.entries.length ? Math.max(...diagnostics.entries.map(x => x.at).filter(Number.isFinite)) : null }, browser: strings(browser, ['userAgent', 'language', 'timezone', 'utcOffset']), status: safeStatus(status, config), diagnosticMatch: target ? 'exact-id' : 'not-found', selectedEvent: target || null },
          evidenceGaps: gaps, privacy: { rawRepliesRequested: detailed, includesRawReplies: diagnostics.entries.some(x => x.sample), screenshotMetadataRemoved: true, automaticSecretRedaction: 'best-effort text patterns only; pixels require manual review', includesCredentialsByDesign: false, userReviewRequired: true } }
        const files = [{ name: 'report.json', data: JSON.stringify(redactObject(document), null, 2) }, { name: 'diagnostics.json', data: JSON.stringify(redactObject(diagnostics), null, 2) }]
        if (attachments.length > 3 || attachments.reduce((sum, x) => sum + encoder.encode(x.text).length, 0) > 4 * 1024 * 1024) throw Error('attachments')
        attachments.forEach((item, i) => files.push({ name: `supplements/context-${i + 1}.txt`, data: redact(item.text) }))
        pictures.forEach((item, i) => files.push({ name: `screenshots/context-${i + 1}.png`, data: item.bytes }))
        const notProvided = `${feedbackZh.feedbackNotProvided} / ${feedbackEn.feedbackNotProvided}`
        const sectionHeading = (key) => `${feedbackZh['feedbackHeading' + key]} / ${feedbackEn['feedbackHeading' + key]}`
        files.push({ name: 'README.md', data: redact(`# ${feedbackZh.feedbackReportTitle} / ${feedbackEn.feedbackReportTitle}\n\n${feedbackZh.feedbackReportMeta} ${id} · ${at} · ${region}\n\n\n${feedbackZh.feedbackReportNoUpload} / ${feedbackEn.feedbackReportNoUpload}\n\n` + textKeys.map(key => `## ${sectionHeading(key)}\n\n${user[key] || notProvided}\n`).join('\n') + `\n## ${feedbackZh.feedbackReportLimitsTitle} / ${feedbackEn.feedbackReportLimitsTitle}\n\n` + gaps.map(x => '- ' + x).join('\n') + `\n\n${feedbackZh.feedbackReportDisclaimer} ${feedbackEn.feedbackReportDisclaimer}\n`) })
        const manifest = { schemaVersion: 1, reportId: id, exportedAt: at, region, files: [] }
        for (const file of files) {
          const bytes = typeof file.data === 'string' ? encoder.encode(file.data) : file.data
          const sha256 = await sha256Hex(bytes)
          manifest.files.push({ path: file.name, bytes: bytes.length, sha256 })
        }
        files.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) })
        return { name: `dsh-codebuddy-feedback-${region}-${at.slice(0, 10)}-${id}.zip`, files, manifest, gaps, document }
      }
      return { validate, prepare, archive, redact, logs, safeStatus, inspectImage, importLogs }
    }
    const PANEL_ID = 'codebuddy-cli'
    // 按需懒初始化反馈打包工具：首屏正常态不分配 CRC32 查找表与打包闭包，仅在用户展开反馈或降级态时实例化
    let cachedFeedbackKit = null
    const getFeedbackKit = () => (cachedFeedbackKit ??= createFeedbackKit())
    function IssueFeedback({ t, region, statusUrl, diagnosticsUrl, config, dirty, active = true, logTools, embedded = false }) {
      const feedbackKit = React.useMemo(() => getFeedbackKit(), [])
      const [form, setForm] = React.useState({})
      const [pictures, setPictures] = React.useState([])
      const [attachments, setAttachments] = React.useState([])
      const [detailed, setDetailed] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState('')
      const [available, setAvailable] = React.useState(null)
      const [logLoading, setLogLoading] = React.useState(false)
      const [localReport, setLocalReport] = React.useState(null)
      const [localCandidate, setLocalCandidate] = React.useState(null)
      const [localConfirmed, setLocalConfirmed] = React.useState(false)
      const [eventSearch, setEventSearch] = React.useState('')
      const [showAllEvents, setShowAllEvents] = React.useState(false)
      const logSequence = React.useRef(0)
      const [prepared, setPrepared] = React.useState(null)
      const [consent, setConsent] = React.useState(false)
      const lock = React.useRef(false)
      const mounted = React.useRef(true)
      const urls = React.useRef(new Set())
      const controllers = React.useRef(new Set())
      const feedbackTimers = React.useRef(new Set())
      React.useEffect(() => {
        mounted.current = true
        return () => {
          mounted.current = false
          for (const ctrl of controllers.current) { try { ctrl.abort() } catch {} }
          controllers.current.clear()
          for (const id of feedbackTimers.current) clearTimeout(id)
          feedbackTimers.current.clear()
          for (const url of urls.current) URL.revokeObjectURL(url)
          urls.current.clear()
        }
      }, [])
      const invalidate = () => { setPrepared(null); setConsent(false); setMessage('') }
      const edit = (key, value) => { invalidate(); setForm(old => ({ ...old, [key]: value })) }
      const getJson = async (url, detail = false, externalController = null) => {
        const controller = externalController || new AbortController()
        controllers.current.add(controller)
        const timeout = setTimeout(() => controller.abort(), 15000)
        try {
          const response = await fetch(url, { signal: controller.signal, cache: 'no-store', ...(detail ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' }, body: JSON.stringify({ action: 'exportDetailedLogs' }) } : {}) })
          if (!response.ok) throw Error('unavailable')
          return await response.json()
        } finally {
          clearTimeout(timeout)
          controllers.current.delete(controller)
        }
      }
      const refresh = async (manual = true, externalController = null) => {
        const sequence = ++logSequence.current
        setLogLoading(true)
        if (manual) invalidate()
        try {
          const result = await getJson(diagnosticsUrl, false, externalController)
          if (!Array.isArray(result?.entries)) throw Error('invalid diagnostic report')
          if (!mounted.current || sequence !== logSequence.current) return
          setAvailable(feedbackKit.logs(result, false)); setMessage(t('feedbackReady'))
        } catch { if (mounted.current && sequence === logSequence.current) { setAvailable(null); setMessage(t('feedbackNoLogs')) } }
        finally { if (mounted.current && sequence === logSequence.current) setLogLoading(false) }
      }
      React.useEffect(() => {
        if (!active) { setLogLoading(false); return }
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        if (!localReport) void refresh(false, controller)
        return () => {
          logSequence.current++
          try { controller?.abort() } catch {}
        }
      }, [active, localReport, diagnosticsUrl])
      const chooseLocalLog = async event => {
        const file = event.target.files?.[0]; event.target.value = ''
        if (!file || lock.current) return
        lock.current = true; setBusy(true); invalidate(); setLocalCandidate(null); setLocalConfirmed(false)
        try {
          if (!/\.json$/iu.test(file.name) || /^(?:auth|credentials?|tokens?|cookies?|secrets?)(?:[._-]|$)/iu.test(file.name) || file.size > 4 * 1024 * 1024) throw Error('log-file')
          const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
          if (!mounted.current) return
          setLocalCandidate(feedbackKit.importLogs(text, region))
        } catch (error) { if (mounted.current) setMessage(t(error.message === 'log-region' ? 'feedbackLocalWrongRegion' : 'feedbackLocalFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const useLocalLog = () => {
        if (!localCandidate || !localCandidate.regionVerified && !localConfirmed) return
        logSequence.current++; setLogLoading(false); invalidate()
        setLocalReport(localCandidate); setAvailable(feedbackKit.logs(localCandidate.report, false)); setLocalCandidate(null)
      }
      const useAutomaticLog = () => {
        invalidate(); setLocalCandidate(null)
        if (localReport) setLocalReport(null)
        else void refresh()
      }
      const choosePictures = async event => {
        const files = Array.from(event.target.files || []); event.target.value = ''
        if (!files.length || lock.current) return
        invalidate(); lock.current = true; setBusy(true)
        const added = []
        try {
          if (pictures.length + files.length > 6 || files.reduce((s, f) => s + f.size, 0) > 20 * 1024 * 1024) throw Error('size')
          for (const file of files) {
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw Error('image')
            feedbackKit.inspectImage(new Uint8Array(await file.arrayBuffer()), file.type)
            const bitmap = await createImageBitmap(file)
            let png
            try {
              if (bitmap.width * bitmap.height > 16000000 || Math.max(bitmap.width, bitmap.height) > 8192) throw Error('dimensions')
              const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
              const context = canvas.getContext('2d'); if (!context) throw Error('canvas')
              context.drawImage(bitmap, 0, 0)
              png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
            } finally { bitmap.close() }
            if (!png || png.size > 5 * 1024 * 1024) throw Error('converted size')
            const bytes = new Uint8Array(await png.arrayBuffer()), url = URL.createObjectURL(png)
            urls.current.add(url); added.push({ bytes, url })
          }
          if (!mounted.current) {
            for (const item of added) { URL.revokeObjectURL(item.url); urls.current.delete(item.url) }
            return
          }
          if ([...pictures, ...added].reduce((s, f) => s + f.bytes.length, 0) > 20 * 1024 * 1024) throw Error('total')
          setPictures(old => [...old, ...added])
        } catch { for (const item of added) { URL.revokeObjectURL(item.url); urls.current.delete(item.url) } if (mounted.current) setMessage(t('feedbackImageFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const chooseAttachments = async event => {
        const files = Array.from(event.target.files || []); event.target.value = ''
        if (!files.length || lock.current) return
        invalidate(); lock.current = true; setBusy(true)
        try {
          if (attachments.length + files.length > 3 || files.reduce((s, f) => s + f.size, 0) > 4 * 1024 * 1024) throw Error('size')
          const added = []
          for (const file of files) {
            if (!/\.(txt|md|json|log)$/iu.test(file.name) || /^(?:auth|credentials?|tokens?|cookies?|secrets?)(?:[._-]|$)/iu.test(file.name) || file.size > 4 * 1024 * 1024) throw Error('type')
            const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
            if (text.includes('\0')) throw Error('binary')
            // 为每个补充文本附件生成稳定唯一 id，防止增删条目时 key 索引漂移
            added.push({ id: (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') ? crypto.randomUUID() : `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, text })
          }
          if ([...attachments, ...added].reduce((s, x) => s + new TextEncoder().encode(x.text).length, 0) > 4 * 1024 * 1024) throw Error('total')
          if (!mounted.current) return
          setAttachments(old => [...old, ...added])
        } catch { if (mounted.current) setMessage(t('feedbackAttachmentFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const prepare = async () => {
        if (lock.current) return
        const invalid = feedbackKit.validate(form, pictures)
        if (invalid) { setMessage(t('feedbackInvalid') + t(invalid === 'screenshots' ? 'feedbackScreenshots' : 'feedback' + invalid)); return }
        lock.current = true; setBusy(true); invalidate()
        try {
          const [logResult, statusResult] = await Promise.allSettled([localReport ? Promise.resolve(localReport.report) : getJson(diagnosticsUrl, detailed), getJson(statusUrl)])
          if (!mounted.current) return
          const report = logResult.status === 'fulfilled' && Array.isArray(logResult.value?.entries) ? logResult.value : null
          if (report) setAvailable(feedbackKit.logs(report, false))
          const next = await feedbackKit.prepare({ form, pictures, attachments, detailed, report, region, config, logSource: localReport ? 'local-file' : 'automatic', localRegionConfirmed: !!localReport, logRegionEvidence: localReport ? localReport.regionVerified ? 'file-metadata' : 'user-confirmed' : 'none', status: statusResult.status === 'fulfilled' ? statusResult.value : null,
            browser: { userAgent: navigator.userAgent, language: navigator.language, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, utcOffset: String(new Date().getTimezoneOffset()) } })
          if (!mounted.current) return
          setPrepared(next)
          if (!report) setMessage(t('feedbackNoLogs'))
          else if (form.diagnosticId && next.document.automatic.diagnosticMatch !== 'exact-id') setMessage(t('feedbackNoMatch'))
        } catch { if (mounted.current) setMessage(t('feedbackFailure')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const download = async () => {
        if (lock.current || !prepared || !consent) return
        lock.current = true; setBusy(true)
        try {
          const blob = await feedbackKit.archive(prepared.files)
          if (!mounted.current) return
          const url = URL.createObjectURL(blob)
          urls.current.add(url)
          const anchor = document.createElement('a'); anchor.href = url; anchor.download = prepared.name
          document.body.appendChild(anchor); anchor.click(); anchor.remove()
          const tid = setTimeout(() => { feedbackTimers.current.delete(tid); URL.revokeObjectURL(url); urls.current.delete(url) }, 60000)
          feedbackTimers.current.add(tid)
          setMessage(t('feedbackDownloaded'))
        } catch { if (mounted.current) setMessage(t('feedbackFailure')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const required = new Set(['title', 'actual'])
      const recommended = new Set(['steps', 'expected', 'errorText', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'tool', 'context', 'frequency'])
      // Priority is a small coloured dot, not a literal '#'. The hash used to be
      // rendered as UI text, which read like a stray markdown symbol and put a
      // "# " prefix in front of every field title.
      const mark = tier => h('span', { 'data-feedback-priority': tier, title: t('feedbackTier' + tier), 'aria-hidden': true, style: { flex: '0 0 auto', width: 6, height: 6, borderRadius: 999, background: tier === 'required' ? T_DANGER : tier === 'recommended' ? T_WARN : T_MUTED, marginRight: 7 } })
      const field = (key, multiline = false) => h('label', { key, className: 'cb-form-item' },
        h('span', { className: 'cb-form-label', style: { color: T_TEXT } }, mark(required.has(key) ? 'required' : recommended.has(key) ? 'recommended' : 'optional'), t('feedback' + key)),
        h(multiline ? 'textarea' : 'input', { className: multiline ? 'cb-textarea' : 'cb-input', 'aria-label': t('feedback' + key), value: form[key] || '', disabled: busy, ...(multiline ? { rows: 3 } : { type: key === 'occurredAt' ? 'datetime-local' : 'text' }), required: required.has(key), maxLength: key === 'context' || key === 'errorText' ? 16000 : key === 'steps' || key === 'actual' ? 8000 : key === 'title' ? 160 : key === 'expected' ? 4000 : 2000, onChange: e => edit(key, e.target.value) }))
      const selectedEvent = form.diagnosticId ? available?.entries?.find(x => x.id?.toLowerCase() === form.diagnosticId.toLowerCase()) : null
      const events = (available?.entries || []).slice().reverse().filter(x => x.id)
      const failures = events.filter(x => x.state === 'error' && !x.controlClass && !x.cancelled && !x.offloadImagesRequested)
      const visibleEvents = (showAllEvents || !failures.length ? events : failures).filter(x => `${x.id} ${x.model} ${x.errorCode} ${x.at ? new Date(x.at).toLocaleString() : ''}`.toLowerCase().includes(eventSearch.toLowerCase()))
      const selectEvent = entry => {
        invalidate(); setForm(old => ({ ...old, diagnosticId: entry?.id || '', ...(entry?.model ? { model: entry.model } : {}), ...(Number.isSafeInteger(entry?.at) ? { occurredAt: new Date(entry.at - new Date(entry.at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) } : {}) }))
      }
      // 缓存大日志与附件脱敏预览，避免表单每次输入都在 render 内同步执行 MB 级正则脱敏
      const localCandidatePreview = React.useMemo(
        () => localCandidate ? feedbackKit.redact(JSON.stringify(feedbackKit.logs(localCandidate.report, false), null, 2)) : '',
        [localCandidate]
      )
      const redactedAttachments = React.useMemo(
        () => attachments.map(item => feedbackKit.redact(item.text)),
        [attachments]
      )
      return h('div', { style: { display: 'grid', gap: 14, color: 'var(--cb-text)' } },
        !embedded ? h(SectionHeading, { kind: 'feedback', hint: h(Hint, { label: t('hintShow') }, t('feedbackIntro')) }, t('feedbackTitle')) : null,
        h('div', { className: 'cb-tier-legend' },
          ...['required', 'recommended', 'optional'].map(tier => h('span', { key: tier, style: { display: 'inline-flex', alignItems: 'center' } }, mark(tier), t('feedbackTier' + tier))),
          h('span', { style: { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(Hint, { label: t('hintShow') }, t('feedbackRequired')), h(Chip, { tone: 'brand' }, t('feedbackRegion') + t(region)))),
        dirty ? h(Notice, null, t('feedbackDraftConfig')) : null,
        h('section', { 'aria-label': t('feedbackLogSource'), className: 'cb-fb-block' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('strong', { className: 'cb-fb-block-title' }, t('feedbackLogSource')),
            h('button', { type: 'button', disabled: busy || logLoading, className: 'cb-btn cb-btn-sm', onClick: useAutomaticLog }, t(localReport ? 'feedbackUseAuto' : 'feedbackRefresh'))),
          h('div', { role: 'status', style: { fontSize: 12.5, color: T_MUTED } }, localReport ? t('feedbackLocalActive') : logLoading ? t('feedbackAutoLoading') : available ? t('feedbackAutoReady') : t('feedbackNoLogs')),
          h('details', { className: 'cb-details-card' },
            h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } },
              mark('optional'), t('feedbackReplaceLogs'),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))),
            h('div', { className: 'cb-details-body', style: { padding: '8px 12px 12px' } },
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: T_MUTED } }, h(Hint, { label: t('hintShow') }, t('feedbackLocalNote')), t('feedbackDropHint')),
              h('label', { className: 'cb-dropzone' },
                h(Icon, { kind: 'upload', size: 15 }),
                h('span', null, t('feedbackReplaceLogs')),
                h('input', { type: 'file', accept: '.json', disabled: busy, 'aria-label': t('feedbackReplaceLogs'), onChange: chooseLocalLog })),
              localCandidate ? h('div', { style: { display: 'grid', gap: 8 } },
                h(Notice, null, t('feedbackLocalPreview') + localCandidate.report.entries.length),
                h('pre', { className: 'cb-input cb-mono', style: { margin: 0, padding: '8px 10px', maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11.5 } }, localCandidatePreview),
                !localCandidate.regionVerified ? h('label', { style: rowStyle }, h('input', { type: 'checkbox', checked: localConfirmed, onChange: e => setLocalConfirmed(e.target.checked) }), t('feedbackLocalConfirm')) : null,
                h('button', { type: 'button', disabled: busy || !localCandidate.regionVerified && !localConfirmed, className: 'cb-btn cb-btn-sm cb-btn-primary', style: { justifySelf: 'start' }, onClick: useLocalLog }, t('feedbackApplyLocal'))) : null)),
          h('details', { className: 'cb-details-card' },
            h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5, overflowWrap: 'anywhere' } },
              mark('recommended'), t('feedbackEvent'), ' · ', selectedEvent ? `${selectedEvent.model || '?'} / ${selectedEvent.errorCode || selectedEvent.state}` : t('feedbackEventNone'),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))),
            h('div', { className: 'cb-details-body', style: { padding: '8px 12px 12px' } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('input', { type: 'search', className: 'cb-input', value: eventSearch, 'aria-label': t('feedbackEventSearch'), placeholder: t('feedbackEventSearch'), onChange: e => setEventSearch(e.target.value), style: { flex: '1 1 180px', minHeight: 28, fontSize: 12 } }),
                h('label', { style: { ...rowStyle, fontSize: 12 } }, h('input', { type: 'checkbox', checked: showAllEvents, onChange: e => setShowAllEvents(e.target.checked) }), t('feedbackShowAll')),
                h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: () => selectEvent(null) }, t('feedbackEventNone'))),
              h('ul', { 'aria-label': t('feedbackEvent'), style: { margin: 0, padding: 0, listStyle: 'none', maxHeight: 260, overflowY: 'auto', border: '1px solid var(--cb-border)', borderRadius: 6, background: 'var(--cb-bg-surface)', color: T_TEXT } },
                ...visibleEvents.map(entry => h('li', { key: entry.id }, h('button', { type: 'button', disabled: busy, 'aria-pressed': selectedEvent?.id === entry.id, onClick: () => selectEvent(entry), style: { borderRadius: 0, border: 'none', borderBottom: '1px solid var(--cb-border-subtle)', padding: '7px 10px', width: '100%', textAlign: 'left', display: 'grid', gap: 2, whiteSpace: 'normal', overflowWrap: 'anywhere', cursor: 'pointer', color: T_TEXT, background: selectedEvent?.id === entry.id ? 'var(--cb-brand-soft)' : 'transparent' } },
                  h('span', { style: { fontSize: 12.5 } }, `${entry.at ? new Date(entry.at).toLocaleString() : '?'} · ${entry.model || '?'} · ${entry.errorCode || entry.state}`), h('code', { className: 'cb-mono', style: { fontSize: 11.5, color: T_MUTED } }, entry.id)))),
                !visibleEvents.length ? h('li', { style: { padding: 12, color: T_MUTED, fontSize: 12 } }, t('feedbackNoEvents')) : null))),
          logTools ? h('details', { className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, mark('optional'), t('feedbackLogTools'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('div', { className: 'cb-details-body' }, h(Hint, { label: t('hintShow') }, t('feedbackLogToolsNote')), logTools)) : null),
        h('div', { className: 'cb-fb-block' },
          h('h4', { className: 'cb-fb-block-title', style: { display: 'inline-flex', alignItems: 'center' } }, mark('required'), t('feedbackTierrequired')),
          field('title'),
          field('actual', true),
          h('div', { style: { display: 'grid', gap: 6 } },
            h('span', { className: 'cb-form-label', style: { color: T_TEXT } }, mark('required'), t('feedbackScreenshots'), h(Hint, { label: t('hintShow') }, [t('feedbackScreenshotNote'), t('feedbackPrivacy')].join(' '))),
            h('label', { className: 'cb-dropzone' },
              h(Icon, { kind: 'upload', size: 15 }),
              h('span', null, t('feedbackDropHint')),
              h('input', { type: 'file', multiple: true, required: true, accept: 'image/png,image/jpeg,image/webp', disabled: busy, onChange: choosePictures, 'aria-label': t('feedbackScreenshots') }))),
          pictures.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 10 } }, ...pictures.map((item, i) => h('div', { key: item.url, className: 'cb-card', style: { padding: 10, display: 'grid', gap: 8 } }, h('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer' }, h('img', { src: item.url, alt: translate(t, 'feedbackScreenshotAlt', { index: i + 1 }), style: { width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 4 } })), h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-danger-ghost', onClick: () => { invalidate(); setPictures(old => old.filter(x => x !== item)); URL.revokeObjectURL(item.url); urls.current.delete(item.url) } }, t('feedbackRemove'))))) : null),
        h('details', { className: 'cb-details-card' },
          h('summary', { className: 'cb-details-summary' }, mark('recommended'), t('feedbackTierrecommended'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
          h('div', { className: 'cb-details-body', style: { paddingTop: 10, gap: 12 } }, ...['steps', 'expected', 'errorText', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'tool', 'context', 'frequency'].map(key => field(key, ['steps', 'expected', 'errorText', 'tool', 'context'].includes(key))))),
        h('details', { className: 'cb-details-card' },
          h('summary', { className: 'cb-details-summary' }, mark('optional'), t('feedbackTieroptional'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
          h('div', { className: 'cb-details-body', style: { paddingTop: 10, gap: 12 } },
            ...['missingReason', 'network', 'workaround'].map(key => field(key, true)),
            h('div', { style: { display: 'grid', gap: 6 } },
              h('div', { style: { ...rowStyle, gap: 6 } }, mark('optional'), h('span', { style: { fontSize: 12.5, fontWeight: 500 } }, t('feedbackAttachments')), h(Hint, { label: t('hintShow') }, t('feedbackAttachmentNote'))),
              h('label', { className: 'cb-dropzone' },
                h(Icon, { kind: 'upload', size: 15 }),
                h('span', null, t('feedbackDropHint')),
                h('input', { type: 'file', multiple: true, accept: '.txt,.md,.json,.log', disabled: busy, onChange: chooseAttachments, 'aria-label': t('feedbackAttachments') }))),
            ...attachments.map((item, i) => h('div', { key: item.id || `att-${i}`, className: 'cb-card', style: { padding: '8px 12px', display: 'grid', gap: 8 } }, h('details', null, h('summary', { style: { cursor: 'pointer', fontSize: 12.5, fontWeight: 500 } }, `context-${i + 1}.txt`), h('pre', { className: 'cb-input cb-mono', style: { margin: '8px 0 0', padding: '8px 10px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 220, overflow: 'auto', fontSize: 11.5 } }, redactedAttachments[i] ?? '')), h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-danger-ghost', style: { justifySelf: 'start' }, onClick: () => { invalidate(); setAttachments(old => old.filter((_, j) => j !== i)) } }, t('feedbackRemove')))),
            h('div', { style: { ...rowStyle, gap: 6 } }, mark('optional'), h('label', { style: rowStyle }, h('input', { type: 'checkbox', checked: detailed, disabled: busy, onChange: e => { invalidate(); setDetailed(e.target.checked) } }), t('feedbackDetail')), h(Hint, { label: t('hintShow') }, t('feedbackDetailNote'))))),
        h('div', { className: 'cb-fb-block' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('h4', { className: 'cb-fb-block-title' }, t('feedbackReviewStep')),
            h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-primary', onClick: prepare }, t(busy ? 'feedbackBusy' : 'feedbackPrepare'))),
          message ? h('div', { role: 'status', 'aria-live': 'polite', style: { fontSize: 12.5, color: T_MUTED, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, message) : null),
        prepared ? h('section', { 'aria-label': t('feedbackPreview'), className: 'cb-section' },
          h('h4', { className: 'cb-fb-block-title' }, t('feedbackPreview')),
          h(Notice, null, t('feedbackPreviewNote')),
          h('h4', { className: 'cb-fb-block-title' }, t('feedbackGaps')),
          h('ul', { style: { margin: 0, paddingLeft: 18, fontSize: 12.5, display: 'grid', gap: 4 } }, ...prepared.gaps.map((gap, i) => h('li', { key: i, style: { overflowWrap: 'anywhere' } }, gap))),
          h('details', { open: true, className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, t('feedbackFileList'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('ul', { style: { margin: 0, padding: '8px 16px 12px 28px', display: 'grid', gap: 4 } }, ...prepared.manifest.files.map(file => h('li', { key: file.path, className: 'cb-mono', style: { overflowWrap: 'anywhere', fontSize: 11.5 } }, translate(t, 'feedbackFileItem', { path: file.path, bytes: file.bytes, sha: file.sha256 }))))),
          ...prepared.files.filter(file => typeof file.data === 'string').map(file => h('details', { key: file.name, className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, file.name, h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('pre', { className: 'cb-input cb-mono', style: { margin: '0 12px 12px', padding: '8px 10px', width: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'auto', maxHeight: 320, fontSize: 11.5 } }, file.data))),
          h('label', { style: { display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5 } }, h('input', { type: 'checkbox', checked: consent, disabled: busy, onChange: e => setConsent(e.target.checked) }), t('feedbackConsent')),
          h('button', { type: 'button', disabled: busy || !consent, className: 'cb-btn cb-btn-primary', style: { justifySelf: 'start' }, onClick: download }, t('feedbackDownload'))) : null)
    }

    // 连接与默认配置页签：负责 CLI 安装探测、网络连通性诊断、行为开关与高级连接参数
    const ConnectionTab = React.memo(function ConnectionTab({
      active, region, t, snapshotReady, readOnly, dirty, busy, rewriteBusy, captureBusy, prefBusy, prefBusyKey,
      checking, netProbeBusy, netProbe, action, draft, status, edit, setDraft, setDirty, clearNotice,
      save, saveRewrite, saveCapture, savePref, setup, checkCli, probeNetwork, copyLogin,
      onRotationChange, guidance
    }) {
      const cliCheck = status?.cliCheck
      const setupInfo = status?.setup
      const catalog = status?.catalog
      const lastCall = status?.usage?.lastCall
      const models = Array.isArray(catalog?.models) ? catalog.models : []
      const hiddenModels = React.useMemo(
        () => new Set(Array.isArray(status?.modelPreferences?.hidden) ? status.modelPreferences.hidden : []),
        [status?.modelPreferences?.hidden]
      )
      const selectedModel = models.find((item) => item.id === (draft.model || catalog?.currentModelId))
      const efforts = selectedModel?.efforts ?? []
      const rotationOn = (status?.rotation ?? 'off') === 'quota'
      const setupState = setupInfo?.state
      const cliState = cliCheck?.state === 'available'
        ? translate(t, 'cliAvailable', { version: cliCheck.version })
        : cliCheck?.state === 'unavailable' ? translate(t, 'cliUnavailable', { code: cliCheck.code }) : t('notChecked')
      // 先对路径执行操作系统用户名脱敏，再按长度截断，确保页面可见路径与悬停提示均不泄露本机用户名
      const cliExecutableTitle = cliCheck?.path ? redactUserPath(cliCheck.path) : t('sizeUnknown')
      const cliExecutablePath = cliCheck?.path
        ? (cliExecutableTitle.length > 38 ? '…' + cliExecutableTitle.slice(-36) : cliExecutableTitle)
        : t('sizeUnknown')
      // 优先消费服务端下发的官方安装指引地址，安全回退按区域匹配
      const guideUrl = (typeof status?.installationGuide === 'string' && /^https:\/\//iu.test(status.installationGuide))
        ? status.installationGuide
        : (region === 'intl' ? 'https://www.codebuddy.ai/docs/cli/quickstart' : 'https://www.codebuddy.cn/docs/cli/installation')
      const installDiag = setupInfo?.installDiagnostics
      const setupHasError = setupState === 'error' && (setupInfo?.message || installDiag)

      const formField = (key, control, hintText = '') => h('label', { key, className: 'cb-form-item' },
        h('span', { className: 'cb-form-label' }, t(key)),
        control,
        hintText ? h('span', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45 } }, hintText) : null)
      const textInput = (key, valueType = 'text', extra = {}) => formField(key, h('input', {
        type: valueType, className: 'cb-input', value: draft[key] ?? '',
        disabled: busy || !!action || readOnly,
        onChange: (event) => edit(key, event.target.value),
        spellCheck: false, ...extra
      }))

      return h('div', {
        role: 'tabpanel',
        id: `cb-panel-${region}-connection`,
        'aria-labelledby': `cb-tab-${region}-connection`,
        hidden: !active,
        style: { display: active ? 'grid' : 'none', gap: 18, minWidth: 0 }
      },
        h(SettingsSection, { active: active ? 'connection' : '', group: 'connection', 'aria-label': t('quickSetup') },
          h(SectionHeading, {
            kind: 'connection',
            hint: h(Hint, { label: t('hintShow') }, [t('setupNote'), t('cliCheckNote')].join(' ')),
            actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h(Chip, { tone: cliCheck?.state === 'available' ? 'ok' : cliCheck?.state === 'unavailable' ? 'warn' : 'plain', dot: true }, setupState === 'installing' ? t('installing') : setupState === 'detecting' ? t('detecting') : cliState),
              h('button', { type: 'button', disabled: !!action || dirty || readOnly, onClick: setup, className: 'cb-btn cb-btn-primary cb-btn-sm' }, action === 'setup' ? t('setupBusy') : t('setup')))
          }, t('quickSetup')),
          h('div', { className: 'cb-conn-env-bar' },
            h('div', { className: 'cb-conn-env-cell' },
              h('span', { className: 'cb-metric-label' }, t('cliExecutable')),
              h('code', { className: 'cb-mono', title: cliExecutableTitle, style: { fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, cliExecutablePath)),
            h('div', { className: 'cb-conn-env-cell' },
              h('span', { className: 'cb-metric-label' }, t('cliVersionLabel')),
              h('code', { className: 'cb-mono', style: { fontSize: 12.5, fontWeight: 600 } }, cliCheck?.version || t('sizeUnknown'))),
            h('div', { className: 'cb-conn-env-cell' },
              h('span', { className: 'cb-metric-label' }, t('lastCheckedLabel')),
              h('code', { className: 'cb-mono', style: { fontSize: 12 } }, cliCheck?.checkedAt ? formatTime(cliCheck.checkedAt) : t('sizeUnknown')))),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('button', { type: 'button', disabled: checking || !!action || dirty || !snapshotReady, onClick: checkCli, className: 'cb-btn cb-btn-sm' }, checking ? t('inspectBusy') : t('inspect')),
            h('button', { type: 'button', disabled: netProbeBusy || !!action || !snapshotReady, onClick: probeNetwork, className: 'cb-btn cb-btn-sm' }, t(netProbeBusy ? 'probeNetworkBusy' : 'probeNetworkBtn'))),
          setupHasError ? h('div', { role: 'alert', 'data-setup-diagnostics': '1', style: { display: 'grid', gap: 4, padding: '10px 13px', borderRadius: 8, fontSize: 12.5, border: '1px solid var(--cb-danger-border)', background: 'var(--cb-danger-soft)', color: T_TEXT } },
            setupInfo?.message ? h('strong', null, setupInfo.message) : null,
            installDiag && (installDiag.npmErrorCode || installDiag.scriptErrorCode)
              ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'setupDiagnostics', { npm: installDiag.npmErrorCode || '-', script: installDiag.scriptErrorCode || '-' }))
              : null,
            setupInfo?.code && guidance(setupInfo.code)
              ? h('span', { style: { fontSize: 12, color: T_MUTED } }, guidance(setupInfo.code))
              : null) : null,
          netProbe ? h('div', { role: 'status', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '9px 13px', borderRadius: 8, fontSize: 12.5, border: `1px solid ${netProbe.ok ? 'var(--cb-ok-border)' : 'var(--cb-danger-border)'}`, background: netProbe.ok ? 'var(--cb-ok-soft)' : 'var(--cb-danger-soft)', color: T_TEXT } },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('span', { style: { color: netProbe.ok ? T_OK : T_DANGER, display: 'inline-flex' } }, h(Icon, { kind: netProbe.ok ? 'check' : 'alert', size: 14 })),
              h('strong', null, netProbe.ok
                ? translate(t, 'probeReachable', { ms: netProbe.elapsedMs ?? 0, status: netProbe.status || '-' })
                : translate(t, netProbe.code === 'PROBE_TIMEOUT' ? 'probeTimeout' : 'probeUnreachable', { ms: netProbe.elapsedMs ?? 0 })),
              !netProbe.ok && netProbe.message ? h('span', { style: { color: T_MUTED } }, netProbe.message) : null),
            netProbe.target ? h('code', { className: 'cb-mono', style: { fontSize: 11.5, color: T_MUTED } }, netProbe.target.replace(/^https?:\/\//u, '') + (netProbe.viaProxy ? ' ' + translate(t, 'viaProxy', { proxy: netProbe.viaProxy }) : '')) : null) : null,
          h('div', { className: 'cb-conn-meta-row' },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              translate(t, 'networkFacts', { proxy: status?.proxyUrl || status?.network?.proxy || t('notConfigured'), ca: status?.network?.caFile ? redactUserPath(status.network.caFile) : t('notConfigured'), node: status?.network?.nodeMajor ?? '?' }),
              h(Hint, { label: t('hintShow') }, t('networkHint'))),
            h(SafeExternalLink, { href: guideUrl }, `${t('installationGuide')} ↗`)),
          status?.inheritedCliAuthEnv === true ? h(Notice, null, t('inheritedCliAuthEnvWarning')) : null,
          // 国际版在非 Windows 单账号模式或已生成默认/选中账号登录命令时同样展示登录命令折叠块
          (region !== 'intl' || status?.accounts?.supported === false || Boolean(status?.loginCommand)) ? h('details', { className: 'cb-details-card', open: catalog?.errorCode === 'CLI_LOGIN_REQUIRED' || lastCall?.errorCode === 'CLI_AUTH_REQUIRED' || undefined },
            h('summary', { className: 'cb-details-summary' },
              t('loginTitle'),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
            h('div', { className: 'cb-details-body' },
              h(Notice, null, status?.loginCommand
                ? t('loginHelp')
                : (status?.accounts?.selectedId && cliCheck?.state === 'available' ? t('loginAccountMissing') : t('loginMissing'))),
              status?.loginCommand ? h(React.Fragment, null,
                h('code', { className: 'cb-input cb-mono', style: { display: 'block', padding: '8px 10px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 } }, status.loginCommand),
                h('button', { type: 'button', onClick: copyLogin, className: 'cb-btn cb-btn-sm', style: { justifySelf: 'start' } }, t('copyLogin'))) : null)) : null),
        h(SettingsSection, { id: `cb-rewrite-${region}`, active: active ? 'connection' : '', group: 'connection', 'aria-label': t('rewriteTitle') },
          h(SectionHeading, { kind: 'connection', actions: h(Chip, { tone: 'brand' }, t('autoSavedChip')) }, t('rewriteTitle')),
          h('div', { className: 'cb-stack-rows', style: { display: 'grid' } },
            h('div', { className: 'cb-group-label' }, t('switchGroupRequest')),
            h(SwitchRow, { title: t('rewriteClientNames'), subtitle: t('rewriteClientNamesToggle'), hint: h(Hint, { label: t('hintShow') }, t('rewriteClientNamesNote')), checked: draft.rewriteClientNames !== false, disabled: busy || rewriteBusy || !!action || dirty || readOnly, onChange: saveRewrite }),
            rewriteBusy ? h(Notice, null, t('saving')) : null,
            lastCall?.diagnostics?.rewrite
              ? h('div', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45, marginBottom: 6 } }, translate(t, 'rewriteAudit', { hits: lastCall.diagnostics.rewrite.hits ?? 0, residual: lastCall.diagnostics.rewrite.residual ?? 0 }))
              : null,
            h(SwitchRow, { title: t('imageBase64'), subtitle: t('imageBase64Toggle'), hint: h(Hint, { label: t('hintShow') }, t('imageBase64Note')), checked: draft.imageBase64 !== false, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('imageBase64', next) }),
            prefBusyKey === 'imageBase64' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('textStreamTitle'), subtitle: t('textStreamToggle'), checked: draft.textStreamMode === true, disabled: busy || prefBusy || !!action || dirty || readOnly, switchLabel: t('textStreamLabel'), onChange: (next) => savePref('textStreamMode', next) }),
            prefBusyKey === 'textStreamMode' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('historyTrimTitle'), subtitle: t('historyTrimToggle'), hint: h(Hint, { label: t('hintShow') }, t('historyTrimNote')), checked: draft.historyTrimEnabled !== false, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('historyTrimEnabled', next) }),
            prefBusyKey === 'historyTrimEnabled' ? h(Notice, null, t('saving')) : null,
            h('div', { className: 'cb-group-label' }, t('switchGroupAutomation')),
            h(SwitchRow, { title: t('accountRotation'), subtitle: t('accountRotationToggle'), hint: h(Hint, { label: t('hintShow') }, t('accountRotationNote')), checked: rotationOn, disabled: !!action || dirty || readOnly || !!status?.accounts?.storageError, onChange: onRotationChange }),
            h(SwitchRow, { title: t('autoCheckin'), subtitle: t('autoCheckinToggle'), hint: h(Hint, { label: t('hintShow') }, t('autoCheckinNote')), checked: draft.autoCheckin === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('autoCheckin', next) }),
            prefBusyKey === 'autoCheckin' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('autoTokenKeepalive'), subtitle: t('autoTokenKeepaliveToggle'), hint: h(Hint, { label: t('hintShow') }, t('autoTokenKeepaliveNote')), checked: draft.autoTokenKeepalive === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('autoTokenKeepalive', next) }),
            prefBusyKey === 'autoTokenKeepalive' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('allowCliCredentialRefresh'), subtitle: t('allowCliCredentialRefreshToggle'), hint: h(Hint, { label: t('hintShow') }, t('allowCliCredentialRefreshNote')), checked: draft.allowCliCredentialRefresh === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('allowCliCredentialRefresh', next) }),
            prefBusyKey === 'allowCliCredentialRefresh' ? h(Notice, null, t('saving')) : null,
            h('div', { className: 'cb-group-label' }, t('switchGroupDiagnostics')),
            h(SwitchRow, { title: t('captureRequestSamples'), subtitle: t('captureRequestSamplesToggle'), hint: h(Hint, { label: t('hintShow') }, t('captureRequestSamplesNote')), checked: draft.captureRequestSamples === true, disabled: busy || captureBusy || !!action || dirty || readOnly, onChange: saveCapture }),
            captureBusy ? h(Notice, null, t('saving')) : null)),
        h(SettingsDetails, { active: active ? 'connection' : '', group: 'connection', 'data-cli-advanced': '1', className: 'cb-details-card', 'aria-label': t('settings') },
          h('summary', { className: 'cb-details-summary' },
            h('span', { className: 'cb-card-hd-icon' }, h(Icon, { kind: 'connection', size: 14 })),
            t('settings'),
            h(Hint, { label: t('hintShow') }, [t('modelNote'), t('timeoutHelp')].join(' ')),
            h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
          h('div', { className: 'cb-details-body' },
            h('div', { className: 'cb-form-grid', style: { paddingTop: 10 } },
              textInput('cliPath', 'text', { 'data-cli-path': '1' }),
              textInput('configDir'),
              formField('model', h('select', {
                className: 'cb-select',
                value: draft.model ?? '',
                disabled: busy || !!action || readOnly,
                onChange: (event) => {
                  const nextModelId = event.target.value
                  const targetModel = models.find((item) => item.id === (nextModelId || catalog?.currentModelId))
                  const nextEfforts = targetModel?.efforts ?? []
                  setDraft((old) => {
                    const keepEffort = !old.effort || nextEfforts.some((item) => item.id === old.effort)
                    return { ...old, model: nextModelId, effort: keepEffort ? old.effort : '' }
                  })
                  setDirty(true)
                  clearNotice()
                }
              },
                h('option', { value: '' }, catalog?.currentModelId ? `${t('followDefault')} (${catalog.currentModelId})` : t('followDefault')),
                ...models.filter((item) => !hiddenModels.has(item.id)).map((item) => h('option', { key: item.id, value: item.id }, `${item.name} (${item.id})${typeof item.multiplier === 'number' ? ` · ×${item.multiplier}` : ''}`)),
                draft.model && !models.some((item) => !hiddenModels.has(item.id) && item.id === draft.model) ? h('option', { value: draft.model }, draft.model) : null)),
              formField('effort', h('select', { className: 'cb-select', value: draft.effort ?? '', disabled: busy || !!action || readOnly, onChange: (event) => edit('effort', event.target.value) },
                h('option', { value: '' }, t('followDefault')),
                ...efforts.map((item) => h('option', { key: item.id, value: item.id }, item.name || item.id)),
                draft.effort && !efforts.some((item) => item.id === draft.effort) ? h('option', { value: draft.effort }, draft.effort) : null)),
              textInput('timeoutMs', 'number', { min: 15000, max: 600000, step: 1000 }),
              formField('firstByteTimeoutField', h('input', {
                type: 'number', className: 'cb-input', min: 0, max: 600000, step: 1000,
                value: draft.firstByteTimeoutMs ?? 0,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('firstByteTimeoutMs', event.target.value)
              }), t('firstByteTimeoutHint')),
              formField('maxConcurrency', h('input', {
                type: 'number', className: 'cb-input', min: 0, max: 32, step: 1,
                value: draft.maxConcurrency ?? 0,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('maxConcurrency', event.target.value)
              }), t('maxConcurrencyHint')),
              formField('proxyUrlField', h('input', {
                type: 'text', className: 'cb-input',
                value: draft.proxyUrl ?? '',
                placeholder: 'http://127.0.0.1:7897',
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('proxyUrl', event.target.value)
              }), t('proxyUrlHint')),
              formField('maxContextWindowField', h('input', {
                type: 'number', className: 'cb-input', min: 0, max: 2000000, step: 1000,
                value: draft.maxContextWindow ?? 200000,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('maxContextWindow', event.target.value)
              }), t('maxContextWindowHint')),
              formField('keepRecentTrimField', h('input', {
                type: 'number', className: 'cb-input', min: 4, max: 200, step: 1,
                value: draft.keepRecentTrim ?? 12,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('keepRecentTrim', event.target.value)
              }), t('keepRecentTrimHint')),
              formField('maxToolResultCharsField', h('input', {
                type: 'number', className: 'cb-input', min: 200, max: 50000, step: 100,
                value: draft.maxToolResultChars ?? 2000,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('maxToolResultChars', event.target.value)
              }), t('maxToolResultCharsHint'))),
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, paddingTop: 6 } },
              h('button', { type: 'button', disabled: busy || !!action || !dirty || readOnly, onClick: save, className: 'cb-btn cb-btn-primary' }, busy ? t('saving') : t('save'))))))
    })
    // 模型目录页签：独立管理本地筛选、排序与多选状态，避免输入搜索词触发其他页签重渲染
    const ModelsTab = React.memo(function ModelsTab({
      active, region = 'cn', t, catalog, hiddenList, action, dirty, readOnly, snapshotReady,
      mountedRef, setAction, clearNotice, postAction, refreshModels, showOk, showError
    }) {
      const [search, setSearch] = React.useState('')
      const deferredSearch = typeof React.useDeferredValue === 'function' ? React.useDeferredValue(search) : search
      const [selectedIds, setSelectedIds] = React.useState(() => new Set())
      const [sortKey, setSortKey] = React.useState('')
      const [sortDir, setSortDir] = React.useState(1)
      const [lastBatch, setLastBatch] = React.useState(null)
      const [capImages, setCapImages] = React.useState(false)
      const [capReasoning, setCapReasoning] = React.useState(false)
      const [capLowMult, setCapLowMult] = React.useState(false)
      const [modelStateFilter, setModelStateFilter] = React.useState('all')

      const memoModels = React.useMemo(() => {
        const models = Array.isArray(catalog?.models) ? catalog.models : []
        const hiddenModels = new Set(Array.isArray(hiddenList) ? hiddenList : [])
        const q = deferredSearch.toLowerCase()
        const filtered = models.filter((item) => {
          if (modelStateFilter === 'enabled' && hiddenModels.has(item.id)) return false
          if (modelStateFilter === 'disabled' && !hiddenModels.has(item.id)) return false
          if (!`${item.name} ${item.id}`.toLowerCase().includes(q)) return false
          if (capImages && item.supportsImages !== true) return false
          if (capReasoning && item.supportsReasoning !== true) return false
          if (capLowMult && !(typeof item.multiplier === 'number' && item.multiplier <= 1)) return false
          return true
        })
        const sortVal = (item, key) => {
          if (key === 'modelName') return item.name ?? ''
          if (key === 'modelState') return hiddenModels.has(item.id) ? 1 : 0
          if (key === 'multiplier') return typeof item.multiplier === 'number' ? item.multiplier : Number.POSITIVE_INFINITY
          if (key === 'context') return item.contextWindow ?? 0
          return 0
        }
        const shown = filtered.slice().sort((a, b) => {
          const byState = Number(hiddenModels.has(a.id)) - Number(hiddenModels.has(b.id))
          // 未指定排序列时默认已启用模型在前；点击任意表头列后按选定列与方向全局排序，相等再以状态稳定兜底
          if (!sortKey) return byState
          const va = sortVal(a, sortKey); const vb = sortVal(b, sortKey)
          const base = typeof va === 'string' ? va.localeCompare(vb) : va - vb
          if (base !== 0) return base * sortDir
          return byState
        })
        const enabledCount = models.filter((item) => !hiddenModels.has(item.id)).length
        const hiddenCount = models.length - enabledCount
        const maxCtxWindow = Math.max(1, ...models.map((m) => Number(m.contextWindow) || 0))
        return { list: models, hidden: hiddenModels, hiddenCount, filtered, shown, enabledCount, maxCtxWindow }
      }, [catalog?.models, hiddenList, modelStateFilter, deferredSearch, capImages, capReasoning, capLowMult, sortKey, sortDir])

      const { list: models, hidden: hiddenModels, hiddenCount, shown, enabledCount, maxCtxWindow } = memoModels
      const selectedModels = models.filter((item) => selectedIds.has(item.id))

      const toggleModelBatch = async (ids, enabled, record = true) => {
        if (action || dirty || !ids.length) return
        setAction('modelVisibility'); clearNotice()
        try {
          await postAction('setModelVisibility', { ids, enabled })
          if (!mountedRef.current) return
          setSelectedIds(new Set())
          if (record) setLastBatch({ ids: [...ids], enabled })
          showOk(translate(t, 'batchSaved', { count: ids.length }))
        } catch (error) {
          if (mountedRef.current) showError(error?.code === 'MODEL_VISIBILITY_LAST' ? t('modelVisibilityLast') : t('modelVisibilityFailed'))
        } finally {
          if (mountedRef.current) setAction('')
        }
      }
      const undoBatch = async () => {
        if (!lastBatch || action || dirty) return
        const { ids, enabled } = lastBatch
        setLastBatch(null)
        await toggleModelBatch(ids, !enabled, false)
      }
      const toggleModel = (id, enabled) => toggleModelBatch([id], enabled)
      const toggleSelection = (id, checked) => setSelectedIds((old) => {
        const next = new Set(old)
        if (checked) next.add(id); else next.delete(id)
        return next
      })
      const selectShownModels = () => setSelectedIds((old) => new Set([...old, ...shown.map((item) => item.id)]))
      const deselectShownModels = () => setSelectedIds((old) => {
        const next = new Set(old)
        for (const item of shown) next.delete(item.id)
        return next
      })
      const toggleSelectedModels = (enabled) => toggleModelBatch(selectedModels.map((item) => item.id), enabled)

      return h(SettingsSection, { active: active ? 'models' : '', group: 'models', role: 'tabpanel', id: `cb-panel-${region}-models`, 'aria-labelledby': `cb-tab-${region}-models` },
        h(SectionHeading, {
          kind: 'models',
          actions: h('div', { style: { ...rowStyle, gap: 8, flexWrap: 'wrap' } },
            h(Chip, { tone: enabledCount ? 'ok' : 'plain', dot: enabledCount > 0 }, translate(t, 'modelsEnabledChip', { total: models.length, enabled: enabledCount })),
            Number.isFinite(catalog?.fetchedAt) ? h('span', { style: { fontSize: 12, color: T_MUTED, whiteSpace: 'nowrap' } }, translate(t, 'modelsUpdatedAt', { time: formatTime(catalog.fetchedAt) })) : null,
            h('button', { type: 'button', disabled: !!action || dirty || !snapshotReady, onClick: refreshModels, className: 'cb-btn cb-btn-sm' }, action === 'refreshModels' || catalog?.state === 'checking' ? t('refreshing') : t('refreshModels')))
        }, t('models')),
        !models.length ? h(Notice, null, catalog?.errorMessage || t('catalogEmpty')) : null,
        catalog?.state === 'stale' ? h(Notice, null, translate(t, 'catalogStale', { message: catalog.errorMessage })) : null,
        models.length ? h(React.Fragment, null,
          h('div', { className: 'cb-toolbar', style: selectedModels.length ? { borderColor: 'var(--cb-brand-border)', background: 'var(--cb-brand-soft)' } : undefined },
            h('div', { className: 'cb-toolbar-row' },
              h(Segmented, {
                ariaLabel: t('modelState'),
                value: modelStateFilter,
                onChange: setModelStateFilter,
                options: [
                  { value: 'all', label: translate(t, 'modelsTabAll', { count: models.length }) },
                  { value: 'enabled', label: `${t('modelEnabled')} ${enabledCount}` },
                  { value: 'disabled', label: `${t('modelDisabled')} ${models.length - enabledCount}` }
                ]
              }),
              h('input', { type: 'search', className: 'cb-input', value: search, onChange: (event) => setSearch(event.target.value), placeholder: t('searchModels'), 'aria-label': t('searchModels'), style: { flex: '1 1 180px', minWidth: 150, maxWidth: 320, minHeight: 28, fontSize: 12.5 } }),
              h('div', { role: 'group', 'aria-label': t('modelCapabilitiesAria'), className: 'cb-seg' },
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capImages, onClick: () => setCapImages((v) => !v) }, t('images')),
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capReasoning, onClick: () => setCapReasoning((v) => !v) }, t('efforts')),
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capLowMult, onClick: () => setCapLowMult((v) => !v) }, '≤1×'))),
            h('div', { className: 'cb-toolbar-row' },
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: T_MUTED } },
                h('span', null, t('imagesShort')),
                h(SafeExternalLink, { href: t('toolCoverageUrl') }, `${t('toolCoverage')} ↗`),
                h(Hint, { label: t('hintShow') }, t('imagesHelp'))),
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => toggleSelectedModels(false), className: 'cb-btn cb-btn-sm' }, selectedModels.length ? `${t('disableSelected')} (${selectedModels.length})` : t('disableSelected')),
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => toggleSelectedModels(true), className: selectedModels.length ? 'cb-btn cb-btn-sm cb-btn-primary' : 'cb-btn cb-btn-sm' }, selectedModels.length ? `${t('enableSelected')} (${selectedModels.length})` : t('enableSelected')),
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => setSelectedIds(new Set()), className: 'cb-btn cb-btn-sm cb-btn-ghost' }, t('clearSelection')),
                lastBatch ? h('button', { type: 'button', disabled: !!action || dirty || readOnly, onClick: undoBatch, className: 'cb-btn cb-btn-sm' }, t('undoBatch')) : null))),
          h('div', { className: 'cb-table-wrap', role: 'region', tabIndex: 0, 'aria-label': t('models'), style: { maxHeight: 540 } }, h('table', { className: 'cb-table' },
            h('thead', null, h('tr', null,
              h('th', { scope: 'col', style: { width: 34 } }, h('input', {
                type: 'checkbox',
                'aria-label': t('selectAll'),
                checked: shown.length > 0 && shown.every((item) => selectedIds.has(item.id)),
                disabled: !!action || dirty || readOnly || shown.length === 0,
                onChange: (event) => { if (event.target.checked) selectShownModels(); else deselectShownModels() }
              })),
              ...['modelName', 'modelState', 'multiplier', 'efforts', 'context', 'images'].map((key) => {
                const sortable = ['modelName', 'modelState', 'multiplier', 'context'].includes(key)
                const numericCol = key === 'multiplier' || key === 'context'
                const activeSort = sortKey === key
                const cycle = () => {
                  if (!activeSort) { setSortKey(key); setSortDir(1) }
                  else if (sortDir === 1) setSortDir(-1)
                  else { setSortKey(''); setSortDir(1) }
                }
                return h('th', { key, scope: 'col', className: numericCol ? 'cb-th-num' : undefined, ...(sortable ? { 'aria-sort': activeSort ? (sortDir === 1 ? 'ascending' : 'descending') : 'none' } : {}) },
                  sortable ? h('button', { type: 'button', onClick: cycle, title: t('sortHint'), className: 'cb-btn cb-btn-ghost cb-btn-sm', style: { minHeight: 24, padding: '0 4px', fontSize: 11.5, color: activeSort ? T_TEXT : T_MUTED, fontWeight: activeSort ? 650 : 600 } },
                    t(key), activeSort ? (sortDir === 1 ? ' ↑' : ' ↓') : '') : t(key))
              }),
              h('th', { scope: 'col', className: 'cb-th-num', style: { width: 62 } }, t('modelEnable')))),
            h('tbody', null,
              ...shown.map((item) => {
                const modelEnabled = !hiddenModels.has(item.id)
                return h('tr', { key: item.id, className: modelEnabled ? undefined : 'cb-row-disabled' },
                  h('td', { style: { whiteSpace: 'nowrap' } }, h('input', {
                    type: 'checkbox', checked: selectedIds.has(item.id), disabled: !!action || dirty || readOnly,
                    'aria-label': `${t('selectColumn')} ${item.name}`,
                    onChange: (event) => toggleSelection(item.id, event.target.checked)
                  })),
                  h('td', null,
                    h('div', { style: { fontWeight: 600, color: T_TEXT } }, item.name),
                    h('code', { className: 'cb-mono', style: { color: T_MUTED, fontSize: 11.5, overflowWrap: 'anywhere' } }, item.id)),
                  h('td', { style: { whiteSpace: 'nowrap' } }, h(Chip, { tone: modelEnabled ? 'ok' : 'plain', dot: modelEnabled }, t(modelEnabled ? 'modelEnabled' : 'modelDisabled'))),
                  h('td', { className: 'cb-td-num', style: { whiteSpace: 'nowrap' } }, typeof item.multiplier === 'number'
                    ? (item.multiplier >= 2 ? h(Chip, { tone: 'warn' }, `×${item.multiplier}`) : h('span', { className: 'cb-mono' }, `×${item.multiplier}`))
                    : item.credits || t('unknown')),
                  h('td', { style: { color: T_MUTED, fontSize: 12 } }, item.efforts?.map((option) => option.id).join(' / ') || t('noEffort')),
                  h('td', { className: 'cb-td-num', style: { whiteSpace: 'nowrap' } }, item.contextWindow
                    ? h('div', { style: { display: 'grid', gap: 4, minWidth: 86, justifyItems: 'end' } },
                        h('span', { className: 'cb-mono', style: { fontSize: 12 } }, item.contextWindow.toLocaleString()),
                        h('div', { style: { width: '100%', height: 4, borderRadius: 999, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
                          h('div', { style: { width: `${Math.max(8, Math.round((item.contextWindow / maxCtxWindow) * 100))}%`, height: '100%', background: 'var(--cb-accent)', borderRadius: 999 } })))
                    : t('unknown')),
                  h('td', { style: { whiteSpace: 'nowrap' } }, item.supportsImages === true
                    ? h(Chip, { tone: 'brand' }, t('imagesYes'))
                    : h('span', { style: { color: T_MUTED, fontSize: 12 } }, t('imagesNo'))),
                  h('td', { className: 'cb-td-num cb-td-action', style: { whiteSpace: 'nowrap' } }, h(Switch, { checked: modelEnabled, disabled: !!action || dirty || readOnly, label: `${t('modelEnable')} ${item.name}`, onChange: (next) => toggleModel(item.id, next) })))
              }),
              !shown.length ? h('tr', null, h('td', { colSpan: 8, style: { padding: 0 } }, h(EmptyState, {
                icon: 'models',
                title: t('noMatches'),
                actionLabel: (search || modelStateFilter !== 'all' || capImages || capReasoning || capLowMult) ? t('resetFilters') : '',
                onAction: () => { setSearch(''); setModelStateFilter('all'); setCapImages(false); setCapReasoning(false); setCapLowMult(false) }
              }))) : null)))) : null,
        h('div', { style: { ...rowStyle, justifyContent: 'space-between', alignItems: 'center', gap: 12 } },
          h('span', { style: { fontSize: 12.5, color: T_MUTED } }, translate(t, 'modelsSelectionStatus', { total: models.length, selected: selectedModels.length, hidden: hiddenCount })),
          h('span', { style: { fontSize: 12, color: T_MUTED, textAlign: 'right' } }, t('creditsNote'))))
    })
    // 多账号管理页签：独立管理账号增删改、额度查询缓存、授权引导与打卡/续期维护状态
    const AccountsTab = React.memo(function AccountsTab({
      active, region, t, statusUrl, actionUrl, accountsUrl, officialHome,
      accountState, accountError, rotation, cliRuntime, usageSummary, maintenance,
      snapshotReady, activeRegion, action, dirty, readOnly,
      mountedRef, fetchBounded, applyStatus, setAction, clearNotice,
      showOk, showError, showInfo, guidance, accountAction, revealCliPath, onGoToRewrite
    }) {
      const [balances, setBalances] = React.useState({})
      const [quotaUrls, setQuotaUrls] = React.useState({})
      const [quotaBusy, setQuotaBusy] = React.useState({})
      const [quotaNotes, setQuotaNotes] = React.useState({})
      const [addStep, setAddStep] = React.useState('')
      const [pendingAdd, setPendingAdd] = React.useState('')
      const [confirmAccountRemoval, setConfirmAccountRemoval] = React.useState('')
      const [renamingId, setRenamingId] = React.useState('')
      const [renameDraft, setRenameDraft] = React.useState('')
      const [maintBusy, setMaintBusy] = React.useState('')
      // 用状态时间快照代替渲染函数内直接调用 Date.now()，保持 React 19 纯渲染约束
      const [nowMs, setNowMs] = React.useState(() => Date.now())
      const quotaAsked = React.useRef(null)
      const quotaSeq = React.useRef({})
      const quotaActionSeq = React.useRef({})

      const nextQuotaSeq = (key) => {
        const next = (quotaSeq.current[key] || 0) + 1
        quotaSeq.current[key] = next
        return next
      }

      const nextQuotaActionSeq = (key) => {
        const next = (quotaActionSeq.current[key] || 0) + 1
        quotaActionSeq.current[key] = next
        return next
      }

      const clearAccountUiCache = (id) => {
        if (!id) return
        nextQuotaSeq(id)
        nextQuotaActionSeq(id)
        quotaAsked.current?.delete(id)
        setQuotaBusy((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
        setBalances((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
        setQuotaUrls((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
        setQuotaNotes((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
      }

      const loadBalances = async (rows) => {
        await Promise.all(rows.map(async (row) => {
          const key = row.id || 'legacy'
          const seq = nextQuotaSeq(key)
          try {
            const response = await fetchBounded(actionUrl, {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
              body: JSON.stringify({ action: 'quotaRead', accountId: row.id ?? null }), cache: 'no-store'
            }, 25000)
            const result = await response.json()
            if (!mountedRef.current || quotaSeq.current[key] !== seq) return
            const nextBal = (result && result.ok === true && result.balance)
              ? result.balance
              : { available: false, code: typeof result?.code === 'string' ? result.code : 'QUOTA_NOT_AUTHORIZED' }
            setBalances((current) => ({ ...current, [key]: nextBal }))
          } catch {
            if (!mountedRef.current || quotaSeq.current[key] !== seq) return
            quotaAsked.current?.delete(key)
            setBalances((current) => ({ ...current, [key]: { available: false, code: 'QUOTA_NETWORK' } }))
          }
        }))
      }

      React.useEffect(() => {
        quotaAsked.current?.clear()
      }, [actionUrl, region])

      React.useEffect(() => {
        setNowMs(Date.now())
      }, [balances])

      React.useEffect(() => {
        if (!snapshotReady || activeRegion === false) return
        if (!active || !accountState) return
        if (!quotaAsked.current) quotaAsked.current = new Map()
        const defaultSigned = Boolean(accountState.defaultLogin?.present && accountState.defaultLogin?.code === '')
        const includeDefault = region !== 'intl' || accountState.supported === false
        const rows = (includeDefault ? [{ id: null, pathError: false, signedIn: defaultSigned }] : [])
          .concat((accountState.accounts || []).map((account) => ({ id: account.id, pathError: account.pathError === true, signedIn: account.credentialsPresent === true })))
        // 凭据状态由未登录变为已登录后自动失效缓存并重新查询额度，避免卡在“无凭据”
        const pending = rows.filter((row) => !row.pathError && (!quotaAsked.current.has(row.id || 'legacy') || quotaAsked.current.get(row.id || 'legacy') !== row.signedIn))
        if (!pending.length) return
        for (const row of pending) quotaAsked.current.set(row.id || 'legacy', row.signedIn)
        loadBalances(pending)
      }, [snapshotReady, activeRegion, region, actionUrl, active, accountState])

      if (!accountState) {
        return h(SettingsSection, { role: 'tabpanel', id: `cb-panel-${region}-accounts`, 'aria-labelledby': `cb-tab-${region}-accounts`, className: 'cb-section-plain', group: 'accounts', active: active ? 'accounts' : '' },
          h('div', { role: 'status', 'aria-label': t('accountsTitle'), style: { display: 'grid', gap: 10 } },
            h(Skeleton, { height: 24, width: '36%' }),
            h(Skeleton, { height: 76 }),
            h(Skeleton, { height: 76 })))
      }

      const runAccountAction = async (name, id, extra) => {
        const ok = await accountAction(name, id, extra)
        if (ok && mountedRef.current) {
          setConfirmAccountRemoval('')
          if (name === 'remove') clearAccountUiCache(id)
        }
        return ok
      }

      const postAccounts = async (body) => {
        try {
          const response = await fetchBounded(accountsUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify(body), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return null
          if (!response.ok || !isStatus(result)) { showError(typeof result.message === 'string' ? result.message : t('actionFailed')); return null }
          applyStatus(result)
          return result
        } catch { if (mountedRef.current) showError(t('actionFailed')); return null }
      }

      const addAccount = async () => {
        if (action || dirty || readOnly || accountState.storageError) return
        const beforeIds = new Set((accountState.accounts ?? []).map((item) => item.id))
        const taken = new Set((accountState.accounts ?? []).map((item) => item.label))
        let index = 1
        while (taken.has(translate(t, 'accountAutoLabel', { count: index })) && index < 99) index += 1
        const label = translate(t, 'accountAutoLabel', { count: index })
        setAction('accounts'); clearNotice(); setAddStep('started')
        try {
          const added = await postAccounts({ action: 'add', label })
          if (!mountedRef.current) return
          if (!added) { setAddStep(''); return }
          const createdList = added.accounts?.accounts ?? []
          // 优先使用服务端精准返回的 addedAccountId，其次通过 ID 差集识别，最后再回退 label 匹配
          const createdId = (typeof added.addedAccountId === 'string' && added.addedAccountId)
            || createdList.find((item) => !beforeIds.has(item.id))?.id
            || createdList.find((item) => item.label === label)?.id
          if (!createdId) { showError(t('actionFailed')); setAddStep(''); return }
          setPendingAdd(createdId)
          const prepared = await postAccounts({ action: 'prepareLogin', id: createdId })
          if (!mountedRef.current) return
          if (!prepared) {
            setAddStep('')
            setPendingAdd('')
            // 自动回滚未初始化的占位账号，避免 CLI 未就绪时重复点击新增残留孤儿账号
            const removed = await postAccounts({ action: 'remove', id: createdId })
            if (removed && mountedRef.current) clearAccountUiCache(createdId)
          }
        } finally { if (mountedRef.current) setAction('') }
      }

      const confirmAccountLogin = async () => {
        if (action || readOnly) return
        setAction('accounts')
        try {
          const response = await fetchBounded(`${statusUrl}?checkCli=1`, { cache: 'no-store' }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok || !isStatus(result)) { showError(t('actionFailed')); return }
          applyStatus(result)
          const row = (result.accounts?.accounts ?? []).find((item) => item.id === pendingAdd)
          if (row?.credentialsPresent) {
            const confirmedId = pendingAdd
            clearAccountUiCache(confirmedId)
            quotaAsked.current?.set(confirmedId, true)
            void loadBalances([{ id: confirmedId, pathError: false }])
            showOk(t('accountLoginConfirmed'))
            setAddStep('')
            setPendingAdd('')
          }
          else showInfo(t('accountLoginNotYet'))
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }

      const cancelAdd = async () => {
        if (action || readOnly) return
        const id = pendingAdd
        const signedIn = Boolean((accountState.accounts ?? []).find((item) => item.id === id)?.credentialsPresent)
        setAddStep(''); setPendingAdd('')
        if (id && !signedIn) {
          setAction('accounts')
          try {
            const removed = await postAccounts({ action: 'remove', id })
            if (removed && mountedRef.current) clearAccountUiCache(id)
          } finally { if (mountedRef.current) setAction('') }
        }
      }

      const quotaAction = async (name, accountId) => {
        const key = accountId || 'legacy'
        if (quotaBusy[key]) return
        const seq = nextQuotaActionSeq(key)
        nextQuotaSeq(key)
        setQuotaBusy((current) => ({ ...current, [key]: true })); clearNotice()
        setQuotaNotes((current) => ({ ...current, [key]: null }))
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: name, accountId: accountId ?? null }), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current || quotaActionSeq.current[key] !== seq) return
          if (!result || result.ok !== true) {
            const code = typeof result?.code === 'string' ? result.code : ''
            setQuotaNotes((current) => ({
              ...current,
              [key]: { tone: 'bad', text: code && guidance(code) ? guidance(code) : (typeof result?.message === 'string' && result.message ? result.message : t('quotaFailed')) }
            }))
            if (name !== 'quotaPoll') setQuotaUrls((current) => ({ ...current, [key]: '' }))
            return
          }
          if (result.balance) setBalances((current) => ({ ...current, [key]: result.balance }))
          if (name === 'quotaStart') {
            const url = typeof result.url === 'string' ? result.url : ''
            setQuotaUrls((current) => ({ ...current, [key]: url }))
            if (url) showInfo(t('quotaAuthorizeHint')); else showError(t('quotaUnavailable'))
          } else if (name === 'quotaDisconnect') {
            setQuotaUrls((current) => ({ ...current, [key]: '' })); showOk(t('quotaDisconnected'))
          } else {
            setQuotaUrls((current) => ({ ...current, [key]: '' }))
            setQuotaNotes((current) => ({
              ...current,
              [key]: { tone: 'ok', text: translate(t, 'quotaRefreshedAt', { time: formatTime(Date.now()) }) }
            }))
          }
        } catch {
          if (mountedRef.current && quotaActionSeq.current[key] === seq) showError(t('quotaFailed'))
        } finally {
          if (mountedRef.current && quotaActionSeq.current[key] === seq) {
            setQuotaBusy((current) => { const next = { ...current }; delete next[key]; return next })
          }
        }
      }

      const creditPackages = (key) => {
        const bal = balances[key]
        if (!bal || !bal.available) return null
        const qBusy = quotaBusy[key] === true
        const accountId = key === 'legacy' ? null : key
        const packages = bal.packages ?? []
        if (!packages.length) return h('span', { style: { fontSize: 12, color: T_MUTED } }, t('quotaEmpty'))
        return h('details', { style: { width: '100%', paddingTop: 6, borderTop: '1px solid var(--cb-border-subtle)' } },
          h('summary', { style: { cursor: 'pointer', fontSize: 12, color: T_MUTED, display: 'flex', alignItems: 'center', gap: 6 } },
            h(Chevron, { size: 11 }),
            translate(t, 'quotaPackages', { count: packages.length })),
          h('div', { style: { display: 'grid', gap: 8, marginTop: 8 } },
            ...packages.map((item, index) => {
              const pTotal = Number(item.total) || 0
              const pRemain = Math.max(0, Number(item.remain) || 0)
              const pPct = pTotal > 0 ? Math.min(100, Math.round((pRemain / pTotal) * 100)) : 0
              const expMs = item.expireAt ? (typeof item.expireAt === 'number' ? item.expireAt : Date.parse(item.expireAt)) : NaN
              const daysLeft = Number.isFinite(expMs) ? Math.ceil((expMs - nowMs) / 86400000) : null
              const expUrgent = daysLeft !== null && daysLeft <= 7
              return h('div', { key: (item.name || 'pkg') + index, style: { display: 'grid', gap: 4, fontSize: 12, color: T_MUTED } },
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                  h('span', { style: { color: T_TEXT, fontWeight: 500 } }, item.name),
                  h('span', { className: 'cb-mono', style: { fontSize: 11.5 } }, `${pRemain} / ${pTotal}`)),
                Number.isFinite(expMs) ? h('span', { style: { fontSize: 11.5, color: expUrgent ? T_WARN : T_MUTED, fontWeight: expUrgent ? 600 : 400 } },
                  translate(t, 'quotaExpire', { time: formatTime(expMs) }) + (daysLeft !== null && daysLeft >= 0 ? translate(t, 'quotaDaysLeft', { days: daysLeft }) : '')) : null,
                pTotal > 0 ? h('div', { style: { height: 4, borderRadius: 999, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
                  h('div', { style: { width: `${pPct}%`, height: '100%', borderRadius: 999, background: pPct < 10 ? T_DANGER : pPct < 30 ? T_WARN : 'var(--cb-accent)' } })) : null)
            }),
            bal.source === 'device' ? h('button', { type: 'button', disabled: qBusy, className: 'cb-btn cb-btn-sm cb-btn-ghost', style: { justifySelf: 'start', marginTop: 2 }, onClick: () => quotaAction('quotaDisconnect', accountId) }, t('quotaDisconnect')) : null))
      }

      const creditPanel = (key, { showPackages = true } = {}) => {
        const bal = balances[key]
        const qBusy = quotaBusy[key] === true
        const accountId = key === 'legacy' ? null : key
        const safeOfficialHome = typeof bal?.officialHome === 'string' && /^https:\/\//iu.test(bal.officialHome) ? bal.officialHome : officialHome
        const official = h(SafeExternalLink, { href: safeOfficialHome, style: { fontSize: 12, whiteSpace: 'nowrap' } }, `${t('openHome')} ↗`)
        if (!bal) return h('div', { className: 'cb-credit-panel', role: 'status', 'aria-label': t('quotaLoading') },
          h(Skeleton, { height: 26 }),
          h(Skeleton, { height: 8, width: '72%' }))
        if (!bal.available) {
          const url = quotaUrls[key]
          const identityExplains = key === 'legacy' && String(bal.code ?? '').startsWith('CLI_CREDENTIAL_')
          const regionHostRe = region === 'intl' ? /(?:^|\.)(?:workbuddy|codebuddy)\.ai$/iu : /(?:^|\.)(?:workbuddy|codebuddy)\.cn$/iu
          let foreignLink = false
          if (url) {
            try { foreignLink = !regionHostRe.test(new URL(String(url)).hostname) } catch { foreignLink = true }
          }
          return h('div', { className: 'cb-credit-panel', style: { justifyItems: 'start' } },
            identityExplains ? null : h('span', { style: { fontSize: 12, color: T_MUTED, lineHeight: 1.5 } }, guidance(bal.code ?? 'QUOTA_NOT_AUTHORIZED') || t('quotaNotAuthorized')),
            url ? h('div', { style: { display: 'grid', gap: 6, width: '100%' } },
              h('code', { className: 'cb-input cb-mono', style: { padding: '6px 8px', overflowWrap: 'anywhere', fontSize: 11.5 } }, url),
              foreignLink ? h('span', { style: { fontSize: 11.5, color: T_WARN } }, t('quotaAuthForeignRegion')) : null,
              h('div', { style: rowStyle },
                h('button', { type: 'button', disabled: qBusy, className: 'cb-btn cb-btn-sm', onClick: async () => { try { await copyText(url); showOk(t('copied')) } catch { showError(t('actionFailed')) } } }, t('copyAuthLink')),
                h('button', { type: 'button', disabled: qBusy, className: 'cb-btn cb-btn-sm', onClick: () => quotaAction('quotaPoll', accountId) }, qBusy ? t('saving') : t('quotaCompleteAuth')))) : null,
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', flexWrap: 'wrap' } },
              url ? null : h('button', { type: 'button', disabled: qBusy, className: 'cb-btn cb-btn-sm', onClick: () => quotaAction('quotaStart', accountId) }, qBusy ? t('saving') : t('quotaAuthorize')),
              official))
        }
        const qTotal = Number(bal.total) || 0
        const qRemain = Math.max(0, Number(bal.remain) || 0)
        const qPct = qTotal > 0 ? Math.min(100, Math.round((qRemain / qTotal) * 100)) : 0
        const barBg = qPct < 10 ? T_DANGER : qPct < 30 ? T_WARN : 'var(--cb-accent)'
        return h('div', { className: 'cb-credit-panel' },
          h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } },
              h('span', { className: 'cb-mono', style: { fontSize: 22, fontWeight: 650, color: T_TEXT, letterSpacing: '-.025em', lineHeight: 1.1 } }, String(bal.remain ?? 0)),
              h('span', { style: { fontSize: 11.5, color: T_MUTED } }, `${t('quotaUnit')} · ${t('quotaRemain')}`)),
            h('div', { className: 'cb-num', style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: T_MUTED, flexWrap: 'wrap' } },
              h('span', null, `${t('quotaTotal')} `, h('strong', { style: { color: T_TEXT, fontWeight: 550 } }, String(bal.total ?? 0))),
              h('span', { style: { opacity: .4 } }, '/'),
              h('span', null, `${t('quotaUsed')} `, h('strong', { style: { color: T_TEXT, fontWeight: 550 } }, String(bal.used ?? 0))))),
          qTotal > 0 ? h('div', { title: `${qPct}%`, style: { width: '100%', height: 6, borderRadius: 999, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
            h('div', { style: { width: `${qPct}%`, height: '100%', borderRadius: 999, background: barBg, transition: 'width .2s ease-out' } })) : null,
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 12, color: T_MUTED } },
              `${qTotal > 0 ? translate(t, 'quotaPctLeft', { pct: qPct }) : ''}${t(bal.source === 'cli' ? 'quotaSourceCli' : 'quotaSourceDevice')}`),
            official),
          showPackages ? creditPackages(key) : null)
      }

      const usageLine = (account) => account
        ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountUsage', { calls: account.usage?.calls || 0, input: account.usage?.inputTokens || 0, output: account.usage?.outputTokens || 0, cancelled: account.usage?.cancelledRequests || 0, offloads: account.usage?.imageOffloadRequests || 0, images: account.usage?.offloadImagesRequested || 0, history: account.usage?.historyOffloadedImages || 0 }))
        : null
      const lastUsedLine = (account) => account?.lastUsedAt
        ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'lastUsed', { time: formatTime(account.lastUsedAt) }))
        : null
      const copyLoginCommand = async (command) => {
        try { await copyText(command); showOk(t('copiedLoginCommand')) } catch { showInfo(t('loginHelp')) }
      }

      const accountRows = Array.isArray(accountState.accounts) ? accountState.accounts : []
      const multiSupported = accountState.supported === true
      const includeDefault = region !== 'intl' || !multiSupported
      const currentAccount = multiSupported ? (accountRows.find((item) => item.id === (accountState.selectedId ?? null)) ?? null) : null
      const currentSignedIn = currentAccount ? currentAccount.credentialsPresent === true : false
      const currentKey = currentAccount ? currentAccount.id : 'legacy'
      const currentLabel = currentAccount ? (currentAccount.identity?.nickname || currentAccount.label) : (includeDefault ? t('accountDefaultAccount') : '—')
      const currentIdentity = currentAccount ? currentAccount.identity : accountState.defaultLogin
      const currentIdentityCode = currentAccount ? currentAccount.identityCode : accountState.defaultLogin?.code
      const signedInCount = (includeDefault ? (accountState.defaultLogin?.present && accountState.defaultLogin?.code === '' ? 1 : 0) : 0) + (multiSupported ? accountRows.filter((item) => item.credentialsPresent).length : 0)
      const totalAccountSlots = (multiSupported ? accountRows.length : 0) + (includeDefault ? 1 : 0)
      const noDefaultHere = !includeDefault && !currentAccount
      const currentBalance = balances[currentKey]
      const pendingRow = pendingAdd ? accountRows.find((item) => item.id === pendingAdd) ?? null : null
      const addCommand = pendingRow?.loginCommand || ''
      const rotationOn = (rotation ?? 'off') === 'quota'

      const summaryCells = [
        ['cb-account-current', 'accountSummaryCurrent', currentLabel, true],
        ['cb-account-list', 'accountSummarySigned', `${signedInCount} / ${totalAccountSlots}`, true],
        ['cb-account-current', 'quotaRemain', !noDefaultHere && currentBalance?.available ? translate(t, 'accountCreditsLeft', { credits: currentBalance.remain ?? 0 }) : '—', !noDefaultHere && Boolean(currentBalance?.available)],
        ...(multiSupported ? [['cb-rewrite', 'accountSummaryRotation', rotationOn ? t('accountOn') : t('accountOff'), rotationOn]] : [])
      ]

      const identityLine = (identity, code) => {
        if (!identity) return null
        if (identity.present && code === '') {
          return h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountIdentity', {
            nickname: identity.nickname || t('sizeUnknown'),
            uid: identity.uid ? identity.uid.slice(0, 8) : t('sizeUnknown'),
            time: identity.expiresAt ? formatTime(identity.expiresAt) : t('sizeUnknown')
          }))
        }
        if (code === 'CLI_CREDENTIAL_FOREIGN_REGION') {
          return h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountIdentityFOREIGN_REGION', {
            nickname: identity.nickname || t('sizeUnknown'),
            domain: identity.domain || t('sizeUnknown')
          }))
        }
        return h('span', { style: { fontSize: 12, color: T_MUTED } }, t(code ? 'accountIdentity' + code.replace('CLI_CREDENTIAL_', '') : 'accountNoCredential'))
      }

      const quotaNoteLine = (key) => {
        const note = quotaNotes[key]
        if (!note) return null
        return h('span', { style: { fontSize: 12, color: note.tone === 'bad' ? T_WARN : T_MUTED } }, note.text)
      }
      const rowStatus = (account) => account.pathError ? t('accountPathError')
        : account.credentialsPresent ? t('accountStatusSignedIn')
          : t('accountNoCredential')

      const refreshAll = async () => {
        const targets = []
        const everyday = accountState.defaultLogin
        if (includeDefault && (
          (everyday?.present && (everyday.code === '' || everyday.code === 'CLI_CREDENTIAL_EXPIRED' || everyday.code === 'CLI_CREDENTIAL_ENCRYPTED'))
          || balances.legacy?.available === true
        )) targets.push(null)
        for (const account of accountRows) {
          if (!multiSupported) break
          if (account.pathError) continue
          if (
            account.credentialsPresent === true
            || account.identityCode === 'CLI_CREDENTIAL_ENCRYPTED'
            || account.identityCode === 'CLI_CREDENTIAL_EXPIRED'
            || balances[account.id]?.available === true
          ) targets.push(account.id)
        }
        await Promise.all(targets.map((id) => quotaAction('quotaRefresh', id)))
      }

      const accountDisplayName = (key) => {
        if (!key || key === 'legacy') return accountState.defaultLogin?.nickname || t('accountDefaultAccount')
        const matched = accountRows.find((r) => r.id === key)
        return matched?.identity?.nickname || matched?.label || String(key).slice(0, 8)
      }

      const runMaintenance = async (kind, payload = { all: true }) => {
        if (maintBusy) return
        setMaintBusy(kind)
        clearNotice()
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: kind, ...payload }),
            cache: 'no-store'
          }, 120000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok) { showError(typeof result?.message === 'string' ? result.message : t('actionFailed')); return }
          let summary = ''
          if (result?.results && typeof result.results === 'object' && Object.keys(result.results).length > 0) {
            const entries = Object.entries(result.results)
            let okCount = 0
            let failCount = 0
            const lines = []
            for (const [acctKey, item] of entries) {
              const rec = item?.checkin || item?.keepalive
              const ok = Boolean(item?.ok)
              if (ok) okCount += 1
              else failCount += 1
              const msg = rec?.message || item?.message || (ok ? 'OK' : (item?.code || t('actionFailed')))
              lines.push(translate(t, 'maintBatchItem', { icon: ok ? '✓' : '✗', name: accountDisplayName(acctKey), msg }))
            }
            const head = translate(t, 'maintBatchHead', { ok: okCount, fail: failCount })
            summary = `${head}\n${lines.join('\n')}`
          } else {
            const rec = result?.checkin || result?.keepalive
            summary = rec?.message || result?.message || (result?.ok ? 'OK' : (result?.error || t('actionFailed')))
          }
          const msgText = translate(t, kind === 'checkin' ? 'checkinDone' : 'keepaliveDone', { msg: summary })
          if (result?.ok === false) showError(msgText); else showOk(msgText)
          try {
            const st = await fetchBounded(statusUrl, { cache: 'no-store' }, 15000).then((r) => r.ok ? r.json() : null)
            if (mountedRef.current && isStatus(st)) applyStatus(st)
          } catch { /* ignore */ }
        } catch {
          if (mountedRef.current) showError(t('actionFailed'))
        } finally {
          if (mountedRef.current) setMaintBusy('')
        }
      }

      const maintBadgeLine = (key) => {
        const ck = maintenance?.checkin?.[key]
        const ka = maintenance?.keepalive?.[key]
        if (!ck && !ka) return null
        return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5, color: T_MUTED } },
          ck ? h(Chip, { tone: ck.ok ? (ck.notRecorded ? 'plain' : 'ok') : 'warn' }, ck.message || (ck.ok ? 'OK' : ck.code)) : null,
          ka ? h(Chip, { tone: ka.ok ? 'plain' : 'warn' }, ka.message || (ka.ok ? 'OK' : ka.code)) : null)
      }

      const creditActions = (key, buttons) => h('div', { style: { display: 'grid', gap: 8, justifyItems: 'stretch', minWidth: 0 } },
        creditPanel(key, { showPackages: true }),
        quotaNoteLine(key),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' } }, buttons))

      const rowBlock = (key, title, statusText, detail, buttons, withCredits = true, rowIdentity = null, rowIdentityCode = '') => {
        const cleanSigned = rowIdentity?.present && rowIdentityCode === ''
        const displayName = cleanSigned ? (rowIdentity.nickname || title) : title
        return h('div', { key, className: 'cb-acct-row' },
          h('div', { className: 'cb-acct-grid' },
            h('div', { style: { display: 'grid', gap: 8, minWidth: 0 } },
              h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 } },
                h(AvatarBadge, { name: displayName, tone: cleanSigned ? 'ok' : 'brand', small: true }),
                h('div', { style: { display: 'grid', gap: 4, minWidth: 0 } },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('strong', { style: { fontSize: 14.5, fontWeight: 650, color: T_TEXT, lineHeight: 1.3 } }, displayName),
                    cleanSigned ? h(Chip, { tone: 'ok', dot: true }, t('accountStatusSignedIn')) : null),
                  cleanSigned
                    ? h('span', { className: 'cb-mono', style: { fontSize: 11.5, color: T_MUTED } },
                        `${rowIdentity.uid ? rowIdentity.uid.slice(0, 8) : t('sizeUnknown')} · ${t('validUntilLabel')} ${rowIdentity.expiresAt ? formatTime(rowIdentity.expiresAt) : t('sizeUnknown')}`)
                    : null)),
              statusText ? h('span', { style: { fontSize: 12, color: T_MUTED } }, statusText) : null,
              detail,
              maintBadgeLine(key)),
            withCredits
              ? creditActions(key, buttons)
              : h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', alignSelf: 'center' } }, buttons)))
      }

      const otherRows = []
      if (currentAccount && region !== 'intl') {
        const defId = accountState.defaultLogin
        const defClean = defId?.present && defId.code === ''
        otherRows.push(rowBlock('legacy', t('accountDefaultAccount'),
          accountState.defaultAccountId ? (defId?.present ? null : t('accountNoCredential')) : t('accountDefaultEmpty'),
          h(React.Fragment, null,
            !defClean && defId?.present ? identityLine(defId, defId.code) : null),
          [h('button', { key: 'use', type: 'button', className: 'cb-btn cb-btn-sm', disabled: !!action || dirty || readOnly || !!accountState.storageError, onClick: () => runAccountAction('select', null) }, t('accountUse'))],
          true, defId, defId?.code ?? ''))
      }
      for (const account of accountRows) {
        if (currentAccount && account.id === currentAccount.id) continue
        if (addStep && pendingAdd === account.id) continue
        const signedIn = account.credentialsPresent === true
        const cleanSigned = signedIn && account.identity?.present && (account.identityCode ?? '') === ''
        const buttons = [h('button', { key: 'use', type: 'button', className: 'cb-btn cb-btn-sm', disabled: !!action || dirty || readOnly || account.pathError, onClick: () => runAccountAction('select', account.id) }, t('accountUse'))]
        if (renamingId === account.id) {
          const commitRename = async () => {
            if (!renameDraft.trim() || action || readOnly) return
            const ok = await runAccountAction('rename', account.id, { label: renameDraft.trim() })
            if (ok && mountedRef.current) { setRenamingId(''); setRenameDraft('') }
          }
          buttons.push(h(InlineRename, {
            key: 'rename-form',
            compact: true,
            value: renameDraft,
            onChange: setRenameDraft,
            onSave: commitRename,
            onCancel: () => { setRenamingId(''); setRenameDraft('') },
            placeholder: account.label,
            ariaLabel: t('accountLabel'),
            saveLabel: t('renameSaveBtn'),
            cancelLabel: t('renameCancelBtn'),
            disabled: !!action || readOnly
          }))
        } else {
          buttons.push(h('button', { key: 'rename', type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', disabled: !!action || dirty || readOnly, onClick: () => { setConfirmAccountRemoval(''); setRenamingId(account.id); setRenameDraft(account.label || '') } }, t('renameBtn')))
        }
        if (confirmAccountRemoval === account.id) {
          buttons.push(h('button', { key: 'confirm', type: 'button', className: 'cb-btn cb-btn-sm cb-btn-danger', disabled: !!action || readOnly, onClick: () => runAccountAction('remove', account.id) }, t('accountConfirmRemove')))
          buttons.push(h('button', { key: 'cancel', type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: () => setConfirmAccountRemoval('') }, t('accountCancel')))
        } else {
          buttons.push(h('button', { key: 'remove', type: 'button', className: 'cb-btn cb-btn-sm cb-btn-danger-ghost', disabled: !!action || dirty || readOnly || account.activeCalls > 0, onClick: () => { setRenamingId(''); setRenameDraft(''); setConfirmAccountRemoval(account.id) } }, t('accountRemove')))
        }
        otherRows.push(rowBlock(account.id, account.identity?.nickname || account.label,
          account.exhaustedUntil ? translate(t, 'accountExhausted', { time: formatTime(account.exhaustedUntil) }) : signedIn ? null : rowStatus(account),
          h(React.Fragment, null,
            signedIn && !cleanSigned ? identityLine(account.identity, account.identityCode) : null,
            signedIn ? null : h('div', { style: { display: 'grid', gap: 8 } },
              h('button', { type: 'button', className: 'cb-btn cb-btn-sm', style: { justifySelf: 'start' }, disabled: !!action || dirty || readOnly || account.pathError, onClick: () => runAccountAction('prepareLogin', account.id) }, t('accountPrepare')),
              account.loginCommand ? h('code', { className: 'cb-input cb-mono', style: { padding: '6px 8px', overflowWrap: 'anywhere', fontSize: 11.5 } }, account.loginCommand) : null,
              account.loginCommand ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm', style: { justifySelf: 'start' }, onClick: () => copyLoginCommand(account.loginCommand) }, t('copyLogin')) : null)),
          buttons, signedIn, signedIn ? account.identity : null, account.identityCode ?? ''))
      }

      const currentDisplayName = (currentIdentity?.present && currentIdentityCode === '' && currentIdentity.nickname) ? currentIdentity.nickname : currentLabel
      return h(SettingsSection, { active: active ? 'accounts' : '', group: 'accounts', className: 'cb-section-plain', role: 'tabpanel', id: `cb-panel-${region}-accounts`, 'aria-labelledby': `cb-tab-${region}-accounts` },
        h('div', { style: { display: 'grid', gap: 4 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', { className: 'cb-card-hd-icon' }, h(Icon, { kind: 'accounts', size: 14 })),
            h('h2', { style: { margin: 0, fontSize: 15, fontWeight: 650, color: T_TEXT } }, t('accountsTitle')),
            h(Hint, { label: t('hintShow') }, [translate(t, 'accountValidation', { versions: accountState.requiredCliVersion || ACCOUNT_CLI_VERSION }), t('accountPrivacy')].join(' '))),
          // 使用 div 而非 p：Hint 浮层内部渲染 div 与 Notice(p)，放在 p 内会触发 React validateDOMNesting 非法嵌套警告
          h('div', { style: { margin: 0, fontSize: 12.5, color: T_MUTED, lineHeight: 1.5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
            h('span', null, t('accountNote')),
            cliRuntime === 'native' ? h(Hint, { label: t('hintShow') }, t('accountNativeNotice')) : null)),
        accountState.storageError ? h('p', { role: 'alert', style: { margin: 0, color: T_DANGER, fontSize: 12.5 } }, t('accountStoreError')) : null,
        accountError ? h('div', { role: 'alert', style: { padding: '10px 14px', borderRadius: 8, border: '1px solid var(--cb-danger-border)', background: 'var(--cb-danger-soft)', fontSize: 12.5, color: T_TEXT, display: 'grid', gap: 4 } },
          h('strong', null, translate(t, 'accountErrorTitle', { code: accountError })),
          guidance(accountError) ? h('span', { style: { color: T_MUTED } }, guidance(accountError)) : null) : null,
        !multiSupported ? h(Notice, null, t('accountUnsupported')) : null,
        h(React.Fragment, null,
          h('div', { className: 'cb-metric-strip' },
            ...summaryCells.map(([target, labelKey, val, tone], index) => h('button', {
              key: labelKey + index,
              type: 'button',
              className: 'cb-metric-item',
              onClick: () => {
                const targetId = `${target}-${region}`
                const go = () => {
                  const scope = document.querySelector(`[data-region="${region}"]`)
                  const node = scope?.querySelector(`#${targetId}`) || document.getElementById(targetId) || scope?.querySelector(`#${target}`) || document.getElementById(target)
                  if (node) node.scrollIntoView({ block: 'nearest' })
                }
                if (target === 'cb-rewrite') onGoToRewrite(go)
                else go()
              }
            },
            h('span', { className: 'cb-metric-label' }, t(labelKey)),
            h('strong', { style: { fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: tone ? T_TEXT : T_MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, val)))),
          h('div', { id: `cb-account-current-${region}`, className: 'cb-acct-card cb-acct-current' },
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', paddingBottom: 12, borderBottom: '1px solid var(--cb-border-subtle)' } },
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('strong', { style: { fontSize: 13.5, fontWeight: 600, color: T_TEXT } }, t('accountOverviewTitle')),
                noDefaultHere ? null : currentAccount && currentAccount.exhaustedUntil
                  ? h(Chip, { tone: 'warn', dot: true }, translate(t, 'accountExhausted', { time: formatTime(currentAccount.exhaustedUntil) }))
                  : h(Chip, { tone: 'brand', dot: true }, t('accountSelected')),
                noDefaultHere || currentAccount ? null : h(Chip, { tone: 'plain' }, t('accountDefaultAccount')),
                noDefaultHere || currentAccount ? null : h(Chip, { tone: 'plain' }, t('accountReadOnly'))),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                h('button', { type: 'button', disabled: !!action || !!maintBusy || Object.values(quotaBusy).some(Boolean) || dirty || readOnly || !!accountState.storageError, className: 'cb-btn cb-btn-primary cb-btn-sm', onClick: refreshAll, title: t('quotaRefreshAllNote') }, Object.values(quotaBusy).some(Boolean) ? t('quotaLoading') : t('quotaRefresh')),
                h('button', { type: 'button', disabled: !!action || !!maintBusy || dirty || readOnly || !!accountState.storageError, className: 'cb-btn cb-btn-sm', onClick: () => runMaintenance('checkin', { all: true }) }, maintBusy === 'checkin' ? t('checkinBusy') : t('checkinAll')),
                h('button', { type: 'button', disabled: !!action || !!maintBusy || dirty || readOnly || !!accountState.storageError, className: 'cb-btn cb-btn-sm', onClick: () => runMaintenance('keepalive', { all: true }) }, maintBusy === 'keepalive' ? t('keepaliveBusy') : t('keepaliveAll')),
                cliRuntime === 'native' ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: revealCliPath }, t('accountPickProgram')) : null)),
            noDefaultHere
              ? h('span', { style: { fontSize: 12.5, color: T_MUTED, lineHeight: 1.5 } }, t('accountDefaultEmpty'))
              : h(React.Fragment, null,
                h('div', { className: 'cb-acct-grid' },
                  h('div', { style: { display: 'grid', gap: 10, minWidth: 0 } },
                    h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0 } },
                      h(AvatarBadge, { name: currentDisplayName, tone: currentIdentity?.present && currentIdentityCode === '' ? 'ok' : 'brand' }),
                      h('div', { style: { display: 'grid', gap: 5, minWidth: 0, flex: 1 } },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                          h('strong', { style: { fontSize: 16.5, fontWeight: 700, color: T_TEXT, lineHeight: 1.25 } }, currentDisplayName),
                          currentIdentity?.present && currentIdentityCode === '' ? h(Chip, { tone: 'ok', dot: true }, t('accountStatusSignedIn')) : null,
                          currentAccount && renamingId === currentAccount.id
                            ? h(InlineRename, {
                              compact: true,
                              value: renameDraft,
                              onChange: setRenameDraft,
                              onSave: async () => {
                                if (!renameDraft.trim() || action || readOnly) return
                                const ok = await runAccountAction('rename', currentAccount.id, { label: renameDraft.trim() })
                                if (ok && mountedRef.current) { setRenamingId(''); setRenameDraft('') }
                              },
                              onCancel: () => { setRenamingId(''); setRenameDraft('') },
                              placeholder: currentAccount.label,
                              ariaLabel: t('accountLabel'),
                              saveLabel: t('renameSaveBtn'),
                              cancelLabel: t('renameCancelBtn'),
                              disabled: !!action || readOnly
                            })
                            : currentAccount
                              ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', disabled: !!action || dirty || readOnly, onClick: () => { setConfirmAccountRemoval(''); setRenamingId(currentAccount.id); setRenameDraft(currentAccount.label || '') } }, t('renameBtn'))
                              : null),
                        currentIdentity?.present && currentIdentityCode === ''
                          ? h('span', { className: 'cb-mono', style: { fontSize: 12, color: T_MUTED } },
                              `${currentIdentity.uid ? currentIdentity.uid.slice(0, 8) : t('sizeUnknown')} · ${t('validUntilLabel')} ${currentIdentity.expiresAt ? formatTime(currentIdentity.expiresAt) : t('sizeUnknown')}`)
                          : identityLine(currentIdentity, currentIdentityCode))),
                    maintBadgeLine(currentKey),
                    !currentSignedIn && currentAccount?.loginCommand ? h('div', { style: { display: 'grid', gap: 8 } },
                      h('code', { className: 'cb-input cb-mono', style: { padding: '7px 10px', overflowWrap: 'anywhere', fontSize: 11.5 } }, currentAccount.loginCommand),
                      h('button', { type: 'button', className: 'cb-btn cb-btn-sm', style: { justifySelf: 'start' }, onClick: () => copyLoginCommand(currentAccount.loginCommand) }, t('copyLogin'))) : null),
                  h('div', { style: { display: 'grid', gap: 6, justifyItems: 'stretch', minWidth: 0 } },
                    creditPanel(currentKey, { showPackages: true }),
                    quotaNoteLine(currentKey))),
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', paddingTop: 10, borderTop: '1px solid var(--cb-border-subtle)', fontSize: 12, color: T_MUTED } },
                  usageLine(currentAccount || { usage: accountState.defaultUsage || usageSummary }),
                  currentAccount ? lastUsedLine(currentAccount) : null))),
          multiSupported && otherRows.length ? h('div', { id: `cb-account-list-${region}`, className: 'cb-acct-list-card' }, otherRows) : null,
          multiSupported ? h('div', { id: `cb-account-add-${region}`, className: 'cb-acct-card' },
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
              h('strong', { style: { fontSize: 13.5, fontWeight: 600, color: T_TEXT } }, t('accountAddTitle')),
              addStep ? null : h('button', { type: 'button', className: 'cb-btn cb-btn-primary cb-btn-sm', disabled: !!action || dirty || readOnly || !!accountState.storageError, onClick: addAccount }, t('accountAdd'))),
            addStep ? h('div', { style: { display: 'grid', gap: 10, paddingTop: 10, borderTop: '1px solid var(--cb-border-subtle)' } },
              h('span', { style: { fontSize: 12.5, color: T_MUTED } }, t('accountLoginStart')),
              addCommand ? h('code', { className: 'cb-input cb-mono', style: { padding: '8px 10px', overflowWrap: 'anywhere', fontSize: 12 } }, addCommand) : h('span', { style: { fontSize: 12.5, color: T_MUTED } }, t('accountLoginGenerating')),
              h('div', { style: rowStyle },
                addCommand ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: () => copyLoginCommand(addCommand) }, t('copyLogin')) : null,
                h('button', { type: 'button', className: 'cb-btn cb-btn-primary cb-btn-sm', disabled: !!action || readOnly || !pendingAdd || !addCommand, onClick: confirmAccountLogin }, t('accountLoginDone')),
                h('button', { type: 'button', className: 'cb-btn cb-btn-ghost cb-btn-sm', disabled: !!action || readOnly, onClick: cancelAdd }, t('accountLoginCancel')))) : null) : null,
          multiSupported ? h('details', { className: 'cb-details-card' },
            h('summary', { className: 'cb-details-summary' },
              t('accountGuide'),
              h(Hint, { label: t('hintShow') }, [t('accountGuideSteps'), t('accountGuideErrors')].join(' ')),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
            h('div', { className: 'cb-details-body', style: { paddingTop: 10 } },
              /^https:\/\//iu.test(t('accountGuideUrl')) ? h(SafeExternalLink, { href: t('accountGuideUrl'), style: { fontSize: 12.5, justifySelf: 'start' } }, `${t('accountGuideLink')} ↗`) : null)) : null))
    })
    // 用量图表展示子组件：从 44-tab-usage.js 拆离趋势柱图、分模型堆叠条与缓存命中率环形图，
    // 严格保持既有 ARIA 角色（group/img/button/status）、tabIndex 与键盘/Tooltip 交互一致。
    const UsageTrendChart = React.memo(function UsageTrendChart({
      t, buckets, bucketUnit, usageChartMode, setUsageChartMode,
      hoverBucketIdx, setHoverBucketIdx, hoveredBucket, maxBucketVal, bucketVal, fmtNum
    }) {
      const vbW = 560, vbH = 148, padL = 42, padR = 8, padT = 14, padB = 22
      const plotW = vbW - padL - padR
      const plotH = vbH - padT - padB
      const n = buckets.length
      const slotW = plotW / Math.max(1, n)
      const barW = Math.max(3, Math.min(28, slotW * 0.66))
      const yLabels = [
        [padT + 3, fmtNum(maxBucketVal)],
        [padT + plotH / 2 + 3, fmtNum(Math.round(maxBucketVal / 2))],
        [padT + plotH + 3, '0']
      ]
      const xTicks = n <= 1 ? [0] : n === 2 ? [0, 1] : [0, Math.floor((n - 1) / 2), n - 1]
      const trendLabel = bucketUnit === 'hour' ? t('usageTrendHourly') : t('usageTrendDaily')
      return h('section', { className: 'cb-section' },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, trendLabel),
          h(Segmented, {
            ariaLabel: t('usageTrendMetricAria'),
            value: usageChartMode,
            onChange: setUsageChartMode,
            options: [
              { value: 'tokens', label: t('usageTrendByTokens') },
              { value: 'calls', label: t('usageTrendByCalls') },
              { value: 'duration', label: t('usageTrendByDuration') }
            ]
          })),
        h('div', { className: 'cb-chart-wrap', onMouseLeave: () => setHoverBucketIdx(-1) },
          hoveredBucket ? h('div', { className: 'cb-chart-tip', role: 'status' },
            translate(t, 'usageBucketTooltip', {
              key: hoveredBucket.key, calls: hoveredBucket.calls, errors: hoveredBucket.errorCalls,
              input: hoveredBucket.inputTokens, output: hoveredBucket.outputTokens, avg: hoveredBucket.avgDurationMs
            })) : null,
          h('svg', { role: 'group', 'aria-label': trendLabel, viewBox: `0 0 ${vbW} ${vbH}`, width: '100%', height: 152, style: { display: 'block', overflow: 'visible' } },
            ...[0, 0.5, 1].map((frac, gi) => h('line', {
              key: 'g' + gi,
              x1: padL, x2: vbW - padR,
              y1: padT + plotH * frac, y2: padT + plotH * frac,
              stroke: 'var(--cb-border)',
              strokeDasharray: frac === 1 ? undefined : '3 3',
              strokeWidth: 1
            })),
            ...yLabels.map(([y, txt], yi) => h('text', {
              key: 'yl' + yi, x: padL - 6, y,
              textAnchor: 'end', fontSize: 10, fill: 'var(--cb-muted)',
              style: { fontVariantNumeric: 'tabular-nums' }
            }, txt)),
            ...buckets.map((b, idx) => {
              const val = bucketVal(b)
              const hPx = val > 0 ? Math.max(4, Math.round((val / maxBucketVal) * plotH)) : 2
              const x = padL + idx * slotW + (slotW - barW) / 2
              const y = padT + plotH - hPx
              const fill = val === 0 ? 'var(--cb-border-strong)' : (b.errorCalls > 0 && b.errorCalls >= b.calls ? T_DANGER : 'var(--cb-accent)')
              const tip = translate(t, 'usageBucketTooltip', {
                key: b.key, calls: b.calls, errors: b.errorCalls,
                input: b.inputTokens, output: b.outputTokens, avg: b.avgDurationMs
              })
              return h('rect', {
                key: b.key || idx,
                className: 'cb-chart-bar',
                role: 'button',
                'aria-label': tip,
                x, y, width: barW, height: hPx, rx: val > 0 ? 3 : 1,
                fill,
                opacity: hoverBucketIdx === idx ? 1 : (val > 0 ? .84 : .32),
                tabIndex: 0,
                onMouseEnter: () => setHoverBucketIdx(idx),
                onFocus: () => setHoverBucketIdx(idx),
                onBlur: () => setHoverBucketIdx(-1),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setHoverBucketIdx((cur) => (cur === idx ? -1 : idx))
                  } else if (e.key === 'Escape') {
                    setHoverBucketIdx(-1)
                  }
                }
              }, h('title', null, tip))
            }),
            ...xTicks.map((ti) => h('text', {
              key: 'xl' + ti,
              x: padL + ti * slotW + slotW / 2,
              y: vbH - 4,
              textAnchor: ti === 0 ? 'start' : ti === n - 1 ? 'end' : 'middle',
              fontSize: 10, fill: 'var(--cb-muted)'
            }, buckets[ti]?.label || '')))),
        h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: T_MUTED, flexWrap: 'wrap', gap: 8 } },
          h('span', null, `${buckets[0]?.label || ''} → ${buckets[buckets.length - 1]?.label || ''}`),
          h('span', null, usageChartMode === 'tokens'
            ? translate(t, 'usagePeakTokens', { val: fmtNum(maxBucketVal) })
            : usageChartMode === 'calls'
              ? translate(t, 'usagePeakCalls', { val: maxBucketVal })
              : translate(t, 'usagePeakDuration', { val: maxBucketVal }))))
    })

    const UsageModelBreakdown = React.memo(function UsageModelBreakdown({ t, perModel, modelList, maxModelTok, fmtNum }) {
      return h('section', { className: 'cb-section' },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, t('usageBreakdownTitle')),
          h('div', { style: { display: 'flex', gap: 12, fontSize: 11.5, color: T_MUTED, flexWrap: 'wrap' } },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: 'var(--cb-accent)', display: 'inline-block' } }), t('usageLegendUncached')),
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: '#0d9488', display: 'inline-block' } }), t('usageLegendCache')),
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: '#94a3b8', display: 'inline-block' } }), t('usageLegendOutput')))),
        perModel.length ? h('div', { className: 'cb-model-usage-list' },
          ...perModel.map((row) => {
            const found = modelList.find((item) => item.id === row.model)
            const cache = Number(row.cacheReadTokens) || 0
            const uncached = Math.max(0, (Number(row.inputTokens) || 0) - cache)
            const out = Number(row.outputTokens) || 0
            const tot = uncached + cache + out
            const wUncached = (uncached / maxModelTok) * 100
            const wCache = (cache / maxModelTok) * 100
            const wOut = (out / maxModelTok) * 100
            return h('div', { key: row.model, className: 'cb-model-usage-row' },
              h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12 } },
                h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                  h('code', { className: 'cb-mono', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: T_TEXT, fontWeight: 600 } }, row.model),
                  found && typeof found.multiplier === 'number' ? h(Chip, { tone: found.multiplier >= 2 ? 'warn' : 'plain' }, `×${found.multiplier}`) : null),
                h('span', { className: 'cb-num', style: { color: T_MUTED, whiteSpace: 'nowrap', fontSize: 11.5 } },
                  `${row.calls ?? 0} ${t('usageCallsUnit')} · ${fmtNum(row.inputTokens ?? 0)} / ${fmtNum(cache)} / ${fmtNum(out)} (${fmtNum(tot)})`)),
              h('svg', { role: 'img', 'aria-label': translate(t, 'usageModelBarTitle', { model: row.model, uncached, cache, out }), width: '100%', height: 7, viewBox: '0 0 100 7', preserveAspectRatio: 'none', style: { display: 'block', borderRadius: 4, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
                h('title', null, translate(t, 'usageModelBarTitle', { model: row.model, uncached, cache, out })),
                wUncached > 0 ? h('rect', { x: 0, y: 0, width: wUncached, height: 7, fill: 'var(--cb-accent)' }) : null,
                wCache > 0 ? h('rect', { x: wUncached, y: 0, width: wCache, height: 7, fill: '#0d9488' }) : null,
                wOut > 0 ? h('rect', { x: wUncached + wCache, y: 0, width: wOut, height: 7, fill: '#94a3b8' }) : null))
          })) : h(Notice, null, t('perModelEmpty')))
    })

    const UsageCacheHitRing = React.memo(function UsageCacheHitRing({ t, ringSize, ringRadius, ringCirc, hitRatio, cacheTok, inTok, fmtNum }) {
      return h('section', { className: 'cb-section cb-ring-card' },
        h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, t('usageCacheHit')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 16 } },
          h('svg', { width: ringSize, height: ringSize, viewBox: `0 0 ${ringSize} ${ringSize}`, 'aria-hidden': true, style: { flex: '0 0 auto' } },
            h('circle', { cx: ringSize / 2, cy: ringSize / 2, r: ringRadius, fill: 'none', stroke: 'var(--cb-bg-well)', strokeWidth: 6 }),
            h('circle', { cx: ringSize / 2, cy: ringSize / 2, r: ringRadius, fill: 'none', stroke: hitRatio >= 50 ? T_OK : 'var(--cb-accent)', strokeWidth: 6, strokeDasharray: `${(hitRatio / 100) * ringCirc} ${ringCirc}`, strokeLinecap: 'round', transform: `rotate(-90 ${ringSize / 2} ${ringSize / 2})` })),
          h('div', { style: { display: 'grid', gap: 4, minWidth: 0 } },
            h('strong', { className: 'cb-num', style: { fontSize: 26, fontWeight: 700, letterSpacing: '-.03em', color: T_TEXT, lineHeight: 1.05 } }, `${hitRatio}%`),
            h('span', { className: 'cb-num', style: { fontSize: 12, color: T_MUTED } }, `${fmtNum(cacheTok)} / ${fmtNum(inTok)}`))))
    })
    // 用量统计格式化工具：提取至模块级纯函数，避免组件重渲染重复闭包分配
    function formatDiagHelpers(t, region) {
      const sizeValue = (v) => Number.isSafeInteger(v) && v >= 0 ? v : t('sizeUnknown')
      const budgetNote = (details) => ['envelope', 'cli-input'].includes(details?.requestLimitStage) ? translate(t, 'budgetDetail', {
        stage: t(details.requestLimitStage === 'envelope' ? 'budgetEnvelope' : 'budgetInput'),
        actual: sizeValue(details.requestBytes),
        limit: sizeValue(details.requestLimitBytes)
      }) : null
      const streamNote = (details) => {
        const cnStreamReasons = {
          none: 'streamReasonNone', 'json-parse': 'streamReasonJson', 'partial-tail': 'streamReasonPartialTail',
          'frame-shape': 'streamReasonShape', 'duplicate-init': 'streamReasonDuplicateInit', 'missing-init': 'streamReasonMissingInit',
          'post-result-sequence': 'streamReasonPostResult', 'multiple-results': 'streamReasonMultiple',
          'error-frame': 'streamReasonError', 'permission-frame': 'streamReasonPermission',
          'native-tool-protocol': 'streamReasonNativeTool', 'output-limit': 'streamReasonTooLarge',
          'spawn-failed': 'streamReasonSpawn', 'no-final-result': 'streamReasonMissingResult',
          'nonzero-exit': 'streamReasonExit', deadline: 'streamReasonDeadline',
          'first-byte-timeout': 'streamReasonFirstByte', cancelled: 'streamReasonCancelled'
        }
        return translate(t, 'streamDetail', {
          reason: details.streamReason ? (cnStreamReasons[details.streamReason] ? t(cnStreamReasons[details.streamReason]) : details.streamReason) : t('unknown'),
          phase: details.streamPhase ?? t('unknown'), index: details.frameIndex ?? t('unknown'),
          total: details.totalFrames ?? t('unknown'), bytes: details.frameBytes ?? t('unknown'), init: details.initCount ?? t('unknown'),
          final: details.finalResultCount ?? t('unknown'), last: details.lastFrameClass ?? t('unknown'), origin: details.terminationInitiator ?? t('unknown'),
          closed: details.closeObserved ?? t('unknown'), deadline: details.deadlineReached ?? t('unknown')
        })
      }
      const nativeNote = (details) => translate(t, 'nativeDetail', {
        present: details.hasStructuredOutput ?? t('unknown'),
        type: details.structuredOutputType ?? t('unknown'),
        valid: details.resultTypeValid ?? t('unknown'),
        subtype: details.finalSubtypeClass ?? t('unknown')
      })
      const domesticResponseNote = (details) => {
        const reasons = { valid: 'parseValid', 'plain-text-fallback': 'parsePlainText', 'empty-result': 'parseEmpty', 'empty-content': 'parseEmpty', 'possibly-truncated-json': 'parseIncomplete', 'invalid-json': 'parseSyntax', 'ambiguous-json': 'parseAmbiguous', 'invalid-envelope': 'parseEnvelope', 'invalid-text-field': 'parseText', 'invalid-tool-calls-field': 'parseCalls', 'unknown-tool': 'parseUnknownTool', 'invalid-tool-arguments': 'parseArguments', 'invalid-tool-arguments-json': 'parseArguments' }
        return translate(t, 'responseDetail', {
          reason: reasons[details.reason] ? t(reasons[details.reason]) : details.reason,
          type: details.inputType, bytes: details.bytes ?? t('unknown'),
          normalized: details.normalizations?.length ? details.normalizations.join(', ') : t('noNormalization')
        })
      }
      // @intl-lookup-start
      const intlResponseNote = (details) => {
        const reasons = { valid: 'parseValid', 'plain-text-fallback': 'parsePlainText', 'empty-result': 'parseEmpty', 'empty-content': 'parseEmpty', 'possibly-truncated-json': 'parseIncomplete', 'native-structured-output-missing': 'parseOutputMissing', 'native-final-results': 'parseFinalCount', 'invalid-json': 'parseSyntax', 'ambiguous-json': 'parseAmbiguous', 'invalid-envelope': 'parseEnvelope', 'native-envelope': 'parseEnvelope', 'native-tool-envelope': 'parseCalls', 'invalid-text-field': 'parseText', 'invalid-tool-calls-field': 'parseCalls', 'unknown-tool': 'parseUnknownTool', 'invalid-tool-arguments': 'parseArguments', 'invalid-tool-arguments-json': 'parseArguments', 'native-result': 'parseNativeResult', 'cli-notice': 'parseNotice', 'cli-output-invalid': 'parseOutputInvalid', deadline: 'parseDeadline', 'error-frame': 'parseStreamError', 'permission-frame': 'parsePermissionFrame', 'result-before-init': 'parseResultBeforeInit', 'post-result-sequence': 'parsePostResult' }
        const valueTypes = { missing: 'factMissing', null: 'factNull', object: 'factObject', array: 'factArray', string: 'factString', number: 'factNumber', boolean: 'factBoolean', undefined: 'factUndefined' }
        const subtypeTypes = { missing: 'subtypeMissing', success: 'subtypeSuccess', error: 'subtypeError', other: 'subtypeOther' }
        const noticeClasses = { none: 'noticeNone', unclassified: 'noticeUnknown', 'tool-protocol': 'noticeUnknown', 'context-limit': 'noticeContext', 'insufficient-balance': 'noticeBalance', authentication: 'noticeAuth', 'access-denied': 'noticeAccess', 'rate-limit': 'noticeRate', 'local-permission': 'noticeLocalPermission', network: 'noticeNetwork' }
        const noticeSources = { none: 'noticeNone', stderr: 'noticeSourceStderr', stdout: 'noticeSourceStdout', 'assistant-text': 'noticeSourceAssistant', 'error-frame': 'noticeSourceError', 'result-frame': 'noticeSourceResult', mixed: 'noticeSourceMixed' }
        const facts = details.hasStructuredOutput === undefined ? '' : translate(t, 'structuredFacts', {
          present: t(details.hasStructuredOutput ? 'factReported' : 'factMissing'),
          type: t(valueTypes[details.structuredOutputType] ?? 'unknown'),
          resultType: t(details.resultTypeValid ? 'factYes' : 'factNo'),
          subtype: t(subtypeTypes[details.finalSubtypeClass] ?? 'unknown')
        })
        const notice = details.noticeClass && details.noticeClass !== 'none' ? translate(t, 'noticeDetail', {
          classification: t(noticeClasses[details.noticeClass] ?? 'noticeUnknown'),
          source: t(noticeSources[details.noticeSource] ?? 'unknown')
        }) : ''
        return translate(t, 'responseDetail', {
          mode: details.outputMode === 'native-json-schema' ? t('nativeOutput') : t('unknown'),
          reason: reasons[details.reason] ? t(reasons[details.reason]) : (details.reason || t('unknown')),
          finals: details.finalResultCount ?? t('unknown'),
          type: details.inputType || t('unknown'), bytes: details.bytes ?? t('unknown'),
          normalized: details.normalizations?.length ? details.normalizations.join(', ') : t('noNormalization'), facts, notice
        })
      }
      const intlProcessNote = (details) => {
        if (!details?.streamReason) return null
        const reasons = { none: 'streamReasonNone', 'json-parse': 'streamReasonJson', 'frame-shape': 'streamReasonShape', 'duplicate-init': 'streamReasonDuplicateInit', 'post-result-sequence': 'streamReasonPostResult', 'result-before-init': 'streamReasonResultBeforeInit', 'multiple-results': 'streamReasonMultiple', 'error-frame': 'streamReasonError', 'permission-frame': 'streamReasonPermission', 'missing-init': 'streamReasonMissingInit', 'missing-result': 'streamReasonMissingResult', 'nonzero-exit': 'streamReasonExit', deadline: 'streamReasonDeadline', 'first-byte-timeout': 'streamReasonFirstByte', cancelled: 'streamReasonCancelled', 'output-too-large': 'streamReasonTooLarge', 'spawn-error': 'streamReasonSpawn' }
        const phases = { 'await-init': 'streamPhaseAwait', 'after-init': 'streamPhaseInit', 'after-result': 'streamPhaseResult', draining: 'streamPhaseDrain', closed: 'streamPhaseClosed' }
        const stages = { none: 'parseStageNone', line: 'parseStageLine', tail: 'parseStageTail' }
        const frames = { none: 'frameNone', 'system-init': 'frameInit', system: 'frameSystem', assistant: 'frameAssistant', result: 'frameResult', error: 'frameError', 'control-request': 'frameControl', other: 'frameOther', malformed: 'frameMalformed' }
        const terminators = { none: 'terminatorNone', 'adapter-error': 'terminatorAdapter', 'adapter-drain': 'terminatorDrain', deadline: 'terminatorDeadline', 'external-cancel': 'terminatorCancel', 'child-error': 'terminatorChildError', 'natural-close': 'terminatorClose', 'spawn-error': 'terminatorSpawn' }
        return translate(t, 'streamDetail', {
          reason: t(reasons[details.streamReason] ?? 'unknown'), phase: t(phases[details.streamPhase] ?? 'unknown'),
          stage: t(stages[details.parseStage] ?? 'unknown'), index: details.frameIndex ?? 0, count: details.frameCount ?? 0,
          bytes: details.frameBytes ?? 0, inits: details.initCount ?? 0, results: details.resultCount ?? 0,
          frame: t(frames[details.lastFrameClass] ?? 'unknown'), terminator: t(terminators[details.terminationInitiator] ?? 'unknown'),
          closed: t(details.closeObserved ? 'factYes' : 'factNo'), deadline: t(details.deadlineReached ? 'factYes' : 'factNo')
        })
      }
      // @intl-lookup-end
      return {
        sizeValue,
        budgetNote,
        nativeNote,
        responseNote: (details) => region === 'intl' ? intlResponseNote(details) : domesticResponseNote(details),
        regionProcessNote: (details) => region === 'intl' ? intlProcessNote(details) : streamNote(details)
      }
    }

    // 用量看板页签：独立管理查询区间、图表维度与按需拉取，与设置输入等操作零耦合
    const UsageTab = React.memo(function UsageTab({
      active, region, t, usageUrl, usage, logsFailures, activeCalls, models,
      snapshotReady, activeRegion, scheduleTimer, guidance, showOk, showError
    }) {
      const localDateStr = (offsetDays = 0) => {
        const d = new Date(Date.now() + offsetDays * 86400000)
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
      }
      const [usageChartMode, setUsageChartMode] = React.useState('tokens')
      const [usageRange, setUsageRange] = React.useState('today')
      const [usageFrom, setUsageFrom] = React.useState(() => localDateStr(-6))
      const [usageTo, setUsageTo] = React.useState(() => localDateStr(0))
      const [usageModel, setUsageModel] = React.useState('')
      const [usageQuery, setUsageQuery] = React.useState(null)
      const [usageError, setUsageError] = React.useState(false)
      const [usageLoading, setUsageLoading] = React.useState(false)
      const [usageRefreshSeq, setUsageRefreshSeq] = React.useState(0)
      const [hoverBucketIdx, setHoverBucketIdx] = React.useState(-1)
      const todayDate = localDateStr(0)
      const effectiveTo = usageFrom && usageTo && usageFrom > usageTo ? usageFrom : usageTo
      const isStaticHistoryRange = usageRange === 'custom' && Boolean(effectiveTo) && effectiveTo < todayDate
      const liveUsageCalls = isStaticHistoryRange ? null : usage?.calls

      React.useEffect(() => {
        setHoverBucketIdx(-1)
      }, [usageRange, usageFrom, usageTo, usageModel, usageQuery?.buckets])

      React.useEffect(() => {
        if (!snapshotReady || activeRegion === false || !active) return
        let cancelled = false
        const controller = new AbortController()
        let timedOut = false
        const timeoutId = setTimeout(() => { timedOut = true; controller.abort() }, 15000)
        setUsageLoading(true)
        setUsageError(false)
        const qs = new URLSearchParams()
        qs.set('range', usageRange)
        if (usageRange === 'custom') {
          if (usageFrom) qs.set('from', usageFrom)
          if (usageTo) qs.set('to', usageTo)
        }
        if (usageModel) qs.set('model', usageModel)
        fetch(`${usageUrl}?${qs.toString()}`, { signal: controller.signal, cache: 'no-store' })
          .then((r) => r.ok ? r.json() : Promise.reject(new Error('usage unavailable')))
          .then((data) => { if (!cancelled && data && typeof data === 'object') { setUsageQuery(data); setUsageError(false) } })
          .catch((err) => { if (!cancelled && (timedOut || err?.name !== 'AbortError')) setUsageError(true) })
          .finally(() => { clearTimeout(timeoutId); if (!cancelled) setUsageLoading(false) })
        return () => { cancelled = true; clearTimeout(timeoutId); controller.abort() }
      }, [snapshotReady, activeRegion, active, usageUrl, usageRange, usageFrom, usageTo, usageModel, usageRefreshSeq, liveUsageCalls])

      const bucketVal = React.useCallback((b) => (
        usageChartMode === 'calls' ? (Number(b.calls) || 0) : usageChartMode === 'duration' ? (Number(b.avgDurationMs) || 0) : ((Number(b.inputTokens) || 0) + (Number(b.outputTokens) || 0))
      ), [usageChartMode])

      const usageDerived = React.useMemo(() => {
        const u = usage ?? {}
        const q = usageQuery
        const modelList = Array.isArray(models) ? models : []
        const totals = q?.totals ?? {
          calls: u.calls ?? 0,
          okCalls: Math.max(0, (u.calls ?? 0) - (logsFailures ?? 0)),
          errorCalls: logsFailures ?? 0,
          inputTokens: u.inputTokens ?? 0,
          uncachedInputTokens: u.uncachedInputTokens ?? 0,
          cacheReadTokens: u.cacheReadTokens ?? 0,
          cacheWriteTokens: u.cacheWriteTokens ?? 0,
          outputTokens: u.outputTokens ?? 0
        }
        const inTok = Number(totals.inputTokens) || 0
        const cacheTok = Number(totals.cacheReadTokens) || 0
        const outTok = Number(totals.outputTokens) || 0
        const hitRatio = inTok > 0 ? Math.min(100, Math.round((cacheTok / inTok) * 100)) : 0
        const perModel = Array.isArray(q?.perModel) ? q.perModel : (Array.isArray(u.perModel) ? u.perModel : [])
        // 当 cacheReadTokens > inputTokens 时堆叠条总宽取 max(input, cache) + output，防止 SVG 条段溢出 100% 被截断
        const maxModelTok = Math.max(1, ...perModel.map((r) => Math.max(Number(r.inputTokens) || 0, Number(r.cacheReadTokens) || 0) + (Number(r.outputTokens) || 0)))
        const buckets = Array.isArray(q?.buckets) ? q.buckets : []
        const recent = Array.isArray(q?.recentCalls) ? q.recentCalls : (Array.isArray(u.recentCalls) ? u.recentCalls : [])
        const maxBucketVal = Math.max(1, ...buckets.map(bucketVal))
        const failRows = Array.isArray(q?.failures)
          ? q.failures.map((f) => [f.errorCode || 'CLI_ERROR', f.count || 0])
          : (() => {
              const m = new Map()
              for (const f of (u.recentFailures ?? [])) {
                const code = f?.errorCode || 'CLI_ERROR'
                m.set(code, (m.get(code) || 0) + 1)
              }
              return [...m.entries()].sort((a, b) => b[1] - a[1])
            })()
        const maxFail = Math.max(1, ...failRows.map(([, n]) => n))
        const failTotal = q ? (totals.errorCalls ?? 0) : (logsFailures ?? 0)
        const modelOptions = (() => {
          const seen = new Set()
          const list = []
          for (const m of (q?.availableModels ?? [])) { if (m && !seen.has(m)) { seen.add(m); list.push(m) } }
          for (const m of modelList) { if (m?.id && !seen.has(m.id)) { seen.add(m.id); list.push(m.id) } }
          if (usageModel && !seen.has(usageModel)) list.unshift(usageModel)
          return list
        })()
        return { totals, inTok, cacheTok, outTok, hitRatio, perModel, maxModelTok, buckets, recent, maxBucketVal, failRows, maxFail, failTotal, modelOptions }
      }, [usage, logsFailures, usageQuery, bucketVal, models, usageModel])

      const diagFmt = React.useMemo(() => formatDiagHelpers(t, region), [t, region])
      const { sizeValue, budgetNote, nativeNote, responseNote, regionProcessNote } = diagFmt

      const exportCallsCsv = () => {
        try {
          const header = ['at', 'model', 'state', 'durationMs', 'inputTokens', 'outputTokens', 'toolCalls', 'errorCode']
          const rows = (usageQuery?.recentCalls ?? usage?.recentCalls ?? []).map((call) => {
            const ts = Number(call?.at)
            const iso = Number.isFinite(ts) ? new Date(ts).toISOString() : ''
            return [
              iso, call.model ?? '', call.state ?? '',
              call.durationMs ?? '', call.inputTokens ?? 0, call.outputTokens ?? 0, call.toolCalls ?? 0, call.errorCode ?? ''
            ]
          })
          const safeCsvCell = (cell) => {
            const raw = String(cell ?? '')
            return /^(?:[\r\n]+|[\t\f\v ]*[=+\-@])/u.test(raw) ? `'${raw}` : raw
          }
          const quoted = (cell) => '"' + safeCsvCell(cell).replaceAll('"', '""') + '"'
          const csv = [header, ...rows].map((row) => row.map(quoted).join(',')).join('\n')
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = 'codebuddy-calls-' + new Date().toISOString().slice(0, 10) + '.csv'
          document.body.appendChild(link)
          link.click()
          link.remove()
          scheduleTimer(() => URL.revokeObjectURL(url), 5000)
        } catch { showError(t('actionFailed')) }
      }

      const u = usage ?? {}
      const q = usageQuery
      const lastCall = u.lastCall
      const modelList = Array.isArray(models) ? models : []
      const fmtNum = (n) => {
        const v = Number(n) || 0
        if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M'
        if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K'
        return String(v)
      }
      const { totals, inTok, cacheTok, outTok, hitRatio, perModel, maxModelTok, buckets, recent, maxBucketVal, failRows, maxFail, failTotal, modelOptions } = usageDerived
      const rangeLabels = {
        today: t('usageRangeToday'),
        '24h': t('usageScope24h'),
        '7d': t('usageScope7d'),
        '30d': t('usageScope30d'),
        custom: `${usageFrom || '…'} ~ ${usageTo || '…'}`
      }
      const scopeNote = translate(t, 'usageScopeNote', {
        range: rangeLabels[usageRange] || usageRange,
        model: usageModel ? translate(t, 'usageScopeModel', { model: usageModel }) : t('usageScopeAllModels'),
        days: q?.retentionDays ?? 90
      })

      const hoveredBucket = hoverBucketIdx >= 0 && hoverBucketIdx < buckets.length ? buckets[hoverBucketIdx] : null
      const ringSize = 68
      const ringRadius = 26
      const ringCirc = 2 * Math.PI * ringRadius

      return h('div', { role: 'tabpanel', id: `cb-panel-${region}-usage`, 'aria-labelledby': `cb-tab-${region}-usage`, hidden: !active, style: { display: active ? 'grid' : 'none', gap: 16, minWidth: 0 } },
        h('div', { style: { display: 'grid', gap: 8 } },
          h('div', { className: 'cb-usage-bar' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h(Segmented, {
                ariaLabel: t('usageTimeRangeAria'),
                value: usageRange,
                onChange: setUsageRange,
                options: [
                  { value: 'today', label: t('usageRangeToday') },
                  { value: '24h', label: t('usageRange24h') },
                  { value: '7d', label: t('usageRange7d') },
                  { value: '30d', label: t('usageRange30d') },
                  { value: 'custom', label: t('usageRangeCustom') }
                ]
              }),
              h(Hint, { label: t('hintShow') }, scopeNote)),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('select', {
                className: 'cb-select',
                'aria-label': t('usageFilterModelAria'),
                value: usageModel,
                onChange: (e) => setUsageModel(e.target.value),
                style: { width: 'auto', minWidth: 164, maxWidth: 260, minHeight: 28, fontSize: 12.5 }
              },
                h('option', { value: '' }, t('usageAllModels')),
                ...modelOptions.map((m) => h('option', { key: m, value: m }, m))),
              h('button', {
                type: 'button',
                disabled: usageLoading,
                onClick: () => setUsageRefreshSeq((n) => n + 1),
                className: 'cb-btn cb-btn-sm'
              }, usageLoading ? t('usageLoading') : t('usageRefresh')))),
          usageRange === 'custom' ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5, color: T_MUTED } },
            h('span', null, t('usageDateRange')),
            h('input', { type: 'date', className: 'cb-input', 'aria-label': t('usageStartDateAria'), value: usageFrom, max: usageTo || undefined, onChange: (e) => setUsageFrom(e.target.value), style: { width: 'auto', minHeight: 28, fontSize: 12.5 } }),
            h('span', null, t('usageTo')),
            h('input', { type: 'date', className: 'cb-input', 'aria-label': t('usageEndDateAria'), value: usageTo, min: usageFrom || undefined, onChange: (e) => setUsageTo(e.target.value), style: { width: 'auto', minHeight: 28, fontSize: 12.5 } })) : null,
          usageError ? h('div', { role: 'alert', style: { fontSize: 12, color: T_DANGER } }, t('usageQueryFailed')) : null),
        h('section', { className: 'cb-section', style: { opacity: usageLoading ? .6 : 1, transition: 'opacity .15s ease' } },
          h(SectionHeading, { kind: 'usage', hint: h(Hint, { label: t('hintShow') }, t('usageNote')), actions: failTotal > 0 ? h(Chip, { tone: 'warn', dot: true }, `${t('statFailures')} ${failTotal}`) : null }, t('usageOverview')),
          h('div', { className: 'cb-metric-strip' },
            ...[
              ['calls', t('usageCallsInRange'), totals.calls ?? 0],
              ['okCalls', t('usageSucceededCalls'), totals.okCalls ?? Math.max(0, (totals.calls ?? 0) - (totals.errorCalls ?? failTotal))],
              ['usageInput', t('usageInput'), fmtNum(inTok)],
              ['usageCache', t('usageCache'), fmtNum(cacheTok)],
              ['usageOutput', t('usageOutput'), fmtNum(outTok)]
            ].map(([key, labelText, val]) =>
              h('div', { key, className: 'cb-metric-item' },
                h('div', { className: 'cb-metric-label' }, labelText),
                h('div', { className: 'cb-metric-value' }, String(val))))),
          h('div', { style: { fontSize: 11.5, color: T_MUTED, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', null, translate(t, 'usageTotals', { calls: totals.calls ?? 0, input: inTok, output: outTok, read: cacheTok })),
            activeCalls > 0 ? h(Chip, { tone: 'ok', dot: true }, translate(t, 'active', { count: activeCalls })) : null,
            u.modelFallback ? h(Chip, { tone: 'warn' }, translate(t, 'modelFallbackNotice', { requested: u.modelFallback.requested, used: u.modelFallback.used })) : null),
          usage ? h('div', { style: { fontSize: 11.5, color: T_MUTED } }, translate(t, 'outcomeTotals', { cancelled: u.cancelledRequests ?? 0, offloads: u.imageOffloadRequests ?? 0, images: u.offloadImagesRequested ?? 0, history: u.historyOffloadedImages ?? 0 })) : null),
        h('div', { className: 'cb-split-asymmetric' },
          h('div', { style: { display: 'grid', gap: 16, minWidth: 0 } },
            buckets.length ? h(UsageTrendChart, {
              t, buckets, bucketUnit: q?.bucketUnit, usageChartMode, setUsageChartMode,
              hoverBucketIdx, setHoverBucketIdx, hoveredBucket, maxBucketVal, bucketVal, fmtNum
            }) : null,
            h(UsageModelBreakdown, { t, perModel, modelList, maxModelTok, fmtNum })),
          h('div', { style: { display: 'grid', gap: 16, minWidth: 0, alignContent: 'start' } },
            h(UsageCacheHitRing, { t, ringSize, ringRadius, ringCirc, hitRatio, cacheTok, inTok, fmtNum }),
            failRows.length ? h('section', { className: 'cb-section' },
              h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, t('usageFailureBreakdown')),
              h('div', { style: { display: 'grid', gap: 10 } },
                ...failRows.map(([code, count]) => h('div', { key: code, style: { display: 'grid', gap: 4 } },
                  h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 12 } },
                    h('code', { className: 'cb-mono', style: { color: T_WARN, fontWeight: 600 } }, code),
                    h('span', { className: 'cb-num', style: { color: T_MUTED } }, translate(t, 'usageCountTimes', { count }))),
                  h('div', { style: { height: 5, borderRadius: 999, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
                    h('div', { style: { width: `${Math.round((count / maxFail) * 100)}%`, height: '100%', borderRadius: 999, background: T_DANGER } })),
                  guidance(code) ? h('span', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45 } }, guidance(code)) : null))))
              : h('section', { className: 'cb-section', style: { borderColor: 'var(--cb-ok-border)', background: 'var(--cb-ok-soft)' } },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: T_OK, fontWeight: 500 } },
                    h(Icon, { kind: 'check', size: 15 }),
                    h('span', null, t('usageAllHealthy')))))),
        h('section', { className: 'cb-section' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
            h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, translate(t, 'usageRecentFiltered', { title: t('recentCallsTitle'), count: recent.length })),
            h('button', { type: 'button', disabled: !recent.length, onClick: exportCallsCsv, className: 'cb-btn cb-btn-sm' }, t('exportCsv'))),
          recent.length
            ? h('div', { className: 'cb-log-list' }, ...recent.map((call, index) => h('div', { key: call.id || index, className: 'cb-log-entry' },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 13px', fontSize: 12.5 } },
                  h('span', { className: 'cb-num', style: { color: T_MUTED, fontSize: 11.5 } }, formatTime(call.at)),
                  h('code', { className: 'cb-mono', style: { fontSize: 12, color: T_TEXT } }, call.model || t('unknown')),
                  h('span', { className: 'cb-num', style: { color: T_MUTED, fontSize: 12 } }, (call.durationMs ?? 0) + ' ms'),
                  h('span', { className: 'cb-num', style: { color: T_MUTED, fontSize: 11.5 } }, translate(t, 'usageTokensPair', { input: call.inputTokens ?? 0, output: call.outputTokens ?? 0 })),
                  h('span', { style: { flex: 1, minWidth: 4 } }),
                  h(Chip, { tone: call.state === 'error' ? 'warn' : 'ok', dot: true }, call.state === 'error' ? (call.errorCode || 'ERROR') : 'OK')))))
            : h(Notice, null, t('noUsage')),
          lastCall?.state === 'error' && !(u.recentFailures?.length) ? h('div', { style: { display: 'grid', gap: 4, fontSize: 12, color: T_MUTED } },
            h(Notice, null, translate(t, 'lastFailed', { code: lastCall.errorCode ?? 'CLI_ERROR' })),
            lastCall.errorMessage ? h(Notice, null, lastCall.errorMessage) : null,
            guidance(lastCall.errorCode ?? 'CLI_ERROR') ? h(Notice, null, guidance(lastCall.errorCode ?? 'CLI_ERROR')) : null,
            lastCall?.id ? h(Notice, null, translate(t, 'diagnosticId', { id: lastCall.id })) : null,
            lastCall?.processDiagnostics ? h(Notice, null, translate(t, 'timeoutDetail', { seconds: Number.isFinite(lastCall.processDiagnostics.elapsedMs) ? (lastCall.processDiagnostics.elapsedMs / 1000).toFixed(2) : t('sizeUnknown'), stdout: sizeValue(lastCall.processDiagnostics.stdoutBytes), stderr: sizeValue(lastCall.processDiagnostics.stderrBytes) })) : null,
            (lastCall?.processDiagnostics?.channel === 'image-jsonl' || Boolean(lastCall?.processDiagnostics?.streamReason)) ? h(Notice, null, regionProcessNote(lastCall.processDiagnostics)) : null,
            lastCall?.responseDiagnostics ? h(Notice, null, responseNote(lastCall.responseDiagnostics)) : null,
            budgetNote(lastCall?.diagnostics) ? h(Notice, null, budgetNote(lastCall.diagnostics)) : null) : null,
          u.recentFailures?.length ? h('details', { className: 'cb-details-card', style: { marginTop: 4 } },
            h('summary', { className: 'cb-details-summary' },
              h('span', { style: { color: T_DANGER, display: 'inline-flex' } }, h(Icon, { kind: 'alert', size: 14 })),
              `${t('recentFailures')} (${u.recentFailures.length})`,
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
            h('div', { className: 'cb-details-body', style: { paddingTop: 10 } },
              ...u.recentFailures.map((failure, index) => {
                const techLines = [
                  failure.id ? translate(t, 'diagnosticId', { id: failure.id }) : null,
                  budgetNote(failure.diagnostics),
                  (failure.processDiagnostics?.channel === 'image-jsonl' || Boolean(failure.processDiagnostics?.streamReason)) ? regionProcessNote(failure.processDiagnostics) : null,
                  failure.responseDiagnostics?.structuredOutputType ? nativeNote(failure.responseDiagnostics) : null,
                  failure.responseDiagnostics ? responseNote(failure.responseDiagnostics) : null
                ].filter(Boolean)
                return h('div', { key: failure.id || index, style: { border: '1px solid var(--cb-border)', borderLeft: `3px solid ${T_DANGER}`, borderRadius: 8, padding: '11px 14px', background: 'var(--cb-bg-elevated)', display: 'grid', gap: 6 } },
                  h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 } },
                      h(Chip, { tone: 'warn', dot: true }, failure.errorCode || 'CLI_ERROR'),
                      h('code', { className: 'cb-mono', style: { fontSize: 12.5, fontWeight: 600, color: T_TEXT, overflowWrap: 'anywhere' } }, failure.model || t('unknown'))),
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                      h('span', { className: 'cb-num', style: { fontSize: 12, color: T_MUTED } }, formatTime(failure.at)),
                      failure.id ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: async () => { try { await copyText(failure.id); showOk(t('copied')) } catch { showError(t('actionFailed')) } } }, t('copyIdBtn')) : null)),
                  failure.errorMessage ? h('div', { style: { fontSize: 13, color: T_TEXT, lineHeight: 1.5, overflowWrap: 'anywhere' } }, failure.errorMessage) : null,
                  failure.errorCode === 'CLI_TIMEOUT' && (failure.diagnostics?.cliInputBytes || failure.diagnostics?.promptBytes)
                    ? h('div', { style: { fontSize: 12, color: T_WARN, lineHeight: 1.45 } }, (() => {
                      const bytes = Number(failure.diagnostics.cliInputBytes || failure.diagnostics.promptBytes) || 0
                      const mb = (bytes / (1024 * 1024)).toFixed(2)
                      const msgs = failure.diagnostics.messageCount ?? '?'
                      const tls = failure.diagnostics.toolCount ?? '?'
                      return translate(t, 'failureRequestSize', { mb, msgs, tools: tls })
                    })())
                    : null,
                  (() => {
                    const pd = failure.processDiagnostics || {}
                    const rd = failure.responseDiagnostics || {}
                    const parts = []
                    if (Number.isFinite(pd.firstByteMs)) parts.push(translate(t, 'failureFirstByte', { sec: (pd.firstByteMs / 1000).toFixed(2) }))
                    else if (Number.isFinite(pd.elapsedMs) && (failure.errorCode === 'CLI_TIMEOUT' || failure.errorCode === 'ABORTED')) parts.push(translate(t, 'failureNoFirstByte', { sec: (pd.elapsedMs / 1000).toFixed(2) }))
                    if (pd.streamPhase) parts.push(translate(t, 'failureStreamPhase', { phase: pd.streamPhase }))
                    if (rd.noticeClass && rd.noticeClass !== 'none') parts.push(translate(t, 'failureNoticeClass', { cls: rd.noticeClass }))
                    return parts.length ? h('div', { className: 'cb-num', style: { fontSize: 12, color: T_MUTED } }, parts.join(' · ')) : null
                  })(),
                  guidance(failure.errorCode) ? h('div', { style: { fontSize: 12, color: T_MUTED, lineHeight: 1.5 } }, guidance(failure.errorCode)) : null,
                  techLines.length ? h('details', { style: { marginTop: 2 } },
                    h('summary', { style: { cursor: 'pointer', fontSize: 12, color: T_MUTED, display: 'inline-flex', alignItems: 'center', gap: 5 } }, h(Chevron, { size: 11 }), t('technicalDiagnostics')),
                    h('div', { className: 'cb-mono', style: { display: 'grid', gap: 4, marginTop: 6, padding: '8px 10px', borderRadius: 6, background: 'var(--cb-bg-well)', fontSize: 11.5, color: T_MUTED, lineHeight: 1.5 } },
                      ...techLines.map((line, i) => h('div', { key: i, style: { overflowWrap: 'anywhere' } }, line)))) : null)
              }))) : null))
    })
    // 日志与取证页签：独立管理诊断时间轴、原始 JSON 视图与按需展开的反馈打包器
    const LogsTab = React.memo(function LogsTab({
      active, region, t, statusUrl, diagnosticsUrl, logsMeta, proxyUrl, network,
      logLevel, prefDisabled, configValue, dirty, snapshotReady, activeRegion,
      mountedRef, fetchBounded, scheduleTimer, applyStatus, savePref,
      guidance, showOk, showError, clearNotice, onCopyLogOk, onCopyLogFail
    }) {
      const [logBusy, setLogBusy] = React.useState(false)
      const [logReport, setLogReport] = React.useState(null)
      const [logLoadError, setLogLoadError] = React.useState(false)
      const [confirmClear, setConfirmClear] = React.useState(false)
      const [logViewRaw, setLogViewRaw] = React.useState(false)
      const [logCollapsed, setLogCollapsed] = React.useState(false)
      const [feedbackOpen, setFeedbackOpen] = React.useState(false)
      const [logFilterState, setLogFilterState] = React.useState('all')
      const [logFilterQuery, setLogFilterQuery] = React.useState('')
      const [logHideCancelled, setLogHideCancelled] = React.useState(false)
      const logSeq = React.useRef(0)

      React.useEffect(() => {
        if (!snapshotReady || activeRegion === false || !active || logCollapsed) {
          // 切页、切区或折叠中断加载时复位忙态，避免工具栏按钮永久置灰
          setLogBusy(false)
          return
        }
        if (logReport !== null) return
        let cancelled = false
        const seq = ++logSeq.current
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 15000)
        setLogBusy(true)
        setLogLoadError(false)
        fetch(diagnosticsUrl, { signal: controller.signal, cache: 'no-store' })
          .then((response) => response.ok ? response.json() : Promise.reject(new Error('logs unavailable')))
          .then((result) => { if (!cancelled && mountedRef.current && logSeq.current === seq) { setLogReport(result); setLogLoadError(false); setLogBusy(false) } })
          .catch(() => { if (!cancelled && mountedRef.current && logSeq.current === seq) setLogLoadError(true) })
          .finally(() => { clearTimeout(timeoutId); if (!cancelled && mountedRef.current && logSeq.current === seq) setLogBusy(false) })
        return () => { cancelled = true; clearTimeout(timeoutId); controller.abort() }
      }, [snapshotReady, activeRegion, active, logCollapsed, logReport, diagnosticsUrl])

      const memoLogs = React.useMemo(() => {
        const entries = Array.isArray(logReport?.entries) ? logReport.entries : []
        const q = logFilterQuery.trim().toLowerCase()
        // 统一取消事件判定口径，确保计数、隐藏开关与「失败/取消」分段筛选完全一致
        const isCancelledEntry = (entry) => entry?.controlClass === 'cancelled' || entry?.errorCode === 'ABORTED'
        const cancelledEntryCount = entries.filter(isCancelledEntry).length
        const shownEntries = entries.filter((entry) => {
          if (logHideCancelled && logFilterState !== 'cancelled' && isCancelledEntry(entry)) return false
          if (logFilterState === 'error' && !(entry.state === 'error' && !entry.controlClass && !isCancelledEntry(entry))) return false
          if (logFilterState === 'cancelled' && !isCancelledEntry(entry)) return false
          if (logFilterState === 'offload' && entry.controlClass !== 'image-offload') return false
          if (q) {
            const hay = `${entry.id || ''} ${entry.model || ''} ${entry.errorCode || ''} ${entry.state || ''} ${entry.at ? formatTime(entry.at) : ''}`.toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        }).slice().reverse()
        return { entries, cancelledEntryCount, shownEntries }
      }, [logReport?.entries, logFilterQuery, logHideCancelled, logFilterState])

      const logReportJson = React.useMemo(
        () => (logViewRaw && logReport ? JSON.stringify(logReport, null, 2) : ''),
        [logViewRaw, logReport]
      )

      const logRequest = async (name) => {
        const response = await fetchBounded(diagnosticsUrl, name ? {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
          body: JSON.stringify({ action: name }), cache: 'no-store'
        } : { cache: 'no-store' }, 25000)
        const result = await response.json()
        if (!response.ok) throw new Error('logs unavailable')
        return result
      }

      const logAction = async (name) => {
        const seq = ++logSeq.current
        setLogBusy(true); clearNotice()
        try {
          if (name === 'view') {
            const next = await logRequest()
            if (mountedRef.current && logSeq.current === seq) { setLogReport(next); setLogLoadError(false) }
          } else if (name === 'exportLogs' || name === 'exportDetailedLogs') {
            const report = await logRequest(name)
            if (!mountedRef.current) return
            const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' }))
            const anchor = document.createElement('a')
            anchor.href = url
            anchor.download = `dsh-codebuddy-${region}-${name === 'exportLogs' ? 'basic' : 'detailed'}-${Date.now()}.json`
            document.body.appendChild(anchor); anchor.click(); anchor.remove()
            scheduleTimer(() => URL.revokeObjectURL(url), 5000)
            showOk(t('logsExported'))
          } else {
            const result = await logRequest(name)
            if (!isStatus(result)) throw new Error('invalid status')
            if (!mountedRef.current) return
            applyStatus(result)
            if (name === 'clearLogs') {
              // 清空后置为空条目报告而非 null，避免 useEffect 立即多发一次 GET 并闪烁骨架屏
              setLogReport((prev) => (prev && typeof prev === 'object' ? { ...prev, entries: [] } : { entries: [] }))
              setConfirmClear(false)
            }
          }
        } catch {
          if (mountedRef.current && logSeq.current === seq) {
            // 仅刷新/重试尚无报告的 view 失败时恢复错误态，避免退化为无重试入口的假空态
            if (name === 'view' && !logReport) setLogLoadError(true)
            showError(t('logsFailed'))
          }
        } finally {
          if (mountedRef.current && logSeq.current === seq) setLogBusy(false)
        }
      }

      const captureArmed = logsMeta?.captureArmed === true
      const entries = memoLogs.entries
      const cancelledEntryCount = memoLogs.cancelledEntryCount
      const shownEntries = memoLogs.shownEntries

      return h('div', { role: 'tabpanel', id: `cb-panel-${region}-logs`, 'aria-labelledby': `cb-tab-${region}-logs`, hidden: !active, style: { display: active ? 'grid' : 'none', gap: 16, minWidth: 0 } },
        h('section', { className: 'cb-section' },
          h(SectionHeading, {
            kind: 'diagnostics',
            hint: h(Hint, { label: t('hintShow') }, t('logsNote')),
            actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              h(Chip, { tone: 'plain' }, t('logsBadgeLocalOnly')),
              h(Chip, { tone: 'plain' }, t('logsBadgeNoBodies')))
          }, t('logsTitle')),
          h('div', { className: 'cb-metric-strip' },
            ...[['metricEntries', logsMeta?.entries ?? 0], ['metricFailures', logsMeta?.failures ?? 0], ['metricSamples', logsMeta?.samples ?? 0], ['metricSamplesRedacted', logsMeta?.requestSamples ?? 0]].map(([key, val]) =>
              h('div', { key, className: 'cb-metric-item' },
                h('span', { className: 'cb-metric-label' }, t(key)),
                h('strong', { className: 'cb-metric-value' }, String(val))))),
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('span', { style: { fontSize: 12.5, fontWeight: 600, color: T_TEXT } }, t('logLevel')),
              h(Segmented, {
                ariaLabel: t('logLevel'),
                disabled: prefDisabled,
                value: logLevel,
                onChange: (level) => savePref('logLevel', level),
                options: ['error', 'info', 'debug'].map((level) => ({ value: level, label: t('logLevel' + level[0].toUpperCase() + level.slice(1)) }))
              }),
              h(Hint, { label: t('hintShow') }, t('logLevelNote'))),
            h('span', { style: { fontSize: 12, color: T_MUTED, display: 'inline-flex', alignItems: 'center', gap: 6 } },
              translate(t, 'networkFacts', { proxy: proxyUrl || network?.proxy || t('notConfigured'), ca: network?.caFile ? redactUserPath(network.caFile) : t('notConfigured'), node: network?.nodeMajor ?? '?' }),
              h(Hint, { label: t('hintShow') }, t('networkHint')))),
          h('div', { className: 'cb-log-toolbar', style: { paddingTop: 6, borderTop: '1px solid var(--cb-border-subtle)' } },
            h('div', { className: 'cb-log-group' },
              logReport ? h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-primary cb-btn-sm', onClick: () => logAction('view') }, t('logsRefreshBtn')) : null,
              h('button', { type: 'button', disabled: logBusy, className: logReport ? 'cb-btn cb-btn-sm' : 'cb-btn cb-btn-primary cb-btn-sm', onClick: () => { if (logReport) { logSeq.current += 1; setLogCollapsed(true); setLogReport(null); setLogLoadError(false); setLogBusy(false) } else if (!logCollapsed) { void logAction('view') } else { logSeq.current += 1; setLogLoadError(false); setLogCollapsed(false) } } }, logReport ? t('hideLogs') : t('viewLogs')),
              h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-sm', style: captureArmed ? { borderColor: T_WARN, color: T_WARN } : undefined, onClick: () => logAction(captureArmed ? 'cancelCapture' : 'armCapture') }, t(captureArmed ? 'cancelCapture' : 'armCapture'))),
            h('div', { className: 'cb-log-group' },
              h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-sm', onClick: () => logAction('exportLogs') }, t('exportLogs')),
              h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-sm', onClick: () => logAction('exportDetailedLogs') }, t('exportDetailed')),
              confirmClear
                ? h(React.Fragment, null,
                    h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-danger cb-btn-sm', onClick: () => logAction('clearLogs') }, t('confirmClear')),
                    h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-ghost cb-btn-sm', onClick: () => setConfirmClear(false) }, t('cancelClear')))
                : h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-danger-ghost cb-btn-sm', onClick: () => setConfirmClear(true) }, t('clearLogs'))))),
        h('section', { className: 'cb-section' },
          h(SectionHeading, {
            kind: 'logs',
            actions: h(Chip, { tone: 'plain' }, translate(t, 'logsRecentCount', { count: entries.length }))
          }, t('logConsoleTitle')),
          logReport ? h('div', { style: { display: 'grid', gap: 10 } },
            h('div', { className: 'cb-toolbar-row' },
              h('div', { className: 'cb-log-group' },
                h(Segmented, {
                  ariaLabel: t('logsFilterAria'),
                  value: logFilterState,
                  onChange: setLogFilterState,
                  options: [['all', t('logsFilterAll')], ['error', t('logsFilterError')], ['cancelled', t('logsFilterCancelled')], ['offload', t('logsFilterOffload')]].map(([value, label]) => ({ value, label }))
                }),
                h('button', { type: 'button', 'aria-pressed': logHideCancelled, onClick: () => setLogHideCancelled((v) => !v), className: 'cb-btn cb-btn-sm', style: logHideCancelled ? { borderColor: 'var(--cb-brand)', color: 'var(--cb-brand)', background: 'var(--cb-brand-soft)' } : undefined }, translate(t, logHideCancelled ? 'logsCancelledHidden' : 'logsHideCancelled', { count: cancelledEntryCount })),
                h('input', { type: 'search', className: 'cb-input', 'aria-label': t('logsFilterPlaceholder'), value: logFilterQuery, onChange: (e) => setLogFilterQuery(e.target.value), placeholder: t('logsFilterPlaceholder'), style: { width: 210, minHeight: 26, fontSize: 12 } })),
              h('div', { className: 'cb-log-group' },
                h('button', { type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: () => setLogViewRaw((v) => !v) }, t(logViewRaw ? 'logsTimelineView' : 'logsRawJsonView')),
                h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: async () => { try { await copyText(logReportJson || JSON.stringify(logReport, null, 2)); showOk(t('copied')) } catch { showError(t('actionFailed')) } } }, t('logsCopyJson')))),
            logViewRaw
              ? h('pre', { className: 'cb-input cb-mono', style: { margin: 0, padding: '10px 12px', maxHeight: 380, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 } }, logReportJson)
              : (shownEntries.length
                ? h('div', { className: 'cb-log-list', style: { maxHeight: 440, overflowY: 'auto' } },
                    ...shownEntries.slice(0, 80).map((entry, idx) => h(LogTimelineEntry, {
                      key: entry.id || idx, entry, t, formatTime, guidance,
                      onCopyNotice: onCopyLogOk,
                      onCopyFail: onCopyLogFail
                    })),
                    shownEntries.length > 80 ? h('div', { style: { fontSize: 12, color: T_MUTED, textAlign: 'center', padding: '8px 0', borderTop: '1px solid var(--cb-border-subtle)' } }, translate(t, 'logsTruncatedNote', { shown: 80, total: shownEntries.length })) : null)
                : h(EmptyState, {
                    icon: 'logs',
                    title: entries.length === 0 ? t('logConsoleEmpty') : t('noMatchingLogs'),
                    actionLabel: entries.length > 0 && (logFilterState !== 'all' || logFilterQuery || logHideCancelled) ? t('resetFilters') : '',
                    onAction: () => { setLogFilterState('all'); setLogFilterQuery(''); setLogHideCancelled(false) }
                  })))
            : (logBusy
              ? h('div', { role: 'status', 'aria-label': t('logLoadingLabel'), style: { display: 'grid', gap: 8 } },
                  h(Skeleton, { height: 38 }),
                  h(Skeleton, { height: 38 }),
                  h(Skeleton, { height: 38 }))
              : logLoadError
                ? h('div', { role: 'alert' }, h(EmptyState, {
                    icon: 'alert',
                    title: t('logsLoadFailed'),
                    actionLabel: t('logsRefreshBtn'),
                    onAction: () => { setLogLoadError(false); void logAction('view') }
                  }))
                : h(EmptyState, { icon: 'logs', title: t('logConsoleEmpty') }))),
        h('section', { className: 'cb-section' },
          h(SectionHeading, {
            kind: 'feedback',
            hint: h(Hint, { label: t('hintShow') }, t('feedbackIntro')),
            actions: h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: () => setFeedbackOpen((v) => !v) }, t(feedbackOpen ? 'hideFeedbackTool' : 'openFeedbackTool'))
          }, t('feedbackTitle')),
          feedbackOpen
            ? h(IssueFeedback, { t, region, statusUrl, diagnosticsUrl, config: configValue, dirty, active: active && activeRegion !== false, embedded: true })
            : null))
    })
    // 设置页主壳组件：统筹配置草稿、/status 状态轮询、页面级操作与多页签路由调度
    function CodeBuddySettingsPage(props) {
      useScopedStyles()
      const { t, statusUrl } = props
      const region = props.region ?? 'cn'
      const actionUrl = props.actionUrl ?? ACTION_PATH
      const diagnosticsUrl = props.diagnosticsUrl ?? DIAGNOSTICS_PATH
      const accountsUrl = props.accountsUrl ?? ACCOUNTS_PATH
      const usageUrl = props.usageUrl ?? ('/plugins/dsh-codebuddy-cli-' + region + '/usage')
      const officialHome = props.officialHome ?? 'https://www.codebuddy.cn'
      const form = props.form ?? props.legacyForm
      const snapshot = useFormSnapshot(form)
      const value = snapshot?.value ?? {}
      const snapshotReady = snapshot?.status === 'ready'
      const readOnly = snapshot?.status !== 'ready' || snapshot?.writable !== true

      const [draft, setDraft] = React.useState(() => ({ ...value }))
      const [dirty, setDirty] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [rewriteBusy, setRewriteBusy] = React.useState(false)
      const [captureBusy, setCaptureBusy] = React.useState(false)
      const [prefBusyKey, setPrefBusyKey] = React.useState('')
      const prefBusy = Boolean(prefBusyKey)
      const [toast, setToast] = React.useState({ text: '', tone: 'info', seq: 0 })
      const notice = toast.text
      const noticeTone = toast.tone
      const noticeSeq = toast.seq
      const [status, setStatus] = React.useState()
      const [checking, setChecking] = React.useState(false)
      const [netProbeBusy, setNetProbeBusy] = React.useState(false)
      const [netProbe, setNetProbe] = React.useState(null)
      const [action, setAction] = React.useState('')
      const [activeSection, setActiveSection] = React.useState('connection')

      const lastStatusJsonRef = React.useRef('')
      const lastStatusEtagRef = React.useRef('')
      const mountedRef = React.useRef(true)
      const abortControllersRef = React.useRef(null)
      if (!abortControllersRef.current) abortControllersRef.current = new Set()
      const timersRef = React.useRef(null)
      if (!timersRef.current) timersRef.current = new Set()
      const actionRef = React.useRef(action)
      actionRef.current = action
      const triggerPollRef = React.useRef(null)
      const tabRefs = React.useRef({})

      // 单一状态对象原子更新文本、语义色与序号，杜绝异步批处理撕裂并触发 useEffect 误重置 tone
      const showOk = React.useCallback((msg) => setToast((old) => ({ text: msg, tone: 'ok', seq: old.seq + 1 })), [])
      const showError = React.useCallback((msg) => setToast((old) => ({ text: msg, tone: 'error', seq: old.seq + 1 })), [])
      const showInfo = React.useCallback((msg) => setToast((old) => ({ text: msg, tone: 'info', seq: old.seq + 1 })), [])
      const clearNotice = React.useCallback(() => setToast((old) => ({ text: '', tone: 'info', seq: old.seq })), [])

      // 对 /status 轮询与操作回包做摘要去重，内容未变时跳过 setStatus 避免无意义重绘；非轮询更新默认清零 ETag
      const applyStatus = React.useCallback((next, etag = '') => {
        lastStatusEtagRef.current = typeof etag === 'string' ? etag : ''
        let serialized = ''
        try { serialized = JSON.stringify(next) } catch { serialized = '' }
        if (serialized && serialized === lastStatusJsonRef.current) return
        lastStatusJsonRef.current = serialized
        setStatus(next)
      }, [])

      React.useEffect(() => {
        if (!dirty && snapshot?.status === 'ready') setDraft({ ...snapshot.value })
      }, [snapshot?.status, snapshot?.revision, snapshot?.value, dirty])

      // 统一托管延迟定时器，组件卸载时自动清理避免内存与回调残留
      const scheduleTimer = React.useCallback((fn, ms) => {
        const timers = timersRef.current
        const id = setTimeout(() => {
          timers.delete(id)
          if (mountedRef.current) fn()
        }, ms)
        timers.add(id)
        return id
      }, [])

      React.useEffect(() => {
        mountedRef.current = true
        const controllers = abortControllersRef.current
        const timers = timersRef.current
        return () => {
          mountedRef.current = false
          for (const ctrl of controllers) {
            try { ctrl.abort() } catch { /* ignore */ }
          }
          controllers.clear()
          for (const id of timers) clearTimeout(id)
          timers.clear()
        }
      }, [])

      const fetchBounded = React.useCallback(async (url, init = {}, timeoutMs = 25000) => {
        if (typeof AbortController !== 'function') return fetch(url, init)
        const controller = new AbortController()
        const controllers = abortControllersRef.current
        controllers.add(controller)
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        try {
          return await fetch(url, { ...init, signal: controller.signal })
        } finally {
          clearTimeout(timer)
          controllers.delete(controller)
        }
      }, [])

      const sleepBounded = React.useCallback((ms) => new Promise((resolve) => {
        if (!mountedRef.current) { resolve(false); return }
        if (typeof AbortController !== 'function') {
          scheduleTimer(() => resolve(mountedRef.current), ms)
          return
        }
        const controller = new AbortController()
        const controllers = abortControllersRef.current
        controllers.add(controller)
        const done = (ok) => {
          clearTimeout(timer)
          controllers.delete(controller)
          resolve(ok)
        }
        const timer = setTimeout(() => done(mountedRef.current), ms)
        controller.signal.addEventListener('abort', () => done(false), { once: true })
      }), [scheduleTimer])

      // 移除 action 依赖，避免操作启动/结束反复销毁重建轮询定时器或中止在途请求
      const statusSeqRef = React.useRef(0)
      React.useEffect(() => {
        lastStatusEtagRef.current = ''
        if (!snapshotReady || props.activeRegion === false) return
        let inFlightController = null
        let disposed = false
        let timer = null
        const nextDelay = () => (actionRef.current ? 1500 : 10000)
        const scheduleNext = (delayMs = nextDelay()) => {
          if (disposed || (typeof document !== 'undefined' && document.hidden === true)) return
          if (timer) clearTimeout(timer)
          timer = setTimeout(refresh, delayMs)
        }
        const refresh = () => {
          if (disposed || (typeof document !== 'undefined' && document.hidden === true)) return
          const seq = ++statusSeqRef.current
          if (inFlightController) { try { inFlightController.abort() } catch {} }
          const reqController = typeof AbortController === 'function' ? new AbortController() : null
          inFlightController = reqController
          const reqTimeout = reqController ? setTimeout(() => { try { reqController.abort() } catch {} }, 15000) : null
          const reqHeaders = lastStatusEtagRef.current ? { 'If-None-Match': lastStatusEtagRef.current } : undefined
          fetch(statusUrl, { ...(reqController ? { signal: reqController.signal } : {}), ...(reqHeaders ? { headers: reqHeaders } : {}), cache: 'no-store' })
            .then((response) => {
              if (response.status === 304) return null
              if (!response.ok) return Promise.reject(new Error('status unavailable'))
              const nextEtag = typeof response.headers?.get === 'function' ? (response.headers.get('etag') || '') : ''
              return response.json().then((result) => ({ result, nextEtag }))
            })
            .then((payload) => {
              if (!payload) return
              if (!disposed && mountedRef.current && statusSeqRef.current === seq && isStatus(payload.result)) {
                applyStatus(payload.result, payload.nextEtag)
              }
            })
            .catch(() => {})
            .finally(() => {
              if (reqTimeout) clearTimeout(reqTimeout)
              if (inFlightController === reqController) inFlightController = null
              scheduleNext()
            })
        }
        triggerPollRef.current = () => {
          if (!inFlightController) scheduleNext(1500)
        }
        refresh()
        const onVis = () => {
          if (document.hidden) {
            if (timer) { clearTimeout(timer); timer = null }
          } else {
            refresh()
          }
        }
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('visibilitychange', onVis)
        }
        return () => {
          disposed = true
          triggerPollRef.current = null
          statusSeqRef.current++
          if (timer) clearTimeout(timer)
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', onVis)
          }
          if (inFlightController) { try { inFlightController.abort() } catch {} }
        }
      }, [statusUrl, snapshotReady, props.activeRegion, applyStatus])

      React.useEffect(() => {
        if (action && typeof triggerPollRef.current === 'function') triggerPollRef.current()
      }, [action])

      const saveRef = React.useRef(null)
      React.useEffect(() => {
        if (!notice) return
        // 错误类通知保持常驻直到用户主动关闭，避免短错误在阅读或复制前自动消失
        if (noticeTone === 'error' || notice.includes('\n') || notice.length > 48) return
        const timer = setTimeout(() => { clearNotice() }, 4500)
        return () => clearTimeout(timer)
      }, [notice, noticeTone, noticeSeq, clearNotice])

      React.useEffect(() => {
        if (props.activeRegion === false || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
        const onKeyDown = (event) => {
          if ((event.ctrlKey || event.metaKey) && String(event.key || '').toLowerCase() === 's') {
            if (dirty && !busy && !action && snapshot?.writable !== false && typeof saveRef.current === 'function') {
              event.preventDefault()
              saveRef.current()
            }
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [props.activeRegion, dirty, busy, action, snapshot?.writable])

      const guidance = React.useCallback((code) => {
        if (!code) return ''
        const key = 'fix_' + code
        const text = t(key)
        return text === key ? '' : text
      }, [t])
      const onCopyLogOk = React.useCallback(() => showOk(t('copied')), [t, showOk])
      const onCopyLogFail = React.useCallback(() => showError(t('actionFailed')), [t, showError])

      const modelCounts = React.useMemo(() => {
        const list = Array.isArray(status?.catalog?.models) ? status.catalog.models : []
        const hidden = new Set(Array.isArray(status?.modelPreferences?.hidden) ? status.modelPreferences.hidden : [])
        return { total: list.length, enabled: list.filter((item) => !hidden.has(item.id)).length }
      }, [status?.catalog?.models, status?.modelPreferences?.hidden])

      const edit = React.useCallback((key, next) => {
        setDirty(true); clearNotice(); if (key === 'proxyUrl') setNetProbe(null); setDraft((old) => ({ ...old, [key]: next }))
      }, [clearNotice])

      const commit = React.useCallback(async (patch) => {
        const current = typeof form?.getSnapshot === 'function' ? form.getSnapshot() : snapshot
        if (typeof form?.mutate === 'function') {
          await form.mutate(Object.entries(patch).map(([key, next]) => ({ op: 'set', path: [key], value: next })), current?.revision)
        } else {
          for (const [key, next] of Object.entries(patch)) if (!await form.set(key, next)) throw new Error('rejected')
        }
      }, [form, snapshot])

      const postAction = React.useCallback(async (name, extra) => {
        const response = await fetchBounded(actionUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
          body: JSON.stringify({ action: name, ...extra }), cache: 'no-store'
        }, name === 'refreshModels' ? 55000 : 25000)
        const result = await response.json()
        if (!response.ok || !isStatus(result)) {
          const failure = new Error(typeof result?.message === 'string' ? result.message : 'action unavailable')
          failure.code = result?.error
          throw failure
        }
        if (mountedRef.current) applyStatus(result)
        return result
      }, [actionUrl, fetchBounded, applyStatus])

      const save = React.useCallback(async () => {
        if (busy || snapshot?.writable === false) return
        setBusy(true); clearNotice()
        try {
          const changed = Object.fromEntries(['cliPath', 'configDir', 'model', 'effort', 'timeoutMs', 'firstByteTimeoutMs', 'maxConcurrency', 'maxContextWindow', 'keepRecentTrim', 'maxToolResultChars', 'proxyUrl']
            .filter((key) => draft[key] !== undefined && draft[key] !== value[key]).map((key) => [key, draft[key]]))
          if (Object.keys(changed).length) {
            const effTimeout = Object.hasOwn(changed, 'timeoutMs') ? Number(String(changed.timeoutMs).trim()) : Number(value.timeoutMs ?? 300000)
            if (Object.hasOwn(changed, 'timeoutMs')) {
              if (!Number.isSafeInteger(effTimeout) || effTimeout < 15000 || effTimeout > 600000) {
                showError(translate(t, 'preflightFailed', { item: t('timeoutMs'), code: 'PREFLIGHT_TIMEOUT_RANGE' }) + ' ' + guidance('PREFLIGHT_TIMEOUT_RANGE'))
                return
              }
              changed.timeoutMs = effTimeout
            }
            const rawFb = Object.hasOwn(changed, 'firstByteTimeoutMs') ? String(changed.firstByteTimeoutMs).trim() : null
            const effFirstByte = Object.hasOwn(changed, 'firstByteTimeoutMs') ? (rawFb === '' ? Number.NaN : Number(rawFb)) : Number(value.firstByteTimeoutMs ?? 0)
            if (Object.hasOwn(changed, 'firstByteTimeoutMs')) {
              if (!Number.isSafeInteger(effFirstByte) || (effFirstByte !== 0 && (effFirstByte < 15000 || effFirstByte > 600000))) {
                const labelFb = t('firstByteTimeoutLabel')
                showError(translate(t, 'preflightFailed', { item: labelFb, code: 'PREFLIGHT_FIRST_BYTE_TIMEOUT' }) + ' ' + guidance('PREFLIGHT_FIRST_BYTE_TIMEOUT'))
                return
              }
              changed.firstByteTimeoutMs = effFirstByte
            }
            if (effFirstByte > 0 && effFirstByte >= effTimeout) {
              showError(t('firstByteTimeoutConflict'))
              return
            }
            if (Object.hasOwn(changed, 'maxConcurrency')) {
              const rawMc = String(changed.maxConcurrency).trim()
              const mc = rawMc === '' ? Number.NaN : Number(rawMc)
              if (!Number.isSafeInteger(mc) || mc < 0 || mc > 32) {
                showError(translate(t, 'preflightFailed', { item: t('maxConcurrency'), code: 'PREFLIGHT_MAX_CONCURRENCY' }) + (guidance('PREFLIGHT_MAX_CONCURRENCY') ? ' ' + guidance('PREFLIGHT_MAX_CONCURRENCY') : ''))
                return
              }
              changed.maxConcurrency = mc
            }
            if (Object.hasOwn(changed, 'maxContextWindow')) {
              const rawMcw = String(changed.maxContextWindow).trim()
              const mcw = rawMcw === '' ? Number.NaN : Number(rawMcw)
              if (!Number.isSafeInteger(mcw) || (mcw !== 0 && (mcw < 16000 || mcw > 2000000))) {
                showError(translate(t, 'preflightFailed', { item: t('maxContextWindowLabel'), code: 'PREFLIGHT_MAX_CONTEXT_WINDOW' }) + (guidance('PREFLIGHT_MAX_CONTEXT_WINDOW') ? ' ' + guidance('PREFLIGHT_MAX_CONTEXT_WINDOW') : ''))
                return
              }
              changed.maxContextWindow = mcw
            }
            if (Object.hasOwn(changed, 'keepRecentTrim')) {
              const rawKrt = String(changed.keepRecentTrim).trim()
              const krt = rawKrt === '' ? Number.NaN : Number(rawKrt)
              if (!Number.isSafeInteger(krt) || krt < 4 || krt > 200) {
                showError(translate(t, 'preflightFailed', { item: t('keepRecentTrimLabel'), code: 'PREFLIGHT_KEEP_RECENT_TRIM' }) + (guidance('PREFLIGHT_KEEP_RECENT_TRIM') ? ' ' + guidance('PREFLIGHT_KEEP_RECENT_TRIM') : ''))
                return
              }
              changed.keepRecentTrim = krt
            }
            if (Object.hasOwn(changed, 'maxToolResultChars')) {
              const rawMtrc = String(changed.maxToolResultChars).trim()
              const mtrc = rawMtrc === '' ? Number.NaN : Number(rawMtrc)
              if (!Number.isSafeInteger(mtrc) || mtrc < 200 || mtrc > 50000) {
                showError(translate(t, 'preflightFailed', { item: t('maxToolResultCharsLabel'), code: 'PREFLIGHT_MAX_TOOL_RESULT_CHARS' }) + (guidance('PREFLIGHT_MAX_TOOL_RESULT_CHARS') ? ' ' + guidance('PREFLIGHT_MAX_TOOL_RESULT_CHARS') : ''))
                return
              }
              changed.maxToolResultChars = mtrc
            }
            const needsPreflight = ['cliPath', 'configDir', 'timeoutMs', 'firstByteTimeoutMs', 'maxConcurrency', 'proxyUrl', 'maxContextWindow', 'keepRecentTrim', 'maxToolResultChars'].some((key) => Object.hasOwn(changed, key))
            if (needsPreflight) {
              const response = await fetchBounded(actionUrl, {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
                body: JSON.stringify({
                  action: 'preflight',
                  cliPath: Object.hasOwn(changed, 'cliPath') ? draft.cliPath : '',
                  configDir: Object.hasOwn(changed, 'configDir') ? draft.configDir : '',
                  timeoutMs: effTimeout,
                  firstByteTimeoutMs: effFirstByte,
                  ...(Object.hasOwn(changed, 'maxConcurrency') ? { maxConcurrency: changed.maxConcurrency } : {}),
                  ...(Object.hasOwn(changed, 'maxContextWindow') ? { maxContextWindow: changed.maxContextWindow } : {}),
                  ...(Object.hasOwn(changed, 'keepRecentTrim') ? { keepRecentTrim: changed.keepRecentTrim } : {}),
                  ...(Object.hasOwn(changed, 'maxToolResultChars') ? { maxToolResultChars: changed.maxToolResultChars } : {}),
                  proxyUrl: Object.hasOwn(changed, 'proxyUrl') ? draft.proxyUrl : ''
                }), cache: 'no-store'
              }, 15000)
              if (!response.ok) throw new Error('preflight unavailable')
              const report = await response.json()
              if (!mountedRef.current) return
              if (report && report.ok === false) {
                const failed = (report.checks || []).find((check) => !check.ok) || {}
                const fieldLabels = {
                  proxyUrl: t('proxyUrlLabel'),
                  firstByteTimeoutMs: t('firstByteTimeoutLabel'),
                  maxConcurrency: t('maxConcurrency'),
                  maxContextWindow: t('maxContextWindowLabel'),
                  keepRecentTrim: t('keepRecentTrimLabel'),
                  maxToolResultChars: t('maxToolResultCharsLabel'),
                  timeoutMs: t('timeoutMs'),
                  cliPath: t('cliPath'),
                  configDir: t('configDir')
                }
                const itemLabel = fieldLabels[failed.key] ?? t('cliPath')
                showError(translate(t, 'preflightFailed', { item: itemLabel, code: failed.code || 'CLI_ERROR' }) + (guidance(failed.code) ? ' ' + guidance(failed.code) : ''))
                return
              }
            }
            await commit(changed)
          }
          if (!mountedRef.current) return
          setDirty(false); showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setBusy(false) }
      }, [busy, snapshot?.writable, draft, value, actionUrl, t, guidance, fetchBounded, commit, clearNotice, showOk, showError])
      saveRef.current = save

      const saveRewrite = React.useCallback(async (next) => {
        if (busy || rewriteBusy || dirty || snapshot?.writable === false) return
        setRewriteBusy(true); clearNotice()
        try {
          await commit({ rewriteClientNames: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, rewriteClientNames: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setRewriteBusy(false) }
      }, [busy, rewriteBusy, dirty, snapshot?.writable, commit, clearNotice, showOk, showError, t])

      const saveCapture = React.useCallback(async (next) => {
        if (busy || captureBusy || dirty || snapshot?.writable === false) return
        setCaptureBusy(true); clearNotice()
        try {
          await commit({ captureRequestSamples: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, captureRequestSamples: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setCaptureBusy(false) }
      }, [busy, captureBusy, dirty, snapshot?.writable, commit, clearNotice, showOk, showError, t])

      const savePref = React.useCallback(async (key, next) => {
        if (busy || prefBusy || dirty || snapshot?.writable === false) return
        setPrefBusyKey(key); clearNotice()
        try {
          await commit({ [key]: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, [key]: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setPrefBusyKey('') }
      }, [busy, prefBusy, dirty, snapshot?.writable, commit, clearNotice, showOk, showError, t])

      const refreshModels = React.useCallback(async () => {
        if (action || dirty) return
        setAction('refreshModels'); clearNotice()
        try {
          const result = await postAction('refreshModels')
          if (!mountedRef.current) return
          if (result.catalog?.errorMessage) showError(result.catalog.errorMessage)
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }, [action, dirty, clearNotice, postAction, showError, t])

      const setup = React.useCallback(async () => {
        if (action || dirty || snapshot?.writable !== true) return
        setAction('setup'); clearNotice()
        try {
          let result = await postAction('setup')
          let attempts = 0
          while (mountedRef.current && ['detecting', 'installing'].includes(result.setup?.state) && attempts++ < 400) {
            if (!await sleepBounded(1500) || !mountedRef.current) return
            const response = await fetchBounded(statusUrl, { cache: 'no-store' }, 15000)
            result = await response.json()
            if (!mountedRef.current) return
            if (!response.ok || !isStatus(result)) throw new Error('status unavailable')
            applyStatus(result)
          }
          if (!mountedRef.current) return
          if (result.setup?.state !== 'ready' || !result.setup.path) {
            const diag = result.setup?.installDiagnostics
            const diagLine = diag && (diag.npmErrorCode || diag.scriptErrorCode)
              ? '\n' + translate(t, 'setupDiagnostics', { npm: diag.npmErrorCode || '-', script: diag.scriptErrorCode || '-' })
              : ''
            showError((result.setup?.message || t('actionFailed')) + diagLine)
            return
          }
          try {
            await commit({ cliPath: result.setup.path })
            if (!mountedRef.current) return
            setDraft((old) => ({ ...old, cliPath: result.setup.path }))
          } catch { if (mountedRef.current) showError(t('saveFailed')); return }
          const refreshed = await postAction('refreshModels')
          if (!mountedRef.current) return
          if (refreshed.catalog?.errorMessage) showError(refreshed.catalog.errorMessage)
          else showOk(translate(t, 'setupReady', { version: result.setup.version }))
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }, [action, dirty, snapshot?.writable, statusUrl, clearNotice, postAction, sleepBounded, fetchBounded, applyStatus, commit, showOk, showError, t])

      const checkCli = React.useCallback(async () => {
        if (checking || action || dirty) return
        setChecking(true)
        try {
          const response = await fetchBounded(`${statusUrl}?checkCli=1`, { cache: 'no-store' }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok || !isStatus(result)) throw new Error('status unavailable')
          applyStatus(result)
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setChecking(false) }
      }, [checking, action, dirty, statusUrl, fetchBounded, applyStatus, showError, t])

      const probeNetwork = React.useCallback(async () => {
        if (netProbeBusy || action) return
        setNetProbeBusy(true); clearNotice()
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: 'probeNetwork', proxyUrl: draft.proxyUrl ?? '' }),
            cache: 'no-store'
          }, 25000)
          const result = await response.json().catch(() => null)
          if (!mountedRef.current) return
          if (!response.ok || !result || typeof result !== 'object') throw new Error('probe failed')
          setNetProbe({ ...result, checkedAt: Date.now() })
        } catch {
          if (mountedRef.current) setNetProbe({ ok: false, code: 'PROBE_FAILED', message: t('probeNetworkFailed'), checkedAt: Date.now() })
        } finally {
          if (mountedRef.current) setNetProbeBusy(false)
        }
      }, [netProbeBusy, action, actionUrl, draft.proxyUrl, clearNotice, fetchBounded, t])

      const copyLogin = React.useCallback(async () => {
        try { await copyText(status?.loginCommand || ''); showOk(t('copiedLoginCommand')) }
        catch { showInfo(t('loginHelp')) }
      }, [status?.loginCommand, showOk, showInfo, t])

      const accountAction = React.useCallback(async (name, id, extra) => {
        if (action || dirty || snapshot?.writable !== true) return false
        setAction('accounts'); clearNotice()
        try {
          const response = await fetchBounded(accountsUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: name, ...(name === 'rotation' ? {} : { id }), ...extra }), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return false
          if (!response.ok || !isStatus(result)) { showError(typeof result.message === 'string' ? result.message : t('actionFailed')); return false }
          applyStatus(result)
          if (name === 'remove') showOk(t('accountRemoved'))
          if (name === 'prepareLogin') showOk(t('accountAdded'))
          if (name === 'rotation') showOk(t('saved'))
          return true
        } catch {
          if (mountedRef.current) showError(t('actionFailed'))
          return false
        } finally {
          if (mountedRef.current) setAction('')
        }
      }, [action, dirty, snapshot?.writable, accountsUrl, clearNotice, fetchBounded, applyStatus, showOk, showError, t])

      const onRotationChange = React.useCallback((next) => accountAction('rotation', null, { mode: next ? 'quota' : 'off' }), [accountAction])
      const revealCliPath = React.useCallback(() => {
        setActiveSection('connection')
        const scope = document.querySelector(`[data-region="${region}"]`) || document
        const panel = scope.querySelector('[data-cli-advanced]')
        if (panel) panel.open = true
        scheduleTimer(() => {
          const input = scope.querySelector('[data-cli-path]')
          if (!input) return
          input.scrollIntoView({ block: 'center' })
          input.focus()
        }, 80)
      }, [region, scheduleTimer])
      const onGoToRewrite = React.useCallback((go) => {
        setActiveSection('connection')
        scheduleTimer(go, 60)
      }, [scheduleTimer])

      if (props.view === 'summary') return t('intro')
      if (!snapshotReady) {
        return h('div', { className: 'cb-ui', style: { padding: 24, overflowY: 'auto', height: '100%', boxSizing: 'border-box' } },
          h(Notice, null, t('feedbackReadOnly')),
          h(IssueFeedback, { t, region, statusUrl, diagnosticsUrl, config: {}, active: props.activeRegion !== false }))
      }

      const groups = ['connection', 'models', 'accounts', 'usage', 'logs']

      return h('div', { className: 'cb-ui cb-shell' },
        h('div', { className: 'cb-container' },
          h('header', { className: 'cb-header' },
            h('div', { className: 'cb-header-brand' },
              h('div', { className: 'cb-brand-mark', 'aria-hidden': true }, h(Icon, { kind: 'brand', size: 18 })),
              h('div', { style: { display: 'grid', gap: 2, minWidth: 0 } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('h1', { className: 'cb-title' }, t('sidebarEntry')),
                  status?.pluginVersion ? h('span', { className: 'cb-version-tag' }, `v${status.pluginVersion}`) : null,
                  h(Hint, { label: t('hintShow') }, t('intro'))),
                h('p', { className: 'cb-subtitle' }, t('subtitle')))),
            h('div', { className: 'cb-header-meta' },
              status?.activeCalls > 0 ? h(Chip, { tone: 'ok', dot: true }, translate(t, 'active', { count: status.activeCalls })) : null,
              props.regionSwitcher ?? null)),
          h('div', {
            role: 'tablist',
            className: 'cb-tabs',
            'aria-label': t('pageSections'),
            onKeyDown: (e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
              const idx = groups.indexOf(activeSection)
              if (idx < 0) return
              e.preventDefault()
              const next = e.key === 'Home'
                ? groups[0]
                : e.key === 'End'
                  ? groups[groups.length - 1]
                  : groups[(idx + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length]
              setActiveSection(next)
              try { tabRefs.current?.[next]?.focus?.() } catch {}
            }
          },
            ...groups.map((group) => {
              const tabDot = group === 'connection' ? (status?.cliCheck?.state === 'available' ? T_OK : 'rgba(127,127,127,.45)')
                : group === 'accounts' && status?.accountError ? T_DANGER
                : group === 'logs' && (status?.logs?.failures ?? 0) > 0 ? T_WARN : null
              const tabBadge = group === 'models' ? `${modelCounts.enabled} / ${modelCounts.total}`
                : group === 'usage' && status?.usage?.calls ? String(status.usage.calls) : null
              return h('button', {
                key: group,
                id: `cb-tab-${region}-${group}`,
                ref: (el) => { if (tabRefs.current) tabRefs.current[group] = el },
                type: 'button',
                role: 'tab',
                className: 'cb-tab',
                'aria-selected': activeSection === group,
                'aria-controls': `cb-panel-${region}-${group}`,
                tabIndex: activeSection === group ? 0 : -1,
                onClick: () => setActiveSection(group)
              },
                h(Icon, { kind: group, size: 15 }),
                t('nav' + group),
                tabDot ? h('span', { style: { width: 6, height: 6, borderRadius: '50%', flex: '0 0 auto', background: tabDot } }) : null,
                tabBadge ? h('span', { className: 'cb-tab-badge' }, tabBadge) : null)
            })),
          h(ConnectionTab, {
            active: activeSection === 'connection', region, t, snapshotReady, readOnly, dirty, busy, rewriteBusy, captureBusy, prefBusy, prefBusyKey,
            checking, netProbeBusy, netProbe, action, draft, status, edit, setDraft, setDirty, clearNotice,
            save, saveRewrite, saveCapture, savePref, setup, checkCli, probeNetwork, copyLogin,
            onRotationChange, guidance
          }),
          h(ModelsTab, {
            active: activeSection === 'models', region, t, catalog: status?.catalog, hiddenList: status?.modelPreferences?.hidden,
            action, dirty, readOnly, snapshotReady, mountedRef, setAction, clearNotice, postAction, refreshModels,
            showOk, showError
          }),
          h(AccountsTab, {
            active: activeSection === 'accounts', region, t, statusUrl, actionUrl, accountsUrl, officialHome,
            accountState: status?.accounts, accountError: status?.accountError, rotation: status?.rotation,
            cliRuntime: status?.cliRuntime, usageSummary: status?.usage, maintenance: status?.maintenance,
            snapshotReady, activeRegion: props.activeRegion, action, dirty, readOnly,
            mountedRef, fetchBounded, applyStatus, setAction, clearNotice, showOk, showError, showInfo,
            guidance, accountAction, revealCliPath, onGoToRewrite
          }),
          h(UsageTab, {
            active: activeSection === 'usage', region, t, usageUrl, usage: status?.usage,
            logsFailures: status?.logs?.failures, activeCalls: status?.activeCalls, models: status?.catalog?.models,
            snapshotReady, activeRegion: props.activeRegion, scheduleTimer, guidance, showOk, showError
          }),
          h(LogsTab, {
            active: activeSection === 'logs', region, t, statusUrl, diagnosticsUrl, logsMeta: status?.logs,
            proxyUrl: status?.proxyUrl, network: status?.network, logLevel: draft.logLevel ?? 'info',
            prefDisabled: busy || prefBusy || !!action || dirty || readOnly, configValue: value, dirty,
            snapshotReady, activeRegion: props.activeRegion, mountedRef, fetchBounded, scheduleTimer,
            applyStatus, savePref, guidance, showOk, showError, clearNotice, onCopyLogOk, onCopyLogFail
          }),
          dirty && !readOnly ? h('div', { className: 'cb-save-bar' },
            h('span', { style: { fontSize: 13, fontWeight: 500, color: T_TEXT, display: 'inline-flex', alignItems: 'center', gap: 8 } },
              h('span', { style: { color: 'var(--cb-brand)', display: 'inline-flex' } }, h(Icon, { kind: 'info', size: 15 })),
              t('saveFirst')),
            h('div', { style: { display: 'flex', gap: 8 } },
              h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-ghost', onClick: () => { setDraft({ ...value }); setDirty(false); clearNotice(); setNetProbe(null) } }, t('discardChanges')),
              h('button', { type: 'button', disabled: busy || !!action, className: 'cb-btn cb-btn-primary', onClick: save }, busy ? t('saving') : t('save')))) : null,
          h('div', {
            role: noticeTone === 'error' ? 'alert' : 'status',
            'aria-live': noticeTone === 'error' ? 'assertive' : 'polite',
            style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 40 }
          },
            notice ? h('div', {
              className: `cb-toast cb-toast-${noticeTone}${dirty && !readOnly ? ' cb-toast-with-bar' : ''}`,
              style: { bottom: dirty && !readOnly ? 76 : 20, pointerEvents: 'auto' }
            },
              h('span', { style: { display: 'inline-flex', marginTop: 2, color: noticeTone === 'error' ? T_DANGER : noticeTone === 'ok' ? T_OK : 'var(--cb-brand)' } },
                h(Icon, { kind: noticeTone === 'error' ? 'alert' : noticeTone === 'ok' ? 'check' : 'info', size: 15 })),
              h('span', { style: { flex: 1, overflowWrap: 'anywhere', whiteSpace: 'pre-line' } }, notice),
              h('button', { type: 'button', className: 'cb-btn cb-btn-ghost cb-btn-sm', 'aria-label': t('closeNotice'), onClick: clearNotice, style: { minHeight: 24, minWidth: 24, padding: '0 6px', fontSize: 15 } }, '×')) : null),
          h('footer', { className: 'cb-footer' },
            h(Notice, null, t('toolNote')),
            status?.timeoutMs ? h('span', { className: 'cb-num', style: { whiteSpace: 'nowrap' } }, translate(t, 'timeoutChip', { seconds: status.timeoutMs / 1000 })) : null)))
    }
    const name = 'dsh-codebuddy-cli-client'
    const BUNDLE_NAME = 'dsh-codebuddy-cli'
    const inject = ['slots', 'locale', 'configForms', 'layout']
    // A region only appears once its own /status reports ready. Both regions used
    // to render unconditionally, so a user who never enabled the international
    // channel still got a whole page of "not ready" placeholders. cn is the
    // fallback entry and is always kept, so the panel never ends up empty.
    // A bounded retry watches for a region being switched on after this page mounted,
    // without polling a disabled region for ever.
    // 仅在必要时执行有界指数退避探活，并对 focus/visibility 重探施加 30s 冷却节流，
    // 避免单区域用户反复切屏触发冗余请求风暴。
    const REGION_RETRY_DELAYS = [1500, 3000, 5000, 8000]
    const REGION_FOCUS_COOLDOWN_MS = 30000
    function useRegionReadiness(regions) {
      const [ready, setReady] = React.useState({})
      const [pass, setPass] = React.useState(0)
      const retries = React.useRef(0)
      const readyRef = React.useRef(ready)
      readyRef.current = ready
      const lastExhaustedAtRef = React.useRef(0)
      const lookAgain = React.useCallback(() => {
        const allReady = regions.every((region) => readyRef.current[region.id])
        if (allReady) return
        if (lastExhaustedAtRef.current > 0 && Date.now() - lastExhaustedAtRef.current < REGION_FOCUS_COOLDOWN_MS) return
        retries.current = 0
        setPass((value) => value + 1)
      }, [regions])
      React.useEffect(() => {
        // The host page provides window and document; a headless renderer may provide
        // neither, so a listener is attached only when it actually exists.
        const canWindow = typeof window !== 'undefined' && !!window && typeof window.addEventListener === 'function'
        const canDocument = typeof document !== 'undefined' && !!document && typeof document.addEventListener === 'function'
        const onVisible = () => { if (document.visibilityState !== 'hidden') lookAgain() }
        if (canWindow) window.addEventListener('focus', lookAgain)
        if (canDocument) document.addEventListener('visibilitychange', onVisible)
        return () => {
          if (canWindow) window.removeEventListener('focus', lookAgain)
          if (canDocument) document.removeEventListener('visibilitychange', onVisible)
        }
      }, [lookAgain])
      React.useEffect(() => {
        let cancelled = false
        let timer = null
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        const probe = async region => {
          if (region.id === 'cn') return true
          let probeTimer = null
          const probeCtrl = typeof AbortController === 'function' ? new AbortController() : null
          const onParentAbort = () => { try { probeCtrl?.abort() } catch {} }
          if (controller && probeCtrl) controller.signal.addEventListener('abort', onParentAbort, { once: true })
          try {
            if (probeCtrl) probeTimer = setTimeout(() => probeCtrl.abort(), 8000)
            const response = await fetch(region.props.statusUrl, { signal: probeCtrl ? probeCtrl.signal : undefined, cache: 'no-store' })
            if (!response.ok) return false
            const payload = await response.json()
            // A region is live once its own status route answers with a payload: that
            // route only exists while its provider is enabled, and every payload
            // carries `provider`. Waiting for a `status` field the route never sends
            // kept the international tab hidden even after the provider was enabled.
            return payload && (payload.status === 'ready' || typeof payload.provider === 'string')
          } catch { return false } finally {
            if (probeTimer) clearTimeout(probeTimer)
            if (controller && probeCtrl) controller.signal.removeEventListener('abort', onParentAbort)
          }
        }
        Promise.all(regions.map(async region => [region.id, await probe(region)]))
          .then(entries => {
            if (cancelled) return
            const map = Object.fromEntries(entries)
            // 浅比较就绪状态，结果未变时保留原引用避免触发 UnifiedSettingsPage 整树重渲染
            setReady((prev) => {
              const keys = Object.keys(map)
              if (keys.length === Object.keys(prev).length && keys.every((k) => prev[k] === map[k])) return prev
              return map
            })
            const missing = regions.some(region => !map[region.id])
            if (missing && retries.current < REGION_RETRY_DELAYS.length) {
              const delay = REGION_RETRY_DELAYS[retries.current]
              retries.current += 1
              timer = setTimeout(() => setPass(value => value + 1), delay)
            } else {
              lastExhaustedAtRef.current = missing ? Date.now() : 0
            }
          })
        return () => { cancelled = true; if (timer) clearTimeout(timer); if (controller) controller.abort() }
      }, [regions, pass])
      return ready
    }
    function UnifiedSettingsPage({ regions, t }) {
      useScopedStyles()
      const ready = useRegionReadiness(regions)
      const [activeRegion, setActiveRegion] = React.useState('cn')
      const listed = regions.filter(region => ready[region.id])
      const visible = listed.length ? listed : regions.slice(0, 1)
      const current = visible.some(region => region.id === activeRegion) ? activeRegion : visible[0].id
      const regionSwitcher = h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
        h(Segmented, { ariaLabel: t('regionPicker'), value: current, onChange: setActiveRegion, options: visible.map(region => ({ value: region.id, label: t(region.id), dotColor: region.id === 'intl' ? '#0284c7' : '#2563eb' })) }),
        h(Hint, { label: t('hintShow') }, t('regionNote')))
      return h('div', { className: 'cb-ui', style: { height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 } },
        ...visible.map(region => h('div', { key: region.id, hidden: current !== region.id, 'data-region': region.id, style: { display: current === region.id ? 'block' : 'none', flex: 1, minHeight: 0 } }, h(CodeBuddySettingsPage, { ...region.props, activeRegion: current === region.id, regionSwitcher }))))
    }
    // @locales-start:guidanceZh
    const guidanceZh = {
      // 由 locales/guidance.zh.json 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs
      "fix_ABORTED": "请求被取消。如需结果请重新发送；频繁取消请检查是否手动停止或超时。",
      "fix_CLI_STREAM_INPUT_INVALID": "传给 CLI 的流式输入不合法。请更新插件到最新版；若仍出现请导出诊断反馈。",
      "fix_CLI_STREAM_INVALID": "CLI 流式输出格式异常。请重试；持续出现请检查 CLI 版本并导出诊断。",
      "fix_CLI_TOOL_PROTOCOL_ERROR": "工具调用协议错误。请重试该请求；若反复出现请导出诊断反馈。",
      "fix_CLI_PERMISSION_REQUIRED": "CLI 需要本地权限确认。请在终端允许该操作后重试。",
      "fix_STRUCTURED_OUTPUT_INVALID": "结构化输出校验失败。请重试；持续出现请更换模型或导出诊断。",
      "fix_CLI_OUTPUT_TOO_LARGE": "CLI 输出超过上限。请减少上下文或附件后重试。",
      "fix_CLI_TIMEOUT": "调用超时。请在高级连接中增大超时毫秒数，或减少请求内容后重试。",
      "fix_CLI_OUTPUT_INVALID": "CLI 输出无法解析。请重试；持续出现请检查 CLI 版本。",
      "fix_CLI_STRUCTURED_OUTPUT_MISSING": "缺少结构化输出。请重试或更换支持结构化输出的模型。",
      "fix_CLI_RESULT_MISSING": "CLI 未返回最终结果。请重试；若持续请导出诊断反馈。",
      "fix_CLI_NOT_FOUND": "找不到 CodeBuddy CLI。请点击“一键配置 CLI”，或在高级连接中填写正确的可执行文件路径。",
      "fix_CLI_VERSION_INVALID": "无法识别 CLI 版本。请安装官方 CodeBuddy CLI 后重试。",
      "fix_CLI_INSTALL_PLATFORM": "当前平台不支持自动安装。请手动安装官方 CLI 后填写路径。",
      "fix_CLI_INSTALL_FAILED": "自动安装失败。请检查网络与 npm 后重试，或手动安装并填写路径。",
      "fix_CLI_START_FAILED": "CLI 启动失败。请检查路径与权限后重试；必要时重新安装。",
      "fix_MODEL_CATALOG_INVALID": "模型目录数据无效。请点击“刷新模型与倍率”重试。",
      "fix_MODEL_CATALOG_EMPTY": "模型目录为空。请确认已登录后刷新模型。",
      "fix_MODEL_CATALOG_TIMEOUT": "获取模型目录超时。请检查网络后刷新模型。",
      "fix_MODEL_CATALOG_TOO_LARGE": "模型目录响应过大。请刷新重试；持续出现请导出诊断。",
      "fix_MODEL_CATALOG_FAILED": "获取模型目录失败。请检查登录与网络后刷新模型。",
      "fix_IMAGE_ATTACHMENT_INVALID": "图片附件无效。请更换图片后重试。",
      "fix_IMAGE_OFFLOAD_REQUIRED": "图片需走离线通道。请重试；持续出现请检查模型是否支持图片。",
      "fix_IMAGE_ROLE_UNSUPPORTED": "当前模型不支持该图片角色。请更换支持图片的模型。",
      "fix_IMAGE_TOOL_CALL_INVALID": "图片工具调用参数无效。请重试该请求。",
      "fix_IMAGE_MODEL_UNSUPPORTED": "当前模型不支持图片。请更换支持图片的模型后重试。",
      "fix_IMAGE_SERVICE_UNAVAILABLE": "图片服务不可用。请稍后重试或检查网络。",
      "fix_IMAGE_READ_FAILED": "读取图片失败。请确认文件存在且可读后重试。",
      "fix_IMAGE_TOO_LARGE": "图片超过大小上限。请压缩或更换较小图片。",
      "fix_IMAGE_DATA_URI_TOO_LARGE": "内联图片数据过大。请改用较小图片或附件方式。",
      "fix_IMAGE_UNSUPPORTED": "不支持的图片格式。请使用 PNG/JPEG/WebP/GIF。",
      "fix_REQUEST_TOO_LARGE": "请求体超过上限。请减少历史消息、工具或附件后重试。",
      "fix_ACCOUNT_LOGIN_REQUIRED": "该账号需要登录。请在账号管理中准备登录并完成 CLI 登录。",
      "fix_MODEL_VISIBILITY_LAST": "至少保留一个可用模型。请先启用其他模型，再停用这一个。",
      "fix_MODEL_PREFERENCE_INVALID": "模型偏好数据无效。请重新设置默认模型或停用列表。",
      "fix_MODEL_PREFERENCE_LIMIT": "模型偏好数量超限。请减少停用的模型数量。",
      "fix_MODEL_PREFERENCE_UNWRITABLE": "模型偏好无法写入。请检查配置目录权限后重试。",
      "fix_MODEL_PREFS_UNSAFE": "模型偏好文件不安全。请检查偏好目录权限与归属。",
      "fix_MODEL_PREFS_INVALID": "模型偏好文件损坏。请删除偏好文件后重新设置。",
      "fix_PREFLIGHT_TIMEOUT_RANGE": "超时毫秒数须在 15000–600000 之间。请修正后再保存。",
      "fix_PREFLIGHT_CONFIG_DIR": "配置目录必须是已存在且可写的文件夹。请修正路径后再保存。",
      "fix_CLI_ERROR": "CLI 调用失败。请检查登录状态与 CLI 配置后重试。",
      "fix_CLI_AUTH_REQUIRED": "需要认证。请完成 CLI 登录后重试。",
      "fix_CLI_LOGIN_REQUIRED": "需要登录。请点击登录指引完成 CLI 登录。",
      "fix_CLI_CREDENTIAL_MISSING": "没有找到官方 CLI 的登录记录。请先用 CodeBuddy CLI 登录一次，再回到本页刷新额度。",
      "fix_CLI_CREDENTIAL_UNREADABLE": "CLI 登录记录无法读取。请确认当前用户能读该文件，或重新登录 CLI 后再刷新。",
      "fix_CLI_CREDENTIAL_ENCRYPTED": "CLI 登录记录是加密格式，本插件不解析加密凭据。请改用「设备授权」按钮读取额度。",
      "fix_CLI_CREDENTIAL_EXPIRED": "CLI 登录记录已过期。请在 CLI 中重新登录，再回到本页刷新额度。",
      "fix_CLI_CREDENTIAL_FOREIGN_REGION": "本机可读的登录记录属于另一个区域，不会用于本区额度。请在本环境登录本区账号，或点「设备授权」读取本区额度。",
      "fix_QUOTA_NETWORK": "网络请求失败。请检查网络与代理后重试，或直接去官网查看额度。",
      "fix_QUOTA_AUTH_UNAVAILABLE": "无法发起额度授权。请稍后重试；持续失败请检查网络，或去官网查看额度。",
      "fix_QUOTA_STATE_MISSING": "授权已过期或尚未发起。请重新点击「授权读取额度」，用新链接在浏览器确认。",
      "fix_QUOTA_PENDING": "尚未在浏览器完成授权。请打开链接确认授权，再回来点「我已完成授权」。",
      "fix_QUOTA_TOKEN_FAILED": "换取凭据失败。请重新发起授权；持续失败请去官网查看额度。",
      "fix_QUOTA_ACCOUNT_FAILED": "读取账号信息失败。请重新发起授权后重试。",
      "fix_QUOTA_BILLING_UNAVAILABLE": "暂时读不到额度。请稍后重试，或去官网查看。",
      "fix_QUOTA_BILLING_FAILED": "额度读取被拒绝。请重新授权后重试；持续失败请去官网查看。",
      "fix_QUOTA_NOT_AUTHORIZED": "尚未授权读取额度。请点击「授权读取额度」完成一次浏览器授权，或直接去官网查看。",
      "fix_QUOTA_REFRESH_REJECTED": "授权已失效，本地保存的凭据已自动清除。请重新授权。",
      "fix_QUOTA_REFRESH_FAILED": "刷新凭据失败。请重试；持续失败请重新发起授权。",
      "fix_QUOTA_ACTION_UNKNOWN": "插件不支持该额度操作。请更新插件到最新版后重试。",
      "fix_MAINTENANCE_UNAVAILABLE": "账号维护模块尚未就绪，请稍后重试或重新加载插件。",
      "fix_KEEPALIVE_NO_SOURCE": "未找到可续期的设备授权凭据；如需续期官方 CLI 明文凭据，请先在「功能开关」中开启「允许续期并写回明文 CLI 凭据」。",
      "fix_CLI_REFRESH_INVALID": "CLI 凭据续期参数无效，请更新插件或重试。",
      "fix_CLI_CREDENTIAL_NOT_REFRESHABLE": "未找到当前区域的明文 CLI 凭据（桌面端加密凭据或跨区凭据会自动跳过）。请使用官方 CLI 重新登录或改用设备授权。",
      "fix_CLI_CREDENTIAL_UNSAFE": "检测到凭据文件大小异常或为符号链接，已拒绝写入以保护账号安全。",
      "fix_CLI_CREDENTIAL_WRITE_FAILED": "写回 CLI 凭据文件失败，请确认该目录具备写入权限且未被其他进程锁定。",
      "fix_CHECKIN_NO_TOKEN": "当前没有可用的已登录账号凭据，请先登录账号或完成设备授权后再签到。",
      "fix_PROBE_FAILED": "官方服务连通性探测失败。请检查网络连接、代理端口与分流规则，或切换代理节点后重试。",
      "fix_PROBE_TIMEOUT": "官方服务连通性探测超时。若为国际版，常见原因为当前代理节点无回包，请切换新加坡/日本/香港节点或开启 TUN 模式后重试。",
      "fix_PREFLIGHT_PROXY_URL": "代理地址格式不合法。请填写完整的 http://、https://、socks5:// 或 socks5h:// 地址（如 http://127.0.0.1:7897），或留空以继承系统环境。",
      "fix_PROXY_URL_INVALID": "代理地址格式不合法。请前往连接设置填写完整的 http://、https://、socks5:// 或 socks5h:// 地址（如 http://127.0.0.1:7897），或留空以继承系统环境。",
      "fix_PREFLIGHT_FIRST_BYTE_TIMEOUT": "首包/无响应超时需填 0（关闭）或 15000–600000 毫秒之间的整数。",
      "fix_PREFLIGHT_MAX_CONCURRENCY": "最大并发调用数须为 0–32 之间的整数（0 表示不限制）。请修正后再保存。",
      "fix_PREFLIGHT_MAX_CONTEXT_WINDOW": "上下文窗口上限须填 0（透传 CLI 原始值）或 16000–2000000 之间的整数。请修正后再保存。",
      "fix_PREFLIGHT_KEEP_RECENT_TRIM": "历史裁剪保留消息数须为 4–200 之间的整数。请修正后再保存。",
      "fix_PREFLIGHT_MAX_TOOL_RESULT_CHARS": "历史工具结果字符上限须为 200–50000 之间的整数。请修正后再保存。",
      "fix_CLI_REQUEST_FAILED": "CLI 请求上游失败。请查看诊断日志中的 HTTP 状态码与错误分类，确认网络、代理和账号状态后重试。",
      "fix_CLI_STREAM_NOTICE": "CLI 返回了错误提示帧。请查看诊断详情中的具体提示信息，或保留诊断 ID 反馈。",
      "fix_CLI_INSUFFICIENT_BALANCE": "官方账户余额或额度不足（402）。请前往官方套餐与用量页面核对可用额度后再试；插件不会自动切换账号或模型。",
      "fix_CLI_CONTEXT_TOO_LARGE": "本次对话输入超出模型上下文上限（400）。请缩短历史对话、改用附件或新建会话并附上摘要，不要重复提交同一过长请求。",
      "fix_CLI_ACCESS_DENIED": "官方服务拒绝访问（403）。请核对当前账号权限、组织授权或该模型的可用状态。",
      "fix_CLI_RATE_LIMITED": "请求触发官方频率限制（429）。请稍等片刻后手动重试，插件不会自动重试。",
      "fix_CLI_LOCAL_PERMISSION_DENIED": "CLI 无法读写本机配置或缓存目录（权限不足）。请检查当前系统用户对 CLI 相关目录的访问权限。",
      "fix_CLI_NETWORK_ERROR": "网络连接或 TLS 握手失败（如 502 / ECONNRESET / ETIMEDOUT）。请检查网络或代理设置后重试。",
      "fix_ACCOUNT_CLI_UNVERIFIED": "当前 CLI 版本尚未经过多账号隔离验证。请升级官方 CodeBuddy CLI 至已验证版本后再使用独立账号。",
      "fix_ACCOUNT_CLI_RUNTIME_UNVERIFIED": "当前运行环境中的 CLI 版本未通过隔离校验。请检查配置的 CLI 路径并升级官方 CLI。",
      "fix_ACCOUNT_MODEL_INVALID": "请求中的独立账号模型标识无效。请刷新模型目录并重新选择有效模型。",
      "fix_ACCOUNT_ENV_INVALID": "独立账号运行环境变量构造失败。请检查账号目录权限及配置完整性。",
      "fix_ACCOUNT_PLATFORM_UNVERIFIED": "当前操作系统平台的 CLI 独立账号隔离模式尚未通过验证。",
      "fix_ACCOUNT_PATH_INVALID": "独立账号目录路径非法或包含符号链接。请删除异常目录后重新添加账号。",
      "fix_ACCOUNT_NOT_FOUND": "未找到指定的独立账号。可能已被移出，请刷新账号列表。",
      "fix_ACCOUNT_STORE_BUSY": "账号存储正在被另一操作占用或写入。请稍候片刻后重试。",
      "fix_ACCOUNT_LABEL_INVALID": "账号名称不合法（为空、过长或包含非法字符）。请换用简洁的常规名称。",
      "fix_ACCOUNT_LIMIT": "独立账号数量已达上限。如需新增，请先移出不再使用的旧账号。",
      "fix_ACCOUNT_IN_USE": "该账号当前正在执行请求，暂不可移出。请等待调用完成后再试。",
      "fix_CHECKIN_ABORTED": "签到请求已中止。",
      "fix_CHECKIN_NETWORK": "签到请求网络异常。请检查网络与代理连通性后重试。",
      "fix_CHECKIN_FAILED": "每日签到未成功，请查看返回提示或稍后重试。",
      "fix_CHECKIN_UID_MISSING": "当前账号缺少有效 UID 信息，无法执行活跃上报。请重新登录或重新完成设备授权。",
      "fix_CHECKIN_HEATMAP_FAILED": "查询国际版活跃状态失败。请检查网络代理后重试。",
      "fix_CHECKIN_REPORT_FAILED": "上报国际版活跃信标失败。请检查网络代理后重试。",
      "fix_CLI_PATH_INVALID": "CLI 路径不合法。请填写本机官方 CodeBuddy CLI 可执行文件（如 codebuddy.exe / codebuddy.cmd），不支持网络共享（UNC）路径或其他程序。",
      "fix_CLI_ARGUMENT_INVALID": "传给 CLI 的模型或推理档位参数包含非法字符。请刷新模型列表后重新选择有效项。",
      "fix_CHECKIN_UNAUTHORIZED": "签到授权已失效或凭据被拒绝（401/403）。请重新登录官方 CLI 或重新完成设备授权后再试。",
      "fix_REQUEST_INVALID": "请求包含无法序列化的对象结构（如循环引用）。请移除异常数据或新建会话重试。",
      "fix_TOOL_CALL_INVALID": "模型返回的工具调用格式无效（如未知工具名、参数非 JSON 对象或结构不符合协议）。请重试请求或调整提示词。",
      "fix_ACCOUNT_STORE_INVALID": "独立账号存储索引缺失或格式损坏，已拒绝回落默认账号。请保留本机账号目录并用备份修复或重新添加环境。",
      "fix_ACCOUNT_UNKNOWN": "读取独立账号状态时发生未知异常。请刷新账号状态或查看本机诊断日志。",
      "fix_KEEPALIVE_FAILED": "账号令牌定时续期失败。请重新登录官方 CLI 或重新完成设备授权。",
      "fix_CLI_REFRESH_FAILED": "尝试刷新 CLI 认证凭据失败。请在终端运行官方 CLI 登录命令完成重新认证。",
      "fix_QUOTA_STORE_INVALID": "积分额度缓存文件格式损坏。请点击刷新积分额度或重新完成设备授权。",
      "fix_QUOTA_STORE_INVALID_KEY": "额度存储键值包含非法路径字符。请勿手动修改缓存索引名称。",
      "fix_LOG_UNSAFE_PATH": "诊断日志目录或文件包含符号链接，已拒绝读写以保护本地安全。请检查并清理异常路径。",
      "fix_LOG_INVALID_TYPE": "诊断日志目标路径被非预期的文件类型占用。请检查本机日志目录后重试。",
      "fix_LOG_INVALID_SHAPE": "本机诊断日志文件格式异常或已损坏，插件会在下次写入时自动归档旧文件并重建，不影响正常模型调用。",
      "fix_LOG_FILE_TOO_LARGE": "本机诊断日志文件超过安全上限，已暂停追加并在下次清空或归档时自动轮转。",
      "fix_LOG_READ_FAILED": "读取本机诊断日志失败。请确认目录权限与磁盘状态正常，必要时点击清空日志重建。",
      "fix_LOG_WRITE_FAILED": "写入本机诊断日志失败。请确认磁盘空间充足且文件未被其他程序锁定。",
      "fix_USAGE_UNSAFE_PATH": "用量记录目录或文件包含符号链接，已拒绝读写。请检查并恢复正常的本地目录结构。",
      "fix_USAGE_FILE_TOO_LARGE": "本机用量记录文件超过安全上限，后续写入会自动归档旧文件并重建索引。",
      "fix_USAGE_READ_FAILED": "读取本机用量记录失败。请检查目录权限，或等待下次记录写入时自动修复。",
      "fix_USAGE_WRITE_FAILED": "写入本机用量记录失败。请检查磁盘空间与目录写入权限后重试。"
    }
    // @locales-end:guidanceZh
    // @locales-start:guidanceEn
    const guidanceEn = {
      // 由 locales/guidance.en.json 生成，请勿手改；改词表请改该 JSON 后运行 node scripts/build-client-locales.mjs
      "fix_ABORTED": "The request was cancelled. Resend it if you need the result; frequent cancels usually mean a manual stop or a timeout.",
      "fix_CLI_STREAM_INPUT_INVALID": "The streaming input sent to the CLI is invalid. Update the plugin; if it persists, export diagnostics and report it.",
      "fix_CLI_STREAM_INVALID": "The CLI stream output is malformed. Retry; if it persists, check the CLI version and export diagnostics.",
      "fix_CLI_TOOL_PROTOCOL_ERROR": "Tool-call protocol error. Retry the request; if it recurs, export diagnostics and report it.",
      "fix_CLI_PERMISSION_REQUIRED": "The CLI needs a local permission confirmation. Allow the operation in the terminal, then retry.",
      "fix_STRUCTURED_OUTPUT_INVALID": "Structured output failed validation. Retry; if it persists, switch models or export diagnostics.",
      "fix_CLI_OUTPUT_TOO_LARGE": "CLI output exceeded the limit. Reduce context or attachments, then retry.",
      "fix_CLI_TIMEOUT": "The call timed out. Raise the timeout in Advanced connection, or reduce the request, then retry.",
      "fix_CLI_OUTPUT_INVALID": "CLI output could not be parsed. Retry; if it persists, check the CLI version.",
      "fix_CLI_STRUCTURED_OUTPUT_MISSING": "Structured output is missing. Retry or switch to a model that supports structured output.",
      "fix_CLI_RESULT_MISSING": "The CLI returned no final result. Retry; if it persists, export diagnostics and report it.",
      "fix_CLI_NOT_FOUND": "CodeBuddy CLI was not found. Click “Set up CLI”, or enter the correct executable path in Advanced connection.",
      "fix_CLI_VERSION_INVALID": "The CLI version could not be recognised. Install the official CodeBuddy CLI, then retry.",
      "fix_CLI_INSTALL_PLATFORM": "Automatic installation is not supported on this platform. Install the official CLI manually and enter its path.",
      "fix_CLI_INSTALL_FAILED": "Automatic installation failed. Check network and npm, then retry, or install manually and enter the path.",
      "fix_CLI_START_FAILED": "The CLI failed to start. Check the path and permissions, then retry; reinstall if needed.",
      "fix_MODEL_CATALOG_INVALID": "The model catalog data is invalid. Click “Refresh models & rates” to retry.",
      "fix_MODEL_CATALOG_EMPTY": "The model catalog is empty. Confirm you are signed in, then refresh models.",
      "fix_MODEL_CATALOG_TIMEOUT": "Fetching the model catalog timed out. Check the network, then refresh models.",
      "fix_MODEL_CATALOG_TOO_LARGE": "The model catalog response is too large. Refresh to retry; if it persists, export diagnostics.",
      "fix_MODEL_CATALOG_FAILED": "Fetching the model catalog failed. Check sign-in and network, then refresh models.",
      "fix_IMAGE_ATTACHMENT_INVALID": "The image attachment is invalid. Replace the image, then retry.",
      "fix_IMAGE_OFFLOAD_REQUIRED": "The image must use the offload channel. Retry; if it persists, check whether the model supports images.",
      "fix_IMAGE_ROLE_UNSUPPORTED": "The current model does not support this image role. Switch to a model that supports images.",
      "fix_IMAGE_TOOL_CALL_INVALID": "The image tool-call arguments are invalid. Retry the request.",
      "fix_IMAGE_MODEL_UNSUPPORTED": "The current model does not support images. Switch to an image-capable model, then retry.",
      "fix_IMAGE_SERVICE_UNAVAILABLE": "The image service is unavailable. Retry later or check the network.",
      "fix_IMAGE_READ_FAILED": "Reading the image failed. Confirm the file exists and is readable, then retry.",
      "fix_IMAGE_TOO_LARGE": "The image exceeds the size limit. Compress it or use a smaller image.",
      "fix_IMAGE_DATA_URI_TOO_LARGE": "The inline image data is too large. Use a smaller image or the attachment channel.",
      "fix_IMAGE_UNSUPPORTED": "Unsupported image format. Use PNG/JPEG/WebP/GIF.",
      "fix_REQUEST_TOO_LARGE": "The request body exceeds the limit. Reduce history, tools or attachments, then retry.",
      "fix_ACCOUNT_LOGIN_REQUIRED": "This account needs sign-in. Prepare login in Account management and complete the CLI sign-in.",
      "fix_MODEL_VISIBILITY_LAST": "Keep at least one usable model. Enable another model first, then disable this one.",
      "fix_MODEL_PREFERENCE_INVALID": "Model preference data is invalid. Re-set the default model or the disabled list.",
      "fix_MODEL_PREFERENCE_LIMIT": "Too many model preferences. Reduce the number of disabled models.",
      "fix_MODEL_PREFERENCE_UNWRITABLE": "Model preferences cannot be written. Check the config directory permissions, then retry.",
      "fix_MODEL_PREFS_UNSAFE": "The model preference file is unsafe. Check the preference directory permissions and ownership.",
      "fix_MODEL_PREFS_INVALID": "The model preference file is corrupt. Delete it and set preferences again.",
      "fix_PREFLIGHT_TIMEOUT_RANGE": "The timeout must be between 15000 and 600000 ms. Fix it, then save again.",
      "fix_PREFLIGHT_CONFIG_DIR": "The config directory must be an existing, writable folder. Fix the path, then save again.",
      "fix_CLI_ERROR": "The CLI call failed. Check sign-in and CLI configuration, then retry.",
      "fix_CLI_AUTH_REQUIRED": "Authentication is required. Complete the CLI sign-in, then retry.",
      "fix_CLI_LOGIN_REQUIRED": "Sign-in is required. Follow the login guide to complete the CLI sign-in.",
      "fix_CLI_CREDENTIAL_MISSING": "No CLI sign-in record was found. Sign in once with the CodeBuddy CLI, then refresh the quota on this page.",
      "fix_CLI_CREDENTIAL_UNREADABLE": "The CLI sign-in record cannot be read. Check that the current user can read that file, or sign in again and refresh.",
      "fix_CLI_CREDENTIAL_ENCRYPTED": "The CLI sign-in record is encrypted and this plugin does not decrypt credentials. Use the device-authorisation button to read the quota instead.",
      "fix_CLI_CREDENTIAL_EXPIRED": "The CLI sign-in record has expired. Sign in again with the CLI, then refresh the quota on this page.",
      "fix_CLI_CREDENTIAL_FOREIGN_REGION": "The readable sign-in record belongs to another region and is never used for this region's credits. Sign in to this region's account here, or use the device authorisation.",
      "fix_QUOTA_NETWORK": "The network request failed. Check connectivity and any proxy, then retry, or read the quota on the official site.",
      "fix_QUOTA_AUTH_UNAVAILABLE": "Quota authorisation could not be started. Retry shortly; if it keeps failing, check the network or read the quota on the official site.",
      "fix_QUOTA_STATE_MISSING": "The authorisation expired or was never started. Press Authorise quota access again and confirm the new link in your browser.",
      "fix_QUOTA_PENDING": "Authorisation is not finished in the browser yet. Open the link, confirm it, then press \"I have authorised\".",
      "fix_QUOTA_TOKEN_FAILED": "Exchanging the authorisation for a token failed. Start the authorisation again, or read the quota on the official site.",
      "fix_QUOTA_ACCOUNT_FAILED": "Reading the account identity failed. Start the authorisation again and retry.",
      "fix_QUOTA_BILLING_UNAVAILABLE": "Quota is temporarily unavailable. Retry later or read it on the official site.",
      "fix_QUOTA_BILLING_FAILED": "The quota read was rejected. Authorise again and retry; if it keeps failing, read the quota on the official site.",
      "fix_QUOTA_NOT_AUTHORIZED": "Quota access is not authorised. Press Authorise quota access to confirm once in your browser, or read the quota on the official site.",
      "fix_QUOTA_REFRESH_REJECTED": "The authorisation is no longer valid and the stored credential was removed. Authorise again.",
      "fix_QUOTA_REFRESH_FAILED": "Refreshing the credential failed. Retry; if it keeps failing, authorise again.",
      "fix_QUOTA_ACTION_UNKNOWN": "This quota action is not supported by the installed plugin. Update the plugin and retry.",
      "fix_MAINTENANCE_UNAVAILABLE": "Account maintenance is not ready yet. Retry shortly or reload the plugin.",
      "fix_KEEPALIVE_NO_SOURCE": "No refreshable device grant found. To refresh plaintext CLI credentials, enable 'Allow plaintext CLI credential refresh' under Feature switches.",
      "fix_CLI_REFRESH_INVALID": "Invalid CLI credential refresh parameters. Update the plugin or retry.",
      "fix_CLI_CREDENTIAL_NOT_REFRESHABLE": "No plaintext CLI credential found for this region (encrypted desktop records and foreign-region records are skipped). Sign in via the official CLI or use device authorisation.",
      "fix_CLI_CREDENTIAL_UNSAFE": "Refused to write the credential file because it is a symlink or exceeds the safe size limit.",
      "fix_CLI_CREDENTIAL_WRITE_FAILED": "Could not write back the CLI credential file. Check folder write permissions and ensure no other process is locking it.",
      "fix_CHECKIN_NO_TOKEN": "No signed-in account credential is available. Sign in or authorise an account before checking in.",
      "fix_PROBE_FAILED": "Official endpoint connectivity probe failed. Check your network, proxy port, or routing rules and retry.",
      "fix_PROBE_TIMEOUT": "Official endpoint connectivity probe timed out. For the International channel, switch to another proxy node or enable TUN mode and retry.",
      "fix_PREFLIGHT_PROXY_URL": "Invalid proxy URL. Enter a full http://, https://, socks5://, or socks5h:// URL (e.g. http://127.0.0.1:7897), or leave it empty to inherit the system environment.",
      "fix_PROXY_URL_INVALID": "Invalid proxy URL. Open Connection settings and enter a full http://, https://, socks5://, or socks5h:// URL (e.g. http://127.0.0.1:7897), or leave it empty to inherit the system environment.",
      "fix_PREFLIGHT_FIRST_BYTE_TIMEOUT": "First-byte timeout must be 0 (disabled) or an integer between 15000 and 600000 ms.",
      "fix_PREFLIGHT_MAX_CONCURRENCY": "Max concurrent calls must be an integer between 0 and 32 (0 = unlimited). Fix it, then save again.",
      "fix_PREFLIGHT_MAX_CONTEXT_WINDOW": "Max context window must be 0 (pass through CLI-reported value) or an integer between 16000 and 2000000. Fix it, then save again.",
      "fix_PREFLIGHT_KEEP_RECENT_TRIM": "Keep-recent message count must be an integer between 4 and 200. Fix it, then save again.",
      "fix_PREFLIGHT_MAX_TOOL_RESULT_CHARS": "Historical tool result character limit must be an integer between 200 and 50000. Fix it, then save again.",
      "fix_CLI_REQUEST_FAILED": "CLI upstream request failed. Check the HTTP status and error category in diagnostics, verify network/proxy/account status, and retry.",
      "fix_CLI_STREAM_NOTICE": "CLI returned an error notice frame. Inspect the diagnostic details or attach the diagnostic ID when reporting.",
      "fix_CLI_INSUFFICIENT_BALANCE": "Official account balance is insufficient (402). Check your quota and plan permissions on the official portal before retrying.",
      "fix_CLI_CONTEXT_TOO_LARGE": "Input exceeds the model context limit (400). Shorten conversation history, use attachments, or start a new session with a summary.",
      "fix_CLI_ACCESS_DENIED": "Access denied by upstream service (403). Verify account permissions, enterprise access, and model entitlement.",
      "fix_CLI_RATE_LIMITED": "Rate limited by upstream service (429). Wait briefly and retry manually; the plugin does not auto-retry.",
      "fix_CLI_LOCAL_PERMISSION_DENIED": "CLI lacks permission to read or write local config/cache files. Check filesystem permissions for the current user.",
      "fix_CLI_NETWORK_ERROR": "Network connection or TLS handshake failed (e.g. 502 / ECONNRESET / ETIMEDOUT). Check connectivity or proxy settings and retry.",
      "fix_ACCOUNT_CLI_UNVERIFIED": "The installed CodeBuddy CLI version has not been verified for isolated multi-account execution. Upgrade the official CLI.",
      "fix_ACCOUNT_CLI_RUNTIME_UNVERIFIED": "The CLI binary at the configured path did not pass isolation verification. Check the CLI path and upgrade to a verified version.",
      "fix_ACCOUNT_MODEL_INVALID": "Invalid isolated-account model identifier. Refresh the model catalog and select a valid model.",
      "fix_ACCOUNT_ENV_INVALID": "Failed to build isolated environment variables for this account. Check account directory permissions.",
      "fix_ACCOUNT_PLATFORM_UNVERIFIED": "Isolated CLI multi-account mode is not verified on this OS platform.",
      "fix_ACCOUNT_PATH_INVALID": "Invalid account directory path or unexpected symlink detected. Remove the broken directory and re-add the account.",
      "fix_ACCOUNT_NOT_FOUND": "The specified isolated account was not found. Refresh the account list.",
      "fix_ACCOUNT_STORE_BUSY": "Account store is busy with another operation. Retry shortly.",
      "fix_ACCOUNT_LABEL_INVALID": "Invalid account label (empty, too long, or contains disallowed characters). Enter a concise valid label.",
      "fix_ACCOUNT_LIMIT": "Maximum number of isolated accounts reached. Remove an unused account before adding a new one.",
      "fix_ACCOUNT_IN_USE": "This account has active calls in progress and cannot be removed yet. Wait until calls finish.",
      "fix_CHECKIN_ABORTED": "Check-in request was aborted.",
      "fix_CHECKIN_NETWORK": "Check-in network request failed. Check connectivity and proxy settings, then retry.",
      "fix_CHECKIN_FAILED": "Daily check-in did not succeed. Inspect the response message or retry later.",
      "fix_CHECKIN_UID_MISSING": "Account UID is missing, so the activity beacon cannot be sent. Re-login or re-authorise the account.",
      "fix_CHECKIN_HEATMAP_FAILED": "Failed to query International Site activity status. Check your network/proxy and retry.",
      "fix_CHECKIN_REPORT_FAILED": "Failed to send International Site activity beacon. Check your network/proxy and retry.",
      "fix_CLI_PATH_INVALID": "Invalid CLI path. Point to a local official CodeBuddy CLI executable (e.g. codebuddy.exe / codebuddy.cmd); network UNC paths and unrelated binaries are rejected.",
      "fix_CLI_ARGUMENT_INVALID": "Invalid CLI model or reasoning effort parameter. Refresh the model catalog and choose a valid option.",
      "fix_CHECKIN_UNAUTHORIZED": "Check-in authorisation was rejected (401/403). Sign in again via the official CLI or re-authorise device quota access.",
      "fix_REQUEST_INVALID": "Request payload contains non-serializable values (such as circular references). Clean the input or start a new session.",
      "fix_TOOL_CALL_INVALID": "The model returned an invalid tool call (unknown tool name, non-object arguments, or malformed envelope). Retry or adjust the prompt.",
      "fix_ACCOUNT_STORE_INVALID": "Isolated account store is missing or corrupted; fallback to the default account was blocked. Preserve local account files and inspect or rebuild the account registry.",
      "fix_ACCOUNT_UNKNOWN": "An unexpected error occurred while loading isolated account status. Refresh account state or check local diagnostic logs.",
      "fix_KEEPALIVE_FAILED": "Token keepalive refresh failed. Sign in again via the official CLI or re-authorise device access.",
      "fix_CLI_REFRESH_FAILED": "Failed to refresh CLI authentication credentials. Re-authenticate via the official CLI sign-in command.",
      "fix_QUOTA_STORE_INVALID": "Saved credit quota snapshot is corrupted. Refresh quota or re-authorise device access.",
      "fix_QUOTA_STORE_INVALID_KEY": "Invalid quota store key containing disallowed path characters. Do not use relative path segments.",
      "fix_LOG_UNSAFE_PATH": "The diagnostic log directory or file contains a symlink; read/write was refused for safety. Check and clean up the path.",
      "fix_LOG_INVALID_TYPE": "The diagnostic log path is occupied by an unexpected file type. Inspect the local log directory and retry.",
      "fix_LOG_INVALID_SHAPE": "The local diagnostic log file has an unexpected or corrupted structure; the plugin will archive it and rebuild on the next write without blocking normal requests.",
      "fix_LOG_FILE_TOO_LARGE": "The local diagnostic log file exceeded the safe size cap; appending is paused and will rotate automatically on next write or clear.",
      "fix_LOG_READ_FAILED": "Failed to read local diagnostic logs. Check directory permissions and disk status, or clear logs to rebuild.",
      "fix_LOG_WRITE_FAILED": "Failed to write local diagnostic logs. Ensure sufficient disk space and that the file is not locked by another process.",
      "fix_USAGE_UNSAFE_PATH": "The usage log directory or file contains a symlink; read/write was refused. Restore the local directory structure.",
      "fix_USAGE_FILE_TOO_LARGE": "The local usage log file exceeded the safe size cap and will archive automatically on next write.",
      "fix_USAGE_READ_FAILED": "Failed to read local usage history. Check directory permissions or wait for automatic recovery on next write.",
      "fix_USAGE_WRITE_FAILED": "Failed to write local usage history. Check disk space and directory write permissions, then retry."
    }
    // @locales-end:guidanceEn
    function apply(ctx) {
      const commonZh = { ...localeZh, ...feedbackZh, ...guidanceZh, sidebarEntry: 'CodeBuddy', pageEntryHint: '从左侧 CodeBuddy 打开统一配置页，在页内分别配置国内和国际通道。', channelUnavailable: '此通道配置尚未就绪或未启用，请检查插件组件状态。', regionPicker: '配置区域', cn: '国内版', intl: '国际版', regionNote: '此处切换只改变配置页面。对话使用哪个区域，取决于会话中选择的提供方；两侧分别登录和统计。' }
      const commonEn = { ...localeEn, ...feedbackEn, ...guidanceEn, sidebarEntry: 'CodeBuddy', pageEntryHint: 'Open CodeBuddy in the sidebar to configure China and International separately.', channelUnavailable: 'This channel is not ready or enabled. Check its plugin component.', regionPicker: 'Configuration region', cn: 'China', intl: 'International', regionNote: 'This changes the settings view only. Conversation providers determine routing. Each region has separate sign-in and usage.' }
      ctx.effect(() => ctx.locale.register('settings.codebuddy-cli', { zh: commonZh, en: commonEn }), 'codebuddy: common locales')
      const actionLabels = common => Object.fromEntries(['accountLabel', 'accountAdd', 'accountUse', 'accountLegacy', 'accountRemove', 'accountConfirmRemove', 'accountCancel', 'accountSelected', 'accountPrepare', 'accountsTitle'].map(key => [key, common[key]]))
      ctx.effect(() => ctx.locale.register('settings.codebuddy-cli-intl-unified', { zh: { ...commonZh, ...intlLocaleZh, ...actionLabels(commonZh) }, en: { ...commonEn, ...intlLocaleEn, ...actionLabels(commonEn) } }), 'codebuddy: international locales')
      const t = ctx.locale.bind('settings.codebuddy-cli')
      const regions = ['cn', 'intl'].map(id => ({ id, ns: 'llm-codebuddy-cli-' + id, props: {
        region: id, legacyForm: ctx.configForms.get('llm-codebuddy-cli-' + id),
        statusUrl: '/plugins/dsh-codebuddy-cli-' + id + '/status',
        actionUrl: '/plugins/dsh-codebuddy-cli-' + id + '/actions',
        diagnosticsUrl: '/plugins/dsh-codebuddy-cli-' + id + '/diagnostics',
        usageUrl: '/plugins/dsh-codebuddy-cli-' + id + '/usage',
        accountsUrl: '/plugins/dsh-codebuddy-cli-' + id + '/accounts',
        officialHome: id === 'cn' ? 'https://www.codebuddy.cn' : 'https://www.codebuddy.ai',
        t: id === 'cn' ? t : ctx.locale.bind('settings.codebuddy-cli-intl-unified')
      }}))
      const openPage = () => ctx.layout.selectPanel(PANEL_ID)
      ctx.effect(() => ctx.configForms.whileServed(regions.map(region => region.ns), () => {
        const disposers = [
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: 'settings.codebuddy-cli', inject: () => ({ regions, t }) }, UnifiedSettingsPage)),
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: () => t('sidebarEntry'), locale: 'settings.codebuddy-cli' }, Icon))
        ]
        return () => {
          if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) ctx.layout.selectPanel(null)
          for (const dispose of disposers.reverse()) dispose()
        }
      }), 'codebuddy: unified page')
      for (const region of regions) ctx.effect(() => ctx.configForms.whileServed([region.ns], () => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config', key: `${BUNDLE_NAME}#${region.ns}`, locale: 'settings.codebuddy-cli', inject: () => ({ t, openPage })
      }, SettingsLauncher))), 'codebuddy: ' + region.id + ' entry')
    }
    Object.assign(exports, { BUNDLE_NAME, apply, inject, name, createFeedbackKit, IssueFeedback })
    return module.exports
  }
})
