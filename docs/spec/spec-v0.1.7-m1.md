---
doc: spec
product: v0.1.7
milestone: m1
date: 2026-12-10
status: approved
---

# Xtract M1 技术设计规格：全入口输入守卫、博主专栏直连快车道与防卡死加固

> **所属版本**：[PRD-v0.1.7.md](../prd/PRD-v0.1.7.md)  
> **里程碑**：M1  
> **状态**：✅ 已评审通过（Approved）  
> **配套高保真原型**：[prototype-v0.1.7-m1.html](../prototype/prototype-v0.1.7-m1.html)

---

## 1. 本里程碑目标与覆盖的 F / AC

彻底解决 Xtract 各数据源入口的输入误用卡死问题与「博主追踪 / 全网搜索」的底层长耗时卡顿问题：
1. 在「博主追踪」「X 列表」入口前置拦截单推 URL 并给出清晰行动引导，在「全网搜索」识别单推 URL 时自适应按钮文案并透传完整 URL；
2. 重构 `fetchUserTimeline`：移除绕路搜索轨，按 `contentTypes` 直连 `/{handle}/articles` 或 `/{handle}`，优先走 ~1 秒纯 HTTP SSR 快车道，超首屏再启隐藏窗口动态翻页 + 5 秒异常/空态早停；
3. 为 `fetchSearchTimeline` 补齐空结果 DOM 早停（3–6 秒内收尾，不再硬等 60 秒）；
4. 在 Electron CLI 模式下保护 `window-all-closed` 生命周期，杜绝多隐藏窗口任务中途静默杀进程。

- **覆盖功能**：`F11`、`F12`、`F13`、`F14`
- **覆盖验收标准**：`AC11.1`–`AC11.3`、`AC12.1`–`AC12.3`、`AC13.1`、`AC14.1`

---

## 2. 关键功能设计思路

### 2.1 全入口输入守卫与单推按钮自适应 (`logic.ts`, `useStudioData.ts`, `StudioDataSourceBar.tsx`, `client/index.ts`)

#### A. 纯函数规则层（前端 `src/renderer/src/views/studio/logic.ts` + 后端共用语义）
1. **推文链接识别（`parseTweetUrlInfo` / `extractTweetIdFromQuery`）**：
   - 增强 `extractTweetIdFromQuery(query)`：同时支持 `/status/<digits>`、`/statuses/<digits>`（大小写不敏感）与纯 5 位以上数字 ID；
   - 辅助提取推文链接里的作者 handle：`match(/https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,30})\/status(?:es)?\/(\d{5,})/i)`，若作者段为 `i` 则视为无用户名。
2. **博主追踪输入校验与归一化（`validateCrawlTarget('user', target)` + `normalizeUserHandleInput(raw)`）**：
   - 保留既有空值校验（`''` 或 `'@'` → `{ ok: false, message: '请输入要追踪的博主用户名（如 @username）' }`）；
   - 命中推文 URL（`/status(es)?/\d{5,}`）→ 立即拦截：
     - 若链接含具体作者名（如 `MoonInAI`）：`检测到单篇推文链接，请切至「全网搜索」抓取；若要追踪该博主，请输入 @MoonInAI`
     - 若链接作者为 `i` 或无法提取：`检测到单篇推文链接，请切至「全网搜索」抓取；若要追踪博主，请输入博主用户名（如 @username）`
   - 命中 X 列表 URL（`/i/lists/\d{5,}`）→ 立即拦截：`检测到 X 列表链接，请切至「X 列表」入口抓取`；
   - 命中其他 `http(s)://` 链接：
     - 匹配 `https?://(www.)?(x|twitter).com/<handle>(/.*)?` 且 `<handle>` 不在保留路径集合（`i`, `home`, `explore`, `search`, `notifications`, `messages`, `settings`, `compose`, `intent`）内 → 合法，由 `normalizeUserHandleInput` 归一化为 `<handle>`；
     - 其余非法 URL（如外站链接或 `https://x.com/home`）→ 立即拦截：`请输入有效的博主用户名（如 @username）或博主主页链接`；
   - 普通文本（`karpathy` / `@karpathy`）→ 合法，去前缀 `@` 与首尾空格。
