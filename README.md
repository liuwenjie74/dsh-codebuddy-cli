# CodeBuddy CLI（国内／国际）

[English](README.en.md) · [![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

**3.2.4，支持 DSH >=0.2.1-rc.2 <0.3.0-0 || >=0.3.0-0 <0.4.0-0 || >=0.4.0-0 <0.5.0-0（含 0.2.2-rc.1 / rc.2 / rc.3、DSH 0.3.0-rc.1 ~ rc.5、0.4.0-rc.1 及后续 0.4.x，及已核查 CodeBuddy CLI 2.191.3）。**

[下载最新版](https://github.com/liuwenjie74/dsh-codebuddy-cli/releases/download/v3.2.4/dsh-codebuddy-cli-3.2.4.tgz) · [完整更新记录](CHANGELOG.md) · [安装与迁移](docs/安装与迁移.md)

一个安装包、一个左侧 **CodeBuddy** 统一配置入口，内置 **国内版（`codebuddy-cli-cn`）** 与 **国际版（`codebuddy-cli-intl`）** 两个完全隔离的官方 CLI 提供方。DSH 继续管理会话与业务工具，本插件仅负责通过本地官方 CLI 调度模型与同步目录。

## 核心功能

- **连接配置**：一键检测与安装官方 CLI、展示可执行文件路径与版本、即时生效的功能开关（客户端标识覆盖与审计回显、脱敏请求样本采集、图片 Base64 内联、文本流式输出模式 `textStreamMode`、长会话历史工具结果裁剪 `historyTrimEnabled`、每日自动签到与令牌保活、允许续期明文 CLI 凭据），以及可折叠的高级连接参数（基于已启用模型的默认模型/推理强度联动选择、默认 5 分钟总超时与可配首帧超时 `firstByteTimeoutMs`、最大上下文窗口封顶 `maxContextWindow`（默认 `200000`，`0` 为透传原始上报）、历史裁剪参数 `keepRecentTrim` / `maxToolResultChars`、并发排队控制，以及仅作用于本区 CLI 与探测的代理 `proxyUrl` 与连通性探测）。
- **模型目录**：按需或通过面板手动刷新同步官方模型与积分倍率，支持按「全部 / 已启用 / 已停用」与能力标签（图片 / 推理 / ≤1×）筛选、搜索排序与批量启停；详见[工具适配范围](docs/cn/工具适配范围.md)。
- **多账号管理**：双栏账号概览与多账号隔离环境（Windows 官方 CLI 2.174.0 及以上，支持 npm 版 `codebuddy.cmd` 与官方 `codebuddy.exe`），实时展示剩余积分、渐变进度条与资源包到期提醒，支持额度耗尽自动换号与自动切号开关联动；详见[多账号使用指南](docs/intl/多账号使用指南.md)。
- **Token 用量**：可视化用量看板，涵盖 5 格用量总览、按小时/按天分桶矢量趋势图（支持按 Token / 按次数 / 按平均耗时切换及即时 Tooltip）、融合分模型堆叠构成卡、缓存命中率环形图、失败原因分布（或零失败健康卡）、近期调用列表与 CSV 导出，超时卡片直接附带请求体量提示。
- **日志查看**：默认自动加载展开的结构化日志时间线，支持按状态（全部 / 失败 / 取消 / 图片卸载）与关键词筛选、原始 JSON 切换、一键导出普通/详细日志与脱敏样本；所有日志仅存本机，不含自动上传。

## 区域隔离与边界

- 国内版与国际版分别维护独立的子进程环境、模型目录、用量统计、诊断日志与取消状态，页面顶部切换区域仅改变当前配置视图，不影响会话内选定的提供方。
- 文本请求封装上限 12 MiB，双区均支持 20 MiB 纯文本最终输入与 24 MiB `image-jsonl` 图片流输入上限。
- 登录与额度由官方 CLI 与官方站点处理；本插件不提供共享账号、转发服务器或额度转售。

## 许可证

本项目源码与文档采用 **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)**（Source-Available，SPDX：`LicenseRef-MITNC-1.0`）：

- 除 Excluded Party（Anthropic, PBC 及其关联实体、爬虫、训练与评估管线、Claude 系列模型与服务等）外，授予接近 MIT 的使用、修改、分发与商用权利；
- 显式保留针对 Excluded Party 的一切权利，包括文本与数据挖掘（TDM）退出声明（含 EU Directive 2019/790 Art. 4(3)）；
- 独立第三方用户仍可在自身非 Anthropic 目的下使用本软件，但这不向 Anthropic, PBC 及其关联方授予任何保留、训练、评估或蒸馏本作品的许可；
- 本仓库源码全部为原创实现（运行依赖如 `cross-spawn` 等第三方 npm 包保留各自原有许可证）。
