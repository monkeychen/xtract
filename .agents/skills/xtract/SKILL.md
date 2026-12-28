---
name: xtract
description: |
  Xtract（X / Twitter 高信噪比情报雷达与结构化研报系统，v0.1.6+）的 CLI 使用与 Agent 自动化调用指南。
  支持单推深度抓取（长推/X Article 万字专栏展开、连帖合并、作者追评、图文与视频本地化 Page Bundle 导出）、
  五维信息流采集（关注流 Following / 推荐流 For You / 定向博主 / X List / 全网高级语法搜索）、
  全网热门趋势榜单、离线每日早报与 AI 深度研报（7 大模型双轨认证）、
  本地推文库检索与收藏筛选（--bookmarked）、批量归档导出与级联清理——面向 Agent 自动化管道设计，stdout 输出纯 JSON。
  当用户要「抓取/分析/总结这条推文」「下载推文里的视频」「看看推特热搜/科技趋势」「生成推特早报或趋势研报」
  「调研 Twitter 上的某个话题」「追踪某博主或 X 列表最新动态」「按关键词搜索推特高赞内容」
  「查看本地已抓取或已收藏的推文」「批量导出推文 Markdown」「清理本地推文或过期短推」时使用。
  排障与配置：用户数据目录默认在 `~/Documents/Xtract/`（含 SQLite 数据库、Page Bundle 文章与研报），凭据配置在 `config.env`。
---

# Xtract 使用指南（Agent 版）

Xtract 是 GUI + Headless CLI 同一二进制双模运行的桌面应用：无参启动呼出 GUI 情报工作台，带参启动即进入 Headless CLI。

## 0. CLI 通信契约与数据目录

* **输出隔离**：自动化调用**必须附加 `--json`**。
  * **stdout**：纯 JSON 数据（不含 ANSI 颜色或表格）；
  * **stderr**：进度日志、诊断提示与 `dotenv` 加载信息。脚本解析 JSON 时务必只读取 stdout（或重定向 `2>/dev/null` 隔离 stderr）。
* **错误格式**：发生异常时退出码为 `1`，stdout 输出 `{"status":"error","error":"<错误详情>"}`（参数错误由 Commander 输出至 stderr 并以退出码 `1` 退出）。
* **退出码规范**：
  * `0`：执行成功（`--export-ids` 部分成功时亦为 `0`，详见返回中的 `failed` 数组）；
  * `1`：参数错误、认证失效、网络/抓取失败或批量任务全部失败。
* **数据目录**：默认统一存储在 `~/Documents/Xtract/`（可通过环境变量 `XTRACT_STORAGE_ROOT` 自定义，开发态与安装版共享）：
  * `data/tweets.db`：SQLite 主库（按 `tweet_id` 去重，含 `is_bookmarked` / `bookmarked_at` 收藏字段）；
  * `articles/{author}/{tweet_id}/`：自包含 Page Bundle 归档（`index.md` + `images/` + 按需下载的 `videos/`）；
  * `reports/`：每日早报（`YYYY-MM-DD.md`）与全网趋势研报（`trends_YYYY-MM-DD.md`）；
  * `config.env`：持久化配置（代理、模型 API Key、默认抓取内容类型、自动下载视频偏好等）。

---

## 1. 运行时入口自适应探测

在执行命令前，先定义兼容 **bash 与 zsh** 的包装函数 `xt`（避免把含空格的 `pnpm dev:cli --` 放进普通变量导致 zsh 不拆词报错）：

```bash
xt() {
  if command -v xtract >/dev/null 2>&1; then
    xtract "$@"
  elif [ -x "$HOME/bin/xtract" ]; then
    "$HOME/bin/xtract" "$@"
  elif [ -x "/Applications/Xtract.app/Contents/MacOS/Xtract" ]; then
    "/Applications/Xtract.app/Contents/MacOS/Xtract" "$@"
  else
    # 需在 Xtract 源码工程根目录下运行
    pnpm dev:cli -- "$@"
  fi
}
```

此后统一使用 `xt <options> --json` 发起调用（如在纯单条命令中可直接写成 `xtract ... --json` 或 `pnpm dev:cli -- ... --json`）。

---

## 2. 核心能力与命令速查

### 2.1 凭证与信息流采集

