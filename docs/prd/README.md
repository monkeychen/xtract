# Xtract 产品需求与版本索引 (Product Hub)

> **文档性质**：Xtract 版本化产品需求索引与进度大盘
> **更新时间**：2027-01-01
> **当前版本**：v0.2.6（已交付）

---

## 1. 版本策略

项目采用 **0.x 语义化版本**。当前仍处于个人工具向产品化演进的早期阶段，`0.x` 表示：

- **接口与行为尚未稳定**，仍可能因真实使用反馈调整；
- **不对外部集成提供兼容承诺**；
- 首个稳定公开契约将在 `1.0.0` 确立。

每个版本对应一份 PRD，描述该版本**已交付的完整产品状态**或**规划中的能力边界**。

---

## 2. 版本里程碑

| 版本 | 阶段 | 状态 | 核心范围 | 规格文档 |
| :--- | :--- | :---: | :--- | :--- |
| **v0.1.0** | 个人情报雷达 | ✅ 已交付（已发布 tag） | 双模单运行时、Playwright 协议层拦截、四维情报源、信噪比过滤、SQLite 增量去重、自包含归档、7 大模型调度、桌面工作台与沉浸阅读、19 条 E2E 与 212 项测试 | [`v0.1.0.md`](../archive/v0.1.0/v0.1.0.md) |
| **v0.1.1** | 真机验收修复与双平台发版基建 | ✅ 已交付（已发布 tag） | 快捷方式 shim 化与 `-v` 别名、抓取统计诚实契约、列表滚动按捕获驱动、工作台交互一致性、Windows 安装包与双平台 CI、本地打包命令、314 项测试 | [`v0.1.1.md`](../archive/v0.1.1/v0.1.1.md) |
| **v0.1.2** | 专栏嵌入推文卡片与富化 | ✅ 已交付（已发布 tag） | X Article 专栏内嵌推文卡片与分割线 Draft.js 实体解析、TweetResultsByRestIds 嗅探捕获与文章富化、嵌入推文优雅降级与入库、319 项测试 | [`v0.1.2.md`](../archive/v0.1.2/v0.1.2.md) |
| **v0.1.3** | 视频本地下载与拉取内容类型可配置 | ✅ 已交付（已发布 tag） | 短推/长推/X Article（含内嵌推文）全形态视频解析与流式本地下载、Page Bundle 归档与离线秒播、拉取内容类型多选配置（默认仅 X Article）、`x-web` SSR 专栏适配 | [`release-v0.1.3.md`](../archive/v0.1.3/release-v0.1.3.md) |
| **v0.1.4** | 全链路零弹窗抓取、推荐流与侧栏筛选排序 | ✅ 已交付（已发布 tag） | 单推/X Article 纯 HTTP SSR 零弹窗秒级同步；全量时间线切换 Electron 内置隐藏窗口（消除 HeadlessChrome 403）并全面兼容 `x-web`；关注流与推荐流协议级严格隔离 + 新增「推荐流」列表与 `--recommended`；侧栏单行 38px 统一筛选/排序下拉工具条；修复纯转发壳误判专栏与数字用户名推文 ID 误提取 | [`release-v0.1.4.md`](../archive/v0.1.4/release-v0.1.4.md) |
| **v0.1.5** | 批量导出至指定目录（合并/独立双模式）与自动清理打包 | ✅ 已交付（已发布 tag） | 批量导出 Markdown 弹窗支持自选目标目录、可选「合并为单一目录（1 份 index.md + 统一素材目录）」或「按篇独立目录」；缺全文自动静默补齐、优先复用本地媒体缓存、视频下载遵循设置开关并实时展示导出进度；本地打包前置自动清理历史 `release/` 产物 | [`release-v0.1.5.md`](../archive/v0.1.5/release-v0.1.5.md) |
| **v0.1.6** | 精选文章收藏与右上角全局「★ 收藏」视图 | ✅ 已交付（已发布 tag） | SQLite 推文收藏属性与防批量误删保护；右上角「⚙️ 设置」右侧新增全局「★ 收藏」入口（含计数）与专属本地检索视图；详情栏/列表星标/浮动条批量收藏；详情页类型标签纯中文防折行；CLI `--list --bookmarked` | [`release-v0.1.6.md`](../archive/v0.1.6/release-v0.1.6.md) |
| **v0.1.7** | 全入口输入守卫、博主专栏快车道与 x-web 兼容加固 | ✅ 已交付（本地 tag 就绪） | 博主追踪/X 列表单推 URL 0 秒拦截与引导、全网搜索单推按钮自适应、顶部 Masthead 居中防遮挡 Toast；博主追踪直连 `/articles` + 纯 HTTP SSR 1 秒快车道；全网搜索空结果早停；Electron CLI 多窗口防退出与 WebRTC STUN 消音；适配 X `x-web` `kind:0` SSR 改版与列表 `members_context` 人数/真实账号同步 | [`release-v0.1.7.md`](../archive/v0.1.7/release-v0.1.7.md) |
| **v0.2.0** | CLI 单层动词架构重构与统一 JSON 契约 | ✅ 已交付（已发布 tag） | 废弃旧版 41 个扁平 flag 与趋势/早报 CLI 入口；重构为 8 个单层动词（`auth`/`fetch`/`view`/`download`/`export`/`list`/`bookmark`/`delete`）；统一 `{ ok, data }`/`{ ok, error }` JSON 信封；修正 `-o` 路径判定；打通 `download` 与双模式 `export` | [`release-v0.2.0.md`](../archive/v0.2.0/release-v0.2.0.md) |
| **v0.2.1** | 紧急适配 X `x-web` `data-graphql-request-stream` SSR 改版 | ✅ 已交付（已发布 tag） | `extractSsrPayloadsFromHtml` 新增纯 JSON `<script data-graphql-request-stream>` 解析通道（保留旧版 `$_TSR` 兜底），恢复单推、X Article 全文与博主/列表首屏 SSR 抓取 | [`release-v0.2.1.md`](../archive/v0.2.1/release-v0.2.1.md) |
| **v0.2.2** | 架构治理、工程短板补齐、模块拆分与真实 Electron E2E | ✅ 已交付（已发布 tag） | 下线 AI 研报/全网热搜业务死代码（保留底层 LLM 驱动与设置页配置）；`view --json` 补齐 `stale`/`sync_error`；清除假断言并新增 Push/PR CI；拆分 `storage`/`parser`/`client` 消除导出重复；新增零 mock 真实 Electron 全栈 GUI E2E 并接入 `pnpm verify` | [`release-v0.2.2.md`](../archive/v0.2.2/release-v0.2.2.md) |
| **v0.2.3** | 推文详情完整支持 CommonMark + GFM Markdown 渲染 | ✅ 已交付（已发布 tag） | `TweetMarkdown` 升级为 `react-markdown` + `remark-gfm` + 轻量 `remarkSoftBreaks`，完整支持 GFM 表格、围栏代码块（含语言角标与一键复制）、多级嵌套列表、任务清单、H1–H6 与 `___` 分割线；放行 `xtract-media://` 本地媒体协议；通过静态组件表与 Context 保证重渲染不中断内嵌视频；清理 `renderInlineMarkdown` 死代码并补齐测试防改写宿主配置硬防线 | [`release-v0.2.3.md`](../archive/v0.2.3/release-v0.2.3.md) |
| **v0.2.4** | 工作台阅读体验精简与可调/可隐藏侧边栏 | ✅ 已交付（已发布 tag） | 切换左侧文章自动回顶（同篇收藏不误回顶）；去除详情区重复「归档包」横幅与底部 4 列互动大卡片；左侧文章列表支持 280–560px 拖拽调宽（双击复位 380px）及顶部按钮/`⌘\` 一键隐藏沉浸阅读（正文放宽至 860px）；Electron E2E 隔离 Finder 弹窗副作用与 `pnpm verify` 末尾自动清理临时产物 | [`release-v0.2.4.md`](../archive/v0.2.4/release-v0.2.4.md) |
| **v0.2.5** | 单推 SSR 视频分片合并修复与残缺视频自愈 | ✅ 已交付（已发布 tag） | `mergeRawTweetPayload` 升级为实体级媒体/外链合并，彻底修复单推 `x-web` SSR 双分片精简载荷覆写 `video_info.variants` 导致短推/长推视频丢失的缺陷；`formatTweetTextWithMarkdownUrls` 兼容按 Unicode 码点 `indices` 剥离末尾媒体 `t.co` 短链；`isTweetContentIncomplete` 新增残缺视频检测实现历史受损缓存按需自愈 | [`release-v0.2.5.md`](../archive/v0.2.5/release-v0.2.5.md) |
| **v0.2.6** | Unified Card 媒体解析与 CLI 智能视频进度条 | ✅ 已交付（已发布 tag） | 新增 `extractUnifiedCardMediaEntities` 解析 `card.legacy.binding_values` 中的 `unified_card` 视频/图片（覆盖主推/转推/引用）并在 SSR 合并时保护 `card`；新增 `createCliVideoProgressReporter` 按 `stderr.isTTY` 自动分流（交互终端单行动态刷新 + 非 TTY 五档里程碑严格去重）；隔离 Electron E2E `--user-data-dir` | [`release-v0.2.6.md`](../archive/v0.2.6/release-v0.2.6.md) |

---

## 3. 文档体系

| 文档 | 性质 | 职责 |
| :--- | :--- | :--- |
| [`v0.1.0.md`](../archive/v0.1.0/v0.1.0.md) | 产品规格（归档） | v0.1.0 发布时刻的完整功能规格快照（含早期高保真原型） |
| [`v0.1.1.md`](../archive/v0.1.1/v0.1.1.md) | 产品规格（归档） | v0.1.0 发布后的真机验收修复、交互契约统一与双平台发版基建 |
| [`v0.1.2.md`](../archive/v0.1.2/v0.1.2.md) | 产品规格（归档） | v0.1.2 X Article 专栏内嵌推文卡片与分割线实体富化 |
| [`release-v0.2.0.md`](../archive/v0.2.0/release-v0.2.0.md) | 发版说明（归档） | v0.2.0 CLI 单层动词架构重构与统一 JSON 契约交付记录（含 PRD / Spec 整组归档） |
| [`release-v0.2.1.md`](../archive/v0.2.1/release-v0.2.1.md) | 发版说明（归档） | v0.2.1 X `x-web` `data-graphql-request-stream` SSR 改版热修复记录 |
| [`release-v0.2.2.md`](../archive/v0.2.2/release-v0.2.2.md) | 发版说明（归档） | v0.2.2 僵尸业务清理、工程短板补齐、模块拆分与真实 Electron E2E 交付记录（含 PRD / M1–M4 Spec 整组归档） |
| [`release-v0.2.3.md`](../archive/v0.2.3/release-v0.2.3.md) | 发版说明（归档） | v0.2.3 推文详情完整 CommonMark + GFM Markdown 渲染升级交付记录（含 PRD / M1 Spec / Prototype 整组归档） |
| [`release-v0.2.4.md`](../archive/v0.2.4/release-v0.2.4.md) | 发版说明（归档） | v0.2.4 工作台切文回顶、详情精简与可调/可隐藏侧边栏交付记录（含 PRD / M1 Spec / Prototype 整组归档） |
| [`release-v0.2.5.md`](../archive/v0.2.5/release-v0.2.5.md) | 发版说明（归档） | v0.2.5 单推 SSR 视频分片合并修复、媒体短链剥离与残缺视频自愈交付记录（含 PRD / M1 Spec 整组归档） |
| [`release-v0.2.6.md`](../archive/v0.2.6/release-v0.2.6.md) | 发版说明（归档） | v0.2.6 Unified Card 媒体解析与 CLI 视频进度条升级交付记录（含 PRD / M1 Spec 整组归档） |
| [`roadmap-v0.2.0-legacy.md`](../archive/drafts/roadmap-v0.2.0-legacy.md) | 历史路线图（归档） | 原先留存的远期需求草稿，供后续版本规划参考 |

系统设计与工程文档不在此目录，见 [`README.md`](file:///Users/chenzhian/workspace/ai/xtract/README.md) 的文档索引。

---

## 4. 当前质量基线（v0.2.6）

| 指标 | 数值 |
| :--- | :--- |
| 自动化测试 | 481 项单元 / 集成 / E2E（38 个测试文件），0 Failed |
| 端到端流程 | 5 条真实 Electron 全栈 E2E + 27 条 Renderer UI 契约 E2E + 10 条 v0.2.0 CLI E2E |
| 静态类型 | 0 Error |
| 代码规范 | ESLint 0 Error |
| 生产构建 | 0 Error / 0 Warning |
| 交付门禁 | `pnpm verify` 单条命令（含真实 Electron E2E + 打包产物 4/4 Smoke） |
| 主组件规模 | `StudioView` 196 行（纯布局容器） |

---

## 5. 维护约定

- 版本的**已交付规格**在 `vX.Y.Z.md` 中按产品领域组织，不按迭代阶段拼接；
- 功能被砍掉时，**必须**在对应版本的「重大设计决策与功能剥离记录」中写明取消原因与对用户的影响，严禁静默移除；
- 规划中的能力一律写进下一个版本的路线图文档，不混入已交付版本；
- 版本号变更需同步更新 `package.json` 的 `version` 字段。
