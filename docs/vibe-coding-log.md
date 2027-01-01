# 🚀 Vibe Coding 全周期复盘与实录：从 0 到 1 打造 Xtract

> **“把任何重复 3 遍的事 AI 化或自动化。”**  
> 本文完整记录本项目在与 AI 结对编程（Vibe Coding / Pair Programming）过程中的核心产品决策、演进路线、踩过的深坑及终极解法。

---

## 目录
- [一、项目初心与第一性原理](#一项目初心与第一性原理)
- [二、产品演进全景路线图](#二产品演进全景路线图)
- [三、踩过的关键「深坑」与终极解决方案](#三踩过的关键深坑与终极解决方案)
  - [坑 1：第三方逆向库频繁猝死（twikit 反爬崩溃）](#坑-1第三方逆向库频繁猝死twikit-反爬崩溃)
  - [坑 2：X 前端打包迁移与 GraphQL 拦截时机问题](#坑-2x-前端打包迁移与-graphql-拦截时机问题)
  - [坑 3：国内大模型请求绕道海外代理被 WAF 阻断](#坑-3国内大模型请求绕道海外代理被-waf-阻断)
  - [坑 4：长思维链推演导致非流式 HTTP 120秒超时假死](#坑-4长思维链推演导致非流式-http-120秒超时假死)
  - [坑 5：推特搜索超长新闻标题引发 0 命中与死等](#坑-5推特搜索超长新闻标题引发-0-命中与死等)
  - [坑 6：Top 算法导致陈旧推文「时空穿越」污染突发研报](#坑-6top-算法导致陈旧推文时空穿越污染突发研报)
  - [坑 7：盲目追求并发可能引发的 X 账号风控封禁](#坑-7盲目追求并发可能引发的-x-账号风控封禁)
  - [坑 8：Electron 渲染进程网络默认直连导致推特视频控制条无法点击](#坑-8electron-渲染进程网络默认直连导致推特视频控制条无法点击)
  - [坑 9：关注流缺少 limit 数量约束导致无节制入库 121 条](#坑-9关注流缺少-limit-数量约束导致无节制入库-121-条)
  - [坑 10：功能膨胀反噬体验：果断剥离不可用 Tab，回归极简核心](#坑-10功能膨胀反噬体验果断剥离不可用-tab回归极简核心)
  - [坑 11：视频播放器 preload=metadata 导致静默偷跑流量与未播先转圈](#坑-11视频播放器-preloadmetadata-导致静默偷跑流量与未播先转圈)
  - [坑 12：推文详情纯文本展示导致 X Article 专栏结构化 Markdown 暴露与排版粗糙](#坑-12推文详情纯文本展示导致-x-article-专栏结构化-markdown-暴露与排版粗糙)
  - [坑 18：X Article 专栏内嵌推文卡片与分割线实体静默丢弃](#坑-18x-article-专栏内嵌推文卡片与分割线实体静默丢弃)
  - [坑 19：Node 24 全局 fetch 与项目依赖 undici v8 ProxyAgent 版本冲突](#坑-19node-24-全局-fetch-与项目依赖-undici-v8-proxyagent-版本冲突)
  - [坑 20：X 新版前端 x-web 切换 TanStack Router SSR 导致单篇 X Article 抓不到正文](#坑-20x-新版前端-x-web-切换-tanstack-router-ssr-导致单篇-x-article-抓不到正文)
  - [坑 21：x-web 全站拒绝 HeadlessChrome (HTTP 403) 与时间线字段全面改版](#坑-21x-web-全站拒绝-headlesschrome-http-403-与时间线字段全面改版)
- [四、多大模型与双轨计费认证的最佳实践](#四多大模型与双轨计费认证的最佳实践)
- [五、交互设计与 Vibe Coding 哲学反思](#五交互设计与-vibe-coding-哲学反思)

---

## 一、项目初心与第一性原理

### 1. 痛点：信息过载与重复劳动
作为一名自由职业开发者、AI 讲师与自媒体创作者，每天在 X（Twitter）获取一手行业情报是刚需。但推特充斥着三大痛点：
1. **信噪比极低**：大量水帖、打卡、转推和情绪垃圾淹没关键技术讨论；
2. **重复劳动严重**：每天需要手动翻找关注流、特定博主、List 以及全网热搜；
3. **第三方工具极脆弱**：市面上的推特爬虫与插件要么三天两头因 X 改版报废，要么极易被官方封号。

### 2. 第一性原理设计原则
- **解耦「抓取」与「总结」**：
  抓取推文受制于推特反爬与接口频率；而研报总结受制于 Prompt 调优与模型迭代。坚决把数据先落地 SQLite，调整报告模板时秒级离线重算，零风控成本。
- **确定性工程做搬运，大模型只做脑力**：
  不要拿昂贵的大模型去处理确定性爬虫与过滤规则。数据抓取、去重、互动门槛筛选 100% 由 TypeScript / Node.js 工程搞定；只有最后的聚类提炼、辩证分析与行动选题交给大模型。
- **系统承担复杂性，用户触碰极简丝滑**：
  杜绝让用户打开 F12 复制 Cookie；杜绝让用户因为超时对着黑屏发呆；终端每一步操作必须具备清晰的自解释性与反馈引导。

---

## 二、产品演进全景路线图

整个项目经历了 7 个关键演进阶段，每一阶段都对应着真实业务场景的升级：

```mermaid
flowchart TD
    P1["阶段 1: 关注流被动抓取\n(从 twikit 迁至 Playwright 网络流拦截)"] --> P2["阶段 2: 本地 SQLite 去重与信噪比过滤\n(点赞/转推门槛淘汰水帖)"]
    P2 --> P3["阶段 3: 主动全网搜索与单推图文无损归档\n(关键词/高级语法/本地图片隔离)"]
    P3 --> P4["阶段 4: 全网热搜与趋势雷达闭环\n(Explore Trends 分类看板与自动研报)"]
    P4 --> P5["阶段 5: 7大主流大模型统一驱动与双轨认证\n(API Key 按量 vs 账号订阅白嫖)"]
    P5 --> P6["阶段 6: 深度长推理流式化与专属套餐端点\n(SSE Streaming + Token Plan / Code Plan)"]
    P6 --> P7["阶段 7: AI 搜索词提炼 + 安全串行 + 双重时效性保障\n(since:时间锁 + UTC 硬校验)"]
```

---

## 三、踩过的关键「深坑」与终极解决方案

### 坑 1：第三方逆向库频繁猝死（twikit 反爬崩溃）
- **现象**：早期尝试使用开源的推特逆向库（如 `twikit`），在抓取时频繁抛出 `Couldn't get KEY_BYTE indices` 错误，导致系统全面瘫痪。
- **根因分析**：X 官方安全团队频繁更新前端代码与混淆逻辑，尤其是近期将前端核心包从 `responsive-web` 迁移至 `x-web`。第三方库依赖对官方 JS 文件进行 AST 逆向解析提取签名密钥，一旦 X 调整打包变量名，逆向库立即猝死。
- **终极解法**：
  彻底抛弃第三方逆向库，采用 **Playwright 真实浏览器透明网络流拦截（Network Interception）**。让真实 Chromium 运行 X 官方官方 JS 代码，在协议层透明拦截官方返回的 GraphQL 数据流（如 `HomeLatestTimeline`、`SearchTimeline`）。
- **用户收益**：零维护成本，抗脆弱性极强。只要人类能在浏览器中正常刷推，抓取永远 100% 可用。

---

### 坑 2：X 前端打包迁移与 GraphQL 拦截时机问题
- **现象**：在抓取趋势页面（`https://x.com/explore`）时，Playwright 常常拦截不到 `ExplorePage` 接口，等待 60 秒后超时退出。
- **根因分析**：
  1. 页面使用了 `wait_until="commit"`，仅等待网络连接建立就继续执行，此时浏览器的 JS 脚本尚未完成 DOM 解析与网络挂载；
  2. 早期代码判定条件误设为 `len(intercepted_payloads) >= 2`，但实际上 X 的 `ExplorePage` 在首个响应包中就已经一次性下发了全量趋势模块。
- **终极解法**：
  - 将导航状态改为 `wait_until="domcontentloaded"`，确保 React 与 GraphQL 调度器正常启动；
  - 判定条件调整为 `len(intercepted_payloads) >= 1`，并加入 2 秒防抖缓冲捕获次级包，捕获成功率达到 100%。

---

### 坑 3：国内大模型请求绕道海外代理被 WAF 阻断
- **现象**：配置阿里千问（Qwen）或智谱清言（Zhipu）后，调用经常出现超高延迟（数秒甚至超时），偶尔出现连通性错误。
- **根因分析**：
  推特抓取需要代理，因此 `.env` 中配置了 `HTTP_PROXY=http://127.0.0.1:8118`。若在发起请求时不加区分地全局挂载代理，发往阿里云北京机房（`cn-beijing.maas.aliyuncs.com`）的 API 请求会被强行转发到海外节点，被云厂商 WAF 判定为跨国异常流量或引发代理丢包。
- **终极解法**：
  - 在 `OpenAICompatProvider` 中实现**精细化智能路由策略**：仅针对海外大模型（`openai`、`gemini`）以及推特爬虫挂载代理 Agent，对国内大模型（阿里千问、智谱清言、DeepSeek、Kimi、MiniMax）强制直连国内节点。
- **用户收益**：国内大模型请求延迟从数秒骤降至毫秒级，网络稳定性达到生产级。

---

### 坑 4：长思维链推演导致非流式 HTTP 120秒超时假死
- **现象**：在使用 `qwen-token-plan` 生成科技趋势研报时，程序在运行到大模型提炼环节后精准卡死 120 秒，最终抛出空闲连接超时断开。
- **根因分析**：
  - 用户规则要求所有模型默认开启推理思考模式且等级设为 `high`（`reasoning_effort: "high"`）；
  - 趋势研报包含 5 大话题及 50 篇推文，Prompt 高达 2.5 万字符；
  - `qwen3.8-flash` 在 High 推理下进行了深度的多方观点推演，**单单思考阶段就耗费了 173.4 秒（生成了 2,443 个思考 Token）**；
  - 传统的非流式 HTTP `POST` 在这近 3 分钟内**服务端不输出任何字节**，导致客户端以及中间代理的空闲读取超时（Read Timeout，通常为 60s 或 120s）直接掐断连接。
- **终极解法**：
  全面重构大模型底层驱动为 **SSE 流式传输（Server-Sent Events Streaming）**：
  - 启用 `stream: true`，首字响应时间（TTFT）压缩到 **0.8 秒**；
  - 数据块持续在 TCP 链路中流动，连接始终保持活跃，彻底杜绝读超时；
  - 在 CLI 终端增加实时阶段感知：
    - `  ↳ ⚡ 已建立流式通道，正在深度推理与多方观点推演...`
    - `  ↳ ✍️ 思考推演完成，正在生成结构化研报正文...`
- **用户收益**：不仅从根本上根除了长推理超时报错，更让用户在终端能清晰感知模型的思维进度，消除黑屏焦虑。

---

### 坑 5：推特搜索超长新闻标题引发 0 命中与死等
- **现象**：趋势研报拉取话题推文时，多个话题显示抓取到 0 条推文，且每个话题都死等 60 秒超时才退出，导致抓取阶段总耗时拉长到 7 分钟以上。
- **根因分析**：
  X 官方趋势榜单的话题名往往是一整句完整新闻（例如：`DeepSeek Bets Big on Huawei Chips to Train Massive AI Models`）。而在 X 平台上，普通用户发帖讨论时绝不会照抄这句长标题，只会使用短词（如 `DeepSeek Huawei`、`#DeepSeek`）。直接拿超长句去搜索，命中率为零，导致 Playwright 轮询一直等满 60 秒。
- **终极解法**：
  - **拒绝粗暴字符截断**：简单截取前几个字符会破坏语法与实体（如截成 `DeepSeek Bets Big` 会丢失核心主体 `Huawei`）；
  - **引入 AI 智能关键词提炼（AI Query Refinement）**：在下钻搜索前，由大模型将长标题批量转换为 2~4 个推特高频实体词（如 `DeepSeek Huawei chips`、`WoW Classic beta`）；
  - 将单次搜索超时宽容度从 60s 收敛至合理的 20~25s。
- **用户收益**：搜索命中率从 0% 跃升至 100%，且单次搜索耗时从 60 秒死等压缩到 2~3 秒秒级返回。

---

### 坑 6：Top 算法导致陈旧推文「时空穿越」污染突发研报
- **现象**：在查看趋势研报时，发现部分话题引用了 12 天前甚至数月前的历史旧推文。
- **根因分析**：
  X 搜索支持 `Live`（实时最新）与 `Top`（热门）两种模式。研报需要抓取高互动讨论，因此使用了 `Top` 模式；但 X 的 Top 推荐算法是全网历史加权（历史累计点赞数越多排名越高）。当搜索词被 AI 提炼为通用词后，一两年前的万赞长青神推权重远高于今天刚发几小时的实时推文。
- **终极解法（多层时效性双重过滤机制）**：
  1. **第一道防线：推特原生语法源头阻断（`since:YYYY-MM-DD`）**：
     根据用户指定的 `--hours`（默认 48 小时）计算时间锚点，在搜索词末尾自动追加 `since:YYYY-MM-DD`。实测表明 X 官方接口会从底层物理阻断过往数据，返回的内容 100% 发布于窗口期内。
  2. **第二道防线：本地 UTC 时间戳硬过滤（In-Memory Timestamp Filter）**：
     推文落库与组装前，逐条解析 `created_at`（如 `Mon Sep 21 08:50:52 +0000 2026`），严格核验是否在 `[now - hours, now]` 范围内，超期内容自动剔除并在终端打印审计日志。
- **用户收益**：研报中的论据、观点与争议原声彻底杜绝陈旧噪音，100% 聚焦于当下正在发生的实时情报。

---

### 坑 7：盲目追求并发可能引发的 X 账号风控封禁
- **现象**：当意识到 5 个话题串行抓取较慢时，第一反应往往是使用 `Promise.all` 并发打开 5 个浏览器标签页同时搜索。
- **思考与权衡**：
  在用户反馈指导下，我们深刻审视了 X 的反爬机制：同一登录凭证（`auth_token`/`ct0`）在同一秒内从同一个 IP 发起多路密集的 GraphQL 请求，会直接被 Cloudflare 与 X 风控引擎标记为脚本异常，轻则触发 HTTP 429 限流，重则强制重置密码甚至封号。
- **终极解法**：
  **坚持安全串行与微节流（Safe Sequential Crawling & Pacing）**。
  由于 AI 搜索词提炼已经将单次搜索耗时降至 2~3 秒，即使串行抓取 5 个话题总共也仅需约 15 秒。我们在每个话题之间显式加入 2 秒的人性化停顿，宁保账号安全，绝不冒封禁风险。

### 坑 8：Electron 渲染进程网络默认直连导致推特视频控制条无法点击
- **踩坑现象**：
  推文抓取正常，但推文详情里的视频播放器在展示时，原生的 HTML5 `<video controls>` 控制条播放按钮变灰/无法点击，且完全无法播放。
- **根因分析**：
  1. **双重网络栈脱节**：Node.js 后台通过 Playwright 抓取时挂载了本地代理端口（如 `127.0.0.1:8118`）；但 Electron 启动的 `BrowserWindow` 内部 Chromium 渲染进程默认走直连，未调用 `session.defaultSession.setProxy`！推特视频 CDN `video.twimg.com` 直连被 GFW 拦截，媒体源握手超时报错后，Chromium 原生 controls 自动锁定为禁用态；
  2. **防盗链阻断**：推特媒体服务器强校验 `Referer`。本地渲染进程发出的请求若为 `localhost` 或无头，易被 CDN 直接下发 403 Forbidden；
  3. **交互层级与反馈缺失**：原生小三角缺乏居中大播放按钮和缓冲加载动画，一旦网络处于握手阶段，用户无从得知当前状态，容易误判为卡死。
- **终极解法**：
  1. **主进程会话代理注入**：在 `app.whenReady()` 后调用 `session.defaultSession.setProxy({ proxyRules: proxyUrl })`，让 Electron 媒体流全量走代理；
  2. **防盗链穿透**：通过 `webRequest.onBeforeSendHeaders` 统一注入 `Referer: https://x.com/` 与 `Origin: https://x.com`；
  3. **打造专属 `TweetVideoPlayer` 组件**：
     - 正中央新增毛玻璃质感大播放按钮（▶），点击画面任意位置或按钮即刻播放；
     - 增加旋转 Spinner 缓冲指示，网络等待时明确提示「流媒体连接缓冲中...」；
     - 提供错误自愈卡片以及常驻的【📋 复制直链】与【🌐 在系统浏览器播放 ↗】快捷通道，一键唤起系统 Safari / Chrome 高速播放；
  4. **历史数据自动回填**：数据库启动时自愈扫描，将历史存量推文提取的最高清 MP4 与封面图补齐到 `video_url` 列。

### 坑 9：关注流缺少 limit 数量约束导致无节制入库 121 条
- **踩坑现象**：
  用户在关注流（Following）下拉框中选择了“抓取 20 条”，但每次点击抓取完成后，系统弹窗和左侧列表总是显示获取了 121 条，推文列表瞬间被冲刷。
- **根因分析**：
  1. **参数透传脱节**：在博主追踪、X 列表、全网搜索中，前端都正确传递了 `{ limit: crawlLimit }`；唯独在关注流中只计算了 `pages = Math.ceil(limit / 20) = 1`，只传了 `{ pages }`，没有传 `limit`；
  2. **底层缺乏裁剪契约**：推特官方 GraphQL 的 HomeTimeline 响应包单次就会返回 100+ 条推文（当前账号下正好是 121 条）。`fetchFollowingTimeline` 底层捕获后直接把 121 条全量入库，造成了严重的信噪比破坏与数量失控。
- **终极解法**：
  1. 全链路贯通 `limit` 参数契约（UI -> IPC -> Pipeline -> XClient）；
  2. **提前终止滚动 (Early Termination)**：在 Client 滚动循环中，一旦捕获推文数量达到 `limit`，立即提前 break 退出，抓取速度提升数倍且不浪费带宽；
  3. 返回前严格切片：`return limit ? allTweets.slice(0, limit) : allTweets;`，确保“要 20 篇就拿 20 篇”。

### 坑 10：功能膨胀反噬体验：果断剥离不可用 Tab，回归极简核心
- **踩坑现象**：
  顶栏原本提供了「趋势雷达」与「智能研报」两个独立 Tab。但在日常情报使用中，这两个功能不仅链路过长、依赖不稳定的批量 AI 生成，且趋势雷达中的推文跳转根本无法顺畅服务用户日常查阅，反而在界面上造成了割裂感。
- **思考与反思**：
  **“为目标设计，不为功能设计。不要因为技术上能做就加功能。”**  
  用户的核心目标是在一个丝滑的工作台里掌控推特情报，而不是在多个半成品的 Tab 间切换跳跃。
- **终极解法**：
  **彻底从 UI 中移除「智能研报」和「趋势雷达」Tab**，全屏单一渲染「XTRACT 情报工作台（StudioView）」。将关注流、全网搜索、博主追踪、X 列表全部收敛于工作台顶部的四维 Chip 切换，界面清爽零负担，体验提升明显。

### 坑 11：视频播放器 preload=metadata 导致静默偷跑流量与未播先转圈
- **踩坑现象**：
  推文中如果包含视频，用户在左侧列表点击该推文时，**尚未点击播放按钮**，视频窗口中央就先出现「流媒体连接缓冲中...」的转圈圈动画，几秒后才消失露出播放按钮。
- **根因分析**：
  1. `<video>` 原本配置了 `preload="metadata"`，Chromium 在组件挂载时就会自动向推特视频 CDN（`video.twimg.com`）发起 Range 探测请求拉取宽高与时长；
  2. 媒体流需经过本地网络代理隧道，在代理握手首包响应前，浏览器触发了原生的 `waiting` 事件；
  3. 前端把该事件直接映射为 `isBuffering=true`，导致未点播放就提前激活了缓冲遮罩；且推文切换时大量静默拉流消耗用户代理流量。
- **终极解法**：
  1. 将预加载策略调整为 **`preload="none"`**，实现真正的按需连接与零静默流量消耗；
  2. 增加播放状态护栏：在用户未点击播放前（`isPlaying === false`），忽略一切底层 waiting 事件，未播时只展示高清封面（Poster）与通透的居中大播放按钮【▶】；只有主动点击播放后才按需提示缓冲。

### 坑 12：推文详情纯文本展示导致 X Article 专栏结构化 Markdown 暴露与排版粗糙
- **踩坑现象**：
  推特近年来大量普及深度专栏文章（X Article，长达数千字，结构丰富）。系统抓取入库的正文是标准的 Markdown，包含 `# 文章大标题`、`> **核心摘要 / 提要**:` 引用块、`- 列表项`。然而前端详情面板直接采用纯文本 `pre-wrap` 渲染，导致界面上暴露了大量裸语法符号，专栏阅读体验如同查看代码源码。
- **思考与反思**：
  **“用户触碰到的每一层必须丝滑。”** X Article 是高净值的情报资产，如果排版粗糙，再强大的抓取能力也无法给用户带来愉悦感。
- **终极解法**：
  自研轻量、无重型第三方体积负担的 [`TweetMarkdown.tsx`](../src/renderer/src/components/TweetMarkdown.tsx) 原生渲染引擎：
  1. 智能识别 H1~H4 标题并适配衬线排版；
  2. **专属「⚡ 核心摘要 / 提要」专栏卡片**：将 `> **核心摘要 / 提要**:` 块解析为带浅暖色沉降底色、高亮左边框、闪电徽标与舒适列表行距的高光速览卡片；
  3. 内联配图一键呼出全屏高斯模糊灯箱放大预览；
  4. 链接与推特短链自动对齐还原并支持系统默认浏览器直达。

---

## 四、多大模型与双轨计费认证的最佳实践

针对 2026 年最新大模型生态与用户真实付费习惯，本项目重构了统一 LLM 驱动层，实现了两项关键突破：

### 1. 双轨计费模式解构
- **模式 A：账号订阅白嫖模式（Account Mode / 免 API Key）**
  - 用户已经按月订阅了 ChatGPT Plus（$20/月）或 Google 账号（包含 Gemini 配额）。
  - 通过本地 `agy` 或浏览器自动化拦截 Session，直接复用已付费配额，**0 额外 API 账单**。
- **模式 B：API Key 认证模式（API Key Mode）**
  - **按量付费（Pay-as-you-go）**：用多少 Token 付多少钱（Key 为 `sk-` 开头）。
  - **专属订阅套餐（Token Plan / Code Plan）**：国内厂商推出的按月固定 Token 包（如阿里百炼 Token Plan 的 `sk-sp-` Key，智谱清言的 Coding Plan）。系统自动识别 Key 前缀并无缝分流至专用高速端点（如 `token-plan.cn-beijing.maas.aliyuncs.com` 和 `open.bigmodel.cn/api/coding/paas/v4`），防止误扣普通按量账户余额。

### 2. 2026 主流模型版本锁死（杜绝已弃用版本）
严禁使用历史上已淘汰的模型代号（如 `deepseek-chat`、`moonshot-v1`），全量对齐 2026 最新官方标准并默认开启 High 级思考：
- **Google Gemini**：主力 `gemini-3.8-flash`（思考级 `HIGH`）、长推理 `gemini-3.1-pro`；
- **OpenAI**：主力 `gpt-5.6-sol`（`reasoning_effort: "high"`）；
- **DeepSeek**：主力 `deepseek-flash`（DeepSeek-V4.1-Flash，1M 多模态）；
- **阿里千问 Qwen**：主力 `qwen3.8-flash`（Token Plan 专属优化）；
- **智谱清言 Zhipu**：主力 `glm-5.3-flash`（Code Plan 专属优化）；
- **MiniMax**：主力 `MiniMax-M3`；
- **月之暗面 Kimi**：主力 `kimi-k3`（2.8T 原生推理）。

---

### 坑 13：打包态 argv 形态差异让 dmg 用户完全进不了 CLI（P0）
- **现象**：`argv.length > 2` 的 CLI/GUI 判定在开发态恰好成立，打包后 argv 少一层脚本路径（`[Xtract, --list]` 长度为 2），dmg 用户的 CLI 完全失效，且 277 个开发态测试全部通过也拦不住。
- **解法**：`resolveUserArgs` 按 `process.defaultApp` 区分三种运行形态（纯 Node / Electron 开发 / Electron 打包），过滤 `-psn_*` 与 Chromium 运行时开关（`--remote-debugging-*`/`--inspect*`，否则 CDP 调试会把应用拽进 CLI 再以 unknown option 崩溃）。
- **教训**：**开发态验证的结论只对开发态成立**。凡是依赖进程/宿主形态的逻辑，必须对真实产物做 smoke——这正是第 5 道门禁（打包 smoke）的由来。

### 坑 14：process.exit 在 CI 的 Electron 环境下不生效
- **现象**：GitHub Actions 的 mac runner 上，打包产物的 `xtract --version` 打印版本号后**没有退出**，掉进 default 分支执行完整抓取流水线，最终以 error 退出。本地同产物无法复现。
- **解法**：CLI 全面改为显式控制流——`program.exitOverride()` 让 version/help/选项错误以 `CommanderError` 交回；所有命令分支经统一的 `finish(code)`（设置 `process.exitCode` → 50ms flush 窗口 → 强制退出）后立即 `return`，任何分支不可能串到下一个。
- **教训**：`process.exit` 的隐式终止是「应该生效」而非「必然生效」；管道型 CLI 的分支控制流必须显式闭合，否则 `--help` 触发抓取这类破坏性行为随时可能发生。

### 坑 15：符号链接启动 Electron 应用找不到 Helper.app
- **现象**：`~/bin/xtract` 软链到 `.app/Contents/MacOS/Xtract` 后，每次 CLI 调用刷屏 `FATAL: Unable to find helper app` 与 GPU/network service 错误。
- **根因**：Electron 按进程可执行文件所在目录定位 Helper app——软链启动时解析到 `~/bin/`，那里当然没有 Frameworks。
- **解法**：macOS 快捷方式与 Windows 一致改用 bash shim（`exec "<真实路径>" "$@"`），并在再次点击时自动把旧软链迁移为 shim。

### 坑 16：tsx 转译注入 `__name` 导致 Playwright initScript 静默崩溃
- **现象**：截图脚本的 mock 桥经 `page.addInitScript(fn)` 注入后完全不生效，页面落入降级演示模式；无任何报错，仅能靠 `ReferenceError: __name is not defined` 的 page console 捕获定位。
- **根因**：tsx（esbuild）转译 TS 函数时注入 `__name` 命名 helper，该 helper 只存在于 Node 侧运行时，浏览器上下文没有。
- **解法**：跨上下文注入的脚本一律用**纯 JS 字符串**（数据用 `JSON.stringify` 内联），杜绝经转译的函数。
- **教训**：凡「Node 侧构造、浏览器侧执行」的代码（initScript、evaluate），必须当作纯 JS 环境写。

### 坑 17：mock 桥与真实 IPC handler 结构不一致 = E2E 全绿仍带病
- **现象**：列表抓取完成后 toast 谎报「入库 13 条」（实为 13 条全部重复），用户误以为数据丢失。根因是 handler 返回裸 `Tweet[]`，渲染层按 `{ fetched, inserted, skipped }` 消费拿到全 undefined；E2E 的 mock 桥恰好返回了「正确结构」，19 个 Flow 全绿。
- **解法**：三个抓取管道统一返回 `FetchAndStoreResult`，IPC 透传真实落库统计；完成提示只允许使用真实数字。
- **教训**：**mock 桥的返回结构必须从真实 handler 派生，而不是凭记忆手写**——契约的两端各自「看起来对」时，测试网恰恰在最需要它的地方失效。

### 坑 18：X Article 专栏内嵌推文卡片与分割线实体静默丢弃
- **现象**：抓取汇总盘点类 X Article 专栏长文时，正文中大量引用的推文卡片和段落分割线全部消失，文章各章节仅剩空标题。
- **根因**：
  1. X Article 使用 Draft.js 数据模型，推文与分割线以 `atomic` block 存储，索引 `entityMap` 中的 `TWEET`（包含 `tweetId` 和 `url`）与 `DIVIDER` 实体。此前 `formatArticleContent` 假定 entityMap 仅包含图片，非图片实体被无声过滤；
  2. Twitter 前端异步发出 `TweetResultsByRestIds` 批量获取被引用的 20 条推文，返回的 JSON 是推文对象数组（`data.tweetResult`），而此前监听器仅处理单推对象（`data.tweetResult.result`），导致这些推文被完全漏掉；
  3. `fetchTweetThread` 在捕获主推文后过早退出，未给内嵌推文批量请求留出响应时间，且未向 Article 注入内嵌推文字典。
- **解法**：
  1. `formatArticleContent` 全面支持 `DIVIDER`（渲染为 `---`）与 `TWEET` 实体，无详情时优雅降级为 Markdown 链接卡片，有详情时渲染为包含作者、正文、链接的 Markdown 引用块；
  2. `XClient` 响应监听器识别并解析 `TweetResultsByRestIds`，将内嵌推文注入主推文的 Article 富化流程，并一并增量入库；
  3. 主推文为含有嵌入推文的 Article 时，等待窗口内保留最多 4 秒缓冲，确保异步卡片请求被捕获。
- **教训**：逆向复杂富文本结构时，必须探针先行、全盘打印 `entityMap` 实体类型全集；不能假定富文本里只有图片，对未识别实体必须保留兜底链接，绝不能吞没。

### 坑 19：Node 24 全局 fetch 与项目依赖 undici v8 ProxyAgent 版本冲突
- **现象**：纯 Node.js 流式视频下载器（`downloadVideoStream`）在单元测试对本地回环服务 100% 通过，但真机带 `HTTP_PROXY=http://127.0.0.1:8118` 下载 `video.twimg.com` MP4 时立即报错 `TypeError: invalid onRequestStart method`。
- **根因**：Node 24 内置全局 `fetch` 绑定了内置 `undici` v7，而项目 `package.json` 依赖 `undici@^8.11.2`。将 v8 的 `new ProxyAgent(...)` 作为 `dispatcher` 传给全局 `fetch` 时，两个大版本的内部 Dispatcher 钩子签名不兼容，直接在请求派发阶段抛异常。同时，本地单测因为跳过了回环地址代理而没踩到这条路径。
- **解法**：`downloadVideoStream` 与 `downloadImage` 改为从 `undici` 同源导入 `{ fetch: undiciFetch, ProxyAgent }`，保证 `fetch` 与 `ProxyAgent` 始终来自同一份 `undici` 运行时。
- **教训**：凡是显式传入 `undici` 的 `dispatcher / ProxyAgent`，严禁混用 Node 全局 `fetch`；真机带代理冒烟验证不可省。

### 坑 20：X 新版前端 x-web 切换 TanStack Router SSR 导致单篇 X Article 抓不到正文
- **现象**：抓取 `https://x.com/xaiwind/status/2124724609358631007` 与 `https://x.com/dashiAIxz/status/2124087160907403401` 时，无头模式直接报 `ERR_HTTP_RESPONSE_CODE_FAILURE`（HTTP 403）；即使切到可见窗口返回 200，GraphQL 网络拦截器也完全抓不到 `TweetDetail`，文章只剩时间线里的 95 字标题预览。
- **根因**：
  1. X 新版前端 `x-web` 切流至 **TanStack Router (`$_TSR`) SSR 流式直出**，对带 `HeadlessChrome` UA 的 `/status/...` 请求直接返回空体 403；
  2. 首屏 HTML 直接通过 `<script>` 内联 `kind:"Result.Ok",value:"{\"data\":{\"tweet_result_by_rest_id\":...}}"` 下发整篇专栏，不再额外发出 `/graphql/TweetDetail` XHR 请求，且将元信息（`counts` / `details` / `views`）与完整正文（`content_state`）拆在多个分片中；
  3. 新版 Article 与推文 JSON 大量改为 `snake_case` 与新字段：`cover_media_results`、`entity_map`、`entity_ranges`、`media_items`（`media_id`）、`TWEET` 实体 `tweet_id`、`ApiVideo` 变体 `bit_rate`、`MARKDOWN` 代码块实体以及推文 `media_entities2` / `url_entities`。
- **解法**：
  1. 在 [`parser.ts`](file:///Users/chenzhian/workspace/ai/xtract/src/main/client/parser.ts) 新增 `extractSsrTweetPayloadsFromHtml` 与 `mergeRawTweetPayload`，解码 `$_TSR` 内联载荷（含 `\x3C` 转义）并按 `rest_id` 合并多段分片；`formatArticleContent` 与 `parseTweetResult` 全面双兼容新旧键名及 `MARKDOWN` / `ApiVideo(bit_rate)` / `media_entities2`；
  2. 在 [`XClient.fetchTweetThread`](file:///Users/chenzhian/workspace/ai/xtract/src/main/client/index.ts) 同时监听 HTML SSR 响应与 GraphQL 响应；遇无头 403 时显式提示并自动回退至可见 Chrome 窗口完成抓取。
- **教训**：大厂前端架构迁移（CSR GraphQL → SSR Streaming Hydration）会让纯 XHR 拦截静默归零；单推抓取必须「HTML SSR + GraphQL 网络流」双通道兜底，并始终对真实线上链接做结构探针。

### 坑 21：x-web 全站拒绝 HeadlessChrome (HTTP 403) 与时间线字段全面改版
- **现象**：
  1. `v0.1.3` 为单推同步加了「遇 403 切可见 Chrome 窗口」的临时兜底，导致桌面端点击同步 X Article 频繁弹窗；
  2. 更严重的是关注流、X 列表、博主追踪、搜索全部共用 `launchBrowser(true)`，均直接报 `ERR_HTTP_RESPONSE_CODE_FAILURE`（HTTP 403）；而 `pnpm test` 离线 mock 测试全绿未能拦住；
  3. 即便页面返回 200，新版 `x-web` 时间线载荷的 `instruction.type` 改为 `__typename`、`entryId` 改为 `entry_id`、`content.itemContent` 改为 `content.content`，且列表/博主/搜索首屏改为 SSR HTML 分片直出（`list_by_rest_id_v2` 拆成 4 段分片），旧解析器产出 0 条。
- **解法**：
  1. **单推 / X Article 同步**：改为纯 Node.js `undici.fetch` 直取 SSR HTML（`fetchTweetThreadViaHttpSsr`），0.7–1.2 秒直接拿到全文与内嵌推文，彻底删除可见 Chrome 弹窗；
  2. **四维时间线与热搜**：新增 [`hidden-browser.ts`](file:///Users/chenzhian/workspace/ai/xtract/src/main/client/hidden-browser.ts)，在 Electron 运行时直接复用应用自带的隐藏窗口 `BrowserWindow({ show: false })` + CDP `webContents.debugger` 拦截网络流（零弹窗、零外部 Chrome 进程、原生正常浏览器环境）；
  3. **解析层全量兼容**：`parseTimelineInstructions` 与 `extractTimelineInstructions` 兼容新旧两套时间线字段及 SSR HTML 首屏多片合并。
- **教训**：遇到外部平台协议级变更（如全站拒收 `HeadlessChrome`），**必须立刻排查所有共用同一抓取通道的入口并逐条跑真机冒烟**，绝不能只修单点并依赖离线 mock 测试全绿就发版。

### 坑 22：关注流混入未关注的「为你推荐」账号
- **现象**：用户拉取「关注流」后，列表中出现大量并未关注的账号推文（例如 `@KongYiGC`）。
- **根因**：
  1. 打开 `https://x.com/home` 时，X 默认优先发起 `HomeTimeline`（「为你推荐 / For You」）请求；点击「正在关注」标签后才会发起 `HomeLatestTimelineQuery`；
  2. 旧监听器同时放行了 `HomeLatestTimeline`、`HomeTimeline`、`HomeTimelineV2` 与 `TimelineResponse`。即便点击标签后执行了 `capturedInstructions.length = 0`，由于网络异步竞态，在点击前已发出的 `HomeTimeline` 慢响应在点击后才返回，再次把推荐流推文塞进了关注流。
- **解法**：
  1. 在 [`src/main/client/index.ts`](../src/main/client/index.ts) 抽出协议级纯函数 `isFollowingTimelineUrl`（**只放行** `HomeLatestTimeline*`）与 `isRecommendedTimelineUrl`（**只放行** `HomeTimeline*` 且排除 `HomeLatestTimeline*`），从协议根源彻底杜绝串台；
  2. 切换标签页时对 `aria-selected="true"` 做最多 4 次确认重试，避免 React 水合未完成导致点击落空；
  3. 顺势新增独立的「推荐流」数据源（`source_type = 'recommended'`）与 `--recommended` CLI 选项，让用户按需分别消费关注流与推荐流。
- **教训**：异步网络拦截绝不能靠「时间窗口清空数组」来隔离不同业务接口，必须在 URL / Operation 维度做严格白名单过滤。

### 坑 23：用户名含 5 位以上数字导致推文 ID 误提取，单推同步死等超时
- **现象**：同步 `https://x.com/bobolv235824/status/2125213113838711213` 全文时一直失败，且回退触发后台 Chromium 打印 `Failed to resolve address for stun.l.google.com.` 日志。
- **根因**：全链路 6 处代码使用裸正则 `tweetIdOrUrl.match(/(\d{5,})/)` 提取推文 ID，直接命中了作者用户名 `bobolv235824` 中的 6 位数字 **`235824`** 而非 `/status/` 后的真实 ID `2125213113838711213`。高速 SSR 通道其实 1 秒就完整拿到了 14,807 字全文，却因 `restId !== '235824'` 丢弃结果并回退隐藏浏览器空等不存在的推文直到超时。
- **解法**：在 [`src/main/client/parser.ts`](../src/main/client/parser.ts) 统一收口 `extractTweetId`，**优先匹配 `/status(?:es)?\/(\d{5,})/i`**，仅当不含 `/status/` 路径时回退匹配纯数字，并同步替换全仓库 6 处旧正则。
- **教训**：URL 解析永远按路径语义锚定，切忌对整条 URL 做无锚点的全局数字匹配；任何“只提取数字 ID”的工具函数必须统一收口复用，避免多处复制粘贴埋下同源隐患。

### 坑 24：跳过流程门禁直接编码，导致版本缺少 PRD / Spec / 高保真原型文档
- **现象**：在收到 `v0.1.5` 批量导出新需求后，直接跳进 TDD 与编码实现，并在未经人类评审的情况下提前写入了 `docs/archive/v0.1.5/release-v0.1.5.md` 与本地 `v0.1.5` tag，遗漏了 `~/.gemini/dev-workflow.md` 规定的 `PRD-v0.1.5.md`、`spec-v0.1.5-m1.md`、`prototype-v0.1.5-m1.html` 以及评审门禁。
- **原因**：在连续多轮快节奏修复后产生了“先写代码更快”的惯性，没有在进入新版本号前强制切回「阶段一 PRD → 阶段二 Spec & Prototype → 评审放行 → TDD 开发 → 阶段三 Release & 归档」的标准节拍。
- **解决**：立即撤销过早创建的 `docs/archive/v0.1.5/` 与本地 `v0.1.5` tag，在活跃目录补齐完整的 `docs/prd/PRD-v0.1.5.md`、`docs/spec/spec-v0.1.5-m1.md`、`docs/prototype/prototype-v0.1.5-m1.html` 与 `docs/release/release-v0.1.5.md`（均标为 `status: reviewing`），等待人类审核放行后再归档与打 tag。
- **教训**：**无论需求多清晰，只要开启新版本号，第一步永远是文档门禁（PRD → Spec → Prototype）等人类确认，绝不越级直奔写代码与提前归档。**

### 坑 25：Electron CLI 模式下销毁第 1 个隐藏抓取窗口静默杀进程 + 博主追踪未直连 `/articles`
- **现象**：在 `v0.1.6` 打包态执行 `xtract --user MoonInAI` 或 `xtract --user 3three_AI` 时，第 1 轨 `from:<handle>` 搜索流未命中后打印「切换至博主主页兜底抓取...」，随后进程直接以 Exit Code 0 静默退出、stdout 什么都没输出；而在桌面端「博主追踪」里即使不退出也会先干等 30 秒且在仅抓专栏模式下抓出 0 篇。
- **根因**：
  1. **Electron 生命周期隐蔽行为**：CLI 模式没有常驻主窗口，当 `openElectronHiddenSession()` 结束调用 `win.destroy()` 时，Electron 检测到所有窗口均已关闭，触发 `window-all-closed` 的默认行为直接 `app.quit()` 杀死进程，后续第 2 个抓取窗口与 `stdout` 输出全部来不及执行；
  2. **路由与协议失配**：`FETCH_CONTENT_TYPES=article`（默认）时，`fetchUserTimeline` 仍走 `from:<handle>` 搜索轨（实测 `from:MoonInAI` 返回 0 条且写死硬等 30s）与普通主页 `x.com/<handle>`（实测 `@3three_AI` 最新 21 条 0 篇专栏），而 `x.com/<handle>/articles` 通过纯 HTTP SSR 1 秒即可拿到 12 篇纯专栏。
- **解决**：
  1. 在 [`hidden-browser.ts`](../src/main/client/hidden-browser.ts) 集中注册一次 CLI 模式 `window-all-closed` 守护（`ensureCliWindowCloseGuard` 调用 `event.preventDefault()`），进程退出统一交由 CLI 主控 `finish(code)`；
  2. 在 [`client/index.ts`](../src/main/client/index.ts) 移除 `from:<handle>` 搜索绕路，仅 `article` 模式直指 `/{handle}/articles`，优先 ~1s 纯 HTTP SSR 首屏直出，不足 `limit` 再启隐藏窗口动态翻页与 5s 异常/空态早停。
- **教训**：Electron 同一二进制双模运行（GUI + Headless CLI）中，只要 CLI 会动态创建/销毁隐藏 `BrowserWindow`，就必须显式接管 `window-all-closed`，否则第 1 个窗口一关整个 CLI 就会静默自杀；同时凡是抓特定垂类内容（如专栏），先用真实探针确认平台是否存在专属路由（`/articles`）。

### 坑 26：X 新版 x-web SSR 将 `kind:"Result.Ok"` 压成数字枚举 `kind:0`，导致全站 SSR 首屏解析归零
- **现象**：2026-12-12 抓取单推长文 `https://x.com/gelen5_young/status/2130681191816892575` 返回 0 条推文报错 `未找到推文`；探针检查发现 HTTP 200 返回了 964KB 完整 HTML，包含文章标题、12,803 字 `content_state` 及 `$_TSR`，但 `extractSsrPayloadsFromHtml` 返回空数组。
- **根因**：X 官方前端刚刚将 TanStack Router SSR 内联结果的 `Result` 枚举序列化格式从字符串 `{kind:"Result.Ok",value:"{\"data\":...}"}` 压缩成了数字枚举 `{kind:0,value:"{\"data\":...}"}`（全站单推、博主主页、专栏页统一生效）。旧版解析器硬编码了 `html.includes('Result.Ok')` 与 `/kind:"Result\.Ok",value:"..."/`，导致所有 SSR 分片全部漏匹配。
- **解决**：更新 [`parser.ts`](../src/main/client/parser.ts) 的 `extractSsrPayloadsFromHtml`：
  1. 主正则同时匹配字符串枚举与数字枚举：`kind\s*:\s*(?:"Result\.Ok"|0)\s*,\s*value\s*:\s*"..."`；
  2. 新增抗脆弱兜底通道：若主匹配为 0 且 HTML 含 `{\\"data\\":`，直接扫描 `value:"{\"data\":...}"` 载荷并验证解码对象含合法 `data` 字段（自动排除 `Result.Err`），抵御 X 未来再次调整枚举编码。
- **教训**：解析第三方前端 SSR 序列化格式时，切忌对编译器/打包器可随时压缩的内部枚举名（如 `Result.Ok`）做唯一硬依赖，应以业务数据结构锚点（如 `{"data":...}`）作为抗脆弱兜底。

### 坑 27：X `x-web` 将 SSR GraphQL 内联结果迁至纯 JSON `<script data-graphql-request-stream>`，全文抓取再次归零
- **现象**：`v0.2.0` 发布次日（2026-12-29），抓取 `https://x.com/Hamburgerai/status/2137751711074943433` 全文失败：高速 SSR 通道未命中后回退浏览器，又触发 `page.goto: net::ERR_HTTP_RESPONSE_CODE_FAILURE`。
- **排查**：先对比 `git diff v0.1.7..52c57d0 --stat -- src/main/client/` 为空，排除 `v0.2.0` CLI 重构回归；再用真实 HTML 探针确认 X 前端将 SSR GraphQL 内联载荷从 JS 转义字符串（`$_TSR` 中的 `kind:0,value:"..."`）迁移到了纯 JSON 标签 `<script type="application/json" data-graphql-request-stream="">[...]</script>`（其中请求描述符为 `kind: 0`，响应项为 `kind: 1` 且结果在 `result: { kind: 0, value: { data: { ... } } }`）。旧解析器入口处硬写 `!html.includes('value:')`，直接短路返回空数组。
- **解决**：在 [`src/main/client/parser.ts`](../src/main/client/parser.ts) 的 `extractSsrPayloadsFromHtml` 新增主通道，直接 `JSON.parse` `<script data-graphql-request-stream>` 数组并过滤出 `result.kind` 为 `0` 或 `'Result.Ok'` 且含合法 `data` 对象的载荷，同时保留旧版 `$_TSR` 字符串字面量与 `value:"{\"data\":..."` 兜底通道；在 [`tests/xweb-timeline.test.ts`](../tests/xweb-timeline.test.ts) 补齐 2 条回归用例。
- **验证**：`Hamburgerai/2137751711074943433`（7,707 字、5 图）与 `Khazix0918/2137783884465201645`（10,932 字、14 图、11 段内嵌视频）均恢复为约 1 秒纯 HTTP SSR 直取，发布热修复 `v0.2.1`。
- **教训**：遇到抓取故障先用 `git diff` 排除自身重构回归、再用探针看原始响应字节；解析 SSR HTML 时不要对单一脚本载体（如 `$_TSR`）或字面量特征（如 `value:`）做前置死短路，应按标签语义独立分通道解析并保留向后兜底。

### 坑 28：X `x-web` 单推 SSR 双分片中精简 `media_entities2` 覆写完整 `video_info`，导致单推视频全部丢失
- **现象**：2027-01-01 粘贴单推链接 `https://x.com/guanmo_ai/status/2138279187903291685`（短推视频）时，只抓到了 `video_poster` 缩略图，`video_url` 为 `null`，无法播放与下载；而另一条走「X 列表」时间线抓到的视频长推 `2138669509494141080` 却完全正常。
- **根因**：
  1. 探针对比发现：两条推文走的是不同通道——列表时间线（`parseTimelineInstructions`）下发单个完整节点，不经过 `mergeRawTweetPayload`；而单推纯 HTTP SSR 会在同一页面内对同一 `rest_id` 下发两段 `tweet_result_by_rest_id`——Payload 2 含完整 `media_entities2[0].video_info.variants`，Payload 3 为精简元数据分片（同样是长度为 1 的 `media_entities2`，但剥离了 `video_info`、`id_str`、`expanded_url`）。
  2. `mergeRawTweetPayload` 此前用 `b.media_entities2.length > 0 ? b.media_entities2 : a.media_entities2` 整数组覆盖，直接把 Payload 2 的 `video_info` 抹成了 `undefined`；反向拿第二条长推走单推 SSR 也复现了完全相同的丢视频问题。
  3. 同时，`isTweetContentIncomplete` 未检测「有视频封面无视频直链」的残缺状态，导致受损缓存无法自动补抓；`x-web` 媒体实体去掉 `url` 仅留 `indices` 也导致正文末尾残留媒体 `t.co` 短链。
- **解决**：
  1. 在 [`src/main/client/parser-ssr.ts`](../src/main/client/parser-ssr.ts) 实现实体级字段合并 `mergeMediaEntities` 与 `mergeUrlEntities`，按 `id_str` → `media_url_https` → 下标对齐合并，保护 `video_info.variants` 及扩展字段不被精简分片抹除；
  2. 在 [`src/main/client/parser-tweet.ts`](../src/main/client/parser-tweet.ts) 扩展 `formatTweetTextWithMarkdownUrls` 按原始文本 Unicode 码点 `indices` 安全剥离媒体 `t.co` 短链，并在 `isTweetContentIncomplete` 增加残缺视频判定以触发按需自愈。
- **教训**：合并来自同一 SSR 页面的多段局部 GraphQL 载荷时，绝不能以「非空数组即覆盖」处理实体列表（即使两段数组长度完全相同，信息密度也可能天差地别），必须按实体主键做字段级富化合并。

### 坑 29：X 品牌/产品推文使用 Unified Card（`video_website` 等），视频藏在 `card.legacy.binding_values` JSON 字符串中导致媒体全空
- **现象**：2027-01-01 抓取 `@grok` 的产品演示推文 `https://x.com/grok/status/2127845762830881151` 时，正文正常但 `media_urls` 为空、`video_url` 与 `video_poster` 均为 `null`。
- **根因**：科技大厂与品牌账号发带官网按钮的推广/演示视频时，使用的是 X **Unified Card（`video_website` / `image_website` / `video_carousel_website`）**；其 `media_entities2` 与 `legacy.entities.media` 均为空数组，真正的标准媒体对象（含 `media_url_https` 与 `video_info.variants`）嵌套在 `card.legacy.binding_values` 中 `key === "unified_card"` 的 `value.string_value` JSON 字符串里。
- **解决**：
  1. 在 [`src/main/client/parser-tweet.ts`](../src/main/client/parser-tweet.ts) 新增 `extractUnifiedCardMediaEntities(card)`，安全解析 `unified_card` JSON 并按组件/轮播顺序返回 `media_entities`，统一接入主推、转推与引用推文的既有媒体/视频提取循环；
  2. 在 [`src/main/client/parser-ssr.ts`](../src/main/client/parser-ssr.ts) 的 `mergeRawTweetPayload` 增加 `mergeCardPayload`，保护完整 `card.legacy.binding_values` 不被精简 SSR 分片（仅含 `{ id }`）覆写。
- **教训**：遇到正文正常但常规媒体数组全空的带视频推文，优先检查 `tweetResult.card`（`unified_card`），不要假设所有视频都挂在 `extended_entities` 或 `media_entities2` 下。

---

## 五、交互设计与 Vibe Coding 哲学反思

在整个开发推进过程中，我们始终践行了以下四条交互设计哲学：

1. **为目标设计，不为功能设计**：
   用户要的不是“推特爬虫”，而是“快速获取今日高质量行业情报与新媒体选题”。因此，所有工程细节（去重、过滤水帖、提取短词、时间锁）都在默默为“产出一份高信噪比研报”这一终极目标服务。
2. **不要让用户思考**：
   如果使用一个 CLI 需要用户去打开浏览器开发者工具找 Cookie，这个产品就是不及格的。因此我们打造了 `xtract --login [x|openai|gemini]`，全自动弹窗、捕获并持久化。
3. **反馈引导行动，透明胜过沉默**：
   大模型思考可能长达 2~3 分钟。与其让终端陷入令人焦虑的黑屏死寂，不如以流式日志明确告知：
   `  ↳ ⚡ 已建立流式通道，正在深度推理与多方观点推演...`
   `  ↳ ✍️ 思考推演完成，正在生成结构化研报正文...`
   每一刻的系统状态都不言自明。
4. **约束先行，测试护航**：
   改代码前先定 `GEMINI.md` 规则；改完代码立即跑 `pnpm test` 全量自动化测试。每一次迭代都保证 100% 绿灯，绝不带病交付。
5. **警惕条件排他的连锁副作用（图文推文图片消失案复盘）**：
   在支持视频推文的封面提取时，为了兼顾视频 poster 兜底，写下了无条件的 `posterUrl = selectedTweet.media_urls?.find(!isVideo)`，紧接着在图片渲染时无差别过滤掉 `m !== posterUrl`。这一看似无害的过滤导致所有纯图文推文的首张配图（以及所有单图推文）被当场排空，配图容器直接消失。同时，为了所谓的截断判定，粗暴地将 `< 120` 字符且包含 `t.co` 的短推文误判为 incomplete，导致带图短推文每次点击都被强制二次拉取。
   **教训**：媒体类型必须强解耦（视频是视频，配图是配图），严禁将特定媒体形态的兜底逻辑泄漏给全局；协议逆向必须深刻理解平台设计（Twitter 的短推文末尾附带 t.co 是天然媒体附件，只有带省略号的才是真正截断）。

---

*“在 AI 时代，代码只是副产物，真正沉淀下来的是对真实问题的第一性洞察与抗脆弱的系统架构。”*