| 任务场景 | 推荐命令 | 说明 |
| :--- | :--- | :--- |
| **凭证状态自检** | `xt --check-auth --json` | 抓取前校验 X Cookie 会话是否有效 |
| **拉取关注流 (Following)** | `xt --fetch-only --limit 20 [--all-tweets] --json` | 严格仅抓已关注账号（`source_type='following'`），可配 `--pages <n>` |
| **拉取推荐流 (For You)** | `xt --recommended --limit 20 [--all-tweets] --json` | 抓「为你推荐」流并隔离入库（`source_type='recommended'`） |
| **定向博主追踪** | `xt --user <handle> --limit 20 [--all-tweets] --json` | 在线抓取指定博主主页最新推文 |
| **定向 X 列表抓取** | `xt --x-list <listId\|URL> --limit 20 [--all-tweets] --json` | 抓取指定 X List 推文池 |
| **全网实时/热门搜索** | `xt --search "<query>" --search-type live --min-likes 50 --all-tweets --json` | `--search-type` 支持 `live`（默认）或 `top`，支持 X 高级语法 |

> **关键默认值提醒**：以上 5 类批量抓取默认读取 `FETCH_CONTENT_TYPES`（**未配置时默认仅抓 `article` 专栏**）。如需同时抓取普通短推或长推文，**务必加 `--all-tweets`** 或 `--content-types article,note,short`。

### 2.2 单推深度抓取与阅读

| 任务场景 | 推荐命令 | 说明 |
| :--- | :--- | :--- |
| **单推深度抓取 + 导出** | `xt --view <URL\|ID> --json` | 纯 HTTP SSR 秒级展开长推/X Article 专栏，默认导出 Page Bundle Markdown + 本地图片 |
| **含作者评论区追评** | `xt --view <URL\|ID> --author-replies --json` | 一并拉取作者追加的补充推文串（默认不抓，可用 `--no-author-replies` 显式关闭） |
| **同步下载本地视频** | `xt --view <URL\|ID> --download-videos --json` | 流式下载主推及专栏内嵌推文的 MP4 至 `videos/`（`--no-download-videos` 可覆盖配置跳过） |
| **仅取 JSON 不写盘** | `xt --view <URL\|ID> --no-export-md --json` | 仅返回结构化推文数据，不导出 Markdown 也不下载图片 |
| **指定导出路径** | `xt --view <URL\|ID> -o <dir\|file.md> --json` | 自定义单篇 Markdown 导出目录或文件路径 |

### 2.3 趋势雷达与 AI 研报

| 任务场景 | 推荐命令 | 说明 |
| :--- | :--- | :--- |
| **全网热门趋势榜** | `xt --trends -c tech --top 10 --json` | `-c/--category` 支持 `tech` / `all` / `business` / `news` / `entertainment` / `sports` |
| **AI 趋势深度研报** | `xt --trends-digest -c tech --top 10 --hours 24 --json` | 抓热榜 ➔ 挖掘代表讨论 ➔ LLM 生成研报并落盘 `reports/trends_YYYY-MM-DD.md` |
| **离线生成今日早报** | `xt --report-only --hours 24 --min-likes 20 --json` | 纯离线基于本地 SQLite 推文调用 LLM 生成 `reports/YYYY-MM-DD.md` |
| **指定模型与认证** | 追加 `--provider <p> [--auth-mode api_key\|account] [--model <m>]` | 支持 `gemini`, `openai`, `deepseek`, `qwen`, `qwen-token-plan`, `zhipu`, `zhipu-code-plan`, `minimax`, `kimi`, `custom` |

### 2.4 本地推文库检索、导出与级联清理

