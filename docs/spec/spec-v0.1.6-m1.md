---
doc: spec
product: v0.1.6
milestone: m1
date: 2026-11-30
status: approved
---

# Xtract M1 技术设计规格：精选文章收藏与右上角全局「★ 收藏」视图

> **所属版本**：[PRD-v0.1.6.md](../prd/PRD-v0.1.6.md)  
> **里程碑**：M1  
> **状态**：✅ 已评审通过（Approved）  
> **配套高保真原型**：[prototype-v0.1.6-m1.html](../prototype/prototype-v0.1.6-m1.html)

---

## 1. 本里程碑目标与覆盖的 F / AC

构建 Xtract 端到端的本地推文/文章收藏闭环：SQLite 持久化模型与防批量误删保护、IPC 与 CLI `--list --bookmarked` 契约，以及右上角 Masthead 全局「★ 收藏」入口与工作台全链路收藏交互（详情按钮、列表星标、浮动条批量收藏/取消收藏、删除提醒）。

- **覆盖功能**：`F8`、`F9`、`F10`
- **覆盖验收标准**：`AC8.1`–`AC8.3`、`AC9.1`–`AC9.5`、`AC10.1`–`AC10.2`

---

## 2. 关键功能设计思路

### 2.1 SQLite 收藏模型与防批量误删保护 (`src/main/storage/index.ts`)
- **Schema 扩展与自动迁移（AC8.1）**：
  - `CREATE TABLE IF NOT EXISTS tweets` 与 `initDb()` 启动迁移均补齐：
    - `is_bookmarked INTEGER DEFAULT 0` + 索引 `idx_is_bookmarked ON tweets(is_bookmarked)`
    - `bookmarked_at TEXT`
  - `mapRowToTweet` 映射 `is_bookmarked: Boolean(row.is_bookmarked)` 与 `bookmarked_at: row.bookmarked_at || undefined`。
  - `saveTweets` 遇到主键冲突执行 `UPDATE` 时，**完全不触碰 `is_bookmarked` 与 `bookmarked_at`**，确保重新抓取、同步全文或跨源命中绝不会冲掉用户已收藏标记。
- **读写与查询排序（AC8.2）**：
  - `setTweetBookmarked(tweetId: string, bookmarked: boolean): boolean`：按主键更新 `is_bookmarked = ?`（`1`/`0`）与 `bookmarked_at = ?`（收藏时写 `new Date().toISOString()`，取消时写 `NULL`）。
  - `setTweetsBookmarked(tweetIds: string[], bookmarked: boolean): { updatedCount: number; bookmarkedCount: number }`：在单一 SQLite 事务中批量更新（去重并忽略不存在的 ID），返回实际影响条数与更新后全库收藏总数。
  - `getBookmarkedCount(): number`：`SELECT COUNT(*) FROM tweets WHERE is_bookmarked = 1`。
  - `buildWhereClauses(options)`：当 `options.bookmarkedOnly === true` 时追加 `is_bookmarked = 1`，与 `sourceType`、`contentType`、`minLikes`、`query` 正交组合。
  - `resolveOrderBySql(sortBy)`：新增 `'bookmarked_at'` 分支 → `'bookmarked_at DESC, created_at DESC, tweet_id DESC'`（严格白名单防注入）。
- **条件清理防误删保护（AC8.3）**：
  - 在 `deleteTweets(filter)` 中判定 `const isExplicitIdDeletion = Boolean(tweetId || (tweetIds && tweetIds.length > 0))`；
  - 当 `!isExplicitIdDeletion`（即纯条件清理：`--older-than`、`--since`/`--until`、`--only-short`、`--user`）时，自动附加 `AND (is_bookmarked IS NULL OR is_bookmarked = 0)`，确保已收藏文章受到保护；
  - 当 `isExplicitIdDeletion` 为 `true`（详情页删单篇、浮动条勾选批量删、CLI `--delete <id>`）时正常放行。