3. **X 列表输入校验（`validateListTarget(raw)`）**：
   - 保持 `validateCrawlTarget('lists', '')` 返回 `{ ok: true }`（不破坏既有单测契约）；
   - 新增 `validateListTarget(raw: string): { ok: true; listId: string } | { ok: false; message: string }` 供 `handleCrawl('lists')` 调用：
     - 空值 → `{ ok: false, message: '请选择或输入有效的 X 列表 ID 或链接' }`；
     - 命中单推 URL（`/status(es)?/\d{5,}`）→ `{ ok: false, message: '检测到单篇推文链接，请切至「全网搜索」抓取；此处需填写 X 列表链接（x.com/i/lists/...）或纯数字 List ID' }`；
     - 匹配 `/\/lists\/(\d{5,})/i` 或纯数字 `/^(\d{5,})$/` → `{ ok: true, listId }`；
     - 其余非合法列表输入 → `{ ok: false, message: '请输入有效的 X 列表链接（如 https://x.com/i/lists/123456）或纯数字 List ID' }`。
4. **全网搜索单推态 UI 与完整 URL 透传（`StudioDataSourceBar.tsx` + `useStudioData.ts`）**：
   - 在 `StudioDataSourceBar.tsx` 的 `dataSource === 'search'` 区块内计算 `const isSingleTweetQuery = Boolean(extractTweetIdFromQuery(searchQuery.trim()))`；
   - 当 `isSingleTweetQuery === true` 时：
     - `#label-crawl-search` 文案切换为 `⚡ 抓取该篇推文`（加载中保持 `⏳ 正在抓取...`）；
     - 隐藏 `.split-btn-arrow` 下拉箭头和 `#menu-search`（不展示「20/50/100 条」选项），且主按钮圆角补齐全圆角；
   - 在 `useStudioData.ts` 第 569–575 行：调用 `api.viewTweet(effectiveQuery, { forceRefresh: true, exportMd: true })`（保留完整 URL，不再只传裸 `tweetId`），同时提示 Toast 使用提取的 `tweetId`；
   - 在 `useStudioData.ts` 的 `source === 'user'` 分支：抓取前通过 `normalizeUserHandleInput(effectiveUser)` 得到纯 `handle`，传给 `api.fetchUser(handle, ...)` 与后续 `loadLocalTweets(..., handle)`；
   - 优化 `useStudioData.ts` 中的 `showToast(msg, durationMs = 3000)`：引入 `toastTimerRef` 在每次触发时先 `clearTimeout` 防止连点误关；普通轻提示默认停留 `3000ms`，拦截/报错类引导提示停留 `5000ms`。
5. **后端防御性校验对齐（`src/main/client/index.ts`）**：
   - `parseUserTarget(input)`（导出纯函数，便于单测）：
     - 若为单推 URL → 抛出含「改用 `--view <URL>`」的明确错误；
     - 若为 X 列表 URL → 抛出含「改用 `--x-list <URL>`」的明确错误；
     - 若为博主主页 URL → 提取纯 handle；
   - `parseListTarget(input)`（导出纯函数，便于单测）：
     - 若为单推 URL → 抛出含「改用 `--view <URL>`」的明确错误；
     - 若不匹配 `/lists/(\d{5,})` 且非纯 5 位以上数字 → 抛出无效列表错误。

---

### 2.2 博主追踪「专栏直连 `/articles` + 纯 HTTP SSR 快车道」(`src/main/client/index.ts`)

1. **目标路由纯函数（`resolveUserTimelineUrl(cleanUser, contentTypes)`）**：
   - 若 `contentTypes.length === 1 && contentTypes[0] === 'article'` → 返回 `https://x.com/${cleanUser}/articles`；
   - 否则 → 返回 `https://x.com/${cleanUser}`。
