---
doc: spec
product: v0.2.0
milestone: m1
date: 2026-12-28
status: approved
---

# Xtract M1 技术设计规格：v0.2.0 单层动词 CLI 架构重构

> **所属版本**：[PRD-v0.2.0.md](../prd/PRD-v0.2.0.md)  
> **里程碑**：M1  
> **状态**：✅ 已评审通过（Approved）  
> **前端原型**：本里程碑不涉及前端 UI 变更，跳过 prototype。

---

## 1. 本里程碑目标与覆盖的 F / AC

将 Xtract CLI 从 `src/main/index.ts` 中的 41 个扁平 `--flag` 大杂烩彻底重构为模块化、严格单层动词的 8 命令体系，统一参数校验与 JSON 信封契约，修正 `-o` 目录/文件判定逻辑，打通 `download` 与双模式 `export`，并同步完成全部测试、文档、Skill 与打包 Smoke 门禁。

- **覆盖功能**：`F15`–`F22`
- **覆盖验收标准**：`AC15.1`–`AC15.3`、`AC16.1`、`AC17.1`–`AC17.2`、`AC18.1`–`AC18.3`、`AC19.1`、`AC20.1`–`AC20.2`、`AC21.1`–`AC21.2`、`AC22.1`–`AC22.2`

---

## 2. 关键功能设计思路

### 2.1 目录模块化与入口瘦身

将原本混在 `src/main/index.ts` 中的 600+ 行 CLI 逻辑完全剥离至 `src/main/cli/`：

```text
src/main/
├── index.ts                      # 纯双模分发（CLI -> runCli(userArgs) | GUI -> Electron 启动）
└── cli/
    ├── index.ts                  # Commander 根实例组装、8 个命令注册、统一错误捕获与 finish()
    ├── argv.ts                   # 双模 argv 判定、版本解析、ID 归一化、强数值/枚举校验器
    ├── output.ts                 # 统一 JSON 信封输出器 writeJsonOk / writeJsonError
    ├── format.ts                 # 终端表格、单推卡片、extractTweetTitle / toTweetBrief
    ├── shortcut.ts               # 桌面端「创建命令行快捷方式」shim 管理（保持不变）
    └── commands/
        ├── auth.ts               # xtract auth
        ├── fetch.ts              # xtract fetch
        ├── view.ts               # xtract view <id|url>
        ├── download.ts           # xtract download <id|url...>
        ├── export.ts             # xtract export [id|url...]
        ├── list.ts               # xtract list
        ├── bookmark.ts           # xtract bookmark <id|url...>
        └── delete.ts             # xtract delete [id|url...]
```

- **全局错误统一收口**：
  - `CommanderError`（未知命令、旧版废弃 flag、未知选项、缺失必填参数）：
    - 当 `userArgs.includes('--json')` 且非 `--help` / `--version` 时，stdout 输出 `{"ok":false,"error":"..."}` 并 `exitCode = 1`；
    - 普通终端模式按 Commander 原始错误输出至 stderr 并 `exitCode = 1`；
    - `--help` / `-h` / `--version` / `-v` 保持 exit `0` 输出至 stdout。
  - 业务异常统一由 `cli/index.ts` 外层 `catch` 捕获：`--json` 时写 `writeJsonError(err.message)` 至 stdout；否则写 `❌ 执行出错: ...` 至 stderr，退出码 `1`。

### 2.2 统一参数校验器 (`src/main/cli/argv.ts`)

