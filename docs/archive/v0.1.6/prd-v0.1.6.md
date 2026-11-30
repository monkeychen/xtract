---
doc: PRD
product: v0.1.6
milestone: -
date: 2026-11-30
status: approved
---

# Xtract PRD - v0.1.6（精选文章收藏与专属收藏视图）

> **版本标识**：v0.1.6  
> **状态**：✅ 已评审通过（Approved）  
> **前置版本**：[v0.1.5.md](v0.1.5.md)  
> **版本性质**：核心阅读资产沉淀——为用户提供轻量化的一键文章收藏（星标）能力与右上角全局「★ 收藏」视图入口，打通从日常刷流发现好文章到长期精选沉淀、防误删保护、离线检索及批量导出的完整闭环。

---

## 1. 背景与目标

1. **高价值好文章缺乏独立沉淀入口**：
   - 用户在关注流、推荐流、X 列表或全网搜索中刷到特别优秀的深度文章或推文后，目前只能让它们混杂在数百上千条历史抓取流中，后续难以快速找回重读或集中导出做写作素材。
2. **批量清理存在误删精选的风险**：
   - 执行按时间或类型条件清理（如 `--delete --older-than 30d` / `--only-short`）时，系统无法区分普通浏览记录与用户珍视的精选文章。

**本版目标**：在 SQLite 本地库中为推文引入独立于数据源的「收藏（Bookmark）」状态属性，并在桌面端右上角「⚙️ 设置」右侧新增全局「★ 收藏」入口、详情栏/列表/浮动条提供一键及批量收藏操作，同时提供防批量误删保护与 CLI `--list --bookmarked` 消费能力。

---

## 2. 用户故事

- **US1（随时一键收藏）**：作为深度阅读者，我希望在阅读详情页觉得某篇文章特别好时，能一键点击「收藏」按钮将其星标保存；在左侧列表浏览时也能一眼识别哪些文章已收藏并可快捷切换，且不影响它原本在关注流/推荐流/列表中的归属。
- **US2（右上角直达收藏库）**：作为知识管理者，我希望在窗口右上角「⚙️ 设置」的右侧直接看到「★ 收藏」入口（并显示收藏篇数），随时一键切换查看我跨全部来源收藏的精选文章，并支持关键词搜索、类型筛选（专栏/长推/短推）、按最近收藏排序以及多选批量导出 Markdown。
- **US3（批量收藏与防误删保护）**：作为重度使用者，我希望勾选多篇好文章后可通过浮动条一键「收藏所选」，并且在我执行按时间/短推等条件批量清理时，系统自动保护已收藏文章不被误删。
- **US4（CLI / Agent 消费精选库）**：作为自动化与写作用户，我希望通过 `xtract --list --bookmarked --json` 直接获取全部已收藏文章，便于下游写作或整理工作流调用。

---

## 3. 功能需求与验收标准 (F & AC)

> 功能编号全局连续，接续 `v0.1.5`（F6–F7）。

### F8：推文收藏持久化模型与防批量误删保护
在不破坏原有 `source_type` 数据源隔离的前提下，为每篇推文提供独立的本地收藏状态持久化与安全保护。

- **AC8.1（SQLite 表结构与无损迁移）**：
  - `tweets` 表新增字段 `is_bookmarked INTEGER DEFAULT 0`（建立索引 `idx_is_bookmarked`）与 `bookmarked_at TEXT`（收藏时的 ISO-8601 时间戳，取消收藏时置为 `NULL`）；
  - 既有本地数据库在 `Storage` 初始化时通过 `ALTER TABLE` 自动无损迁移，历史推文默认 `is_bookmarked = 0`，重复抓取更新推文时**严禁覆盖或重置**已有收藏状态。
- **AC8.2（收藏读写与查询过滤/排序）**：
  - `Storage` 提供单篇与批量切换收藏方法：`setTweetBookmarked(tweetId: string, bookmarked: boolean)` 与 `setTweetsBookmarked(tweetIds: string[], bookmarked: boolean)`，写入/清除 `is_bookmarked` 与 `bookmarked_at`；
  - `TweetQueryOptions` 新增 `bookmarkedOnly?: boolean`，且 `TweetSortBy` 新增 `'bookmarked_at'`（SQL 排序为 `bookmarked_at DESC, created_at DESC, tweet_id DESC`）；`queryTweets` 与 `countTweets` 均完整支持 `bookmarkedOnly: true`，并与 `contentType`、`minLikes`、`query` 组合过滤无缝生效；
  - `Storage` 提供 `getBookmarkedCount(): number` 快速统计全库收藏总数。
- **AC8.3（防条件批量误删保护）**：
  - `Storage.deleteTweets(filter)` 在执行**纯条件批量清理**（即未显式传入 `tweetId` 且未传入 `tweetIds`，仅靠 `username` / `since` / `until` / `olderThan` / `onlyShortTweets` 筛选）时，**默认排除 `is_bookmarked = 1` 的已收藏文章**；
  - 当用户**显式指定** `tweetId` 或 `tweetIds`（例如详情页点「删除」或勾选后点「删除所选」）时允许执行删除，保证用户仍具备显式销毁权。

### F9：右上角全局「★ 收藏」入口与工作台收藏交互闭环
在桌面工作台构建「一键收藏 + 右上角直达查看 + 批量收藏」的丝滑交互体验。