2. **纯 HTTP SSR 时间线抽取器（`fetchTimelineViaHttpSsr(targetUrl, options)`）**：
   - 复用 `undici` + `ProxyAgent(Config.HTTP_PROXY)` + `buildXCookieHeader()`（与单推 `fetchTweetThreadViaHttpSsr` 一致）；
   - 请求 `targetUrl`（超时 `Math.min(timeoutMs, 15000)`），HTTP 200 时用 `extractSsrTimelineTweetsFromHtml(html)` 解析全部首屏推文；
   - 同时检查 HTML 是否含明确账号不存在/封禁特征（仅作为辅助提示，由浏览器兜底二次确认以防误判）；
   - 返回原始首屏 `Tweet[]`（网络异常或非 200 返回 `[]`，平滑降级不中断）。
3. **`fetchUserTimeline` 执行流程（彻底移除 `from:<handle>` 搜索绕路）**：
   ```
   input ──▶ parseUserTarget() ──▶ resolveUserTimelineUrl(cleanUser, contentTypes)
         ──▶ [快车道] fetchTimelineViaHttpSsr(targetUrl) (~1s)
               ├── 按 contentTypes 过滤后条数 >= limit ──▶ 直接返回 (零隐藏窗口!)
               └── 不足 limit (如 /articles 首屏 12 篇而 limit=20，或 SSR 返回 0 篇)
                     ──▶ 保留首屏 SSR 推文，启动隐藏窗口访问同一 targetUrl
                           ├── 监听 SSR HTML + GraphQL (UserArticles / UserOriginalsTimeline / UserTweets / UserTweetsAndReplies)
                           ├── 第 3 秒起检测页面 DOM：
                           │     • 账号不存在 / 已封禁 ──▶ 5s 内抛错终止
                           │     • 无内容空态 (如该博主未发布任何文章) ──▶ 5s 内提前结束返回已有条目
                           ├── 动态翻页 (复用 shouldScrollUserTimeline 判据：捕获够目标或连续 2 轮无新增批次或达硬上限即停)
                           └── 按 tweet_id 去重合并 + matchesContentTypes 过滤返回 slice(0, limit)
   ```
4. **防卡死时间预算**：
   - 纯 HTTP SSR 命中并满足 `limit`：**~1 秒**；
   - `/articles` 首屏 12 篇 + 翻 1 页拿满 20 篇：**~5–8 秒**；
   - 账号不存在 / 博主无专栏空态：**≤ 5 秒早停**（原逻辑最多干等 90 秒）。

---

### 2.3 全网搜索空结果快速早停 (`src/main/client/index.ts`)

1. 在 `fetchSearchTimeline` 中新增状态标志 `let searchEmptyDetected = false`：
   - **协议层判定**：当捕获到 `SearchTimeline` 响应（status 200），即便 `extractTimelineInstructions(data)` 为空数组或解析后 `parseTimelineInstructions(inst)` 为 0 条推文，标记 `receivedEmptySearchResponse = true`；
   - **DOM 层判定**（纯函数 `detectSearchEmptyDomText(bodyText)` 便于单测）：第 3 秒起在轮询循环内检测页面文本是否含 X 官方空结果文案（`No results for`、`Try searching for something else`、`没有找到`、`找不到与`、`换个关键词试试`）且页面无 `[data-testid="tweet"]`；
   - 满足任一条件（DOM 明确空结果，或已收到 `SearchTimeline` 空响应满 2 秒仍无推文），立即 `break` 退出等待循环，跳过后续翻页并直接返回 `[]`（总耗时 ≤ 6 秒）。

---

### 2.4 Electron CLI 多隐藏窗口生命周期稳定化 (`src/main/client/hidden-browser.ts`)

