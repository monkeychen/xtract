---
name: xtract
description: |
  Xtract（X / Twitter 高信噪比情报雷达与本地归档系统，v0.2.0+）的单层动词 CLI 使用与 Agent 自动化调用指南。
  支持 8 个单层动词命令与统一 JSON 响应信封（{ ok, data } / { ok, error }）：
  auth（会话自检）、fetch（五维采集：关注流/推荐流/博主/X列表/全网搜索）、
  view（单推深度阅读并默认本地落盘）、download（单篇/批量静默下载 Page Bundle）、
  export（按 ID 或本地筛选双模式 separate/merged 批量导出至指定目录）、
  list（离线检索与 --bookmarked --brief 精简目录）、bookmark（收藏管理）、delete（级联清理）。
  当用户要「抓取/查看/下载这条推文」「下载推文里的视频」「调研 Twitter 上的某个话题」
  「追踪某博主或 X 列表最新动态」「按关键词搜索推特高赞内容」「查看本地已抓取或已收藏的推文」
  「把收藏的文章导出给 Obsidian 或 NotebookLM」「收藏/取消收藏推文」「清理本地推文或过期短推」时使用。
  排障与配置：用户数据目录默认在 `~/Documents/Xtract/`（含 SQLite 数据库与 Page Bundle 文章），凭据配置在 `config.env`。
---

# Xtract 使用指南（Agent 版 · v0.2.0）

Xtract 采用 GUI + Headless CLI 单二进制双模运行：无参启动呼出桌面工作台，带子命令即进入 Headless CLI。

## 0. CLI 通信契约与数据目录

* **统一 JSON 信封（强制规范）**：自动化调用**必须附加 `--json`**。
  * **stdout** 仅输出合法 JSON：
    * 成功（退出码 `0`）：`{ "ok": true, "data": <payload> }`
    * 失败（退出码 `1`）：`{ "ok": false, "error": "<错误详情>" }`（批量全败时可能附带 `data` 明细）
  * **stderr** 仅输出进度日志与诊断信息；管道消费时请只读 stdout（或加 `2>/dev/null`）。
* **数据目录**：默认统一存储在 `~/Documents/Xtract/`（可通过 `XTRACT_STORAGE_ROOT` 覆盖）：
  * `data/tweets.db`：SQLite 主库（含 `is_bookmarked` / `bookmarked_at` 收藏字段）；
  * `articles/{author}/{tweet_id}/`：自包含 Page Bundle（`index.md` + `images/` + 按需 `videos/`）；
  * `config.env`：持久化配置（代理、默认抓取类型、自动下载偏好等）。

---

## 1. 运行时入口自适应探测

先定义兼容 bash / zsh 的包装函数 `xt`：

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

---

## 2. 8 个单层动词速查

### 2.1 认证与五维采集 (`auth` / `fetch`)

| 任务场景 | 推荐命令 | 说明 |
| :--- | :--- | :--- |
| **凭证状态自检** | `xt auth --json` | 返回 `data: { authenticated: true, id, name, screen_name }` |
| **采集关注流** | `xt fetch --following -n 20 [--all-tweets] --json` | 严格仅抓 Following（可配 `--pages <n>`） |
| **采集推荐流** | `xt fetch --recommended -n 20 [--all-tweets] --json` | 抓 For You 并隔离入库 |
| **采集指定博主** | `xt fetch --user <handle\|url> -n 20 [--all-tweets] --json` | 支持 `@handle` 或主页 URL |
| **采集 X 列表** | `xt fetch --list <listId\|url> -n 20 [--all-tweets] --json` | 支持纯数字 List ID 或列表 URL |
| **全网搜索采集** | `xt fetch --search "<query>" --sort live --min-likes 50 --all-tweets --json` | `--sort` 支持 `live`（默认）或 `top` |

> **关键默认值提醒**：
> 1. `fetch` 每次必须且仅能指定 1 个来源（互斥），仅写 SQLite 不落盘 Markdown；X Article 专栏时间线通常仅含标题与摘要，需后续 `view` / `download` / `export` 展开全文。
> 2. `fetch` 默认按配置仅抓 `article` 专栏；若需同时抓取短推/长推，**务必加 `--all-tweets`** 或 `--types article,note,short`。

### 2.2 单篇查看、批量下载与双模式导出 (`view` / `download` / `export`)

| 任务场景 | 推荐命令 | 说明 |
| :--- | :--- | :--- |
| **查看并默认保存单篇** | `xt view <id\|url> [--videos] [--replies] --json` | 自动补抓全文并落盘（默认下图片，视频/回复默认不下载）；若在线补抓失败降级返回本地旧缓存，`data.stale` 为 `true` 且 `data.sync_error` 附带失败原因 |
| **指定保存位置** | `xt view <id\|url> -o <file.md\|dir> --json` | `.md` 结尾写文件且媒体落同级 `images/`/`videos/`；其余一律视为目录 |
| **仅查看不落盘** | `xt view <id\|url> --no-save --json` | `data.saved_path` 为 `null` |
| **静默批量下载** | `xt download <id1> <url2> [-o <dir>] [--videos] [--replies] --json` | 不打印正文，逐条补抓落盘与容错 |
| **导出已收藏（独立目录）** | `xt export --bookmarked -o <dir> --json` | 每篇 `{dir}/{author}_{id}/index.md`，缺全文自动补齐 |
| **导出已收藏（合并单目录）** | `xt export --bookmarked --mode merged -o <dir> --json` | 合并为 1 份 `index.md` + 统一 `images/`/`videos/` |
| **按 ID 合并/独立导出** | `xt export <id1> <id2> --mode merged -o <dir> --json` | ID 与筛选条件互斥 |

