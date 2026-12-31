# 发布流程

一条命令发版，不再手工串临时脚本。

## 前置条件

- 本机已登录 GitHub，`git credential fill`（`host=github.com`）能取到凭据；脚本只在内存中使用，不落文件、不打印。
- 当前分支是 `main`，工作区干净（脚本会检查，不干净直接失败）。
- 目标版本已写进 `CHANGELOG.md` 的一个 `## <版本>` 小节——Release 正文就是从这里抽的。

## 发版

```bash
node scripts/release.mjs <X.Y.Z> --dry-run         # 先演练：不写文件、不打包、不提交、不推送
node scripts/release.mjs <X.Y.Z>                   # 正式发布：本地提交并推 tag，GitHub Release 由 CI 自动创建上传
node scripts/release.mjs <X.Y.Z> --wait-ci         # 正式发布并轮询等待 GitHub Release 与双重资产就绪
node scripts/release.mjs <X.Y.Z> --local-release   # 应急直传：跳过 CI 单链，从本机直接调 API 建 Release 并上传资产
```

脚本在执行前先预检 `CHANGELOG.md` 目标小节是否存在以及工作区/分支状态，随后按顺序执行，任一步失败立即停止并打印**复现命令**：

0. 只读前置门禁：`node --check` 语法检查、`build-client --check`、`build-client-locales --check`、`check-locales`、`check-links`、`npm run lint`、`npm pack --dry-run`（未通过前不写任何文件）
1. `bump package.json`
2. `scripts/sync-version.mjs`（同步派生版本号与 `package-lock.json`）+ `--check`（校验版本号一致）
3. `node --check` 变更的派生 JS 文件（`lib/shared/version.js` 与 `lib/client.js`）
4. 全量回归（经 `scripts/run-tests.mjs` 的 `discoverTestFiles()` 递归发现 `test/` 下全部测试）
5. `build-client --check`、`build-client-locales --check`、`check-links` 复核（`check-locales` 已在步骤 0 校验）
6. `npm pack` → `releases/<name>-<version>.tgz`
7. 计算 SHA-256 → 更新 `releases/SHA256SUMS.txt`
8. 白名单暂存、单次提交 + 推送 `main`
9. 注解打 tag 并用显式 lease 推送 `refs/tags/<tag>`
10. 默认交由 `.github/workflows/release.yml` 根据已推送的 tag 自动创建 Release 并上传 `.tgz`（仅传入 `--local-release` 时由本机调 GitHub API 上传并核验 `size` + `digest`）

## 三条硬约束（每条都对应一次真实事故）

**tag 只用显式 lease 推送。**

```bash
git ls-remote --tags origin refs/tags/<tag>            # 先取远端实际 sha
git push --force-with-lease=refs/tags/<tag>:<远端 sha> origin refs/tags/<tag>
```

绝不用 `-f`；也绝不先 `git fetch --tags --force`——那会刷新本地追踪值，使 `--force-with-lease` 以 `stale info` 失败。

**发布是否成功只认服务端 `size` + `digest`。**

`releases/download/...` 直连成功与否只记录、不阻塞：历史上出现过超时、`ECONNRESET`、`404` 三种症状，而同一时刻 API 侧资产 `state=uploaded`、`size` 与 `digest` 都与本地包逐字节一致。因此脚本的结论来自 digest，输出里也会明确写「本机链路不可达 != 资产缺失」。

**版本号只有一个权威源。**

`package.json` 的 `version`。其余位置（`lib/shared/version.js`、`src/client/00-header.js`、`lib/client.js` 的内联常量、`package-lock.json`、README 与两份迁移文档）由 `scripts/sync-version.mjs` 派生并校验；`--check` 模式在 `lib/`、`src/`、`scripts/` 与 README/package.json 里校验三段式版本号一致性。`CHANGELOG.md` 与 `releases/` 天然排除（前者保留历史小节，后者是产物）。

## CI

- `.github/workflows/ci.yml`：push `main` 与所有 PR 在 `ubuntu-latest` 与 `windows-latest` 双平台矩阵上跑全仓语法检查（含 `test/**/*.cjs`）、`npm run check:all` 与 `npm run test:strict`（经 `scripts/run-tests.mjs` 递归发现并运行全部测试）。
- `.github/workflows/release.yml`：push `v*` tag 时先运行语法检查、`npm run test:strict`、`npm run check:all`，校验**tag 版本 == 包内 version == CHANGELOG 小节**；通过后 `npm pack`、计算权威 `SHA256SUMS-<version>.txt` 并用 `GITHUB_TOKEN` 建/更新 Release 且上传 `.tgz` 与校验文件资产。

## 失败怎么复盘

脚本每个步骤都有 `=== step N: ...` 行，失败处会输出被调用命令与可直接复制重跑的命令。常见三种：

| 症状 | 含义 | 处理 |
|---|---|---|
| `工作区不干净` | 有未提交改动 | 先提交或 `git stash`，再重跑 |
| `残留旧版本字面量 ...` | 某处仍写死版本 | 改掉该处；运行时位置应引用常量而非字面量 |
| `下载链接在本机不可达` | 本机到下载域的链路问题 | 不用管，看 digest 判定；需要肉眼确认就用浏览器打开 Release 页 |