1. **根因**：在 CLI 模式下（无主 GUI 窗口），`openElectronHiddenSession()` 创建临时 `BrowserWindow`；任务结束调用 `win.destroy()` 时，Electron 检测到所有窗口均已关闭，触发 `window-all-closed` 事件，若未注册监听阻止默认退出，Electron 会立刻执行 `app.quit()` 杀死进程，导致第 2 个隐藏窗口任务根本来不及执行。
2. **修复方案**：
   - 在 `hidden-browser.ts` 维护模块级布尔标记 `let cliWindowGuardRegistered = false`；
   - 新增可单测纯辅助函数 `ensureCliWindowCloseGuard(app, isCliMode)`：在 `openElectronHiddenSession` 启动前，若 `isCliMode` 为真且尚未注册，挂载 `app.on('window-all-closed', (e) => { e?.preventDefault?.(); })`（并记录 `cliWindowGuardRegistered = true`）；
   - CLI 正常退出仍由 `src/main/index.ts` 的 `finish(code)` 统一控制，绝不造成孤儿进程挂起。

---

## 3. 数据模型 / 接口定义

本里程碑**不涉及 SQLite 表结构或 IPC 通道名变更**，仅新增若干可测试的纯函数契约：

```ts
// src/renderer/src/views/studio/logic.ts
export function normalizeUserHandleInput(raw: string): string;
export function validateListTarget(
  raw: string
): { ok: true; listId: string } | { ok: false; message: string };
// 既有 validateCrawlTarget('user', target) 增强支持推文 URL / 列表 URL / 非法 URL 拦截
// 既有 extractTweetIdFromQuery(query) 同步兼容 /statuses/<id>
```

```ts
// src/main/client/index.ts
export function parseUserTarget(input: string): string;
export function parseListTarget(input: string): string;
export function resolveUserTimelineUrl(
  cleanUser: string,
  contentTypes: readonly TweetContentType[]
): string;
export function detectUserProfileStatusText(bodyText: string): 'not_found' | 'suspended' | 'empty_articles' | null;
export function detectSearchEmptyDomText(bodyText: string): boolean;
export function shouldContinueUserScroll(state: {
  capturedCount: number;
  limit: number;
  stagnantRounds: number;
  round: number;
  maxRounds: number;
}): boolean;
```

```ts
// src/main/client/hidden-browser.ts
export function ensureCliWindowCloseGuard(
  appLike: { on?: (event: string, listener: (...args: any[]) => void) => void } | undefined,
  isCli: boolean
): boolean;
```

---

## 4. 关键决策记录

| 决策项 | 结论 | 为什么（Rationale） | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- | :--- |
| **单推 URL 归「全网搜索」，其余入口拦截提示而非静默代抓** | `博主追踪` / `X 列表` 0 秒拦截并提示切至「全网搜索」 | 保持 5 个数据源 Tab 职责边界清晰，防止入库来源（`search`）与当前视图语义打架 | 0 秒获知正确入口与建议的 `@handle`，不再白卡 90 秒或误报「列表不存在」 | 放弃在「博主追踪」静默抓单推或自动切 Tab |
| **博主追踪移除 `from:<handle>` 搜索前置轨，改用 `/articles` 路由 + SSR 优先** | 仅 `article` 模式直走 `/{handle}/articles`，其他走 `/{handle}`，优先 ~1s 纯 HTTP SSR | X 新版 `x-web` 首屏已自带 SSR 数据；`from:<handle>` 既常返回 0 条又硬等 30s，历史绕路前提已失效 | 专栏博主从「卡 30s 且 0 篇」变成「1s 秒出 12 篇，5s 翻页补齐 20 篇」 | 放弃维护 `from:<handle>` 双轨逻辑 |
| **保留 `validateCrawlTarget('lists', '')` 返回 `{ ok: true }`，单列 `validateListTarget`** | 列表校验抽独立纯函数，在 `handleCrawl('lists')` 调用 | 兼容既有契约与单测（下拉菜单选已有列表时不经自定义输入框） | 下拉选列表与自定义输链接互不干扰，误贴推文链接 0 秒拦截 | 放弃修改旧函数签名破坏存量单测 |
| **CLI 隐藏窗口生命周期在 `hidden-browser.ts` 集中守护** | 模块内仅注册一次 `window-all-closed` 空/preventDefault 监听 | 所有 CLI 多窗口命令（`--user`、`--trends-digest`、`--export-ids`）共享同一入口，一次修完根治 | CLI 多步任务不再中途静默退出，稳定输出 JSON | 放弃在每个 CLI 子命令里分散写兜底 |

