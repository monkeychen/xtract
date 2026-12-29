---
doc: PRD
product: v0.2.2
milestone: -
date: 2026-12-29
status: approved
---

# Xtract PRD - v0.2.2（僵尸能力下线、工程短板补齐、核心模块拆分与真实 Electron E2E）

> **版本标识**：v0.2.2（架构治理与质量加固版本）  
> **状态**：✅ 已评审通过（Approved）  
> **前置版本**：[PRD-v0.2.0.md](../archive/v0.2.0/PRD-v0.2.0.md) / [release-v0.2.1.md](../archive/v0.2.1/release-v0.2.1.md)  
> **版本性质**：清理已下线的「AI 研报 / 全网热搜」死代码（保留底层 LLM 与设置页基础配置）、补齐 CLI 可观测性与测试/CI 短板、按真实痛点拆分核心大文件，并落地真正运行在 Electron 进程上的端到端测试。

---

## 1. 背景与目标

在 `v0.2.0` CLI 架构重构与 `v0.2.1` 紧急适配 `x-web` 改版后，项目主链路已稳定，但在源码深度审计中暴露出 4 类亟待治理的结构性债务：

1. **已下线功能的死代码与宣传割裂**：「AI 研报」与「全网热搜」在 GUI 和 CLI 中均已无入口，但 `ReportsView.tsx`、`TrendsView.tsx`、`ThinkingBlock.tsx`、`summarizer.ts`、3 个 IPC 通道与多处流水线/解析代码仍留在仓库中，且 `README.md` 仍将其作为主卖点宣传。
2. **工程质量存在隐性缺口**：`view --json` 在线补抓失败降级返回本地旧预览时仍返回 `ok: true` 且无错误标识；`tests/known-defects.test.ts` 中存在不测生产代码的恒真断言；仓库缺少面向 Push/PR 的自动化 CI 门禁。
3. **核心模块职责过重且存在重复实现**：`storage/index.ts`（1,667 行）同时承载迁移、SQLite CRUD、单篇导出、合并导出与级联删除，且两种导出模式存在大段重复的媒体下载与落盘逻辑；`parser.ts`（1,314 行）与 `client/index.ts`（2,117 行）体量偏大，影响高频适配 X 改版时的定位与回归效率。
4. **GUI 端到端测试停留在 Mock IPC 契约层**：现有 `tests/gui-workbench.e2e.test.ts` 通过 Vite + Headless Chrome 注入假 `window.xtractAPI` 运行，未能验证真实的 Electron 主进程 ↔ Preload `contextBridge` ↔ `ipcMain` ↔ SQLite ↔ 本地文件系统闭环。

**本版目标**：在不引入任何功能回归的前提下，完成**业务瘦身、短板补齐、架构解耦、真机级 Electron E2E 护栏建立**，为后续重新引入新一代 AI 能力打下干净、可信的工程底座。

---

## 2. 用户故事

- **US1（产品边界清晰、文档诚实）**：作为 Xtract 用户，我希望文档与代码能力一致，不再被已下线的“全网热搜 / AI 早报”误导；同时设置页的模型配置能力完整保留，方便后续版本平滑接入新的 AI 功能。
- **US2（Agent 消费可观测、不静默误导）**：作为通过 CLI/Skill 调用 Xtract 的自动化用户，当 `xtract view <id> --json` 补抓线上全文失败并降级返回本地缓存时，我希望 JSON 明确告知 `stale: true` 与 `sync_error`，避免下游把残缺旧摘要当完整全文处理。
- **US3（高内聚、低摩擦维护）**：作为项目开发者，我希望 `storage`、`parser`、`client` 按真实职责与变更频率解耦，消除导出逻辑重复，使后续适配 X 改版或扩展导出格式时改动面小、单元测试精准。
- **US4（真正可信的桌面端回归保护）**：作为产品负责人，我希望有一套真正启动 Electron 进程、读写隔离 SQLite 与真实磁盘的自动化 GUI E2E 测试，确保任何主进程、Preload 或存储重构都不会在打包或桌面运行态悄悄崩坏。

---

## 3. 功能需求与验收标准 (F & AC)

> 功能编号全局连续，接续 `v0.2.0`（F15–F22）。

### F23：下线「AI 研报 / 全网热搜」业务代码，保留底层 LLM 与设置页基础能力
彻底移除与具体「研报 / 热搜」业务绑定的前端孤儿视图、后端流水线、IPC 通道与无用解析代码，同时完整保留通用 LLM 驱动层与设置中心模型配置能力。