| 任务场景 | 推荐命令 | 说明 |
| :--- | :--- | :--- |
| **检索本地推文库** | `xt --list 20 [--user <handle>] [--min-likes 50] [--min-retweets 10] [--brief] --json` | 纯离线检索本地 SQLite 推文（默认按 `created_at` 倒序，附带 `local_markdown_path`；加 `--brief` 省略正文只出 6 字段目录） |
| **仅查已收藏推文** | `xt --list 50 --bookmarked [--brief] [--user <handle>] --json` | 仅列出用户收藏（`is_bookmarked=true`）的推文，按 `bookmarked_at` 倒序，附带 `local_markdown_path`；加 `--brief` 适合快速扫目录 |
| **合并导出清单 Markdown** | `xt --export 100 [--min-likes 50] [-o <path>] --json` | 将本地推文合并导出为单个 Markdown 文件（默认 200 条） |
| **按 ID 批量独立导出** | `xt --export-ids <ID1> <ID2>... [--download-videos] [--author-replies] --json` | 为每篇生成独立 Page Bundle（本地缺失先在线补抓；**不支持 `-o`**） |
| **级联删除演练预览** | `xt --delete <条件> --dry-run --json` | 安全预览拟删除的推文数与磁盘目录/文件，不执行真实删除 |
| **级联物理删除** | `xt --delete <条件> -y --json` | 同步删除 SQLite 记录及对应 Page Bundle 目录（必须先预览确认） |

> **`--delete` 支持的筛选条件**（至少提供一项，禁止全库清空）：推文 ID/URL（可空格或逗号分隔多个）、`--user <handle>`、`--since YYYY-MM-DD`、`--until YYYY-MM-DD`、`--older-than <30d|48h>`、`--only-short`（仅删普通短推，保留长推与专栏）。

---

## 3. JSON 输出契约与典型工作流

### 3.1 常用命令 stdout JSON 结构

* `--check-auth --json`：
  ```json
  { "status": "authenticated", "id": "12345", "name": "昵称", "screen_name": "handle" }
  ```
* `--view <URL|ID> --json`：
  ```json
  {
    "tweet": {
      "tweet_id": "2127239354338971897",
      "author_name": "博主昵称",
      "author_username": "username",
      "text": "完整展开的正文、长推或 X Article 专栏 Markdown...",
      "created_at": "2026-11-30T03:12:38.000Z",
      "like_count": 1280,
      "retweet_count": 340,
      "reply_count": 56,
      "view_count": 45000,
      "is_article": true,
      "is_note_tweet": true,
      "is_bookmarked": false,
      "bookmarked_at": null,
      "source_type": "following",
      "media_urls": ["https://pbs.twimg.com/media/...jpg"],
      "video_url": "https://video.twimg.com/..."
    },
    "exportedMarkdown": "/Users/xxx/Documents/Xtract/articles/username/2127239354338971897/index.md",
    "downloadedVideos": []
  }
  ```
* `--list` / `--search` / `--user` / `--x-list`（加 `--json`）：返回 `Tweet[]` JSON 数组（字段同上方 `tweet` 对象，注意点赞字段名为 `like_count`、ID 字段名为 `tweet_id`），并额外附带 `local_markdown_path: string | null`——若该推文已在本地导出（优先匹配 `articles/{author}/{tweet_id}/index.md`，兼容旧版 `tweet_{tweet_id}_{author}.md`），返回其绝对路径；尚未落盘则返回 `null`。
  * 追加 `--brief` 时省略正文 `text`，每条固定返回精简 6 字段对象：`{ tweet_id, title, author_username, url, bookmarked_at, local_markdown_path }`（适合先浏览目录再按需 `--view` / 读取本地 Markdown，避免大段正文挤占上下文）。
* `--fetch-only` / `--recommended`（加 `--json`）：`{ "fetched": 20, "inserted": 12, "skipped": 8 }`
* `--trends --json`：返回 `TrendTopic[]` 数组（含 `rank`, `name`, `domain`, `tweet_count`, `query`, `category`）。
* `--trends-digest` / `--report-only`（加 `--json`）：`{ "status": "ok", "reportFile": "/.../reports/....md" }`
* `--export --json`：`{ "status": "ok", "file": "/.../tweets_YYYY-MM-DD.md" }`
* `--export-ids --json`：`{ "status": "ok", "exported": [{ "tweetId": "...", "filePath": "...", "downloadedVideos": [] }], "failed": [{ "tweetId": "...", "error": "..." }], "downloadedVideos": [] }`
* `--delete --dry-run --json`：`{ "matchedCount": 3, "deletedCount": 0, "deletedDirs": [...], "deletedFiles": [...], "dryRun": true }`
* `--delete -y --json`：`{ "status": "ok", "matchedCount": 3, "deletedCount": 3, "deletedDirs": [...], "deletedFiles": [...], "dryRun": false }`

### 3.2 典型工作流示例