---

## 5. 测试策略

### 5.1 单元测试（TDD 红 → 绿）
| 编号 | 文件 | 测试内容 | 覆盖 AC | 类型 |
| :--- | :--- | :--- | :--- | :---: |
| UT-1 | `tests/studio-crawl.test.ts` | `validateCrawlTarget('user', ...)` 拦截单推链接（含带作者与 `/i/status/`）、拦截列表链接、拦截非法外链、放行博主主页链接（含 `/articles`、`?s=20`）；`normalizeUserHandleInput` 精准提取 handle；`validateListTarget` 拦截推文链接与无效文本、放行列表 URL 与纯数字 ID；`extractTweetIdFromQuery` 兼容 `/statuses/` | AC11.1–AC11.3 | 单元 |
| UT-2 | `tests/user-timeline-v017.test.ts` | `parseUserTarget` / `parseListTarget` 后端拦截单推 URL 并给出 CLI `--view` 指引、提取主页 handle；`resolveUserTimelineUrl` 仅 `article` 路由至 `/{handle}/articles`，含 `note`/`short` 路由至 `/{handle}`；`detectUserProfileStatusText` 识别账号不存在/封禁/无文章空态；`shouldContinueUserScroll` 验证达标/连续无新增/硬上限三重早停 | AC11.1, AC11.2, AC12.1–AC12.3 | 单元 |
| UT-3 | `tests/user-timeline-v017.test.ts` | `fetchUserTimeline` 集成行为测试（stub `fetchTimelineViaHttpSsr` 与 `openCrawlSession`）：① SSR 命中且数量 `>= limit` 时直接返回、不调用 `openCrawlSession`；② SSR 返回 `< limit` 时合并去重并进入隐藏窗口翻页，且请求 `/{handle}/articles` 而非 `from:` 搜索；③ 隐藏窗口检测账号不存在时立即抛错 | AC12.1–AC12.3 | 集成 |
| UT-4 | `tests/user-timeline-v017.test.ts` | `detectSearchEmptyDomText` 覆盖中英文空结果提示；`fetchSearchTimeline` 在模拟空结果 DOM 时迅速返回 `[]` 而非卡至超时 | AC13.1 | 单元/集成 |
| UT-5 | `tests/user-timeline-v017.test.ts` | `ensureCliWindowCloseGuard` 在 CLI 模式下仅注册一次 `window-all-closed` 保护监听，GUI 模式下不重复干扰；验证连续关闭窗口不触发退出 | AC14.1 | 单元 |

