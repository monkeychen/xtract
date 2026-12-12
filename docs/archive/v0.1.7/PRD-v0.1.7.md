---
doc: PRD
product: v0.1.7
milestone: -
date: 2026-12-09
status: approved
---

# Xtract PRD - v0.1.7（全入口输入守卫、博主专栏直连快车道与防卡死加固）

> **版本标识**：v0.1.7  
> **状态**：✅ 已评审通过（Approved）  
> **前置版本**：[PRD-v0.1.6.md](../archive/v0.1.6/PRD-v0.1.6.md)  
> **版本性质**：核心稳定性与交互边界修复——消除「博主追踪」在专栏模式下长时间卡死与漏抓专栏、消除「全网搜索」空结果硬等 60 秒、补齐各入口误贴单推链接的 0 秒拦截与引导提示，并修复 Electron CLI 多隐藏窗口提前退出的缺陷。

---

## 1. 背景与目标

基于 `v0.1.6` 真机实测与探针取证，当前抓取链路与入口交互存在 4 个高频痛点：

1. **「博主追踪」在默认专栏模式下漏抓且白等 30 秒**：
   - 用户默认配置 `FETCH_CONTENT_TYPES=article`（仅抓 X Article 专栏），但 `fetchUserTimeline` 先强行绕道 `from:<handle>` 搜索流（实测对 `@MoonInAI` 返回 0 条且硬等 30 秒），再兜底访问普通主页 `x.com/<handle>`（实测 `@3three_AI` 最新 21 条全是短推、0 篇专栏），未直连 `x.com/<handle>/articles` 专属专栏页，也未走纯 HTTP SSR 1 秒首屏快车道。
2. **「博主追踪」与「X 列表」缺少单推 URL 边界守卫**：
   - 在「博主追踪」误贴 `https://x.com/<author>/status/<id>` 时，系统未做拦截，直接拼接畸形地址导致双轨超时卡死约 90 秒；
   - 在「X 列表」误贴推文链接时，正则 `/(\d{5,})/` 将推文 ID 误当成 List ID 请求并误报「列表不存在」；
   - 同时「全网搜索」承接单推链接时，右侧主按钮仍常驻显示「🔄 抓取最新 20 条」，缺少直观的单推抓取反馈。
3. **「全网搜索」搜不到结果时硬等 60 秒**：
   - `fetchSearchTimeline` 缺少空结果 DOM 早停检测，搜冷门词或 X 返回空流时必须空转至 `Math.max(30, timeout)`（默认 60 秒）。
4. **Electron CLI 多隐藏窗口任务提前暴毙**：
   - 打包态 CLI 模式下未拦截 Electron `window-all-closed` 默认行为，销毁第 1 个隐藏抓取窗口时整个进程直接退出，导致需连续开多个隐藏窗口的命令（如 `--user`、`--trends-digest`）静默中断。

**本版目标**：守住各数据源入口的清晰职责边界（单推链接归「全网搜索」，其余入口 0 秒拦截并给出行动指引），同时重构「博主追踪」为「`/articles` 专属页 + 纯 HTTP SSR 优先 + 隐藏窗口早停翻页」，补齐「全网搜索」空结果早停与 CLI 多窗口生命周期保护。

---

## 2. 用户故事

- **US1（误贴链接即时引导，绝不白等）**：作为桌面端用户，当我不小心把单篇推文链接粘贴进「博主追踪」或「X 列表」时，我希望系统立刻拦截并明确告诉我应该切到「全网搜索」抓取（同时顺手帮我提示正确的 `@handle`），而不是白等一分多钟后失败。
- **US2（在全网搜索贴单推链接不言自明）**：作为桌面端用户，当我在「全网搜索」框中粘贴推文链接或推文 ID 时，我希望抓取按钮直接显示「⚡ 抓取该篇推文」，一眼就知道点它就能抓这篇，而不用怀疑为什么写着「抓取最新 20 条」。
- **US3（博主专栏极速直抓，不再漏抓卡顿）**：作为开启「仅抓专栏文章」的深度阅读者，当我在「博主追踪」输入 `@3three_AI` 或 `@MoonInAI`（或粘贴其主页链接）并点击抓取时，我希望系统直接访问该博主的 `/articles` 专栏页并优先 1 秒 SSR 直出，需要更多篇数时在几秒内翻页补齐，不再被大量普通短推淹没或卡死 30 秒。
- **US4（无结果快速结束 + CLI 多步任务稳定）**：作为桌面端与 CLI 自动化用户，当我搜索无结果关键词、追踪不存在的账号，或用 CLI 执行多窗口抓取命令时，我希望 5 秒内获得明确结果，且 CLI 进程不会中途静默退出。