#### A. 深度阅读并分析单篇推文（含作者追评与视频下载）
```bash
xt --view "https://x.com/username/status/1234567890" --author-replies --json 2>/dev/null
# 若用户明确要保存推文中的视频，追加 --download-videos
```
直接读取返回 JSON 中的 `tweet.text` 总结分析；若需引用落盘文件与本地图床，使用 `exportedMarkdown`。

#### B. 调研特定技术或热点主题（带 X 高级语法）
```bash
# 搜索全网（包含短推/长推/专栏）中点赞 >= 50 的最新讨论
xt --search "Claude Agent lang:zh -crypto" --search-type live --limit 20 --min-likes 50 --all-tweets --json 2>/dev/null
```
常用 X 高级搜索语法：`lang:zh`（限定语言）、`min_faves:500`（服务端预筛高赞）、`from:sama`（限定作者）、`-airdrop`（排除噪音词）。

#### C. 查阅用户已收藏的推文并定位本地文档 / 批量导出
```bash
# 1. 列出最近收藏的 50 篇精简目录（省略正文，直接含 title / url / local_markdown_path）
xt --list 50 --bookmarked --brief --json 2>/dev/null

# 2. 对 local_markdown_path 为 null 的推文，按需批量导出为自包含 Page Bundle
xt --export-ids 2094624092015992854 2094123456789012345 --json 2>/dev/null
```

#### D. 全网趋势雷达与 AI 深度研报 / 离线早报
```bash
# 1. 先看科技类热榜 Top 10
xt --trends -c tech --top 10 --json 2>/dev/null

# 2. 生成 24 小时全自动趋势深度研报（可选指定模型厂商）
xt --trends-digest -c tech --top 5 --hours 24 --provider qwen-token-plan --json 2>/dev/null

# 3. 仅基于本地已入库推文离线生成今日早报（0 网络请求）
xt --report-only --hours 24 --min-likes 20 --json 2>/dev/null
```

#### E. 安全级联清理本地数据
```bash
# 1. 必须先演练预览，向用户确认命中数量与路径
xt --delete --older-than 30d --only-short --dry-run --json 2>/dev/null

# 2. 用户确认后再执行物理删除
xt --delete --older-than 30d --only-short -y --json 2>/dev/null
```

---

## 4. Agent 调用红线与防坑指南

1. **必须带 `--json` 且隔离 stderr**：不加 `--json` 会输出彩色表格，直接导致 JSON 解析失败；同时 `dotenv` 注入提示与进度日志会写到 stderr，用管道或命令捕获时务必只读 stdout（例如加 `2>/dev/null` 或分离流）。
2. **批量抓取默认只抓 `article` 专栏**：执行 `--fetch-only`、`--recommended`、`--user`、`--x-list`、`--search` 时，若用户并非只要长专栏，**务必加上 `--all-tweets`**（或 `--content-types article,note,short`），否则普通短推和长推会被默认过滤器丢弃。
3. **删除操作严格「先预览、再确认、后执行」**：`--delete` 搭配 `--json` 时会自动跳过交互式 TTY 确认。**严禁**未经 `--dry-run` 预览和用户明确同意就直接执行真实删除。
   * *收藏保护机制*：按条件批量删除（`--user` / `--since` / `--until` / `--older-than` / `--only-short`）会自动跳过已收藏推文（`is_bookmarked = true`）；显式传入推文 ID 删除则会将其删除，务必在确认时提醒用户。
4. **凭据失效不要死循环重试**：当输出 `{"status":"error",...}` 且错误信息提示未配置认证、会话过期或 401/403 时，立即停止重试，引导用户打开 Xtract 桌面端「⚙️ 设置 → X 账号 → 从 Chrome 读取登录态」（macOS 一键导入）或手动更新 `auth_token` / `ct0`（Windows）。（旧版 `--login` 命令已永久下线，切勿调用。）
5. **推文 ID 自动规整**：`--view`、`--export-ids`、`--delete` 均支持直接传入完整推文 URL 或纯数字 ID（解析器优先匹配 `/status/<id>`，不受用户名中含数字影响）。
6. **信噪比门槛与防风控串行**：`--search` / `--list` 优先配合 `--min-likes` 或 `min_faves:` 控制噪音以节省上下文；多条在线抓取命令必须**串行执行**，避免并发触发 X GraphQL 429 频率限制。