### 5.2 端到端测试（Playwright 真实浏览器）
| 编号 | 文件 | 场景 | 覆盖 AC |
| :--- | :--- | :--- | :---: |
| E2E-27 | `tests/gui-workbench.e2e.test.ts` | **Flow 27**：① 在「博主追踪」输入推文 URL 点抓取 → 断言 0 次调用 `fetchUser`、Toast 显示切至「全网搜索」与 `@handle` 引导；输入博主主页 URL `https://x.com/MoonInAI/articles` → 断言归一化为 `MoonInAI` 调用 `fetchUser`；② 在「X 列表」选自定义列表输入推文 URL 点抓取 → 断言 0 次调用 `fetchList`、Toast 显示切至「全网搜索」提示；③ 在「全网搜索」输入关键词时主按钮显示「抓取最新 20 条」且下拉箭头可见；输入推文 URL 时主按钮切换为 `⚡ 抓取该篇推文` 且下拉箭头隐藏，点击后 `viewTweet` 收到完整 URL | AC11.1–AC11.3 |

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| T1 | 前端纯函数输入守卫：`logic.ts` 增强 `validateCrawlTarget('user')`、`normalizeUserHandleInput`、`validateListTarget`、`extractTweetIdFromQuery`（TDD） | AC11.1–AC11.3 | - | ✅ 完成 (`studio-crawl.test.ts` 28/28 通过) |
| T2 | 前端交互接入：`StudioDataSourceBar.tsx` 单推态按钮自适应 + `useStudioData.ts` 接入 `validateListTarget` / `normalizeUserHandleInput` / 完整 URL 透传 | AC11.1–AC11.3 | T1 | ✅ 完成 (`lint` + `tsc` + `vite build` 0 Error) |
| T3 | 后端输入校验 + `fetchUserTimeline` 重构（`/articles` 路由、纯 HTTP SSR 快车道、隐藏窗口动态翻页与 5 秒空态/异常早停，移除 `from:` 搜索轨）（TDD） | AC11.1, AC11.2, AC12.1–AC12.3 | - | ✅ 完成 (`user-timeline-v017.test.ts` 16/16 通过) |
| T4 | `fetchSearchTimeline` 空结果 DOM/协议早停 + `hidden-browser.ts` CLI `window-all-closed` 生命周期保护（TDD） | AC13.1, AC14.1 | - | ✅ 完成 (`user-timeline-v017.test.ts` 20/20 通过) |
| T5 | 补齐 GUI E2E Flow 27、版本号升至 `0.1.7`、全量跑通 `pnpm verify` 五道门禁并回填验收记录与真机探针实测验证 | AC11.1–AC14.1 | T1–T4 | ✅ 完成 (`pnpm verify` 五道门禁全绿，414/414 用例通过) |

---

## 7. 界面与 F / AC 映射

对应高保真交互原型：[prototype-v0.1.7-m1.html](../prototype/prototype-v0.1.7-m1.html)。

| 原型视图 / 控件 | 对应实现组件 / ID | 覆盖 F / AC | 交互与视觉规范 |
| :--- | :--- | :--- | :--- |
| 博主追踪输入单推 URL 的拦截 Toast | `StudioView` Toast (`#toast-message`) + `useStudioData.handleCrawl('user')` | AC11.1 | 点击「🔄 抓取最新 20 条」后 0 延迟在**顶部 Masthead 中央留白区**（`top: 16px`, `left: 50%`, `pointer-events: none`，绝不遮挡第二行工具栏按钮）弹出提示（停留 5 秒，带定时器防抖）：`检测到单篇推文链接，请切至「全网搜索」抓取；若要追踪该博主，请输入 @MoonInAI`，不进入加载进度条、不发起网络请求 |
| 博主追踪输入主页链接自动提取 | `StudioDataSourceBar` (`#user-handle-input`) + `useStudioData` | AC11.1 | 输入 `https://x.com/MoonInAI/articles` 点击抓取，自动归一化为 `MoonInAI` 发起追踪 |
| X 列表自定义输入单推 URL 的拦截 Toast | `StudioDataSourceBar` (`#custom-list-input`) + `useStudioData.handleCrawl('lists')` | AC11.2 | 点击「🔄 抓取最新 20 条」后 0 延迟弹出提示（停留 5 秒，带定时器防抖）：`检测到单篇推文链接，请切至「全网搜索」抓取；此处需填写 X 列表链接（x.com/i/lists/...）或纯数字 List ID`，不发起网络请求 |
| 全网搜索单推态自适应按钮 | `StudioDataSourceBar` (`#zone-search` / `#label-crawl-search`) | AC11.3 | 关键词态显示「`🔄 抓取最新 20 条` + `▾` 箭头」；粘贴推文 URL 或 5 位以上纯数字 ID 后主按钮立即切换为「`⚡ 抓取该篇推文`」（独立完整圆角，隐藏 `▾` 箭头与数量菜单），朱砂主色 `--cinnabar` 保持一致 |

---

## 8. 验收记录

- **验收日期**：2026-12-10
- **TDD 红 → 绿验证**：
  - T1（`tests/studio-crawl.test.ts`）：先写 11 个新用例验证红灯失败，实现 `logic.ts` 后 28/28 全绿；
  - T3（`tests/user-timeline-v017.test.ts` UT-2/UT-3）：先写 16 个用例验证红灯失败，实现后 16/16 全绿；
  - T4（`tests/user-timeline-v017.test.ts` UT-4/UT-5）：先写 4 个用例验证红灯失败（含空结果搜索超时复现），实现后 20/20 全绿（空结果 DOM 早停 2.0s 返回 `[]`）。