---

## 3. 功能需求与验收标准 (F & AC)

> 功能编号全局连续，接续 `v0.1.6`（F8–F10）。

### F11：全入口输入边界守卫与单推抓取交互引导
守住各数据源 Tab 的职责边界：单篇推文 URL 统一由「全网搜索」承接；「博主追踪」与「X 列表」在输入错误类型链接时 0 秒拦截并引导行动。

- **AC11.1（博主追踪输入守卫与主页 URL 归一化）**：
  - 提供纯函数规范化与校验逻辑：
    - 输入为**单推链接**（匹配 `/status/<digits>` 或 `/statuses/<digits>`）时，**立即拦截（0 网络请求）**，返回提示文案明确告知切至「全网搜索」抓取，并在链接包含合法用户名时附带提示 `若要追踪该博主，请输入 @<handle>`；
    - 输入为**X 列表链接**（匹配 `/i/lists/<digits>`）时，**立即拦截**，提示切至「X 列表」入口抓取；
    - 输入为**博主主页链接**（如 `https://x.com/MoonInAI`、`https://x.com/3three_AI/articles`、`https://twitter.com/sama?s=20`）时，自动提取纯 handle（不含 `@` 与子路径）并正常执行追踪；
    - `XClient.fetchUserTimeline` 后端同步执行同等前置校验：若直接传入单推链接，立刻抛出明确错误提示改用 `--view <URL>`；若传入主页链接则自动提取 handle。
- **AC11.2（X 列表输入守卫）**：
  - 在「X 列表」自定义输入与 `XClient.fetchListTimeline` 入口增加前置守卫：
    - 输入匹配**单推链接**（含 `/status/<digits>`）时，**立即拦截（0 网络请求）**，明确提示切至「全网搜索」抓取，不再将推文 ID 误当 List ID 请求；
    - 输入为不含 5 位以上数字 ID 的非空字符串（或普通博主主页链接）时，立即拦截并提示输入正确的 X 列表链接（`x.com/i/lists/...`）或纯数字 List ID。
- **AC11.3（全网搜索单推态按钮自适应与完整 URL 透传）**：
  - 在「全网搜索」Tab 中，当输入框值命中 `extractTweetIdFromQuery`（完整推文 URL 或纯数字推文 ID）时：
    - 主操作按钮文案动态切换为 `⚡ 抓取该篇推文`（加载中为 `⏳ 正在抓取...`），隐藏下拉条数选择箭头（`20/50/100 条` 菜单），避免语义冲突；
    - 调用 `api.viewTweet` 时透传原始完整 URL（不再提前剥离作者名为裸 ID），保证后端精准拼接 `https://x.com/{author}/status/{id}`。

### F12：博主追踪「专栏直连 `/articles` + 纯 HTTP SSR 快车道」重构
彻底解决博主追踪在专栏模式下漏抓专栏与绕路搜索干等 30 秒的问题。

- **AC12.1（内容类型驱动的目标页路由）**：
  - `XClient.fetchUserTimeline(username, options)` 移除原有的 `from:<handle>` 搜索流前置主轨；
  - 当生效的 `contentTypes` 仅包含 `['article']` 时，直指 `https://x.com/${cleanUser}/articles`；当包含 `note` 或 `short` 时，直指 `https://x.com/${cleanUser}`。
