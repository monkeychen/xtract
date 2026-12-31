# Xtract 系统总体架构设计文档 (System Architecture Document)

> **文档修订**：r5（本文档自身修订号，与产品版本相互独立）  
> **对齐产品版本**：v0.2.4  
> **更新时间**：2026-12-31  
> **项目定位**：Xtract - 基于纯 HTTP SSR 秒级直取与 Electron 内置隐藏窗口协议层拦截的高保真 X（Twitter）全景情报采集、本地离线归档与多大模型底座系统。

---

## 1. 架构目标与第一性原理

### 1.1 业务背景与系统边界
在海量社交媒体信息流中，X（Twitter）是全球顶尖技术人员、商业领袖与媒体发布第一手突发信息的集散地。然而，平台充斥着情绪水帖、营销广告、长尾旧帖与信息碎片。  
本系统的目标是通过确定性自动化工程手段，打通从「五维信息流采集（关注/推荐/博主/列表/搜索）」到「SQLite 增量去重与沉浸式阅读」，再到「自包含 Markdown/媒体归档与下游 Agent 管道消费」的完整个人情报闭环，并保留统一的 7 大模型底层驱动与配置能力供后续 AI 特性按需接入。

### 1.2 第一性原理设计哲学
1. **解耦「确定性工程」与「非确定性智能」**：
   - 数据抓取、反爬防御、去重存储、时效校验、互动指标过滤属于 100% 确定性工程逻辑，严禁依赖不可控的大模型。
   - 观点聚类、正反方辩证推演、深层因果分析与商业/技术行动选题交给大模型发挥。
2. **抗脆弱性优先（Anti-Fragility）**：
   - 杜绝依赖推特第三方逆向库（其依赖脆弱的 AST 变量逆向提取签名，极易因 X 官方打包混淆升级而猝死）。
   - 采用真实无头浏览器运行官方 JavaScript，以官方网络流监听器（Network Interception）在协议层捕获合法 GraphQL 响应。
3. **系统承担复杂性，用户触碰极简丝滑**：
   - 用户无需使用开发者工具（F12）查抓 Token；
   - 针对长达数分钟的深度推理，采用 SSE 流式实时反馈消除黑屏焦虑；
   - 针对跨国代理问题实施节点智能分流，兼顾海外爬虫与国内大模型极速直连。

---

## 2. 系统分层架构 (Layered Architecture)

系统采用清晰的 5 层物理与逻辑解耦架构：

```mermaid
flowchart TD
    subgraph UI ["1. 交互与展示层 (Presentation Layer)"]
        STUDIO_UI["XTRACT 情报工作台 (StudioView)\n五维源切换 / 可调宽与可折叠侧栏 / 单行类型筛选与四维排序 / 切文回顶与精简详情区 / CommonMark+GFM 专栏排版 / 离线与在线视频播放 / 精选收藏 / 设置中心"]
        CLI["src/main/cli/ (v0.2.0 单层动词 CLI & 统一 JSON 契约)"]
        AUTH_UI["浏览器登录态导入 (macOS Chrome Cookie 解密 / 手动凭据)"]
        MD_VIEW["Page Bundle 离线推文文档与双模式批量导出"]
    end

    subgraph ORCH ["2. 业务编排层 (Pipeline Orchestration Layer)"]
        CORE_PIPE["src/main/pipeline/index.ts\n(Following / Recommended / User / List / Search / Export 调度控制器)"]
        LIMIT_CTRL["严格条数约束与提前退出控制器 (Limit & Early Stop)"]
        SYNC_CTRL["缺全文静默补齐与并发安全控制器"]
    end

    subgraph CRAWL ["3. 数据拦截与采集层 (Data Interception Layer)"]
        HTTP_SSR["src/main/client/index.ts (单推/专栏纯 HTTP SSR 秒级直取)"]
        HIDDEN_WIN["src/main/client/hidden-browser.ts (Electron 隐藏窗口 + CDP 网络拦截)"]
        AUTH_MGR["src/main/config.ts (Cookie 会话持久化与状态探测)"]
        HTML_PARSER["src/main/client/parser.ts (x-web SSR 分片合并 / 专栏与时间线解析)"]
    end

    subgraph LLM ["4. 统一多模型驱动底座 (Unified LLM Foundation)"]
        FACTORY["src/main/llm/index.ts (7 大模型提供商统一驱动工厂)"]
        BASE_LLM["src/main/types.ts (通用 LLMMessage / StreamChunk 契约)"]
        OAI_COMPAT["OpenAI 兼容协议驱动 (DeepSeek / Qwen / Zhipu / MiniMax / Kimi)"]
        ACC_DRV["账号免 Key / Token Plan 专属端点路由"]
        SSE_STREAM["SSE 流式处理器 (长思维链实时流式接收)"]
    end

    subgraph STORAGE ["5. 本地持久化与资产层 (Persistence Layer)"]
        SQLITE[("data/tweets.db (better-sqlite3 增量去重、收藏与多维筛选排序)")]
        MEDIA_PROTO["src/main/media-protocol.ts (xtract-media:// Range 206 离线视频流)"]
        RAW_BACKUP[("data/raw/ (原始抓取快照备份)")]
        OUTPUT_ASSETS[("articles/ (Page Bundle 独立推文包、图文视频与双模式导出产物)")]
    end

    UI --> ORCH
    ORCH --> CRAWL
    ORCH --> STORAGE
    ORCH --> LLM
    CRAWL --> STORAGE
    LLM --> STORAGE
    LLM --> OUTPUT_ASSETS
```