### 2.2 IPC 契约与 CLI 对齐 (`src/preload/`, `src/main/ipc/index.ts`, `src/main/index.ts`)
- **IPC 通道（AC10.1）**：
  - `IPC_CHANNELS.TWEETS_SET_BOOKMARK = 'tweets:set-bookmark'`；
  - Handler 接收 `{ tweetIds: string[]; bookmarked: boolean }`，调用 `storage.setTweetsBookmarked(tweetIds, bookmarked)`，返回 `{ updatedCount, bookmarkedCount }`。
  - `api.ts` 浏览器降级演示模式维护内存态 `Set<string>`，同步模拟 `setTweetsBookmark` 及 `listTweets`/`countTweets` 的 `bookmarkedOnly` 过滤与 `bookmarked_at` 排序。
- **CLI `--bookmarked` 选项（AC10.2）**：
  - `src/main/index.ts` 新增 `.option('--bookmarked', '仅列出已收藏的推文（搭配 --list 使用）')`；
  - `--list` 分支检测到 `options.bookmarked` 时，调用 `storage.queryTweets({ limit: listLimit, minLikes, minRetweets, user: options.user, bookmarkedOnly: true, sortBy: 'bookmarked_at' })`，输出纯 JSON（`--json`）或标题为「已收藏推文」的富文本表格。

### 2.3 前端全局状态联动：Masthead ↔ App ↔ StudioView (`App.tsx`, `Masthead.tsx`, `useStudioData.ts`)
- **组件解耦原则**：保持 `StudioView` 为核心工作台状态拥有者，`App` 仅承接右上角 Masthead「★ 收藏」按钮的轻量信号与角标数字：
  - `App` 维护两个轻量透传状态：`bookmarksActive: boolean`（供 `Masthead` 高亮按钮）、`bookmarkedCount: number`（供 `Masthead` 显示计数角标），以及一个单调递增触发信号 `bookmarkToggleTick`（或直接通过受控 prop `isBookmarksMode` + `onToggleBookmarks` / `onBookmarksStateChange` 与 `StudioView` 同步）；
  - **推荐受控联动方式**：`StudioView` 接收 `isBookmarksView: boolean`、`onExitBookmarksView: () => void`、`onBookmarkedCountChange: (count: number) => void`：
    1. 点击 Masthead 右侧 `#btn-masthead-bookmarks`：切换 `isBookmarksView`（进入收藏视图 / 再次点击返回进入前的 `lastNormalSource`，如 `following`）；
    2. 在收藏视图下点击下方 `StudioDataSourceBar` 的任意 5 个数据源标签（关注流/推荐流/博主/列表/搜索）：自动调用 `onExitBookmarksView()` 退出收藏态并切到对应源；
    3. `StudioView` 在初始化加载、单篇收藏切换、批量收藏/取消收藏、删除推文后，实时同步最新的 `bookmarkedCount` 回 `App` → `Masthead`。
- **收藏视图排序策略（AC9.2）**：
  - 记住用户平时的常规排序偏好 `regularSortBy`（持久化 `xtract:studio:sortBy`，默认 `created_at`）；
  - 进入 `bookmarks` 视图时，自动把当前激活排序切至 `'bookmarked_at'`（「最近收藏」），侧栏排序下拉框同时额外显示 `<option value="bookmarked_at">最近收藏</option>`；
  - 退出 `bookmarks` 视图回到常规数据源时，自动恢复用户的 `regularSortBy`（避免常规关注流里出现无意义的「最近收藏」选项）。