- **AC23.1（删除研报与热搜业务死代码）**：
  - 删除无引用的前端视图与组件：`src/renderer/src/views/ReportsView.tsx`、`src/renderer/src/views/TrendsView.tsx`、`src/renderer/src/components/ThinkingBlock.tsx`；
  - 删除 `src/main/pipeline/summarizer.ts`；
  - 移除 `Pipeline` 中的 `generateReport`、`showTrends`、`runTrendsDigest`、`runDaily` 及相关专有类型；
  - 移除 `XClient.fetchExploreTrends`、`parser.parseTrendsFromGraphQL`、`cli/format.formatTrendsTable`；
  - 移除 `Storage` 中的 `getUnsummarizedTweets`、`getCachedTrends`、`saveCachedTrends`（新库不再创建 `trends_cache` 表；对存量用户 SQLite 库不执行破坏性 `DROP TABLE`，且 `source_type` 类型定义兼容读取历史 `'trends'` 记录）；
  - 移除 Preload / IPC / Renderer API 中的 `TRENDS_FETCH`、`TRENDS_DIGEST`、`DIGEST_DAILY` 通道与调用封装，清理 `src/renderer/src/types.ts` 中已废弃的 `MOCK_REPORTS`、`MOCK_TRENDS`、`ReportItem`、`ActiveTab`、`ReportJumpAction` 及 `src/main/types.ts` 中的 `TrendTopic`；
  - 移除 `Config.ensureDirs()` 对空 `reports/` 目录的主动创建（不删除已有用户磁盘文件，且若设置页或既有配置接口无需暴露 `reportsDir` 则一并精简，保留用户既有 `storageRoot` 目录安全）。
- **AC23.2（完整保留通用 LLM 底座与设置页配置）**：
  - `src/main/llm/index.ts`（7 大模型提供商配置、双轨认证、思考链参数映射、SSE 流式接口与工厂方法）完整保留且对外契约不变；
  - `Config` 中全部 `LLM_*` 配置项读写与持久化完整保留；
  - `SettingsDrawer.tsx` 中的模型提供商、认证模式、模型名、API Key、深度思考开关与强度配置完整保留且可正常读取与保存；
  - `tests/llm.test.ts` 中覆盖通用 LLM 驱动工厂与推理参数映射的单元测试全部保留并 100% 通过（仅移除依赖已删除 `Summarizer` 的用例）。
- **AC23.3（文档诚实对齐）**：
  - 更新 `README.md`、`docs/architecture.md`（同步至 `v0.2.2` 真实分层与模块路径）、`docs/detailed_design.md`、`docs/operations.md`、`GEMINI.md`；
  - 移除已下线的「全网热搜雷达 / AI 每日早报 / 趋势研报」能力宣称，准确表述当前核心定位与保留的通用 LLM 配置底座。

### F24：补齐关键工程短板（CLI 可观测性、测试真实性、CI 门禁）
消除静默降级盲区、清理假断言测试并补齐日常持续集成门禁。

- **AC24.1（`view --json` 降级可观测性）**：
  - 当 `xtract view <id|url> --json` 命中本地已有记录、触发在线补抓且补抓失败并降级使用本地缓存时，stdout JSON 返回 `ok: true` 且 `data` 中包含 `stale: true` 与 `sync_error: "<可读错误信息>"`；
  - 当无需补抓或在线补抓成功时，`data` 中返回 `stale: false` 与 `sync_error: null`；
  - 文本模式保持 stderr 错误提示，并明确提示当前输出为本地缓存内容；
  - 补全对应单元与 CLI 命令测试，覆盖「补抓成功 / 无需补抓 / 补抓失败降级 / 本地无记录彻底失败」4 种路径。
- **AC24.2（清除剧场式假断言，补齐真实回归测试）**：
  - 审查并重构 `tests/known-defects.test.ts`，彻底删除不调用生产代码的恒真断言（原缺陷 2/3/4-7）；
  - 将其改写为直接测试真实导出路径派生逻辑、数据源切换状态重置纯函数与作者目录兜底逻辑的有效测试，确保破坏对应生产代码时断言必红。
- **AC24.3（PR / Push 自动化 CI 与构建告警清理）**：
  - 新增 `.github/workflows/ci.yml`，在 `push`（`main`）与 `pull_request` 事件自动在 `macos-latest` 与 `windows-latest` 执行 `pnpm lint`、`pnpm test`、`npx tsc --noEmit`、`pnpm build`；
  - 修复 `vitest.config.ts` 中使用 `__dirname` 触发的 Vite native configLoader 告警（改用 `import.meta.dirname`）。

