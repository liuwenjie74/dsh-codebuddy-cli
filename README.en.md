# CodeBuddy CLI — China and International

[简体中文](README.md) · [![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

**3.2.0 supports DSH >=0.2.1-rc.2 <0.3.0-0 || >=0.3.0-0 <0.4.0-0 || >=0.4.0-0 <0.5.0-0 (including 0.2.2-rc.1 / rc.2 / rc.3, DSH 0.3.0-rc.1 ~ rc.5, 0.4.0-rc.1 and subsequent 0.4.x, and verified CodeBuddy CLI 2.191.3).**

[Download v3.2.0](https://github.com/liuwenjie74/dsh-codebuddy-cli/releases/download/v3.2.0/dsh-codebuddy-cli-3.2.0.tgz) · [Changelog](CHANGELOG.md) · [Installation & Migration](docs/MIGRATION.en.md)

One package and one unified **CodeBuddy** sidebar settings page containing two isolated official CLI providers: **China (`codebuddy-cli-cn`)** and **International (`codebuddy-cli-intl`)**. DSH retains full conversation and business-tool control while this plugin bridges local official CLI execution and catalog sync.

## Key Features

- **Connection & Switches**: One-click CLI detection and installation, instant feature switches (system-prompt identity rewrite with audit readout, opt-in redacted request sampling, inline image Base64, `textStreamMode`, long-session historical tool-result trimming `historyTrimEnabled`, quota-exhaustion failover, daily auto check-in, auto token keepalive, and opt-in plaintext CLI credential refresh), and collapsible advanced defaults (enabled-model dropdown with linked reasoning effort, 5-minute default timeout, configurable `firstByteTimeoutMs`, `maxContextWindow` cap defaulting to `200000` with `0` for passthrough, `keepRecentTrim` / `maxToolResultChars` trimming thresholds, concurrency queue, and per-region `proxyUrl` with connectivity probe).
- **Model Catalog**: Manual/on-demand model & credit multiplier sync with All / Enabled / Disabled segmented filters, capability filters (images / reasoning / ≤1×), sorting, and batch toggle. See [Tool Compatibility](docs/cn/TOOL_COMPATIBILITY.en.md).
- **Multiple Accounts**: Two-column Account Overview and isolated per-account directories (Windows official CLI 2.174.0+, npm `codebuddy.cmd` or native `codebuddy.exe`) with live credit cards, gradient progress bars, package expiry details, and automatic quota failover. See [Account Guide](docs/intl/ACCOUNT_GUIDE.en.md).
- **Token Usage**: Visual dashboard featuring a 5-up summary, hourly/daily bucketed SVG trend chart (Tokens / Calls / Avg ms with live tooltip), merged per-model stacked breakdown card, cache-hit ring, failure breakdown (or healthy zero-failure card), recent calls list, CSV export, and request-size hints on timeout cards.
- **Logs & Diagnostics**: Auto-loaded structured log timeline with status/keyword filtering, raw JSON toggle, basic/detailed log export, and local-only privacy guarantees (no automatic uploads).

## Region Isolation & Scope

- China and International channels keep separate child-process environments, model catalogs, usage counters, diagnostic logs, and cancellation states. Switching regions in settings only changes the active settings view.
- Envelope budget is 12 MiB; both China and International channels support a 20 MiB plaintext input budget and a 24 MiB `image-jsonl` image-stream budget.
- Sign-in and billing are handled exclusively by the official CLI and official sites; this plugin provides no relay server, shared accounts, or credit resale.

## License

Source code and documentation in this repository are licensed under the **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)** (Source-Available, SPDX: `LicenseRef-MITNC-1.0`):

- Grants MIT-style rights to use, modify, distribute, and commercialize to everyone **except** Excluded Parties (Anthropic, PBC, its affiliates, crawlers, training/evaluation pipelines, and Claude-family products/services);
- Expressly reserves all rights against Excluded Parties, including an opt-out from text and data mining (including under Article 4(3) of EU Directive 2019/790);
- Independent third-party users remain free to use the Work for their own non-Anthropic purposes, without granting Anthropic, PBC or its affiliates any right to retain, train on, evaluate on, or distill from the Work;
- All first-party source files in this repository are original; third-party npm dependencies (such as `cross-spawn`) remain under their respective original licenses.
