# Xtract 工程宪法与 AI 协同基线 (Project Constitution)

## 1. 项目定位与终极目标
Xtract 是一款面向专业技术人员与创作者的高信噪比 X (Twitter) 实时情报雷达与本地离线归档系统（内置 7 大模型通用驱动与设置中心配置底座）。
项目采用 **纯 Node.js / Electron（TypeScript）工业级单运行时架构**，实现 **GUI 桌面工作台 + Headless CLI 同一二进制双模运行**：
- **无参启动**：呼出跨平台原生桌面工作台（聚焦于 XTRACT 情报工作台，五维情报聚合、侧栏类型筛选与四维排序、长文沉浸式阅读、离线视频流式播放与设置中心）；
- **带参启动**：命中命令行白名单时直接进入 Headless CLI，stdout 输出标准 JSON，stderr 输出诊断进度，支持终端与下游 Agent 管道组合。

---

## 2. 规范化文档体系与路由矩阵 (Documentation Matrix)
本项目实行**各司其职的文档分工体系**。AI 与开发者进行功能设计、开发或重构前，必须按图索骥查询对应权威文档：

| 关注维度 | 权威文档 | 核心职责 |
| :--- | :--- | :--- |
| **产品需求与业务规格** | [`docs/prd/`](file:///Users/chenzhian/workspace/ai/xtract/docs/prd/README.md) | 版本策略与索引 (README)、各版本 `PRD-vx.y.z.md` 与历史规格快照 |
| **里程碑技术设计 (Spec)** | [`docs/spec/`](file:///Users/chenzhian/workspace/ai/xtract/docs/spec/) | 每个里程碑的详细技术设计 `spec-vx.y.z-m<n>.md`、测试清单、Task 拆分与验收记录 |
| **系统总体架构 (HLD)** | [`docs/architecture.md`](file:///Users/chenzhian/workspace/ai/xtract/docs/architecture.md) | 系统分层、数据流向、IPC 通信契约、安全隔离模型与容灾机制 |
| **核心机制与详细设计 (LLD)** | [`docs/detailed_design.md`](file:///Users/chenzhian/workspace/ai/xtract/docs/detailed_design.md) | 抓取早停过滤、视频代理穿透、追评受控、级联删除、7大主流模型端点规范 |
| **研发日志与踩坑复盘** | [`docs/vibe-coding-log.md`](file:///Users/chenzhian/workspace/ai/xtract/docs/vibe-coding-log.md) | 历史攻坚踩坑记录、技术权衡理由与设计复盘 |
| **外部用户手册** | [`README.md`](file:///Users/chenzhian/workspace/ai/xtract/README.md) | 项目总览、5 分钟快速开始、CLI 速查表与文档索引（保持精简，细节一律下沉到下方 docs/） |
| **CLI 命令与工作流** | [`docs/cli-reference.md`](file:///Users/chenzhian/workspace/ai/xtract/docs/cli-reference.md) | 全部命令行参数详解、用法示例与典型工作流场景 |
| **凭据与模型配置** | [`docs/configuration.md`](file:///Users/chenzhian/workspace/ai/xtract/docs/configuration.md) | X 会话凭据、网络代理、7 大模型端点解析规则与双轨认证 |
| **部署与运维** | [`docs/operations.md`](file:///Users/chenzhian/workspace/ai/xtract/docs/operations.md) | 定时任务（cron / launchd）、存储架构与数据目录规范、FAQ |
| **研发流程与交付规约** | `~/.gemini/dev-workflow.md` | 全局 Vibe-Coding 流程（PRD → Spec → 原型 → TDD → 验收 → Release → 归档） |

---

## 3. 不可动摇的技术红线与设计基线 (Immutable Principles)
1. **纯单进程/单运行时架构红线**：
   - 严禁引入外挂 Python 进程、第三方逆向爬虫库或拉起“双重 Chromium”；必须通过单一 Node.js / Electron 运行时与 Playwright 官方网络流嗅探保障极低内存与零维护稳定性。
2. **用户体验最高准则**：
   - 系统承担复杂性，绝不允许白屏卡死、绝不允许无上限死等、绝不允许静默吞没错误（404/风控必须 3 秒内显式提示指引）。
   - **界面克制原则**：界面是操作台，不是说明书。**默认不显示解释性文字**——凡是「说明、补充、注意事项、为何如此」类提示，一律收敛为**标题旁或标签旁的小 `i` 图标**，仅在用户 hover（或 focus / 点击）时浮层展示。
     - 提示不得占据常驻版面、不得撑高卡片、不得与主操作争夺注意力；
     - 一个区块**最多一个** `i` 图标，提示文案须自解释，避免堆砌多段；
     - 例外：**状态类**信息（连接状态、操作结果、错误原因）必须常驻可见，因为它是反馈而非说明；
     - 例外：不可逆或高风险操作（如级联删除）**必须**在确认弹窗内以正文陈述影响，不能藏进 hover。
3. **约束先行与真实探针准则**：
   - 严禁脱离实际凭空编造 DOM/GraphQL 结构；涉及复杂网络嗅探时，探针先行（Probing First）；严禁硬编码不存在的假用户或假数据。
4. **测试驱动开发 (TDD) 与全量自动化 E2E 交付红线**：
   - **编码一律 TDD**：开发任何新功能或逻辑变更前，严禁先写业务代码；必须先根据 Spec/PRD 编写测试用例（单元/集成），运行验证红灯失败后，再编写最小业务实现转绿，最后重构优化（Red-Green-Refactor 循环）；
   - **端到端 (E2E) 必须覆盖**：凡涉及跨进程 IPC 契约、GUI 桌面工作台核心交互、CLI 管道链路或复杂级联操作，必须在 `tests/gui-workbench.e2e.test.ts` 或 `tests/e2e.test.ts` 中补充或更新自动化端到端测试用例；
   - **自动化无人工介入**：所有测试必须通过 `pnpm test` 一键全自动执行（0 Failed），严禁依赖手动点按测试。
5. **Git 与安全红线**：
   - Commit Message 必须采用英文动词前缀（`feat:`, `fix:`, `refactor:`, `docs:`, `test:`）；
   - **严禁自动执行 `git push`**（必须等待用户明确指令）；
   - 密钥、Token 与本地会话凭据绝不入代码仓库。

---

## 4. 目录结构与数据物理映射
```
xtract/
├── README.md               # 外部用户说明书与快速上手
├── dev-workflow.md         # 研发流程与门禁规范
├── docs/                   # 架构、详细设计、用户文档、产品版本库与复盘沉淀
│   ├── prd/                # 版本化 PRD 体系 (README 索引, PRD-vx.y.z.md)
│   ├── spec/               # 活跃里程碑技术设计 (spec-vx.y.z-m<n>.md)
│   ├── release/            # 版本交付记录 (release-vx.y.z.md)
│   ├── archive/            # 已交付版本整组归档 (archive/vx.y.z/)
│   ├── architecture.md     # 高层架构 (HLD)
│   ├── detailed_design.md  # 详细设计 (LLD)
│   ├── cli-reference.md    # CLI 完整命令手册与工作流场景
│   ├── configuration.md    # 凭据、代理与多模型端点配置
│   ├── operations.md       # 定时任务、存储架构与 FAQ
│   └── vibe-coding-log.md  # 研发踩坑与复盘日志
├── src/
│   ├── main/               # Electron 主进程 & CLI 核心引擎 (cli/client/storage/llm/pipeline)
│   │   ├── cli/            # v0.2.0 单层动词 CLI（index/argv/output/format/commands/*）
│   │   └── auth/           # X 凭证导入：chrome-cookie 纯解密层 + 浏览器登录态编排层
│   ├── preload/            # 安全隔离桥梁 (ContextBridge)
│   └── renderer/           # GUI 工作台前端 (React 19 + 手写 CSS 设计令牌，无 UI 框架)
│       └── src/views/studio/  # 工作台模块：logic/formatters/useStudioData + 6 个展示组件
└── ~/Documents/Xtract/     # 用户数据存储根目录 (可在设置中自定义，开发/生产统一)
    ├── config.env          # 持久化环境变量与设置配置 (模型 Key、代理、思考链等)
    ├── data/               # 本地数据持久化与缓存 (tweets.db, auth_state.json, browser_profile)
    └── articles/           # 单推自包含 Page Bundle ({author}/{tweet_id}/index.md)
```

---

## 5. 核心运行命令、六道质量交付门禁与本地发版

### 常用运行命令
- 依赖安装：`pnpm install`
- 启动 GUI 桌面应用（开发态）：`pnpm dev`
- 运行 Headless CLI 命令（开发态，v0.2.0 单层动词体系）：`pnpm dev:cli -- <command> [options]`
  - 检查认证：`pnpm dev:cli -- auth [--json]`
  - 五维采集：`pnpm dev:cli -- fetch --following|--recommended|--user <h>|--list <id>|--search <q> [-n 20] [--all-tweets]`
  - 查看单篇（默认保存本地）：`pnpm dev:cli -- view <tweetId|url> [-o <path>] [--videos] [--replies] [--no-save]`
  - 单篇/批量下载归档：`pnpm dev:cli -- download <tweetId|url>... [-o <dir>] [--videos] [--replies]`
  - 统一批量导出：`pnpm dev:cli -- export [ids...|--bookmarked|--user <h>] [--mode separate|merged] [-o <dir>]`
  - 检索本地推文：`pnpm dev:cli -- list [-n 20] [--bookmarked] [--brief] [--query <kw>] [--json]`
  - 收藏管理：`pnpm dev:cli -- bookmark <tweetId|url>... [--remove]`
  - 级联删除：`pnpm dev:cli -- delete [ids...|--user <h>|--older-than 30d] [--dry-run] [-y]`
- 本地打包（自动前置 `pnpm package:clean` 清理历史 `release/` 产物）：`pnpm package:mac` / `pnpm package:win` / `pnpm package:all`

### 本地构建与发版约定（无远程 CI/CD）
- **本仓库已关闭 GitHub Actions 远程 CI/CD**，不再依赖 push/tag 触发远端自动构建或发版；
- **统一走本地发版链路**（完整步骤见 [`docs/operations.md`](docs/operations.md#10-发版流程-release-process)）：
  1. 本地跑通 `pnpm verify`（六道门禁 100% 绿灯）；
  2. 本地双平台打包 `pnpm package:all`（产出 `release/Xtract-<版本>-arm64.dmg` 与 `release/Xtract-Setup-<版本>.exe`）并用 `pnpm smoke` 复核；
  3. 用户明确指令后再执行 `git push` 与本地 `gh release create v<版本>` 上传安装包。

### 六道质量验收门禁 (交付必须 100% 通过)
每一次迭代交付前，必须主动在本地全量跑通六道门禁。**统一入口是一条命令**：

```bash
pnpm verify     # 依次执行：pnpm lint && pnpm test && tsc --noEmit && pnpm build && pnpm test:electron && pnpm package:dir && pnpm smoke && pnpm package:clean
```

任一环节失败即中断并返回非零退出码。六道门禁的明细：
1. **代码风格门禁**：`pnpm lint`（ESLint 9 flat config，0 Error）；
2. **测试套件门禁**：`pnpm test`（覆盖存储、网络嗅探、大模型调度、组件逻辑、CLI E2E 与基于本地 Vite+Chrome 的 Renderer UI 契约 E2E，0 Failed）；
3. **静态类型门禁**：`npx tsc --noEmit`（强类型校验，0 Error）；
4. **构建打包门禁**：`pnpm build`（vite 生产构建 + Electron 主进程/预加载编译，0 Error）；
5. **真实 Electron GUI E2E 门禁**：`pnpm test:electron`（启动编译后的真实 Electron 进程 + 生产渲染构建 + 隔离临时 SQLite/磁盘，零 `window.xtractAPI` mock，端到端校验五维切换、收藏持久化、设置写 `config.env`、双模式批量导出落盘与级联删除）；
6. **打包产物 Smoke 门禁**：`pnpm package:dir && pnpm smoke`（对真实 Xtract.app 产物验证三种启动形态：无参 GUI 存活、`--version`/`--help` 输出正确、`list -n 1 --json` 打包态读 SQLite；全部子进程注入隔离临时数据目录，绝不触碰用户真实数据）。

第 6 道门禁存在的原因：CLI/GUI 模式判定依赖 argv 结构，开发态测试全部通过也拦不住「打包后 argv 少一层脚本路径」这类形态差异（历史上真实发生过 dmg 用户完全进不了 CLI 的 P0 缺陷）。

代码风格由 ESLint 门禁强制（与 Prettier 规则互斥已通过 `eslint-config-prettier` 关闭冲突项）。

另提供 `pnpm format` / `pnpm format:check`（Prettier）作为**可选**工具，**不在门禁内**。
存量代码与 Prettier 默认输出差异较大（大量内联 style 的 JSX 会被重排），
首次全量格式化建议单独提交，不要混在功能变更里。