### 2.1 各层核心职责

| 架构层级 | 核心模块 | 职责与边界 |
| :--- | :--- | :--- |
| **1. 交互与展示层** | `src/renderer/src/views/StudioView.tsx`（双栏布局与侧栏调宽/折叠控制）<br>`src/renderer/src/views/studio/`（9 个职责单一模块）<br>`src/renderer/src/components/TweetMarkdown.tsx`（CommonMark + GFM 渲染器）<br>`src/main/cli/`（8 个单层动词模块） | **GUI 核心**：情报工作台（StudioView）收敛关注流、推荐流、博主追踪、X 列表、全网搜索五维情报；左侧栏支持 `280–560px` 拖拽调宽（双击复位）与一键/`⌘\` 隐藏沉浸阅读（正文扩至 `860px`），切换文章自动回顶；详情区精简为「作者与操作栏（含 `本地文件` 路径 tooltip）→ 紧凑互动胶囊 → 完整 GFM 正文」；顶部提供全局「★ 收藏」与「⚙️ 设置」入口。<br>**CLI 双模**：通过 `src/main/index.ts` 分发至 `src/main/cli/`，面向终端与 Agent 提供统一 `{ ok, data } / { ok, error }` JSON 管道。 |
| **2. 业务编排层** | `src/main/pipeline/index.ts` | 串联五维采集入库、内容类型过滤（`FETCH_CONTENT_TYPES`）、严格数量约束（`--limit` 截断与提前退出）、缺全文静默补齐与独立/合并双模式批量导出。 |
| **3. 数据拦截层** | `src/main/client/index.ts`<br>`src/main/client/hidden-browser.ts`<br>`src/main/client/parser.ts` | **双轨零弹窗采集**：单推 / X Article 通过 `undici.fetch` 纯 HTTP SSR 直取（~1s）；全量时间线在 Electron 运行时复用内置隐藏窗口 `BrowserWindow({ show: false })` + CDP Network（零弹窗、零外部 Chrome 进程，纯 Node 开发态回退 Playwright）。协议层严格隔离 `HomeLatestTimeline*`（关注流）与 `HomeTimeline*`（推荐流），全面兼容 `x-web` `data-graphql-request-stream` 与 `$_TSR` 载荷。 |
| **4. 模型驱动底座** | `src/main/llm/index.ts` | 屏蔽国内外 7 大厂商协议差异，提供长思维链（`reasoning_effort: "high"`）与 SSE 流式能力，与设置中心配置持久化联动，为后续版本 AI 能力提供统一底层支撑。 |
| **5. 本地持久化层** | `src/main/storage/index.ts`<br>`src/main/storage/video-downloader.ts`<br>`src/main/media-protocol.ts` | 基于 better-sqlite3 管理推文唯一索引去重、多维筛选（来源/类型/点赞）与排序（发布/抓取/点赞/浏览）；维护 `~/Documents/Xtract/` Page Bundle 资产（Markdown + 图片 + 按需流式下载 MP4）与 `xtract-media://` Range 206 离线视频流及级联删除。 |

---

## 3. 核心业务数据流架构

### 3.1 业务场景 A：五维信息流采集与本地去重归档流 (Multi-Source Ingestion & Export Pipeline)
以单层动词 CLI 或 GUI 工作台触发，覆盖关注流、推荐流、博主追踪、X 列表与全网搜索：

```mermaid
sequenceDiagram
    autonumber
    actor User as 用户 (GUI / CLI / Agent)
    participant Pipe as Pipeline 编排器
    participant Client as XClient (HTTP SSR / 隐藏窗口)
    participant X as X (Twitter) 官方
    participant DB as SQLite 存储
    participant FS as 本地归档 (Page Bundle)

    User->>Pipe: xtract fetch --following / --user / --search
    Pipe->>Client: 启动对应通道采集 (带 limit 与 contentTypes)
    Client->>X: 纯 HTTP SSR 直取或隐藏窗口监听 GraphQL
    X-->>Client: 返回 SSR JSON Stream / GraphQL 响应
    Client-->>Pipe: 解析并过滤广告、转发壳与内容类型
    Pipe->>DB: 批量主键幂等落库 (INSERT OR IGNORE)
    Pipe-->>User: 返回 { fetched, inserted, skipped }

    User->>Pipe: xtract view / download / export
    Pipe->>DB: 查询本地推文（缺全文自动静默在线补齐）
    Pipe->>FS: 落盘自包含 Page Bundle (index.md + images/ + videos/)
    Pipe-->>User: 返回本地产物路径与统一 JSON 信封
```

