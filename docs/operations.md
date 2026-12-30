# Xtract 运维手册：定时任务、存储架构与常见问题

> 本文档由 `README.md` 下沉，面向部署与日常运维场景。
> 项目总览与快速开始见 [README](../README.md)。

---

## 6. 定时任务自动化配置 (Cron / launchd)

通过系统级定时任务，实现每日全自动增量采集推文入 SQLite 库。

### 方案 1：Linux / macOS `crontab`（最简单）
在终端运行 `crontab -e`，添加定时规则（以每天早晨 8:30 自动采集关注流为例）：

```cron
# 每天 8:30 自动采集关注流最新 50 篇（请替换为你的实际路径，或直接使用已安装的 xtract 命令）
30 8 * * * cd /path/to/xtract && pnpm dev:cli -- fetch --following -n 50 >> data/cron.log 2>&1
```

### 方案 2：macOS 原生 `launchd`（Mac 推荐，支持休眠唤醒补跑）
在 `~/Library/LaunchAgents/com.xtract.fetch.plist` 创建文件：
```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.xtract.fetch</string>
    <key>WorkingDirectory</key>
    <string>/path/to/xtract</string>
    <key>ProgramArguments</key>
    <array>
        <!-- 请使用 `which pnpm` 查得的绝对路径，例如 /usr/local/bin/pnpm 或 ~/.nvm/versions/node/v22.21.1/bin/pnpm -->
        <string>/usr/local/bin/pnpm</string>
        <string>dev:cli</string>
        <string>--</string>
        <string>fetch</string>
        <string>--following</string>
        <string>-n</string>
        <string>50</string>
    </array>
    <key>StartCalendarInterval</key>
    <dict>
        <key>Hour</key>
        <integer>8</integer>
        <key>Minute</key>
        <integer>30</integer>
    </dict>
    <key>StandardOutPath</key>
    <string>/path/to/xtract/data/cron.log</string>
    <key>StandardErrorPath</key>
    <string>/path/to/xtract/data/cron.log</string>
</dict>
</plist>
```
加载任务：
```bash
launchctl load ~/Library/LaunchAgents/com.xtract.fetch.plist
```

---

## 7. 存储架构与数据目录规范

项目严格遵守结构分层与安全规范：

```
xtract/
├── GEMINI.md               # 项目规范与架构约定
├── LICENSE                 # Apache-2.0 开源协议
├── README.md               # 项目产品指南与使用手册
├── package.json            # Node.js 项目配置与构建脚本
├── pnpm-lock.yaml          # pnpm 依赖锁定
├── tsconfig.json           # TypeScript 全局配置
├── electron-builder.yml    # 跨平台安装包构建配置
├── docs/                   # 正式工程设计与架构文档
│   ├── architecture.md     # 系统总体架构设计 (HLD)
│   ├── detailed_design.md  # 详细设计与核心机制 (LLD)
│   └── vibe-coding-log.md  # 项目全周期复盘与踩坑设计日志
├── src/
│   ├── main/               # Electron 主进程 & CLI 核心引擎
│   │   ├── index.ts        # 双模入口分发器 (无参启动 GUI / 有参进入 CLI)
│   │   ├── config.ts       # 配置加载与持久化
│   │   ├── media-protocol.ts # xtract-media:// 本地视频 Range 流式协议
│   │   ├── auth/           # Chrome Cookie 解密与登录态导入
│   │   ├── client/         # 纯 HTTP SSR + Electron 隐藏窗口网络流嗅探与解析
│   │   ├── storage/        # better-sqlite3 存储、视频流式下载与 Page Bundle 导出
│   │   ├── llm/            # 7 大主流大模型统一驱动与 SSE 流式长推理底座
│   │   └── pipeline/       # 全生命周期流水线 (Following/Recommended/User/List/Search/Export)
│   ├── preload/            # 安全隔离桥梁 (ContextBridge)
│   │   └── index.ts        # 强类型 IPC 通信接口
│   └── renderer/           # GUI 渲染进程前端 (React 19 SPA)
│       ├── index.html      # 主视窗入口
│       └── src/            # 界面视图组件 (XTRACT 情报工作台与设置中心)
└── ~/Documents/Xtract/     # 用户统一数据根目录（可在设置中自定义，开发/生产共用）
    ├── config.env          # 持久化设置（模型 Key、代理、拉取内容类型、自动下载视频等）
    ├── data/               # 本地数据持久化
    │   ├── tweets.db       # SQLite 数据库
    │   ├── auth_state.json # X 登录持久化凭据
    │   └── raw/            # 原始抓取快照备份
    └── articles/           # 自包含单篇推文包 (Page Bundle)
        └── {author}/{tweet_id}/
            ├── index.md    # 推文全文 Markdown 文档（相对引用 images/ 与 videos/）
            ├── images/     # 本地配图
            └── videos/     # 按需下载的本地 MP4 视频
```

### SQLite 数据表结构 (`tweets`)
| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `tweet_id` | `TEXT PRIMARY KEY` | 推文唯一 ID（去重核心键） |
| `author_name` | `TEXT` | 博主昵称 |
| `author_username` | `TEXT` | 博主 Handle（`@screen_name`） |
| `text` | `TEXT` | 完整正文（自动展开 Note Tweet 长文与 X Article 专栏） |
| `created_at` | `TEXT` | 规范化的 ISO-8601 发布时间戳 |
| `is_retweet` / `is_quote` | `INTEGER` | 是否为转推 / 引用推文 |
| `retweeted_text` / `quoted_text` | `TEXT` | 转推或引用的原文内容 |
| `like_count` / `retweet_count` | `INTEGER` | 点赞与转发互动数据 |
| `reply_count` / `view_count` | `INTEGER` | 回复数与浏览曝光量 |
| `urls` / `media_urls` | `TEXT (JSON)` | 提取的外部链接与媒体附件数组 |
| `video_url` / `video_poster` | `TEXT` | 视频直链与封面图 URL |
| `is_note_tweet` / `is_article` | `INTEGER` | 是否为长推文 / X Article 专栏 |
| `source_type` | `TEXT` | 来源隔离标记（`following` / `recommended` / `user` / `list` / `search` / `trends` / `legacy`） |
| `list_id` | `TEXT` | 当 `source_type = 'list'` 时关联的 X 列表 ID |
| `fetched_at` | `TEXT` | 采集入库的 ISO 时间戳 |

