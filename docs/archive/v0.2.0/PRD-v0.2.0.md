---
doc: PRD
product: v0.2.0
milestone: -
date: 2026-12-28
status: approved
---

# Xtract PRD - v0.2.0（CLI 架构重构：单层动词体系与统一 JSON 契约）

> **版本标识**：v0.2.0（Breaking Change）  
> **状态**：✅ 已评审通过（Approved）  
> **前置版本**：[PRD-v0.1.7.md](../archive/v0.1.7/PRD-v0.1.7.md)  
> **版本性质**：CLI 交互架构全面重构——废弃历史 41 个扁平 `--flag` 大杂烩，建立严格单层动词（8 个核心命令）与统一 JSON 响应信封，打通 `view` / `download` / `export` 清晰分工，并同步剥离 GUI 已隐藏的趋势与早报 CLI 入口。

---

## 1. 背景与目标

`v0.1.x` 迭代过程中，CLI 持续采用根命令堆砌扁平 `--option` 的方式演进，至 `v0.1.7` 已膨胀至 41 个扁平 flag 并出现以下结构性问题：

1. **动作与修饰符混杂、隐式优先级吞参**：同一个 `--user` 既代表联网抓博主、又代表离线筛选、又代表删库条件；同时传多个动作不会报错，仅按 `if` 代码顺序静默吞掉后者；误传纯修饰符（如 `xtract --bookmarked`）甚至会落入默认分支误触发 `runDaily()` 拉流并调用大模型。
2. **语法心智割裂、帮助文档无法渐进展示**：`--help` 堆满 41 行无边界选项，用户无法分辨各选项适用范围。
3. **下载与导出能力分裂且落后于 GUI**：`--export`（合并单文件）不支持 `--bookmarked` / `--user` / 指定 ID 且不下图片，`--export-ids` 禁止 `-o` 自定义目录且不支持合并单文件；而 GUI `v0.1.5` 已具备完整的「指定目录 + 独立/合并双模式 + 自动补全文」能力。
4. **JSON 契约不统一**：各命令分别输出裸数组、`{ fetched }`、`{ tweet }`、`{ status, file }` 等异构结构，下游 Agent / 脚本需逐命令特判。
5. **与 GUI 功能范围脱节**：趋势榜单与 AI 早报在 GUI 中已隐藏且产品形态未定，CLI 却仍挂载大量 `--provider` / `--model` / `--category` / `--top` / `--hours` 噪音选项。

**本版目标**：作为 `v0.2.0` Breaking Change，以**单层动词（`xtract <verb> [target] [options]`）+ 位置参数仅放目标对象 + 选项名全命令统一 + 统一 JSON 响应信封**重构整个 CLI 体系，让人类终端用户与 AI Agent 均能零歧义、零记忆负担地完成「认证 → 采集 → 检索/收藏/清理 → 查看/下载 → 导出」全闭环。

---

## 2. 用户故事

- **US1（一眼看懂、绝不误触发）**：作为终端用户，我希望 `xtract --help` 只列出清晰的一级动词，每个动词用 `xtract <verb> --help` 查看专属选项，误传参数或漏传来源时立即报错并给出引导，绝不再默默触发无关采集或收费操作。
- **US2（统一语法采集五维信息流）**：作为情报收集者，我希望用统一的 `xtract fetch` 配合互斥来源选项（`--following` / `--recommended` / `--user` / `--list` / `--search`）轻快采集入 SQLite，与本地离线检索彻底隔离。
- **US3（单篇查看自动落盘且可控保存位置）**：作为深度阅读者，当我执行 `xtract view <id|url>` 时，我希望系统自动补齐完整全文、默认将 Markdown 与图片保存到本地（支持 `-o <path>` 自定义文件或目录，也支持 `--no-save` 仅看不落盘），视频与作者追评默认不下载但可通过 `--videos` / `--replies` 按需开启。
- **US4（批量静默下载与灵活对外导出）**：作为知识库创作者，我希望用 `xtract download <id|url>...` 静默批量下载推文归档而不刷屏打印正文；同时用 `xtract export` 按 ID 或本地筛选条件（如 `--bookmarked`、`--user`）导出到 Obsidian / NotebookLM 等外部目录，自由选择 `separate`（独立目录）或 `merged`（合并单目录）模式。
- **US5（Agent 管道统一 JSON 消费）**：作为自动化与 Agent 开发者，我希望所有 CLI 命令加 `--json` 后严格输出统一信封 `{ "ok": true, "data": ... }` / `{ "ok": false, "error": "..." }` 至 stdout，stderr 仅承载进度日志，以便下游管道零特判稳定解析。

---

## 3. 功能需求与验收标准 (F & AC)