### F25：核心大文件按真实痛点模块化拆分（零行为回归）
按「消除重复代码 → 隔离高频变动域 → 降低单文件认知负担」顺序拆分 3 个核心大文件，保持外部调用契约 100% 兼容。

- **AC25.1（优先拆分 `src/main/storage/index.ts` 并消除导出重复）**：
  - 抽出独立的 **Markdown & 媒体导出模块**（如 `src/main/storage/exporter.ts`），将 `exportSingleTweetMarkdown` 与 `exportMergedTweetsMarkdown` 中重复的媒体 URL 收集、图片缓存复用/下载、视频提取/下载与 Markdown 渲染 helper 统一抽取复用；
  - 抽出独立的 **数据库 Schema 与迁移模块**（如 `src/main/storage/migrations.ts`），承接建表与历史数据迁移事务；
  - `src/main/storage/index.ts` 聚焦于 `Storage` 类公开查询/写入/收藏/级联删除编排并委托子模块，对外方法签名、返回值、SQLite 行为与导出文件结构 100% 保持不变；
  - 拆分后 `src/main/storage/index.ts` 行数显著收敛（目标 < 750 行），原有全部存储与导出测试无损通过，并补充抽离后导出辅助函数的直接单元测试。
- **AC25.2（按领域拆分 `src/main/client/parser.ts`）**：
  - 将 `parser.ts` 按领域拆分为内聚子模块（如 `parser-ssr.ts` 负责 HTML SSR 通道解包与多版本兼容、`parser-article.ts` 负责 Draft.js 专栏/嵌入卡片/视频提取、`parser-tweet.ts` 负责单推/时间线/列表解析与内容类型判定）；
  - `src/main/client/parser.ts` 作为统一入口重导出全部既有公开符号，所有现有导入路径零破坏；
  - 全部既有 `xweb-timeline`、`article-embedded-cards`、`content-type-filter`、`client` 测试 100% 通过。
- **AC25.3（按边界拆分 `src/main/client/index.ts`）**：
  - 在移除 `fetchExploreTrends` 后，将 `src/main/client/index.ts` 中的纯逻辑 helper（URL 分类/目标解析/页面状态检测/滚动早停判定）与单推纯 HTTP SSR 直取通道拆分至独立子模块（如 `client-helpers.ts`、`http-ssr.ts`）；
  - `src/main/client/index.ts` 保持所有既有导出与 `XClient` 公开接口不变，所有既有客户端/列表滚动/博主追踪测试 100% 通过。

### F26：真正基于 Electron 运行时的 GUI 端到端测试（Real Electron E2E）
建立启动真实 Electron 桌面应用、穿透真实 Preload 与 `ipcMain`、读写隔离 SQLite 与本地文件系统的自动化端到端测试套件。

- **AC26.1（真实 Electron 启动与完全环境隔离）**：
  - 新增 `tests/electron-gui.e2e.test.ts`，通过 `playwright-core` 的 `_electron.launch` 直接启动编译产物 `dist-electron/main/index.js` 加载生产构建 `dist/renderer/index.html`（无 Vite dev server、无 `window.xtractAPI` mock）；
  - 每次测试使用独立临时 `XTRACT_STORAGE_ROOT` 目录预置 SQLite 数据库与本地素材，绝不触碰用户真实 `~/Documents/Xtract/` 数据；
  - 核查 `src/main/cli/argv.ts` 对 Playwright Electron 驱动附加参数（如 `--remote-debugging-*`、`--inspect*`、`--no-sandbox`、`--user-data-dir` 等）的过滤，确保在真实 Electron E2E 启动时绝不误入 CLI 模式；
  - 测试结束自动优雅退出 Electron 进程并清理临时目录，无僵尸进程残留。