### 3.2 业务场景 B：独立 / 合并双模式批量导出流
- 用户在工作台多选文章或通过 `xtract export --bookmarked --mode separate|merged -o <dir>` 触发；
- 系统对本地缺失全文（如仅存标题预览的 X Article）先自动在线补抓，再下载原始高清图（与按开关下载 MP4 视频）转为相对路径引用；
- 产物彻底与外网图床解耦，可直接交给 Obsidian、NotebookLM 或下游 AI Agent 消费。

---

## 4. 技术选型决策矩阵 (Technology Radar)

| 维度 | 方案选型 | 备选方案 | 为什么做此决策？ (Rationale) | 对用户的影响 (User Impact) |
| :--- | :--- | :--- | :--- | :--- |
| **数据采集** | **Playwright 真实网络流拦截** | X 官方 API v2 | 官方 API 免费层级仅能读极少推文，且企业级权限月费高达数千美元。 | 零 API 额外花费，完全享受人类正常网页阅读的同等访问权限。 |
| **数据采集** | **Playwright 真实网络流拦截** | 第三方逆向库 (twikit 等) | 逆向库因 X 前端频繁混淆打包升级而动辄崩溃，出现签名计算错误。 | 永久抗改版，免除逆向库频繁猝死导致的运维停摆。 |
| **本地持久化** | **高性能 better-sqlite3 嵌入式驱动** | PostgreSQL / MySQL | 系统为桌面/终端双模单机部署工具，Node.js 最高性能 C 绑定同步驱动，毫秒级落库。 | 零配置部署，启动秒开，单文件 `tweets.db` 轻松备份迁移。 |
| **知识存储** | **SQLite + Markdown 原生文件** | 向量数据库 (Chroma / Milvus) | 社交媒体推文按时间与事件线聚类是典型强时间序场景，无需重型向量检索。 | 极简、透明、支持任意 Markdown 笔记软件（Obsidian/Logseq/Notion）直读。 |
| **模型协议** | **OpenAI 兼容协议 + SSE 流** | LangChain / LlamaIndex | 重型框架抽象臃肿、依赖庞大、对国内各家专属 BaseURL/推理参数支持迟缓。 | 架构极其轻量，毫秒级流式启动，完全自主可控。 |

---

## 5. 安全、风控与高可用设计

### 5.1 X 账号安全与防封控策略
1. **真实浏览器指纹一致性**：
   Playwright 会话复用用户本地交互式登录产生的 `auth_state.json`，保留完整的 `User-Agent`、屏幕分辨率、时区和 WebGL 硬件指纹。
2. **严禁并发并发，坚持安全串行**：
   推特安全风控系统对同一 IP / 会话在短时间内激增的高并发 GraphQL 请求极其敏感。系统在下钻搜索时采用严格的**单线程串行队列**，并在话题切换间显式注入 2 秒拟人停顿。
3. **超时优雅降级**：
   将页面网络等待限制在 20~25 秒以内，一旦某个冷门话题无推文直接短路跳过，杜绝无限悬挂。

### 5.2 网络路由与智能旁路机制
```mermaid
flowchart LR
    Request["出站网络请求 (Network Outbound)"]
    IsLLM{"是否为模型 API 请求？"}
    IsDomestic{"是否为国内大模型？\n(Qwen/Zhipu/DeepSeek/Kimi/MiniMax)"}
    
    Request --> IsLLM
    IsLLM -- "否 (推特抓取/OpenAI/Gemini)" --> ProxyRoute["挂载代理通道 (HTTP_PROXY)\n127.0.0.1:8118"]
    IsLLM -- "是" --> IsDomestic
    IsDomestic -- "是" --> DirectRoute["强制直连国内节点 (Bypass Proxy)\n直连国内云厂商节点"]
    IsDomestic -- "否" --> ProxyRoute
```
### 5.3 桌面渲染进程多媒体代理与防盗链穿透
1. **会话级代理接通（`session.defaultSession.setProxy`）**：
   Electron 主进程在启动时探活本地常见科学上网端口（8118/7890/7897 等），将代理直接注入 Electron 的 Chromium 全局网络会话，保证推特高清视频（`video.twimg.com`）与图片（`pbs.twimg.com`）不因直连 GFW 阻断导致媒体播放器 controls 死锁或禁用。
2. **CDN 跨域与防盗链穿透（`webRequest.onBeforeSendHeaders`）**：
   推特音视频 CDN 强校验请求来源。主进程拦截 `*://*.twimg.com/*`，统一动态注入 `Referer: https://x.com/` 与 `Origin: https://x.com`，彻底杜绝 403 Forbidden 导致的推特流媒体拒播问题。

### 5.4 故障隔离与幂等设计
- **采集与消费解耦**：所有已抓取数据均先完整落库于 `~/Documents/Xtract/data/tweets.db`。后续无论是批量导出、离线检索还是接入下游 Agent/大模型分析，均可直接基于本地库零成本重复执行，无需重复消耗推特抓取配额。
- **SQLite 主键幂等性**：使用 `tweet_id PRIMARY KEY` 约束，同一条推文多次抓取自动执行 `INSERT OR IGNORE`，不污染数据库。