- **单篇 / 列表 / 批量收藏与乐观同步（AC9.3, AC9.4, AC9.5）**：
  - **详情栏**：`TweetDetailPane` 顶部操作区最左侧新增 `#btn-toggle-bookmark`（未收藏显示 `☆ 收藏`，已收藏显示 `★ 已收藏` + 暖琥珀/朱砂高亮边框与文字）；
  - **列表项**：`TweetListPane` 每条 `.feed-item-header` 右侧新增 `.tweet-bookmark-btn`（已收藏常驻实心 `★`，未收藏默认半透明/悬停显现 `☆`），点击 `e.stopPropagation()` 直接切换收藏不改变当前阅读文章；
  - **收藏视图即时移除**：若当前处于 `bookmarks` 视图且取消了某篇收藏，立即从当前 `tweets` 状态移除该篇（若正好是 `selectedTweet` 则平滑切到相邻下一篇，空则置 `null` 展示空态），同步更新 `totalDbCount` 与 `bookmarkedCount`；
  - **底部浮动条**：非收藏视图显示 `#btn-batch-bookmark`（「收藏所选」）；收藏视图显示 `#btn-batch-unbookmark`（「取消收藏」）；
  - **删除确认弹窗**：`DeleteDialog` 接收 `isBookmarked?: boolean`，当为 `true` 时正文显式加粗提示「该文章已加入收藏，删除后将从本地库与收藏中彻底移除」。

---

## 3. 数据模型 / 接口定义

```ts
// src/main/types.ts
export interface Tweet {
  // ... 既有字段保持不变
  is_bookmarked?: boolean;
  bookmarked_at?: string;
}

export type TweetSortBy = 'created_at' | 'fetched_at' | 'likes' | 'views' | 'bookmarked_at';

export interface TweetQueryOptions {
  // ... 既有字段保持不变
  bookmarkedOnly?: boolean;
}

export interface BookmarkUpdateResult {
  updatedCount: number;
  bookmarkedCount: number;
}
```

```ts
// src/renderer/src/views/studio/logic.ts
export type DataSource = 'following' | 'recommended' | 'search' | 'user' | 'lists' | 'bookmarks';
// buildQueryOptions('bookmarks', params) => { sourceType: 'all', bookmarkedOnly: true, query: streamFilter }
```

- **IPC 通道**：`IPC_CHANNELS.TWEETS_SET_BOOKMARK = 'tweets:set-bookmark'`
- **Preload 方法**：`setTweetsBookmark: (tweetIds: string[], bookmarked: boolean) => Promise<BookmarkUpdateResult>`

---

## 4. 关键决策记录

| 决策项 | 结论 | 为什么（Rationale） | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- | :--- |
| **入口置于右上角 Masthead「⚙️ 设置」右侧** | `Masthead` 右侧排布 `[⚙️ 设置] [★ 收藏 N]` | 下方数据源栏已有 5 个抓取源 + 搜索框 + 抓取按钮 + 3 个点赞胶囊，再加会拥挤；右上角空间宽裕，且在信息架构上清晰区分「抓取源」与「个人精选库」 | 任意视图下全局一步直达收藏库，且顶部视觉更平衡 | 放弃在数据源分段条增加第 6 个 chip |
| **用独立布尔字段 `is_bookmarked` 而非改 `source_type`** | 新增 `is_bookmarked` + `bookmarked_at` 列 | 收藏是正交状态而非抓取来源；改 `source_type` 会导致原时间线中文章神秘消失 | 原关注流/推荐流/列表完整保留，同时出现在收藏视图中 | 放弃复写 `source_type = 'bookmarks'` |
| **进入收藏视图自动切「最近收藏」，退出还原常规排序** | 仅在 `bookmarks` 视图展示并默认选中 `bookmarked_at` | 收藏半年前的经典文章，用户切到收藏页时期望排在最前面；回到关注流时无需多余排序项 | 符合直觉，不污染常规列表排序偏好 | 放弃所有视图统一常驻「最近收藏」选项 |
| **条件批量删除自动跳过已收藏文章** | 无显式 ID 过滤时默认排除 `is_bookmarked = 1` | 保护用户精心筛选的资产不被定时/批量清理误杀 | 放心使用 `--older-than` / `--only-short` 清理，精选零丢失 | 放弃在条件删除中提供 `--include-bookmarked` 开关（避免复杂化） |

---

## 5. 测试策略

