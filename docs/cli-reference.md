# Xtract CLI 完整命令参考手册（v0.2.0）

> 本文档面向 Xtract `v0.2.0+` 单层动词 CLI 体系。项目总览与快速开始见 [README](../README.md)。
>
> **v0.2.0 变更说明（Breaking Change）**：废弃 `v0.1.x` 的扁平 `--flag` 大杂烩（如 `--list`、`--fetch-only`、`--export-ids`、`--view`）以及趋势/早报 CLI 入口，全面升级为 **8 个严格单层动词 + 统一 JSON 响应信封**。

---

## 1. 启动方式与双模约定

Xtract 桌面应用与命令行共享**同一个二进制**：

| 启动方式 | 结果 |
| :--- | :--- |
| 无参数启动 `xtract` | 打开桌面情报工作台（GUI） |
| 带任意子命令或 `--help` / `--version` | 进入 Headless CLI 模式 |

- **安装用户（推荐）**：在桌面端 **⚙️ 设置 → 命令行 → 创建命令行快捷方式**，新开终端直接使用 `xtract`（也可直接调用 `/Applications/Xtract.app/Contents/MacOS/Xtract`）。
- **源码开发者**：将下文中的 `xtract` 替换为 `pnpm dev:cli --`。

---

## 2. 命令全景（8 个单层动词）

```text
xtract <command> [target] [options]

Commands:
  auth                验证 X 登录会话与本地代理连通性
  fetch               从 X 五维数据源采集推文入 SQLite 库（仅入库，不落盘 Markdown）
  view <idOrUrl>      查看单篇推文全文，并默认下载保存为本地 Markdown Page Bundle
  download <ids...>   按 ID 或 URL 单篇/批量下载推文至本地 Page Bundle（不打印正文）
  export [ids...]     批量导出推文为独立目录或合并单文件 Markdown（支持按 ID 或本地筛选条件）
  list                离线检索本地 SQLite 推文库（支持收藏、精简目录与多维筛选）
  bookmark <ids...>   收藏或取消收藏本地库中的推文
  delete [ids...]     级联删除本地 SQLite 记录与磁盘归档目录（条件删除默认保护已收藏）
```

> 使用 `xtract <command> --help` 查看任意命令的完整参数。

---

## 3. 统一 JSON 输出契约（面向脚本与 Agent）

所有 8 个命令均支持 `--json`：
- **stdout**：纯 JSON，严格遵循统一信封：
  - 成功（退出码 `0`）：`{ "ok": true, "data": <payload> }`
  - 失败（退出码 `1`）：`{ "ok": false, "error": "<错误信息>" }`（批量全败时额外附带 `data` 明细）
- **stderr**：所有进度日志、诊断信息与环境加载提示均走 stderr；管道消费时可 `2>/dev/null` 隔离。

---

## 4. 命令详解与示例

### 4.1 `auth` — 验证 X 会话连通性
```bash
xtract auth
xtract auth --timeout 30 --json
```
- `--json` 返回 `data`：`{ "authenticated": true, "id": "...", "name": "...", "screen_name": "..." }`。
- 若凭据失效，请在桌面端 **⚙️ 设置 → X 账号 → 从 Chrome 读取登录态**（macOS）或手动更新 Cookie（Windows）。

---

### 4.2 `fetch` — 五维在线采集入库
从 X 实时采集推文增量写入 SQLite（不生成本地 Markdown，不下载图片/视频/追评；X Article 专栏在时间线中通常仅含标题与摘要，完整正文在 `view` / `download` / `export` 时按需秒级展开）。

每次**必须且仅能指定一个互斥来源**：