### 2.3 本地库检索、收藏与级联清理 (`list` / `bookmark` / `delete`)

| 任务场景 | 推荐命令 | 说明 |
| :--- | :--- | :--- |
| **已收藏精简目录（最省上下文）** | `xt list -n 50 --bookmarked --brief --json` | 省略正文，固定 6 字段：`tweet_id, title, author_username, url, bookmarked_at, local_markdown_path` |
| **完整离线检索** | `xt list -n 20 [--user <h>] [--query <kw>] [--types article] [--min-likes 50] [--sort likes] --json` | 返回 `Tweet[]`（均附带 `local_markdown_path`） |
| **收藏 / 取消收藏** | `xt bookmark <id1> <id2> [--remove] --json` | 返回 `{ action, updated_count, bookmarked_count }` |
| **级联删除演练预览** | `xt delete <条件> --dry-run --json` | 安全预览命中数与拟删目录，不执行物理删除 |
| **级联物理删除** | `xt delete <条件> -y --json` | 同步删除 SQLite 记录与磁盘目录（须先预览确认） |

---

## 3. 常用 JSON `data` 结构速查

所有成功响应外层均为 `{ "ok": true, "data": ... }`：

* `list --brief --json` → `data`:
  ```json
  [
    {
      "tweet_id": "2136794692255703393",
      "title": "文章标题（自动剥离 Markdown # 前缀，超 80 字截断）",
      "author_username": "renagonzaga",
      "url": "https://x.com/renagonzaga/status/2136794692255703393",
      "bookmarked_at": "2026-12-28T03:33:05.242Z",
      "local_markdown_path": "/Users/xxx/Documents/Xtract/articles/renagonzaga/2136794692255703393/index.md"
    }
  ]
  ```
* `view <id|url> --json` → `data`: `{ tweet, saved_path, downloaded_images, downloaded_videos }`
* `download <ids...> --json` → `data`: `{ downloaded: [{ tweet_id, path, downloaded_images, downloaded_videos }], failed: [{ tweet_id, error }] }`
* `export ... --json` → `data`: `{ mode, output_path, exported_count, downloaded_images, downloaded_videos, failed }`
* `fetch ... --json` → `data`: `{ source, fetched, inserted, skipped, tweets? }`
* `bookmark ... --json` → `data`: `{ action, updated_count, bookmarked_count }`
* `delete ... --json` → `data`: `{ matched_count, deleted_count, deleted_dirs, deleted_files, dry_run }`

---

## 4. 典型 Agent 工作流示例

### A. 查已收藏文章目录 → 读取或导出
```bash
# 1. 先拿精简目录（零正文噪音，含本地路径）
xt list -n 50 --bookmarked --brief --json 2>/dev/null

# 2. local_markdown_path 非空直接读文件；为 null 用 download 或 export 补落盘
xt export --bookmarked --mode merged -o ~/Desktop/favorites --json 2>/dev/null
```

### B. 深度分析单篇推文（含作者追评与视频）
```bash
xt view "https://x.com/username/status/1234567890" --replies --json 2>/dev/null
# 如需保存视频追加 --videos；如需指定保存位置追加 -o ~/Notes/post.md
```

### C. 全网关键词调研
```bash
xt fetch --search "Claude Agent lang:zh -crypto" --sort live -n 20 --min-likes 50 --all-tweets --json 2>/dev/null
```

### D. 安全级联清理
```bash
# 1. 必先预览
xt delete --older-than 30d --only-short --dry-run --json 2>/dev/null
# 2. 用户确认后执行
xt delete --older-than 30d --only-short -y --json 2>/dev/null
```

---

## 5. Agent 调用红线

1. **必须带 `--json` 且隔离 stderr**，统一先判 `.ok` 再取 `.data`。
2. **禁止使用已移除的旧版扁平 flag**（`--list`、`--fetch-only`、`--view`、`--export-ids`、`--trends`、`--report-only` 在 v0.2.0 均返回 `ok: false` 与 exit `1`）。
3. **删除操作严格先 `--dry-run` 预览、经用户确认后再执行 `-y`**；按条件批量删除默认保护已收藏推文，显式传 ID 删除则会将其删除。
4. **认证失效不死循环重试**：收到认证/401/403 错误后立即停止，引导用户在桌面端「⚙️ 设置 → X 账号」更新登录态。
5. **多条在线抓取命令必须串行执行**，避免并发触发 X 429 限流。