新增可独立单测的纯校验函数：
- `parsePositiveInt(raw: string | undefined, name: string, fallback: number): number` — 校验 `/^\d+$/` 且 `>= 1`，否则抛出 `参数 ${name} 必须为正整数（收到: "${raw}"）`；
- `parseNonNegativeInt(raw: string | undefined, name: string, fallback: number): number` — 校验 `/^\d+$/` 且 `>= 0`；
- `parseExportMode(raw: string | undefined): BatchExportMode` — 严格枚举 `'separate' | 'merged'`；
- `parseSearchSort(raw: string | undefined): 'live' | 'top'` — 严格枚举 `'live' | 'top'`；
- `parseListSort(raw: string | undefined, bookmarkedOnly: boolean): TweetSortBy` — 严格枚举 `'created_at' | 'fetched_at' | 'likes' | 'views' | 'bookmarked_at'`；
- `resolveSingleOutputTarget(outputPath: string | undefined, baseOutputDir: string, authorUser: string, tweetId: string): { bundleDir: string; mdFile: string }`：
  - 未传 `outputPath` → `{ bundleDir: path.join(baseOutputDir, authorUser, tweetId), mdFile: path.join(bundleDir, 'index.md') }`；
  - 传入 `outputPath` 且 `/\.md$/i.test(outputPath.trim())` → `mdFile = path.resolve(outputPath)`，`bundleDir = path.dirname(mdFile)`（图片与视频落于 `path.join(bundleDir, 'images')` 与 `path.join(bundleDir, 'videos')`）；
  - 其余情况（无论目录是否已存在）→ 视为目录，`bundleDir = path.join(path.resolve(outputPath), authorUser, tweetId)`，`mdFile = path.join(bundleDir, 'index.md')`。

### 2.3 `Storage` 与 `Pipeline` 底层最小扩展