- **五道质量交付门禁（`pnpm verify` 一键全通，Exit Code 0）**：
  1. `pnpm lint`：✅ **0 Error**
  2. `pnpm test`：✅ **30/30 测试文件、419/419 测试用例通过**（含 **27/27 Playwright 真实浏览器 GUI E2E Flow**，新增 Flow 27、UT-1~UT-5、x-web `kind:0` SSR 及列表同步/人数解析测试）
  3. `npx tsc --noEmit`：✅ **0 Error**
  4. `pnpm build`：✅ Renderer + Electron Main + Preload 全部编译成功（0 Error）
  5. `pnpm pack:dir && pnpm smoke`：✅ 自动清理历史 `release/` 后完成打包，Smoke **4/4 通过**（`--version` 输出 `0.1.7`、`--help`、`--list 1`、无参启动 GUI）
- **打包态真机回归验证（隔离临时 `XTRACT_STORAGE_ROOT`，`release/mac-arm64/Xtract.app/Contents/MacOS/Xtract`）**：
  1. `--user "https://x.com/MoonInAI/status/2107314374067290367" --json`：✅ **1 秒内拦截**，退出码 `1`，输出结构化 JSON 错误指引改用 `--view`；
  2. `--user MoonInAI --limit 10 --json`：✅ **1 秒直出**（走 `[SSR 快车道]` 直连 `https://x.com/MoonInAI/articles`，0 隐藏窗口，入库 10 篇纯专栏）；
  3. `--user 3three_AI --limit 20 --timeout 25 --json`：✅ **7 秒完成**（SSR 首屏拿 12 篇 → 启隐藏窗口翻 2 屏连续无新增自动早停，正常输出 JSON 入库 12 篇纯专栏，彻底解决原双轨卡死 90 秒与 CLI 静默退出的问题）。
- **AC 逐项核对**：
  - `AC11.1` / `AC11.2` / `AC11.3`：由 `tests/studio-crawl.test.ts`（UT-1）、`tests/user-timeline-v017.test.ts`（UT-2）与 `tests/gui-workbench.e2e.test.ts`（Flow 27，含 Toast 顶部 Masthead 防遮挡几何断言）覆盖通过；
  - `AC12.1` / `AC12.2` / `AC12.3`：由 `tests/user-timeline-v017.test.ts`（UT-2、UT-3）与打包态真机验证通过；
  - `AC13.1`：由 `tests/user-timeline-v017.test.ts`（UT-4）覆盖通过；
  - `AC14.1`：由 `tests/user-timeline-v017.test.ts`（UT-5）与打包态真机多会话回归验证通过；
  - **2026-12-12 紧急兼容性加固**：
    1. 适配 X 官方 `x-web` 将 SSR 枚举从 `kind:"Result.Ok"` 切换为数字枚举 `kind:0` 的线上改版，并增加 `{"data":...}` 抗脆弱兜底（`tests/xweb-timeline.test.ts` 用例 7–8，实测 `gelen5_young/status/2130681191816892575` 12,803 字专栏 1 秒直取成功）；
    2. 修复 X 列表同步与人数丢失：解析 `x-web` 新增的 `members_context`（如 `"9 位成员"` / `"27 Members"`）与 `pinning` 置顶字段；去除 `fetchUserLists` 硬编码旧账号，改用 `/i/lists` SSR 自动识别当前 Cookie 真实登录用户并 1.8 秒直取最新全量列表覆盖同步（`tests/xweb-timeline.test.ts` 用例 9–11）；
    3. Electron 启动禁用非代理 WebRTC UDP（`force-webrtc-ip-handling-policy=disable_non_proxied_udp`），消除 `stun.l.google.com (-105)` 噪声日志。