---


## 9. 常见问题排查 (FAQ)

### Q1: 抓取时提示 `TimeoutError` 或加载超时？
- **排查步骤**：
  1. 确认代理工具（如 Clash / Surge / MonoProxy）处于运行状态；
  2. 检查 `.env` 中的 `HTTP_PROXY` 是否正确（如 `http://127.0.0.1:8118`）；
  3. 如果代理节点速度较慢，运行时显式增加超时宽容度：`--timeout 90`。

### Q2: 提示「会话失效（被重定向至登录页）」？
- **原因**：X 网页端的 `auth_token` 通常具有数月有效期，但在你在浏览器中主动点击「退出登录」或更改密码时会立即失效。
- **解决**：在日常 Chrome 中重新复制最新的 `auth_token` 与 `ct0` 替换 `.env` 中的对应值即可。

### Q3: 为什么抓取到的推文中没有看到推广广告？
- **设计特性**：系统在解析 GraphQL 响应时，已自动基于 `entryId` 特征将带有 `promoted-tweet` 的广告全部剥离，仅保留你关注的博主的真实内容。

---

## 10. 发版流程 (Release Process)

本仓库已关闭 GitHub Actions 远程 CI/CD，统一采用**本地门禁验收 → 本地双平台构建 → 本地 `gh release` 发版**流程。

### 标准流程

1. **确认六道门禁本地全绿**：`pnpm verify`（含 `lint`、`test`、`tsc --noEmit`、`build`、真实 Electron E2E `test:electron` 与打包 `smoke`）；
2. **本地双平台构建**：执行 `pnpm package:all`，在 `release/` 产出：
   - macOS (Apple Silicon)：`release/Xtract-<版本>-arm64.dmg`
   - Windows (x64)：`release/Xtract-Setup-<版本>.exe`
3. **验证本地打包产物**：执行 `pnpm smoke` 确认 `release/mac-arm64/Xtract.app` 打包态 4/4 通过；
4. **打 tag 并通过 GitHub CLI 本地发版**：
   ```bash
   git tag v<版本>
   git push origin main v<版本>
   gh release create v<版本> \
     release/Xtract-<版本>-arm64.dmg \
     release/Xtract-Setup-<版本>.exe \
     --title "v<版本>" \
     --notes-file docs/archive/v<版本>/release-v<版本>.md
   ```
5. **人工验收**：
   - macOS：安装 DMG → 设置页「从 Chrome 读取登录态」→「创建命令行快捷方式」→ 新终端执行 `xtract list`；
   - Windows：安装 Setup → 设置页「手动填入 Cookie」→「创建命令行快捷方式」→ 新开 PowerShell 执行 `xtract list`（验证 shim 与用户 PATH 注册表生效）。

### 本地打包命令

| 命令 | 产物 |
| :--- | :--- |
| `pnpm package:clean` | 清理历史打包目录 `release/` 并汇报释放体积（跨平台） |
| `pnpm package:mac` | 仅 macOS：`release/Xtract-<版本>-arm64.dmg` |
| `pnpm package:win` | 仅 Windows：`release/Xtract-Setup-<版本>.exe` |
| `pnpm package:all` | 双平台一次出齐（产物同上两个） |
| `pnpm package:dir` | macOS 目录包（免安装器，`pnpm verify` 门禁内部使用） |

- 所有打包命令均会自动前置执行 `pnpm package:clean`（[scripts/clean-release.ts](../scripts/clean-release.ts)）清空旧的 `release/` 产物，防止历史版本 DMG/EXE 堆积占用磁盘空间；
- `package:mac` / `package:win` / `package:all` 会自动先执行 `pnpm build`（vite 产物 + Electron 主进程/预加载编译）再调用 electron-builder；
- 平台与架构以 `electron-builder.yml` 的 target 配置为准（mac=arm64 DMG、win=x64 NSIS），**组合命令不要再传 `--x64/--arm64`**——CLI 的 arch 参数与 yml 配置是「并集」而非覆盖，同传会打出多余的 x64 DMG 与无 SQLite prebuild 的 win32-arm64 目标；
- 本地打出的 Windows exe 与双平台打包规格一致，在 macOS 上完成构建后由 Windows 真机做人工安装验收。

### 关键配置备忘

- **双平台产物同源于 `win-unpacked/` 与 `mac-arm64/Xtract.app/`**，打包 smoke 对本机目录的可执行文件做真实启动验证；
- **`npmRebuild` 必须为 `false`**：better-sqlite3 v13 自带全平台 prebuilds，开启会触发 node-gyp 交叉编译并失败；
- **Windows 产物必须显式 `--x64`**：mac 上 cross-build 默认取宿主架构 arm64，而 prebuilds 没有 win32-arm64；
- **macOS 图标用 `.icns`、Windows 由 `build/icon.png`（≥256px）自动转换 `.ico`**；
- 未代码签名：mac Gatekeeper「右键 → 打开」，Windows SmartScreen「更多信息 → 仍要运行」，安装文档需说明。