1. **`Storage.exportSingleTweetMarkdown`**（[src/main/storage/index.ts](file:///Users/chenzhian/workspace/ai/xtract/src/main/storage/index.ts)）：
   - 接入 `resolveSingleOutputTarget`，彻底修复「传入尚不存在的新目录被误当无后缀文件名写入」的历史边界缺陷。
2. **`Pipeline.exportTweetsByIds`**（[src/main/pipeline/index.ts](file:///Users/chenzhian/workspace/ai/xtract/src/main/pipeline/index.ts)）：
   - 扩展 `options` 增加可选 `outputDir?: string`；
   - 补齐 `isTweetContentIncomplete(tweet)` 校验（与 `view` / `exportSelectedTweets` 对齐：本地已有但正文截断或专栏仅摘要时同样自动在线补全；若带 `fetchAuthorReplies` 且本地无追评串也自动补全）；
   - 返回项增加 `downloadedImagesCount` 便于 `download` 命令完整汇报。
3. **`Pipeline.exportSelectedTweets`**（[src/main/pipeline/index.ts](file:///Users/chenzhian/workspace/ai/xtract/src/main/pipeline/index.ts)）：
   - `BatchExportRequest` / 可选参数扩展支持显式透传 `downloadVideos?: boolean`、`fetchAuthorReplies?: boolean`、`timeout?: number`（缺省时仍回退 `Config.AUTO_DOWNLOAD_VIDEOS` / `Config.FETCH_AUTHOR_REPLIES`，100% 兼容 GUI IPC 调用，不破坏现有 GUI 行为）。
4. **`Pipeline.fetchAndStore` / `fetchRecommendedAndStore`**（[src/main/pipeline/index.ts](file:///Users/chenzhian/workspace/ai/xtract/src/main/pipeline/index.ts)）：
   - 保持既有返回签名不动以兼容存量单测，`fetch` 命令统一封装 `{ source, fetched, inserted, skipped, tweets }` 结构输出。
   - 对 `--following` / `--recommended` / `--user` / `--list` / `--search` 在 `fetch` 命令中统一支持 `--min-likes` / `--min-retweets` 与 `--types` / `--all-tweets`（后者在抓取前同步生效）。

### 2.4 8 个命令的精确接口契约

| 命令 | 位置参数 | 专属选项 | `--json` 成功 `data` 结构 |
| :--- | :--- | :--- | :--- |
| `auth` | 无 | `--timeout`, `--json` | `{ authenticated: true, id, name, screen_name }` |
| `fetch` | 无 | `--following` / `--recommended` / `--user <h>` / `--list <id>` / `--search <q>`（互斥必选其一）, `--sort <live\|top>`, `-n/--limit`, `--pages`, `--types`, `--all-tweets`, `--min-likes`, `--min-retweets`, `--timeout`, `--json` | `{ source, fetched, inserted, skipped, tweets? }` |
| `view` | `<id\|url>` | `-o/--output <path>`, `--no-save`, `--videos`/`--no-videos`, `--replies`/`--no-replies`, `--timeout`, `--json` | `{ tweet, saved_path, downloaded_images, downloaded_videos }` |
| `download` | `<id\|url...>` | `-o/--output <dir>`, `--videos`/`--no-videos`, `--replies`/`--no-replies`, `--timeout`, `--json` | `{ downloaded: [{ tweet_id, path, downloaded_images, downloaded_videos }], failed: [{ tweet_id, error }] }` |
| `export` | `[id\|url...]` | `--mode <separate\|merged>`, `-o/--output <dir>`, `--bookmarked`, `--user`, `--query`, `--types`, `--min-likes`, `--min-retweets`, `-n/--limit`, `--videos`/`--no-videos`, `--replies`/`--no-replies`, `--timeout`, `--json` | `{ mode, output_path, exported_count, downloaded_images, downloaded_videos, failed }` |
| `list` | 无 | `-n/--limit`, `--bookmarked`, `--brief`, `--user`, `--query`, `--types`, `--min-likes`, `--min-retweets`, `--sort`, `--json` | `Tweet[]`（附带 `local_markdown_path`）或 `TweetBrief[]`（`--brief` 时） |
| `bookmark` | `<id\|url...>` | `--remove`, `--json` | `{ action: "add"\|"remove", updated_count, bookmarked_count }` |
| `delete` | `[id\|url...]` | `--user`, `--since`, `--until`, `--older-than`, `--only-short`, `--dry-run`, `-y/--yes`, `--json` | `{ matched_count, deleted_count, deleted_dirs, deleted_files, dry_run }` |

> 注：在 `view`、`download`、`export` 中，视频（`--videos`）与作者追评（`--replies`）**在 CLI 中默认关闭**（除非用户显式传入 `--videos` / `--replies` 或在 `config.env` 开启对应偏好且未传 `--no-videos` / `--no-replies`）。

---

## 3. 数据模型 / 接口定义

1. **统一 JSON 信封类型（`src/main/cli/output.ts`）**：
   ```ts
   export interface CliJsonSuccess<T = unknown> {
     ok: true;
     data: T;
   }

   export interface CliJsonError<T = unknown> {
     ok: false;
     error: string;
     data?: T;
   }
   ```
2. **`BatchExportRequest` 扩展（`src/main/types.ts`）**：
   ```ts
   export interface BatchExportRequest {
     tweetIds: string[];
     targetDir: string;
     mode: BatchExportMode;
     downloadVideos?: boolean;
     fetchAuthorReplies?: boolean;
     timeout?: number;
   }
   ```
3. **无 SQLite Schema 变更**：完全复用既有 `tweets` 表（含 `is_bookmarked` / `bookmarked_at`）与 Page Bundle 存储结构，历史本地库零迁移平滑升级。

---

## 4. 关键决策记录

| 决策项 | 选择 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- | :--- |
| **命令层级** | 严格单层动词（8 个命令），无二级/三级子命令 | 消除动词型与资源树型混用，降低语法记忆成本 | 所有操作一律 `xtract <verb> [target] [options]`，无需猜层级 | 放弃 `xtract tweets list` / `xtract fetch following` 多级子命令 |
| **旧参数兼容** | 方案 A：v0.2.0 直接移除旧 41 个扁平 flag | 当前处于 0.x 迭代期，主要消费者为终端用户与仓库内 Skill，保留两套语法会倍增维护与心智成本 | 命令干净清爽、绝不误触发；需同步更新既有脚本/定时任务到新语法 | 放弃 `legacy-compat.ts` 兼容转发层 |
| **JSON 响应契约** | 全命令统一信封 `{ ok, data }` / `{ ok, error }` | 消除数组/裸对象/状态对象混杂，让脚本与 Agent 只需一套解析逻辑 | 下游统一读 `.ok` 与 `.data`，错误时同样为合法 JSON | 放弃直接顶层返回裸数组 `[...]` |
| **`-o` 路径判定** | 按 `.md` 后缀区分文件与目录（不再依赖 `fs.existsSync`） | 传入未创建目录 `-o ~/Desktop/new_dir` 时不再误写成无后缀文本文件 | `-o /dir/file.md` 写文件且媒体落 `/dir/images` & `/dir/videos`；`-o /dir` 自动建 `{dir}/{author}/{id}/` | 放弃无扩展名自定义 Markdown 文件名 |
| **趋势 / 早报 CLI** | 从 CLI 入口暂时剥离，底层代码暂留仓内 | 与 GUI 隐藏状态保持一致，砍掉大模型/热搜十余个噪音选项；保留底层模块避免后续重做 | `--help` 极其聚焦于 X 情报采集、阅读、归档与导出 | 放弃暂未定型的 CLI 研报命令 |

---

## 5. 测试策略

严格遵循 TDD（红-绿-重构），全部测试通过 `pnpm test` 与 `pnpm verify` 一键全自动执行：

### 5.1 单元测试清单
1. **`tests/cli-argv.test.ts`**（扩展）：
   - `parsePositiveInt` / `parseNonNegativeInt` / `parseExportMode` / `parseSearchSort` / `parseListSort` 合法值与非法值报错边界；
   - `resolveSingleOutputTarget`：默认路径、`.md` 文件路径（同级 `images/` & `videos/`）、已存在目录、**尚不存在的新目录**。
2. **`tests/cli-output.test.ts`**（新增）：
   - `formatJsonOk` / `formatJsonError` 信封结构与错误透传。
3. **`tests/cli-commands.test.ts`**（新增，覆盖 8 个命令处理器参数校验与核心逻辑）：
   - `fetch`：未传来源报错、同时传 2 个来源报错、5 个来源分别正确路由到对应 `Pipeline` 方法、`--search --sort top` 校验；
   - `view`：默认保存、`-o <file.md>`、`-o <newDir>`、`--no-save`、`--videos` / `--no-videos`、`--replies` / `--no-replies` 透传；
   - `download`：多 ID/URL 混合输入、`-o <dir>` 透传、多篇传 `.md` 文件路径报错、部分失败返回 exit 0 且 `failed` 含详情、全部失败返回 exit 1；
   - `export`：按 ID 与按筛选条件互斥拦截、无任何条件拦截、`separate` 与 `merged` 双模式透传、`--bookmarked` / `--user` / `--query` / `--types` 筛选；
   - `list`：`--bookmarked`、`--brief`、`--query`、`--types`、`--sort` 组合；
   - `bookmark`：添加收藏与 `--remove` 取消收藏、空 ID 报错；
   - `delete`：无条件拦截、`--dry-run`、`-y` 执行、统一信封输出。
4. **`tests/storage.test.ts`**（扩展）：
   - `exportSingleTweetMarkdown` 传入尚不存在的新目录路径时自动建 `{dir}/{author}/{id}/index.md`；传入 `.md` 文件路径时图片与视频落于同级 `images/`、`videos/`。

### 5.2 端到端（E2E）与打包 Smoke 清单
1. **`tests/e2e.test.ts`**（全量重构为 v0.2.0 真实子进程 CLI E2E）：
   - `--version` / `-v` 返回 `0.2.0`；
   - `--help` 包含全部 8 个一级动词，且不含旧版 `--fetch-only` / `--trends` / `--report-only`；
   - 误传旧版 `--list` 或未知子命令返回 exit `1`（加 `--json` 输出 `{ ok: false, error }`）；
   - `list --json`、`list --bookmarked --brief --json`、`list --query --types --json` 返回统一信封 `{ ok: true, data }`；
   - `bookmark <id> --json` 与 `bookmark --remove <id> --json` 持久化往返验证；
   - `view <id> --json` 默认落盘、`view <id> --no-save --json` 不落盘、`view <id> -o <tmp/custom.md> --json` 落盘且媒体目录在同级、`view <id> -o <tmp/newdir> --json` 自动建目录；
   - `download <id> -o <tmp/dl> --json` 落盘验证；
   - `export --bookmarked --mode separate -o <tmp/exp1> --json` 与 `export --bookmarked --mode merged -o <tmp/exp2> --json` 完整落盘验证；
   - `delete` 无条件拦截（exit `1`）、`delete --user ... --dry-run --json`、`delete <id> -y --json` 级联清理验证；
   - `auth --json` 优雅处理认证状态。
2. **`scripts/smoke-packaged.ts`**（同步更新）：
   - 对打包产物验证：`--version`（`0.2.0`）、`--help`（含 `fetch`/`view`/`download`/`export`/`list`）、`list -n 1 --json`（打包态读 SQLite 返回 `{ ok: true, data: [] }`）、无参启动 GUI 存活（4/4）。
3. **回归保障**：`tests/gui-workbench.e2e.test.ts` 全部 27 条 Playwright GUI 用例零回归。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **T1** | 参数校验纯函数（`argv.ts`）、统一 JSON 信封（`output.ts`）与 `Storage` `-o` 路径判定修正（TDD） | AC15.2, AC15.3, AC18.2 | - | ✅ 完成（53/53 绿） |
| **T2** | `Pipeline` 导出选项透传扩展（`exportTweetsByIds` 支持 `outputDir`/未展开补齐、`exportSelectedTweets` 支持 `downloadVideos`/`fetchAuthorReplies`/`timeout`）（TDD） | AC19.1, AC20.2 | T1 | ✅ 完成（21/21 绿） |
| **T3** | 拆分实现 8 个 CLI 命令模块与新 `cli/index.ts` 路由，瘦身 `src/main/index.ts`（TDD） | AC15.1–AC22.1 | T1, T2 | ✅ 完成（49/49 绿） |
| **T4** | 重构 CLI E2E 测试（`tests/e2e.test.ts`）与打包 Smoke 脚本（`scripts/smoke-packaged.ts`），升级版本号至 `0.2.0` | AC15.1–AC22.2 | T3 | ✅ 完成（55/55 绿） |
| **T5** | 同步更新用户文档（`docs/cli-reference.md`、`README.md`、`GEMINI.md`、`docs/prd/README.md`，归档旧版 `docs/prd/v0.2.0.md`）与 `.agents/skills/xtract/SKILL.md` | AC22.2 | T4 | ✅ 完成 |
| **T6** | 全量运行五道交付门禁 `pnpm verify` 并在本 Spec 追加「验收记录」 | AC22.2 | T5 | ✅ 完成（449/449 + Smoke 4/4） |

---

## 7. 验收记录（2026-12-28）

### 7.1 全量五道质量交付门禁（`pnpm verify`）

| 门禁 | 执行命令 | 结果 | 摘要证据 |
| :--- | :--- | :---: | :--- |
| **1. 代码风格** | `pnpm lint` | ✅ 通过 | `0 errors`（18 条存量渲染层 React Hook warning，本次变更 0 新增 warning） |
| **2. 自动化测试** | `pnpm test` | ✅ 通过 | **33/33 文件，449/449 用例全绿（100%）**；含 `cli-argv`(30)、`cli-output`(2)、`cli-brief`(6)、`cli-commands`(11)、`cli-batch`(13)、`e2e`(10)、`gui-workbench.e2e`(27) 全覆盖 |
| **3. 静态类型** | `npx tsc --noEmit` | ✅ 通过 | `0 errors` |
| **4. 生产构建** | `pnpm build` | ✅ 通过 | Renderer + Electron Main（`dist-electron/main/index.js`）+ Preload 0 Error |
| **5. 打包产物 Smoke** | `pnpm package:dir && pnpm smoke` | ✅ 通过 | **4/4 全绿**：`--version`=`0.2.0`、`--help`（8 动词完整且剥离旧 flag）、`list -n 1 --json`（`{"ok":true,"data":[]}`）、无参启动 GUI 存活 |

### 7.2 打包产物真机抽查证据

1. `release/mac-arm64/Xtract.app/Contents/MacOS/Xtract --help`：仅列出 8 个单层动词（`auth`、`fetch`、`view`、`download`、`export`、`list`、`bookmark`、`delete`），零嵌套子命令、零旧版扁平 flag。
2. `release/mac-arm64/Xtract.app/Contents/MacOS/Xtract list -n 2 --bookmarked --brief --json 2>/dev/null`：退出码 `0`，stdout 返回严格统一信封 `{ "ok": true, "data": [ ... ] }`，每条精确包含 6 字段（`tweet_id`、`title`、`author_username`、`url`、`bookmarked_at`、`local_markdown_path`）。

### 7.3 遗留与后续事项
- 本里程碑验收无遗留阻塞缺陷；
- 若需发布正式 `v0.2.0`：按 `~/.gemini/dev-workflow.md` 阶段三编写 `docs/release/release-v0.2.0.md`、归档 `docs/archive/v0.2.0/`、打 tag `v0.2.0`，并执行 `pnpm package:mac` 生成新 DMG 覆盖安装 `/Applications/Xtract.app`。