### 5.1 单元测试（TDD 红 → 绿）
| 编号 | 文件 | 测试内容 | 覆盖 AC | 类型 |
| :--- | :--- | :--- | :--- | :---: |
| UT-1 | `tests/storage.test.ts` | 自动迁移 `is_bookmarked`/`bookmarked_at`；单篇与批量切换收藏；`saveTweets` 重复抓取不覆盖已有收藏状态；`queryTweets({ bookmarkedOnly: true, sortBy: 'bookmarked_at' })` 与 `countTweets` / `getBookmarkedCount` 精准一致 | AC8.1, AC8.2 | 单元 |
| UT-2 | `tests/storage.test.ts` | `deleteTweets({ olderThan: '30d' })` 与 `deleteTweets({ onlyShortTweets: true })` 自动跳过已收藏推文；显式 `deleteTweets({ tweetId })` 与 `deleteTweets({ tweetIds })` 允许删除已收藏推文 | AC8.3 | 单元 |
| UT-3 | `tests/studio-logic.test.ts` | `buildQueryOptions('bookmarks', params)` 返回 `{ sourceType: 'all', bookmarkedOnly: true, query }`，支持显式 `queryParam` 覆盖 | AC9.2 | 单元 |
| UT-4 | `tests/ipc.test.ts` | 断言 `IPC_CHANNELS.TWEETS_SET_BOOKMARK` 注册且 `xtractApiImplementation.setTweetsBookmark` 调用链路可正常读写 SQLite 并返回 `{ updatedCount, bookmarkedCount }` | AC10.1 | 集成 |
| UT-5 | `tests/e2e.test.ts` | CLI `--list --bookmarked --json` 仅返回已收藏推文并按 `bookmarked_at DESC` 排序 | AC10.2 | E2E |

### 5.2 端到端测试（Playwright 真实浏览器）
| 编号 | 文件 | 场景 | 覆盖 AC |
| :--- | :--- | :--- | :---: |
| E2E-26 | `tests/gui-workbench.e2e.test.ts` | **Flow 26**：验证 Masthead 右上角 `#btn-masthead-bookmarks` 位于「设置」右侧 → 详情页点击 `#btn-toggle-bookmark` 收藏文章、角标 +1 → 列表项点击星标收藏第 2 篇、角标 +1 → 点击右上角 `#btn-masthead-bookmarks` 进入收藏视图（断言搜索框可见、无抓取按钮、默认排序 `bookmarked_at`、仅展示已收藏文章）→ 在收藏视图勾选并批量「取消收藏」与单篇取消收藏 → 点击「关注流」切回常规视图并恢复原排序；另测删除已收藏文章时确认弹窗展示已收藏提醒文案 | AC9.1–AC9.5 |

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| T1 | 类型定义与 SQLite `is_bookmarked`/`bookmarked_at` 迁移、读写、排序与防误删保护（TDD） | AC8.1–AC8.3 | - | ✅ 完成 |
| T2 | IPC `TWEETS_SET_BOOKMARK`、Preload 桥、Renderer `api.ts` 与 CLI `--list --bookmarked`（TDD） | AC10.1–AC10.2 | T1 | ✅ 完成 |
| T3 | `logic.ts` 扩展 `DataSource`（`'bookmarks'`）与 `buildQueryOptions`（TDD） | AC9.2 | T1 | ✅ 完成 |
| T4 | `Masthead` 右上角「★ 收藏」入口、`App` 状态透传与 `StudioDataSourceBar` 收藏搜索区 | AC9.1–AC9.2 | T2, T3 | ✅ 完成 |
| T5 | `TweetDetailPane` 收藏按钮、`TweetListPane` 列表星标 & 排序、`BatchActions` 批量收藏/取消与已收藏删除提醒 | AC9.3–AC9.5 | T4 | ✅ 完成 |
| T6 | 补齐 GUI E2E Flow 26、版本号升至 `0.1.6`、全量跑通 `pnpm verify` 五道门禁并回填验收记录 | AC8.1–AC10.2 | T1–T5 | ✅ 完成 |