> 功能编号全局连续，接续 `v0.1.7`（F11–F14）。

### F15：CLI 单层动词总架构、统一校验与 JSON 契约
建立 8 个单层动词命令（`auth`、`fetch`、`view`、`download`、`export`、`list`、`bookmark`、`delete`），彻底移除 `v0.1.x` 全部 41 个根级扁平动作 flag 及趋势/早报 CLI 入口。

- **AC15.1（双模与单层动词路由）**：
  - 无参启动仍进入 Electron 桌面 GUI（保留 `-psn_*` 与 Chromium 调试参数忽略逻辑）；
  - `xtract --help` 仅展示 8 个一级动词（`auth` / `fetch` / `view` / `download` / `export` / `list` / `bookmark` / `delete`）及 `-v, --version`、`-h, --help`；
  - 传入未知命令、旧版扁平 flag（如 `--list` / `--fetch-only` / `--trends` / `--report-only`）或某命令不支持的选项时，退出码为 `1` 并返回清晰错误提示，绝不静默降级或误触发抓取/早报。
- **AC15.2（统一 JSON 响应信封与流隔离）**：
  - 所有 8 个命令均支持 `--json`；
  - 加 `--json` 执行成功时，stdout 仅输出合法 JSON：`{ "ok": true, "data": <payload> }`，退出码 `0`；进度与诊断信息全部写往 stderr；
  - 加 `--json` 执行失败（含参数校验错误、网络/鉴权失败或批量全败）时，stdout 输出 `{ "ok": false, "error": "<可读错误信息>" }`，退出码 `1`。
- **AC15.3（强参数校验）**：
  - 所有数值型选项（`-n/--limit`、`--pages`、`--min-likes`、`--min-retweets`、`--timeout`）均做整数与范围校验（如 `--limit` / `--pages` / `--timeout` 必须为正整数，`--min-likes` / `--min-retweets` 必须为非负整数），传入非法值（如 `abc`、`0`、`-1`）立即返回 exit `1` 与明确提示，绝不传入 `NaN` 至存储层。

### F16：`auth` 认证检查命令
检查当前 X Cookie / 本地会话及代理连通性。

- **AC16.1（认证校验与输出）**：
  - `xtract auth [--timeout <sec>] [--json]` 复用 `XClient.verifyAuth(timeout)`；
  - 文本模式输出账号昵称、`@screen_name` 与会话有效提示；
  - `--json` 模式返回 `{ "ok": true, "data": { "authenticated": true, "id": "...", "name": "...", "screen_name": "..." } }`；认证失效时 exit `1` 并输出带指引的错误。

### F17：`fetch` 五维在线采集命令
统一承接五维 X 数据源的在线增量采集（仅入库 SQLite，不生成本地 Markdown，不下载图片/视频/追评）。

- **AC17.1（互斥来源守卫）**：
  - 支持且仅允许从以下 5 个来源中选 1 个：`--following`、`--recommended`、`--user <handle|url>`、`--list <id|url>`、`--search <query>`；
  - 未传任何来源或同时传入 ≥ 2 个来源时，立即报错（exit `1`）并列出可用来源，不发起网络请求。
- **AC17.2（全量采集参数与过滤对齐）**：
  - 支持通用选项：`-n, --limit <n>`（默认 `20`）、`--pages <n>`（适用于 `--following` / `--recommended`）、`--types <article,note,short>`、`--all-tweets`、`--min-likes <n>`、`--min-retweets <n>`、`--sort <live|top>`（仅 `--search` 生效，默认 `live`）、`--timeout <sec>`；
  - 对 `--user` / `--list` 继续沿用 `v0.1.7` 入口输入守卫（误传单推 URL 0 秒拦截并提示改用 `xtract view <URL>` 或 `xtract download <URL>`）；
  - `--json` 模式统一返回 `{ "ok": true, "data": { "source": "following|recommended|user|list|search", "fetched": <n>, "inserted": <n>, "skipped": <n>, "tweets": Tweet[] } }`（其中 `following` / `recommended` 的 `tweets` 字段可返回本次落库或拉取摘要计数，若底层仅返回计数则保证 `fetched` / `inserted` / `skipped` 准确无误）。

### F18：`view` 单篇推文查看与默认本地保存命令
按推文 ID 或完整 URL 深度查看单篇推文并默认落盘为自包含 Page Bundle。

- **AC18.1（默认补抓、默认保存与可选项）**：
  - 语法：`xtract view <id|url> [-o <path>] [--no-save] [--videos | --no-videos] [--replies | --no-replies] [--timeout <sec>] [--json]`；
  - 本地缺失、长文/专栏未展开或显式要求 `--replies` 且本地无追评串时，自动在线补抓并入库；
  - 默认执行本地保存（含配图下载），视频与作者回复默认不下载（若显式传入 `--videos` / `--replies` 覆盖默认与配置，`--no-videos` / `--no-replies` 显式关闭）；传 `--no-save` 时仅查看不落盘。