```bash
# 1. 关注流（Following）
xtract fetch --following -n 20
xtract fetch --following --pages 3 --all-tweets

# 2. 推荐流（For You）
xtract fetch --recommended -n 20 --all-tweets

# 3. 指定博主（支持 @handle 或主页 URL）
xtract fetch --user karpathy -n 20
xtract fetch --user https://x.com/3three_AI/articles -n 20

# 4. 指定 X 列表（支持 List ID 或列表 URL）
xtract fetch --list https://x.com/i/lists/1903106960452620743 -n 20

# 5. 全网关键词 / 高级语法搜索
xtract fetch --search "Claude Agent lang:zh -crypto" --sort top --min-likes 50 --all-tweets -n 20
```

**常用选项**：
- `-n, --limit <n>`：目标条数（默认 `20`）
- `--pages <n>`：抓取页数（适用 `--following` / `--recommended`）
- `--sort <live|top>`：搜索排序方式（仅适用 `--search`，默认 `live`）
- `--types <article,note,short>` / `--all-tweets`：内容类型过滤（未传读配置，默认仅 `article` 专栏）
- `--min-likes <n>` / `--min-retweets <n>`：互动门槛过滤
- `--timeout <seconds>`：超时阈值

---

### 4.3 `view <id|url>` — 查看单篇推文（默认下载本地）
支持传入推文 ID 或完整 URL。若本地缺失或长文/专栏尚未展开，自动从 X 实时补抓并入库，**默认保存为本地自包含 Page Bundle**（Markdown + 本地图片）。

```bash
# 默认查看并保存至 ~/Documents/Xtract/articles/{author}/{id}/index.md
xtract view https://x.com/dotey/status/2134778081307173318

# 指定保存为自定义 Markdown 文件（图片/视频保存至同级 images/、videos/）
xtract view 2134778081307173318 -o ~/Notes/fxtwitter.md

# 指定保存目录（即使目录尚不存在也会自动创建 {dir}/{author}/{id}/index.md）
xtract view 2134778081307173318 -o ~/Notes/tweets

# 同步下载视频与作者追加回复串
xtract view 2134778081307173318 --videos --replies

# 仅在终端/JSON 查看，不写本地文件
xtract view 2134778081307173318 --no-save --json
```

**选项**：
- `-o, --output <path>`：以 `.md` 结尾视为文件路径（媒体落同级 `images/`、`videos/`）；其余一律视为目标目录
- `--no-save`：仅查看不落盘
- `--videos` / `--no-videos`：是否流式下载视频（默认不下载）
- `--replies` / `--no-replies`：是否抓取并合并作者追评串（默认不抓取）
- `--json` 返回 `data`：`{ "tweet", "saved_path", "downloaded_images", "downloaded_videos", "stale", "sync_error" }`（正常时 `stale: false, sync_error: null`；若本地已有旧缓存但在线补抓失败并降级返回旧内容，则 `stale: true` 且 `sync_error` 为可读错误原因）

---

### 4.4 `download <ids...>` — 单篇/批量下载本地归档
面向纯抓取落盘与管道批处理：**不打印正文**，逐篇补齐全文并保存为自包含 Page Bundle，逐条容错。支持空格与逗号混合分隔 ID / URL。

```bash
# 批量下载多篇至默认归档目录
xtract download 2136794692255703393 https://x.com/dotey/status/2134778081307173318

# 批量下载至自定义目录，并附带视频与作者追评
xtract download 2136794692255703393,2134778081307173318 -o ~/Downloads/x-archive --videos --replies --json
```
- `-o, --output <dir>`：保存目录（单篇时也可传 `.md` 文件路径；多篇传 `.md` 会报错并提示改用 `export --mode merged`）。
- `--json` 返回 `data`：`{ "downloaded": [{ "tweet_id", "path", "downloaded_images", "downloaded_videos" }], "failed": [{ "tweet_id", "error" }] }`；全部失败时 `ok: false` 且退出码 `1`。

---

### 4.5 `export [ids...]` — 统一批量导出（对齐 GUI 双模式）
将推文整理交付到 Obsidian / NotebookLM 等外部知识库。支持**按 ID/URL** 或**按本地筛选条件**（两者互斥，必须提供其一），缺全文自动静默补齐，优先复用本地媒体缓存。