- **AC9.1（右上角 Masthead「★ 收藏」全局入口）**：
  - 在 `Masthead` 右侧区域，位于「⚙️ 设置」按钮的**右侧**新增「★ 收藏」按钮（`#btn-masthead-bookmarks`），若当前收藏数 > 0 则以紧凑角标显示篇数（如 `★ 收藏 12`）；
  - 点击「★ 收藏」切换进入收藏视图（按钮呈现激活高亮态 `aria-pressed="true"`）；再次点击该按钮，或点击下方数据源栏任意一个抓取源标签（关注流 / 推荐流 / 博主追踪 / X 列表 / 全网搜索），即切回对应数据源视图。
- **AC9.2（收藏视图专属工具栏与排序）**：
  - 处于收藏视图（`dataSource === 'bookmarks'`）时：
    - 顶栏数据源 5 个抓取源标签均呈未激活态；
    - 顶栏中间上下文区域仅展示**本地收藏搜索框**（`#bookmark-filter-input`，占位符「🔍 输入【关键词】搜索已收藏文章」），**不显示任何「抓取最新」按钮**；
    - 左侧列表顶栏来源徽标显示 `收藏`，默认自动按「最近收藏（`bookmarked_at`）」排序（同时支持用户手动切换 最新发布 / 最近抓取 / 点赞最多 / 浏览最多），并完整兼容类型筛选（专栏/长推/短推）、右侧点赞门槛与多选批量导出 Markdown；
    - 收藏为空时展示明确空态引导（「暂无收藏文章」，提示在阅读任意文章时点击右上角「☆ 收藏」即可收入此处）。
- **AC9.3（单篇收藏与列表星标快捷切换）**：
  - 详情栏顶部操作区新增「☆ 收藏 / ★ 已收藏」按钮（`#btn-toggle-bookmark`），点击即刻调用 IPC 持久化并同步更新详情状态、列表星标与右上角 Masthead 收藏计数，弹出轻提示（「已加入收藏」/「已取消收藏」）；
  - 左侧列表每条文章项右侧提供星标指示/按钮（`.tweet-bookmark-btn`）：已收藏条目常驻暖金色/朱砂色实心星标 `★`；未收藏条目悬停时显现空心星标 `☆`，点击可直接切换收藏（阻止事件冒泡，不强制切换当前阅读文章）；
  - 处于收藏视图时取消某篇文章的收藏，该条目立即从收藏列表中移除并平滑选中下一篇（若列表清空则展示空态）。
- **AC9.4（底部浮动条批量收藏）**：
  - 左侧勾选文章后，底部浮动操作条（`BatchActionBar`）在非收藏视图下显示「收藏所选」按钮（`#btn-batch-bookmark`），点击一键将所选文章全部标为已收藏并提示新增收藏篇数；在收藏视图下显示「取消收藏」按钮（`#btn-batch-unbookmark`），点击一键移出收藏并刷新收藏列表与计数。
- **AC9.5（详情单删已收藏文章二次提醒）**：
  - 当用户点击删除一篇**已收藏**的文章时，删除确认弹窗正文中明确提示「该文章已加入收藏，删除后将从本地库与收藏中彻底移除」（遵循 `GEMINI.md` 不可逆操作正文陈述原则）。

### F10：IPC 契约与 CLI 收藏查询对齐
保障前后端跨进程契约清晰，并让 CLI / Agent 管道可直接消费收藏文章。

- **AC10.1（IPC 通道与 Preload 桥）**：
  - 新增 `IPC_CHANNELS.TWEETS_SET_BOOKMARK = 'tweets:set-bookmark'`；
  - Preload 暴露 `window.xtractAPI.setTweetsBookmark(tweetIds: string[], bookmarked: boolean): Promise<{ updatedCount: number; bookmarkedCount: number }>`，浏览器降级演示模式（`api.ts`）同步支持本地内存态切换。
- **AC10.2（CLI `--bookmarked` 过滤）**：
  - CLI 新增 `--bookmarked` 选项，搭配 `--list [limit]` 使用（如 `xtract --list 50 --bookmarked --json`），仅返回已收藏推文并默认按 `bookmarked_at DESC` 排序（兼容 `--min-likes`、`--user`、`--json`）。

---

## 4. 里程碑划分

| 里程碑 | 目标 | 覆盖 F / AC | 涉及前端 UI | 涉及外部系统 / 接口 |
| :--- | :--- | :--- | :---: | :---: |
| **M1** | 推文收藏完整闭环（SQLite 模型与防误删 + IPC/CLI + 右上角「★ 收藏」视图、详情/列表/批量收藏 UI + 自动化 E2E） | F8（AC8.1–AC8.3）、F9（AC9.1–AC9.5）、F10（AC10.1–AC10.2） | 是（需高保真原型） | 是（SQLite 迁移、IPC 契约、CLI `--list --bookmarked`、Playwright GUI E2E） |

---

## 5. 非目标 (Out of Scope)

为防止范围蔓延，以下能力明确不纳入 `v0.1.6`：
- **不做多级收藏夹 / 自定义标签分类**：保持零心智负担的单层星标收藏模型；
- **不做 X 官方账号云端 Bookmarks 双向同步**：所有收藏均为本地私有数据资产，不向 X 发送写请求，零风控风险；
- **不做文章内划线高亮 / 个人批注笔记**：聚焦于「收藏与找回」核心闭环。
