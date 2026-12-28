---
doc: release
product: v0.2.0
milestone: -
date: 2026-12-28
status: approved
---

# Xtract v0.2.0 发版说明

## 1. 版本内容摘要

`v0.2.0` 是一次彻底的 CLI 架构升级（Breaking Change）：全面废弃 `v0.1.x` 41 个扁平 `--flag` 大杂烩与 GUI 已隐藏的趋势/早报 CLI 入口，重构为 **8 个严格单层动词（`auth`、`fetch`、`view`、`download`、`export`、`list`、`bookmark`、`delete`）** 与 **全命令统一 JSON 响应信封（`{ ok, data }` / `{ ok, error }`）**。同步打通单篇/批量 `download` 与双模式（`separate` / `merged`）`export`，修正 `-o` 目录与文件路径判定，并更新全部文档与 Agent Skill。

---

## 2. 变更记录

### Added
- **单层动词 CLI 体系（F15–F22）**：
  - `xtract auth`：验证 X 登录会话与本地代理连通性；
  - `xtract fetch`：五维互斥来源采集（`--following` / `--recommended` / `--user` / `--list` / `--search`），统一入库 SQLite，彻底消除同名参数在采集/查询/删除间的歧义；
  - `xtract view <id|url>`：单篇深度阅读并默认保存本地 Page Bundle，支持 `-o <file.md|dir>`、`--no-save`、`--videos` / `--no-videos`、`--replies` / `--no-replies`；
  - `xtract download <ids...>`：单篇/批量静默下载 Page Bundle（不打印正文），支持 `-o <dir>`、自动补齐未展开全文与逐条容错；
  - `xtract export [ids...]`：统一批量导出入口，支持按 ID 或本地筛选（`--bookmarked` / `--user` / `--query` / `--types` / `--min-likes`），支持 `--mode separate|merged` 双模式与自定义 `-o <dir>`，与桌面端 `v0.1.5` 批量导出 100% 对齐；
  - `xtract list`：离线检索本地推文库，支持 `--bookmarked`、`--brief`（6 字段精简目录，省略正文）、`--query`、`--types`、`--sort`，每条记录附带 `local_markdown_path: string | null`；
  - `xtract bookmark <ids...> [--remove]`：本地库收藏与取消收藏；
  - `xtract delete [ids...]`：防误删级联清理（强制筛选条件、条件批量删除自动保护已收藏推文、支持 `--dry-run` 与 `-y`）。
- **全命令统一 JSON 响应信封与强参数校验**：
  - 所有命令 `--json` 严格输出 `{ "ok": true, "data": ... }` / `{ "ok": false, "error": "..." }` 至 stdout，日志与进度全走 stderr；
  - 所有数值、枚举与互斥参数内置前置校验，杜绝 `NaN` 入库或静默吞参。

### Changed
- **`src/main/index.ts` 模块化瘦身**：从 826 行重构为纯双模分发入口，CLI 逻辑拆分为 `src/main/cli/index.ts`、`output.ts`、`context.ts` 与 `commands/*.ts`。
- **`-o` 路径语义修正**：以 `.md` 结尾（不区分大小写）视为文件路径，图片与视频落在同级 `images/` 与 `videos/`；其余路径（即使目录尚未创建）一律视为目标目录并自动创建 `{dir}/{author}/{tweet_id}/index.md`。
- **文档与 Skill 同步升级**：全面同步 `docs/cli-reference.md`、`README.md`、`GEMINI.md`（同步清理历史 `openspec` 引用）与 `.agents/skills/xtract/SKILL.md`；旧版规划路线图归档至 `docs/archive/drafts/roadmap-v0.2.0-legacy.md`。

### Fixed
- 修复传入未创建新目录给 `-o` 时被误写成无后缀文本文件的边界缺陷。
- 修复 `tests/ipc.test.ts` 中两处硬编码版本号断言（改为动态读取 `package.json`）。
- 修复 `scripts/smoke-packaged.ts` 中旧构建命令提示（`pnpm pack:dir` → `pnpm package:dir`）。

### Removed
- **移除 `v0.1.x` 全部 41 个根级扁平动作 flag**（如 `--list`、`--fetch-only`、`--view`、`--export-ids`、`--check-auth` 等）；传入旧 flag 或未知命令立即返回 exit `1`（加 `--json` 返回统一错误信封），不再落入默认 `runDaily()` 分支。
- **从 CLI 入口暂时剥离趋势（`--trends` / `--trends-digest`）与早报（`--report-only` / `runDaily`）及相关大模型参数**，与桌面 GUI 保持功能边界一致（底层实验模块暂留仓内，待产品形态明晰后再行设计）。

---

## 3. 交付物清单与获取方式

- macOS (Apple Silicon)：`Xtract-0.2.0-arm64.dmg`（`pnpm package:mac` 或推送 `v0.2.0` tag 触发 GitHub Releases 自动构建）
- Windows (x64)：`Xtract-Setup-0.2.0.exe`（`pnpm package:win` 或 GitHub Releases）

---

## 4. 验收汇总

详见 [spec-v0.2.0-m1.md §7 验收记录](spec-v0.2.0-m1.md#7-验收记录2026-12-28)：
- `pnpm lint` / `tsc --noEmit` / `pnpm build`：✅ **0 Error**
- `pnpm test`：✅ **33/33 测试文件、449/449 用例全绿（100%）**（含 10 条 v0.2.0 CLI E2E + 27 条 Playwright GUI E2E 零回归）
- `pnpm package:dir && pnpm smoke`：✅ 自动清理历史 `release/` 后完成打包，Smoke **4/4 通过**（`--version`=`0.2.0`、`--help` 8 动词完整且剥离旧 flag、`list -n 1 --json` 返回 `{"ok":true,"data":[]}`、无参 GUI 存活）
- 打包态二进制真机抽查：`--help` 与 `list -n 2 --bookmarked --brief --json` 验证通过。

### 交付检查单
- [x] 全量自动化测试通过（单元 + 集成 + E2E，含回归）
- [x] PRD / Spec / Release 经人类评审通过（`status: approved`）
- [x] git 打本地 tag `v0.2.0`，commit 干净（无未提交变更）
- [x] 本版全部文档（PRD / spec / release）整组归档至 `docs/archive/v0.2.0/`

---

## 5. 已知问题与下版建议 Backlog

- **已安装桌面端更新**：本机若已安装旧版 `/Applications/Xtract.app`，需运行 `pnpm package:mac` 生成 `v0.2.0` DMG 覆盖安装后，`~/bin/xtract` 快捷方式才会生效为新版本。
- **后续演进方向**：待趋势/早报产品形态收敛后，按单层动词风格独立设计对应入口；原长期路线图（Local RAG、后台定时巡检、Astro/wx-kit 生态联动）保留在 [`docs/archive/drafts/roadmap-v0.2.0-legacy.md`](../drafts/roadmap-v0.2.0-legacy.md) 供后续版本规划参考。