- **AC18.2（`-o` 路径语义修正）**：
  - 未传 `-o`：保存至默认 `{ARTICLES_DIR}/{author}/{tweet_id}/index.md`（媒体在同级 `images/`、`videos/`）；
  - 传入以 `.md` 结尾的路径（如 `/path/to/dir/file.md`，大小写不敏感）：Markdown 写入该文件路径，图片与视频分别保存至 `/path/to/dir/images/` 与 `/path/to/dir/videos/`；
  - 传入非 `.md` 结尾的路径（无论该目录是否已存在）：一律视为目标目录，自动创建并落盘至 `{dir}/{author}/{tweet_id}/index.md` 及同级 `images/`、`videos/`。
- **AC18.3（输出结构）**：
  - 文本模式输出完整推文阅读详情及落盘路径；
  - `--json` 模式返回 `{ "ok": true, "data": { "tweet": Tweet, "saved_path": string | null, "downloaded_images": number, "downloaded_videos": string[] } }`。

### F19：`download` 单篇/批量下载归档命令
按一个或多个推文 ID/URL 静默下载完整内容并落盘为自包含 Page Bundle，不在终端打印正文。

- **AC19.1（批量下载与逐条容错）**：
  - 语法：`xtract download <id|url...> [-o <dir>] [--videos | --no-videos] [--replies | --no-replies] [--timeout <sec>] [--json]`；
  - 支持空格与逗号混合分隔多个 ID/URL，自动去重保序；无有效 ID 时立即报错（exit `1`）；
  - 本地缺失或内容未展开（截断长推 / 仅预览的 X Article）时自动在线补抓；
  - 默认保存至 `{ARTICLES_DIR}/{author}/{tweet_id}/index.md`；传 `-o <dir>` 时保存至 `{dir}/{author}/{tweet_id}/index.md`（禁止传 `.md` 单文件路径给多篇下载，若 `-o` 以 `.md` 结尾且多于 1 篇则立即报错提示传入目录）；
  - 单篇失败仅记入 `failed` 数组，不中断批次；全部失败时 exit `1`，部分或全部成功时 exit `0`；
  - `--json` 模式返回 `{ "ok": true, "data": { "downloaded": [{ "tweet_id", "path", "downloaded_images", "downloaded_videos" }], "failed": [{ "tweet_id", "error" }] } }`（全败时 `{ "ok": false, "error": "...", "data": { "downloaded": [], "failed": [...] } }`）。

### F20：`export` 统一导出命令（对齐 GUI 双模式）
统一承接按 ID 列表或本地库筛选条件的对外交付导出，支持 `separate` 与 `merged` 双模式及自定义输出目录。

- **AC20.1（选篇方式与互斥防误导）**：
  - 语法：`xtract export [id|url...] [--mode separate|merged] [-o <dir>] [--bookmarked] [--user <handle>] [--query <kw>] [--types <...>] [--min-likes <n>] [--min-retweets <n>] [-n <limit>] [--videos | --no-videos] [--replies | --no-replies] [--timeout <sec>] [--json]`；
  - 传位置参数 `[id|url...]` 时按指定 ID 导出（若同时传 `--bookmarked` / `--user` / `--query` 等筛选条件则立即报错提示二选一）；
  - 不传位置参数时，从本地库按筛选条件查询待导出文章；要求至少提供一项筛选条件（`--bookmarked` / `--user` / `--query` / `--types` / `--min-likes` / `--min-retweets` / `-n`），禁止无条件意外导空或导爆全库；若命中 0 篇，返回明确空结果提示。
- **AC20.2（双模式落盘与自动补齐）**：
  - `--mode separate`（默认）：每篇生成自包含独立目录 `{outputDir}/{author}_{tweet_id}/index.md` + `images/` +（按需）`videos/`；
  - `--mode merged`：合并为单一自包含目录 `{outputDir}/xtract_export_<timestamp>/index.md` + 统一 `images/` +（按需）`videos/`（复用 `Storage.exportMergedTweetsMarkdown`）；
  - 未传 `-o` 时默认输出至 `Config.ARTICLES_DIR`；
  - 导出前自动对本地缺失或未展开全文的条目静默在线补齐，优先复用本地媒体缓存；视频与作者回复遵循 `--videos` / `--replies` 选项（默认均不下载）；
  - `--json` 模式返回 `{ "ok": true, "data": { "mode": "separate|merged", "output_path": string, "exported_count": number, "downloaded_images": number, "downloaded_videos": number, "failed": [...] } }`。