- **AC26.2（覆盖真实跨进程核心用户路径）**：
  至少端到端验证以下 5 条完整真实链路：
  1. **启动与五维数据源/筛选/排序**：窗口正常渲染、顶部不存在「浏览器降级演示模式」横幅；展示预置真实 SQLite 推文；切换关注流/推荐流/博主/列表/全网搜索、内容类型筛选（全部/专栏/长推/短推）与四维排序均命中真实 SQLite 查询并正确刷新列表；
  2. **详情阅读与收藏持久化**：选中推文渲染完整 Markdown 内容与内联媒体；点击收藏星标后右上角全局「★ 收藏」计数实时更新，切换收藏视图可见且直接查询同一 SQLite 文件确认 `is_bookmarked = 1` 已落盘；
  3. **设置中心真实配置持久化**：打开设置抽屉验证真实配置回显（含保留的 LLM 配置项与拉取内容类型）；修改配置并保存后，校验隔离目录下 `config.env` 文件已真实更新，且关闭重开设置抽屉后回显一致；
  4. **批量导出真实落盘（`merged` / `separate`）**：多选预置文章触发批量导出至临时目标目录，验证真实 IPC 执行完成且目标目录实际生成 `index.md` 与对应内容；
  5. **级联删除与收藏保护真实生效**：对非收藏推文执行删除，验证列表条目消失、真实 SQLite 记录删除且关联本地 Page Bundle 目录被物理清理；验证按条件或误删场景下收藏保护机制生效。
- **AC26.3（分层测试体系与全量门禁接入）**：
  - 现有 `tests/gui-workbench.e2e.test.ts` 保留作为细粒度 UI 交互契约测试（明确标注其为 Renderer UI Contract E2E，覆盖需模拟外部 X 网络响应的抓取/视频下载流转场景），与新的 `tests/electron-gui.e2e.test.ts`（真实 Electron 全栈 E2E）形成清晰互补；
  - 提供明确的一键运行脚本（如 `pnpm test:electron`）并将真实 Electron E2E 接入本地 `pnpm verify` 质量门禁（执行顺序位于 `pnpm build` 之后、打包 `smoke` 之前）；
  - 最终交付前全量通过 `pnpm verify`（含 `lint`、全部单测/集成/UI 契约 E2E、`tsc --noEmit`、`build`、真实 Electron E2E、`package:dir`、`smoke`），0 Failed。

---

## 4. 里程碑划分

| 里程碑 | 目标 | 覆盖 F / AC | 涉及前端 UI | 涉及外部系统 / 接口 |
| :--- | :--- | :--- | :---: | :--- |
| **M1** | 下线「AI 研报 / 全网热搜」业务代码（保留底层 LLM 与设置页配置）并同步对齐全部文档 | F23（AC23.1–AC23.3） | 否（仅删除孤儿未挂载视图，不改动现存工作台与设置页 UI，无需 prototype） | 否（纯仓内代码与文档清理，含单元/IPC/CLI 回归） |
| **M2** | 补齐关键工程短板：`view --json` 降级可观测性、清除假断言并补实测试、补齐 Push/PR CI 与 Vitest 告警清理 | F24（AC24.1–AC24.3） | 否（纯 CLI、测试与 CI 工程基建，无需 prototype） | 是（CLI 子进程输出契约与 GitHub Actions CI 配置） |
| **M3** | 核心大文件按痛点拆分与去重：`storage`（导出器 + 迁移）→ `parser`（按领域）→ `client`（helper + HTTP SSR） | F25（AC25.1–AC25.3） | 否（纯主进程模块重构，对外接口零变更，无需 prototype） | 否（SQLite / 本地文件系统单元测试与全量回归） |
| **M4** | 落地真实 Electron GUI E2E 测试套件，补齐真机全链路回归并跑通升级版 `pnpm verify` 全量门禁 | F26（AC26.1–AC26.3） | 否（不修改业务 UI，构建真实 Electron E2E 测试基础设施，无需 prototype） | 是（真实 Electron 进程、Preload IPC、SQLite、`xtract-media://` 与文件系统） |

---

## 5. 非目标 (Out of Scope)

为防止范围蔓延，以下内容明确不纳入 `v0.2.2`：
- **不新增任何新的 AI 功能入口**：仅保留 `src/main/llm/` 与设置页模型配置，不提前实现摘要/对话/标签等新 AI 特性；
- **不改动桌面工作台视觉与交互设计**：不重做 StudioView 或 SettingsDrawer 样式；
- **真实 Electron E2E 不依赖实时联网抓取 X**：所有 Electron E2E 用例均基于隔离临时目录与预置真实 SQLite 数据运行，确保离线、可重复、零风控风险；
- **不删除用户磁盘中已有的历史 `reports/` 文件**：升级后不破坏用户原有目录中的任何旧研报文件；
- **不做无痛点的大规模前端重构**：本版聚焦已识别的高风险后端大文件（`storage`、`parser`、`client`），不对稳定运行的 `useStudioData.ts` / `ipc/index.ts` 做非必要拆改。