- **AC12.2（纯 HTTP SSR 首屏快车道）**：
  - 访问目标页前，优先通过纯 HTTP SSR 通道（复用 `undici` + `buildXCookieHeader()` + `Config.HTTP_PROXY` + `extractSsrTimelineTweetsFromHtml`）拉取首屏推文并按 `contentTypes` 过滤：
    - 若首屏已满足 `>= limit` 条，直接返回结果（~1 秒完成，不启动隐藏窗口）；
    - 若首屏条数 `< limit`（如 `/articles` 首屏 12 篇而 `limit=20`）或 SSR 未命中，保留已获取条目并自动进入隐藏窗口继续向后翻页补齐（按 `tweet_id` 去重合并）。
- **AC12.3（隐藏窗口动态翻页与空态/异常 5 秒早停）**：
  - 隐藏窗口访问博主页或 `/articles` 页时，同步监听首屏 SSR HTML 与 GraphQL（`UserArticles`、`UserOriginalsTimeline`、`UserTweets`、`UserTweetsAndReplies`）；
  - 第 3 秒起检查页面 DOM：若检测到账号不存在或已封禁（`This account doesn’t exist` / `Account suspended`），**5 秒内主动抛错**并给出清晰原因；若 `/articles` 页显示该博主暂无专栏空态，**5 秒内结束轮询**返回已有结果；
  - 翻页采用「捕获批次数达标 / 连续 2 轮无新增批次 / 硬上限」三重早停判据，禁止固定死等。

### F13：全网搜索空结果快速早停
解决「全网搜索」关键词无命中时硬等 30–60 秒的假死体验。

- **AC13.1（搜索无结果 DOM 早停）**：
  - `XClient.fetchSearchTimeline` 在等待首批响应期间（第 3 秒起），检测页面 DOM 是否出现 X 空结果提示（如 `No results for` / `没有找到` / `找不到与`）或已收到空条目 `SearchTimeline` 响应；
  - 一旦确认无结果，立即退出等待并返回 `[]`（总耗时 ≤ 6 秒），不再硬等 `Math.max(30, timeout)` 秒。

### F14：Electron CLI 多隐藏窗口生命周期稳定化
修复打包态 CLI 连续执行多个隐藏窗口任务时进程提前退出的缺陷。

- **AC14.1（拦截 CLI 模式 `window-all-closed` 退出）**：
  - `openElectronHiddenSession` 在 CLI 模式运行期间确保不会因某个隐藏 `BrowserWindow` 销毁而触发 Electron 默认 `app.quit()` 杀死进程；
  - 连续两次或多次调用 `openElectronHiddenSession`（例如 `--user`、`--trends-digest`、`--export-ids`）均能完整执行并由主控 `finish(code)` 正常输出 JSON 后退出。

---

## 4. 里程碑划分

| 里程碑 | 目标 | 覆盖 F / AC | 涉及前端 UI | 涉及外部系统 / 接口 |
| :--- | :--- | :--- | :---: | :--- |
| **M1** | 全入口输入守卫与单推按钮自适应 + 博主追踪 `/articles` SSR 快车道与早停 + 全网搜索空结果早停 + Electron CLI 多窗口生命周期修复 + 全量自动化 E2E 与五道门禁 | F11（AC11.1–AC11.3）、F12（AC12.1–AC12.3）、F13（AC13.1）、F14（AC14.1） | 是（需高保真原型：输入拦截提示、全网搜索单推按钮态） | 是（X SSR/GraphQL 协议拦截、Electron 隐藏窗口生命周期、CLI 多会话、Playwright GUI E2E） |

---

## 5. 非目标 (Out of Scope)

为防止范围蔓延，以下内容明确不纳入 `v0.1.7`：
- **不新增独立的「单推抓取」顶栏第 6 个 Tab**：保持现有五维数据源结构简洁克制，单推继续统一收口在「全网搜索」；
- **不在「博主追踪」或「X 列表」自动代抓单推或自动静默切 Tab**：严格遵循职责单一，拦截后给出明确行动指引；
- **不重构「关注流 / 推荐流」抓取机制**：两者当前运行稳定，保持现状；
- **不引入 Playwright HeadlessChrome 反检测对抗**：打包版与桌面端统一使用纯 HTTP SSR + Electron 内置隐藏窗口。