---

## 7. 界面与 F / AC 映射

对应高保真交互原型：[docs/prototype/prototype-v0.1.6-m1.html](../prototype/prototype-v0.1.6-m1.html)。

| 原型视图 / 控件 | 对应实现组件 / ID | 覆盖 F / AC | 交互与视觉规范 |
| :--- | :--- | :--- | :--- |
| Masthead 右上角「★ 收藏」按钮（位于「⚙️ 设置」右侧） | `Masthead` (`#btn-masthead-bookmarks`) | AC9.1 | 与「⚙️ 设置」同尺寸 `.secondary-button`，间隔 `10px`；收藏数 > 0 时右侧附轻量数字角标；进入收藏视图时呈现朱砂暖底激活态（`background: var(--cinnabar-wash)`, `border-color: var(--cinnabar)`, `color: var(--cinnabar)`） |
| 收藏视图上下文栏（纯本地搜索框，无抓取按钮） | `StudioDataSourceBar` (`#zone-bookmarks` / `#bookmark-filter-input`) | AC9.2 | 仅渲染本地关键词输入框，复用右侧点赞门槛药丸；点击左侧 5 个抓取源任意一个即退出收藏视图 |
| 详情栏「☆ 收藏 / ★ 已收藏」主按钮 | `TweetDetailPane` (`#btn-toggle-bookmark`) | AC9.3 | 位于详情操作栏最左侧；未收藏为默认 `.secondary-button`（`☆ 收藏`），已收藏为暖金/朱砂高亮态（`★ 已收藏`） |
| 左侧列表项星标按钮 | `TweetListPane` (`.tweet-bookmark-btn`) | AC9.3 | 位于 `.feed-item-header` 右侧指标区旁；已收藏常驻实心暖金星标 `★`；未收藏悬停显现空心 `☆` |
| 底部浮动条批量收藏 / 取消收藏按钮 | `BatchActionBar` (`#btn-batch-bookmark` / `#btn-batch-unbookmark`) | AC9.4 | 常规视图显示「收藏所选」，收藏视图显示「取消收藏」，位于「导出 Markdown」左侧 |
| 删除已收藏文章确认弹窗 | `DeleteDialog` (`#delete-dialog`) | AC9.5 | 当 `selectedTweet.is_bookmarked` 为真时，弹窗正文追加醒目提示「该文章已加入收藏，删除后将从本地库与收藏中彻底移除」 |

---

## 8. 验收记录

- **验收日期**：2026-11-30
- **TDD 验证**：先编写 UT-1~UT-5 红灯测试（6 个新断言全部按预期红灯失败），完成 T1–T6 后全量转绿。
- **五道质量交付门禁（`pnpm verify` 一键全通）**：
  1. `pnpm lint`：✅ **0 Error**
  2. `pnpm test`：✅ **29/29 测试文件、382/382 测试用例全部通过**（含 **26/26 GUI E2E Flow**，新增 UT-1~UT-5 与 Flow 26）
  3. `npx tsc --noEmit`：✅ **0 Error**
  4. `pnpm build`：✅ Renderer + Electron Main + Preload 全部编译成功（0 Error）
  5. `pnpm pack:dir && pnpm smoke`：✅ 自动清理历史 `release/` 后完成打包，Smoke **4/4 通过**（`--version` 输出 `0.1.6`、`--help`、`--list 1`、无参启动 GUI）
- **AC 逐项核对**：
  - `AC8.1` / `AC8.2` / `AC8.3`：由 `tests/storage.test.ts`（UT-1、UT-2）覆盖通过；
  - `AC9.1`–`AC9.5`：由 `tests/studio-logic.test.ts`（UT-3）与 `tests/gui-workbench.e2e.test.ts`（Flow 26）覆盖通过；
  - `AC10.1` / `AC10.2`：由 `tests/ipc.test.ts`（UT-4）与 `tests/e2e.test.ts`（UT-5）覆盖通过。
