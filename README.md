# 🗞️ Xtract - X (Twitter) Intelligence Radar & AI Digest

[![Version](https://img.shields.io/badge/version-0.2.6-informational.svg)](docs/prd/README.md)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue.svg)](https://www.typescriptlang.org/)
[![Electron](https://img.shields.io/badge/Electron-42-47848F.svg)](https://www.electronjs.org/)
[![Vitest](https://img.shields.io/badge/Tested%20with-Vitest-yellow.svg)](https://vitest.dev/)

> **基于纯 HTTP SSR 秒级直取 + Electron 内置隐藏窗口无损网络流拦截 + SQLite 本地增量去重 + 沉浸式长文/离线视频工作台 + 预置 7 大模型统一驱动底座的个人 X 情报雷达与离线归档系统。**

---

## 这是什么

传统的 Twitter 爬虫依赖逆向库（`twikit` 之类），而 X 官方每次重构前端打包命名就会让它们暴毙。Xtract 反过来做：**单推 / X Article 直接通过纯 HTTP SSR 秒级直取（零弹窗、零浏览器），时间线则通过 Electron 内置隐藏窗口在协议层监听 X 官方前端的 SSR 与 GraphQL 响应**。只要你能用浏览器刷推，抓取就一定能用。

同一套代码提供两种运行形态：

- **桌面工作台**（Electron）：无参启动即唤出「XTRACT 情报工作台」——五维情报源切换（关注流 / 推荐流 / 博主追踪 / X 列表 / 全网搜索）、单行类型筛选与四维排序、可拖拽调宽/一键折叠侧栏的沉浸阅读（完整 CommonMark + GFM 表格、围栏代码块一键复制与嵌套列表）、视频流式在线播放与本地离线下载；
- **Headless CLI**：带参启动，stdout 输出标准 JSON，可直接接入终端管道与下游 Agent。

| 情报工作台 | 设置中心 |
| :---: | :---: |
| ![XTRACT 情报工作台](docs/assets/workbench.png) | ![设置中心](docs/assets/settings.png) |

| 能力 | 说明 |
| :--- | :--- |
| **零弹窗抗脆弱抓取** | 单推纯 HTTP SSR ~1s 同步；时间线复用 Electron 内置隐藏窗口（零外部弹窗），全面兼容 X `x-web` 新版载荷 |
| **五维情报源** | 关注流 / 推荐流 (For You) / 博主追踪 / X 列表 / 全网搜索，协议级与存储级严格隔离互不串台 |
| **高信噪比筛选与排序** | 点赞门槛 + 拉取内容类型多选（默认仅抓 X Article）+ 侧栏单行类型筛选（专栏/长推/短推）与四维排序（发布/抓取/点赞/浏览） |
| **采集与资产解耦** | 推文先落 SQLite 主键去重，再按需离线归档、导出至 Obsidian/NotebookLM 或供下游 Agent 消费 |
| **完整 GFM 沉浸阅读** | 详情页完整支持 GFM 表格、围栏代码块（语言角标 + 一键复制）、嵌套列表与任务清单；侧栏支持 `280–560px` 拖拽调宽（双击复位）与一键/`⌘\` 隐藏（正文自动扩宽至 `860px`），切换文章自动回顶 |
| **自包含归档与本地视频** | 导出为 `articles/{作者}/{推文ID}/index.md` + `images/` + `videos/`，支持按需流式下载 MP4 与 `xtract-media://` 离线秒播 |
| **预置 7 大模型底座** | 内置 Gemini / OpenAI / DeepSeek / 千问 / 智谱 / MiniMax / Kimi 统一驱动与设置页配置（双轨认证：API-Key / 账号订阅免 Key），为后续 AI 能力提供统一基建 |

---

## 下载安装（推荐）

从 [GitHub Releases](https://github.com/monkeychen/xtract/releases/latest) 下载对应平台的安装包：

| 平台 | 产物 | 说明 |
| :--- | :--- | :--- |
| macOS (Apple Silicon) | `Xtract-x.x.x-arm64.dmg` | 首次打开若被 Gatekeeper 拦截：右键 → 打开 |
| Windows x64 | `Xtract-Setup-x.x.x.exe` | 无代码签名，SmartScreen 拦截时点「更多信息 → 仍要运行」 |

安装后：打开应用 → ⚙️ 设置 → 「从 Chrome 读取登录态」（macOS）配置凭据 → 「命令行」区一键创建 `xtract` 命令。完整说明见下方「安装后用户」章节。

> 平台能力差异：浏览器登录态导入仅支持 macOS；Windows 用户请用设置里的「手动填入 Cookie」。Windows 支持随 v0.1.0 首发，安装/快捷方式链路欢迎反馈问题。

---

## 5 分钟快速开始（开发者）

**前置**：Node.js ≥ 22、已安装 Chrome、本地可用的网络代理（抓取 X 必需）。

```bash
git clone https://github.com/monkeychen/xtract.git
cd xtract
pnpm install
pnpm exec playwright install chromium
```

### 1. 配置凭据

复制 `.env.example` 为 `.env`，最少需要三项：

```bash
# X 会话凭据（在浏览器登录 X 后，从 x.com 的 cookie 中取 auth_token 与 ct0）
X_AUTH_TOKEN=your_auth_token
X_CT0=your_ct0

# 网络代理（抓取 X 的前提）
HTTP_PROXY=http://127.0.0.1:7890

# 大模型（二选一：API Key 或账号订阅通道）
LLM_PROVIDER=gemini
LLM_API_KEY=your_api_key
```

也可以不碰 `.env`，直接 `pnpm dev` 后在设置抽屉里配置；macOS 用户可在设置中心点击「从 Chrome 读取登录态」一键导入日常浏览器中的既有会话，**无需用开发者工具手动查 Token**（Windows 用户可在设置中手动填入 `auth_token` / `ct0`）。

完整的凭据说明、各模型厂商端点解析规则（`XXXX_BASE_URL`）与免 Key 账号通道用法，见 [docs/configuration.md](docs/configuration.md)。

### 2. 跑起来

```bash
pnpm dev          # 启动桌面工作台
pnpm dev:cli -- --help   # 查看全部命令行选项
```

> **装的是 DMG 而不是源码？** 见下方「命令行」章节——安装后无需 pnpm，
> 直接执行应用二进制即可：`/Applications/Xtract.app/Contents/MacOS/Xtract --help`。

---

## 命令行（CLI）

Xtract 的桌面应用与命令行是**同一个程序**：

- **不带参数**启动 → 打开情报工作台窗口
- **带参数**启动 → 进入命令行模式，stdout 输出纯 JSON（加 `--json`）

### 安装后用户（无 pnpm / Node）

DMG 安装后即可直接使用，**不需要安装任何开发工具**。

**推荐方式**：打开应用 → ⚙️ 设置 → 「命令行」→ 点击**创建命令行快捷方式**。一键在 `~/bin` 下创建 `xtract` 命令并自动配置 PATH，新开终端即可使用。Windows 安装版同样支持（`~/bin/xtract.cmd` + 用户 PATH）。

也可以直接用完整路径执行：

```bash
# 先打开「终端」，再执行（下面两行按需替换为你的实际安装路径）
XT="/Applications/Xtract.app/Contents/MacOS/Xtract"

"$XT" --help            # 查看全部命令
"$XT" --version         # 查看版本
"$XT" list -n 20        # 检索本地已抓推文
```

### 开发者（源码运行）

```bash
pnpm dev:cli -- --help
```

### 速查表（v0.2.0 单层动词体系）

下表 `XT` 代表 `xtract`（安装用户快捷方式）或 `pnpm dev:cli --`（开发者）。所有命令均支持 `--json` 输出统一信封 `{ "ok": true, "data": ... }`。

| 目的 | 命令 |
| :--- | :--- |
| 验证会话连通性 | `XT auth` |
| 采集关注流（仅入库） | `XT fetch --following -n 20` |
| 采集推荐流 (For You) | `XT fetch --recommended -n 20` |
| 采集某博主全部推文 | `XT fetch --user karpathy --all-tweets -n 20` |
| 采集指定 X 列表 | `XT fetch --list 2100985900734062922 -n 20` |
| 关键词全网搜索采集 | `XT fetch --search "AI Agent" --sort top --min-likes 50 --all-tweets` |
| 查看单篇推文（默认保存本地） | `XT view <推文ID或URL> [-o <路径>] [--videos] [--replies]` |
| 单篇/批量静默下载归档 | `XT download <ID1> <URL2> [-o <目录>] [--videos]` |
| 批量导出已收藏（独立/合并双模式） | `XT export --bookmarked [--mode separate\|merged] -o <目录>` |
| 离线检索本地推文 / 已收藏精简目录 | `XT list -n 50 --bookmarked --brief --json` |
| 收藏 / 取消收藏 | `XT bookmark <ID1> <ID2> [--remove]` |
| 级联删除（先预览再执行） | `XT delete --older-than 30d --only-short --dry-run` |
| 导入 X 登录态 | 桌面端「设置 → X 账号 → 从 Chrome 读取登录态」 |

CLI 输出的提示里会直接打印当前可用的完整命令，复制即可执行。
全部参数、示例与工作流场景见 **[docs/cli-reference.md](docs/cli-reference.md)**。

---

## 数据落在哪

默认统一存储在 `~/Documents/Xtract/`（可在设置中自定义存储根目录，开发态与安装版共享同一数据目录）：

```
~/Documents/Xtract/
├── config.env           # 持久化设置（模型 Key、代理、内容类型与自动下载偏好）
├── data/
│   ├── tweets.db        # SQLite 主库，tweet_id 主键增量去重
│   ├── auth_state.json  # X 会话状态（可选）
│   └── raw/             # 原始 GraphQL 快照备份，便于事后回溯
├── articles/
│   └── {作者}/{推文ID}/ # 自包含 Page Bundle：index.md + images/ + videos/
```

目录规范、表结构与级联删除语义见 [docs/operations.md](docs/operations.md)。

---

## 文档索引

| 文档 | 内容 |
| :--- | :--- |
| [docs/cli-reference.md](docs/cli-reference.md) | CLI 完整命令手册、参数详解、典型工作流 |
| [docs/configuration.md](docs/configuration.md) | X 凭据、代理、多模型端点与双轨认证配置 |
| [docs/operations.md](docs/operations.md) | 定时任务配置（cron / launchd）、存储架构、FAQ |
| [docs/architecture.md](docs/architecture.md) | 系统总体架构：分层拓扑、端到端数据流时序、技术选型 |
| [docs/detailed_design.md](docs/detailed_design.md) | 详细设计：接口契约、防抖状态机、免 Token 会话捕获、模型端点字典 |
| [docs/vibe-coding-log.md](docs/vibe-coding-log.md) | 开发演进复盘与真实踩坑记录 |
| [docs/design-system.md](docs/design-system.md) | 暖色编辑杂志风 UI 设计系统（可移植到其他项目） |
| [docs/prd/](docs/prd/) | 版本化产品需求与归档索引（最新 v0.2.6） |

参与开发前，请先阅读 [CLAUDE.md](CLAUDE.md)（工程宪法与 AI 协同基线）。

---

## 开发与质量门禁

```bash
pnpm verify          # 一键门禁：lint + test + tsc + build + 真实 Electron E2E + 打包 smoke + 自动清理临时产物
```

门禁明细：

```bash
pnpm lint            # 代码风格门禁
pnpm test            # 单元 + 集成 + CLI E2E + UI 契约 E2E（37 个文件 / 476 项）
npx tsc --noEmit     # 静态类型门禁
pnpm build           # 生产构建门禁（vite + Electron 主进程/预加载编译）
pnpm test:electron   # 真实 Electron 全栈 GUI E2E（零 xtractAPI mock，5 条真实 SQLite/磁盘闭环）
pnpm package:dir && pnpm smoke && pnpm package:clean  # 打包门禁：验证 GUI/CLI 三种启动形态后自动清理临时目录
```

本地双平台构建（无远程 CI/CD，发版流程见 [docs/operations.md](docs/operations.md#10-发版流程-release-process)）：

```bash
pnpm package:all     # 产出 release/Xtract-<版本>-arm64.dmg 与 release/Xtract-Setup-<版本>.exe
```

全部门禁全绿方可交付。当前覆盖 **481 项自动化用例**（38 个测试文件），含 **5 条真实 Electron 进程全栈 E2E**、**27 条 Renderer UI 契约 E2E** 与 **10 条 v0.2.0 CLI E2E 流程**。

---

## License

[Apache-2.0](LICENSE)。欢迎自由使用、分发与修改；商业使用与二次开发请保留原作者版权声明及免责声明。