```bash
# 1. 将全部已收藏文章按篇独立导出到 Obsidian 目录
xtract export --bookmarked -o ~/Obsidian/X/

# 2. 将已收藏文章合并为单一目录（1 份 index.md + 统一 images/videos）喂给 NotebookLM
xtract export --bookmarked --mode merged -o ~/Desktop/favorites/

# 3. 按指定 ID 合并导出
xtract export 2136794692255703393 2136288024552227057 --mode merged -o ~/Desktop/pack/

# 4. 导出某博主高赞专栏
xtract export --user dotey --types article --min-likes 100 -n 50 -o ~/Desktop/dotey/
```

**选项**：
- `--mode <separate|merged>`：`separate`（默认，每篇独立 `{output}/{author}_{id}/index.md`）或 `merged`（合并为 `{output}/xtract_export_<timestamp>/index.md` + 统一媒体子目录）
- `-o, --output <dir>`：目标目录（默认 `~/Documents/Xtract/articles`）
- 筛选选项（不传 `[ids...]` 时使用）：`--bookmarked`、`--user <handle>`、`--query <kw>`、`--types <article,note,short>`、`--min-likes <n>`、`--min-retweets <n>`、`-n, --limit <n>`
- `--videos` / `--no-videos`、`--replies` / `--no-replies`、`--timeout <sec>`
- `--json` 返回 `data`：`{ "mode", "output_path", "exported_count", "downloaded_images", "downloaded_videos", "failed" }`

---

### 4.6 `list` — 离线检索本地推文库
纯离线查询 SQLite，0 网络请求，支持多维过滤与精简目录模式。

```bash
# 查看最近 20 条推文
xtract list

# 获取已收藏文章精简 6 字段目录（省略正文，含标题、链接、本地路径）
xtract list -n 50 --bookmarked --brief --json 2>/dev/null

# 组合关键词、博主、类型、互动与排序筛选
xtract list --user dotey --query "Agent" --types article --min-likes 50 --sort likes -n 30
```

**选项**：
- `-n, --limit <n>`：条数上限（默认 `20`）
- `--bookmarked`：仅列出已收藏推文（默认按 `bookmarked_at` 倒序）
- `--brief`：搭配 `--json` 省略大段正文 `text`，每条固定输出 6 字段：`{ tweet_id, title, author_username, url, bookmarked_at, local_markdown_path }`
- `--user <handle>`、`--query <kw>`、`--types <article,note,short>`、`--min-likes <n>`、`--min-retweets <n>`
- `--sort <created_at|fetched_at|likes|views|bookmarked_at>`
- 未带 `--brief` 时，`--json` 的 `data` 为 `Tweet[]`（每条均附带 `local_markdown_path: string | null`）。

---

### 4.7 `bookmark <ids...>` — 收藏与取消收藏
```bash
# 标星收藏（支持空格/逗号分隔 ID 或 URL）
xtract bookmark 2136794692255703393 https://x.com/dotey/status/2134778081307173318

# 取消收藏
xtract bookmark 2136794692255703393 --remove
```
- `--json` 返回 `data`：`{ "action": "add"|"remove", "updated_count": 1, "bookmarked_count": 12 }`。

---

### 4.8 `delete [ids...]` — 级联删除（防误删 + 收藏保护）
同步清理 SQLite 记录与本地 Page Bundle 目录，**必须提供至少一项筛选条件**（禁止全库清空）；按条件批量删除默认自动跳过已收藏推文（显式传入 ID 删除则会删除）。

```bash
# 1. 先演练预览（推荐）
xtract delete --older-than 30d --only-short --dry-run

# 2. 确认后执行删除
xtract delete --older-than 30d --only-short -y

# 3. 按 ID / 博主 / 日期范围删除
xtract delete 2094624092015992854 -y
xtract delete --user spam_account --since 2026-01-01 --until 2026-06-01 -y
```
- `--json` 返回 `data`：`{ "matched_count", "deleted_count", "deleted_dirs", "deleted_files", "dry_run" }`。