### F21：`list` 离线检索与 `bookmark` 收藏管理命令
提供完整的本地 SQLite 离线查询与收藏状态管理能力。

- **AC21.1（`list` 本地检索）**：
  - 语法：`xtract list [-n <limit>] [--bookmarked] [--brief] [--user <handle>] [--query <kw>] [--types <article,note,short>] [--min-likes <n>] [--min-retweets <n>] [--sort created_at|fetched_at|likes|views|bookmarked_at] [--json]`；
  - 默认 `-n 20`；带 `--bookmarked` 时默认按 `bookmarked_at` 倒序，否则默认按 `created_at` 倒序；
  - `--json` 模式返回 `{ "ok": true, "data": [...] }`：
    - 默认每条附带 `local_markdown_path: string | null`；
    - 带 `--brief` 时省略正文 `text`，固定返回 6 字段对象 `{ tweet_id, title, author_username, url, bookmarked_at, local_markdown_path }`。
- **AC21.2（`bookmark` 收藏与取消收藏）**：
  - 语法：`xtract bookmark <id|url...> [--remove] [--json]`；
  - 默认将指定 ID/URL 标记为已收藏（`is_bookmarked = true`），加 `--remove` 则取消收藏；
  - `--json` 模式返回 `{ "ok": true, "data": { "action": "add|remove", "updated_count": number, "bookmarked_count": number } }`。

### F22：`delete` 级联删除命令与文档/Skill/门禁全量同步
保留严格的防误删与收藏保护机制，同步完成全部用户文档、Skill、测试与打包 Smoke 升级。

- **AC22.1（`delete` 安全级联删除）**：
  - 语法：`xtract delete [id|url...] [--user <handle>] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--older-than <duration>] [--only-short] [--dry-run] [-y, --yes] [--json]`；
  - 至少提供一个筛选条件（禁止无条件清空）；条件批量删除自动保护已收藏推文（显式传 ID 删除允许删除）；
  - 交互终端未传 `-y` 且非 `--dry-run` / 非 `--json` 时二次确认；
  - `--json` 模式统一返回 `{ "ok": true, "data": { "matched_count", "deleted_count", "deleted_dirs", "deleted_files", "dry_run" } }`。
- **AC22.2（文档、Skill、版本号与门禁同步）**：
  - `package.json` 版本号更新为 `0.2.0`；
  - 同步更新 `docs/cli-reference.md`、`README.md`、`GEMINI.md`（清理旧 CLI 示例与 `openspec` 过时引用）、`.agents/skills/xtract/SKILL.md` 及 `scripts/smoke-packaged.ts`；
  - `pnpm verify` 五道门禁（`lint`、`test`、`tsc --noEmit`、`build`、`package:dir`、`smoke`）100% 通过。

---

## 4. 里程碑划分

| 里程碑 | 目标 | 覆盖 F / AC | 涉及前端 UI | 涉及外部系统 / 接口 |
| :--- | :--- | :--- | :---: | :--- |
| **M1** | CLI v0.2.0 单层动词体系全量重构（8 个命令模块、统一 JSON 信封、`-o` 路径语义修正、`export`/`download` 打通、单元/E2E/Smoke 全量覆盖、文档与 Skill 同步） | F15（AC15.1–AC15.3）、F16（AC16.1）、F17（AC17.1–AC17.2）、F18（AC18.1–AC18.3）、F19（AC19.1）、F20（AC20.1–AC20.2）、F21（AC21.1–AC21.2）、F22（AC22.1–AC22.2） | 否（纯 CLI、存储导出辅助与文档重构，无需 prototype） | 是（CLI 子进程 E2E、SQLite 持久化、Electron 打包产物 Smoke 测试） |

---

## 5. 非目标 (Out of Scope)

为防止范围蔓延，以下内容明确不纳入 `v0.2.0`：
- **不保留 `v0.1.x` 扁平 flag 兼容层**：本版明确采用方案 A（Breaking Change），不引入历史参数转发包袱；
- **不提供趋势（`trends`）与早报（`report` / `trends-digest` / `runDaily`）CLI 命令**：GUI 已隐藏且产品方向未定，待后续版本重新设计（底层 `src/main/llm/` 与 `src/main/pipeline/` 中的早报/趋势方法暂留仓内，不在本版物理删除）；
- **不改动桌面端 GUI 界面与 IPC 契约**：GUI 工作台保持稳定运行，全部 27 条 Playwright GUI E2E 用例零回归；
- **不纳入旧路线图规划项**（Local RAG 向量库、后台 Daemon 巡检、Astro/wx-kit 跨平台联动顺延至后续规划，旧 `docs/prd/v0.2.0.md` 归档至 `docs/archive/drafts/` 留痕）。
