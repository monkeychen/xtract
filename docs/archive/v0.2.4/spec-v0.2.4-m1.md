---
doc: spec
product: v0.2.4
milestone: m1
date: 2026-12-31
status: approved
---

# Xtract 技术设计 - v0.2.4 M1（工作台阅读体验精简与可调/可隐藏侧边栏）

> **对应 PRD**：[PRD-v0.2.4.md](PRD-v0.2.4.md)  
> **状态**：✅ 已评审通过（Approved）  
> **原型文件**：[prototype-v0.2.4-m1.html](prototype-v0.2.4-m1.html)

---

## 1. 本里程碑目标与覆盖的 F/AC

- **目标**：一次性交付 `v0.2.4` 全部 3 项阅读工作台升级——切文自动回顶、清除详情页两处重复区块、左侧栏拖拽调宽与一键/快捷键折叠沉浸阅读。
- **覆盖需求**：`F28`（AC28.1–AC28.2）、`F29`（AC29.1–AC29.3）、`F30`（AC30.1–AC30.4）。

---

## 2. 关键功能设计思路

### 2.1 F28：切文章自动回顶（`TweetDetailPane.tsx`）
- 在 `TweetDetailPane` 中创建 `detailScrollRef = useRef<HTMLDivElement | null>(null)`，绑定至 `<div ref={detailScrollRef} className="studio-main">`；
- 新增 `useEffect` 仅依赖 `selectedTweet?.tweet_id`：
  ```ts
  const selectedTweetId = selectedTweet?.tweet_id;
  useEffect(() => {
    if (!selectedTweetId || !detailScrollRef.current) return;
    detailScrollRef.current.scrollTop = 0;
    detailScrollRef.current.scrollLeft = 0;
  }, [selectedTweetId]);
  ```
- **防误触发保证**：同篇文章点击收藏（`is_bookmarked` 变化）、异步加载本地视频状态（`localVideosMap` 变化）或强制刷新全文（`text` 更新但 `tweet_id` 不变）均不会触发该 effect，用户阅读位置 100% 保持不动。

### 2.2 F29：移除详情区两处重复区块（`TweetDetailPane.tsx`）
1. **删除「归档包」重复横幅**（原 `L288-L315`）：
   - 保留顶部操作栏中的 `本地文件` 按钮，补充稳定 ID `id="btn-reveal-local-file"`；
   - 将完整本地归档路径放入其 `title` 属性：
     ```ts
     const resolvedArchivePath =
       exportPath || `articles/${selectedTweet.author_username || 'tweet'}/${selectedTweet.tweet_id}/index.md`;
     // title={`在系统访达/资源管理器中定位本地文件\n${resolvedArchivePath}`}
     ```
2. **删除正文底部 4 列互动数据大卡片**（原 `L583-L608`）：
   - 顶部紧凑互动指标条（原 `L260-L285`）增加稳定 ID `id="tweet-detail-stats"` 方便测试与语义识别，保留点赞 / 转发 / 回复 / 浏览 / ID 全部信息；
   - 删除底部重复的 4 列 `.surface` 大卡片。

### 2.3 F30：侧边栏可拖拽调宽 + 一键/快捷键隐藏（沉浸阅读）

#### 2.3.1 纯函数与常量（`src/renderer/src/views/studio/logic.ts`）
将宽度计算抽成无 DOM 依赖纯函数，便于精准 TDD 单元测试：
```ts
export const DEFAULT_SIDEBAR_WIDTH = 380;
export const MIN_SIDEBAR_WIDTH = 280;
export const MAX_SIDEBAR_WIDTH = 560;
export const SIDEBAR_WIDTH_STORAGE_KEY = 'xtract:studio:sidebarWidth';
export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'xtract:studio:sidebarCollapsed';

/**
 * 将目标侧栏宽度钳制在安全范围内：
 * 下限 280px（确保筛选下拉条不挤爆），上限 min(560px, floor(containerWidth * 0.5))。
 */
export function clampSidebarWidth(rawWidth: number, containerWidth?: number): number {
  if (!Number.isFinite(rawWidth)) return DEFAULT_SIDEBAR_WIDTH;
  const dynamicMax =
    containerWidth && Number.isFinite(containerWidth) && containerWidth > 0
      ? Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.floor(containerWidth * 0.5)))
      : MAX_SIDEBAR_WIDTH;
  return Math.round(Math.min(dynamicMax, Math.max(MIN_SIDEBAR_WIDTH, rawWidth)));
}
```

#### 2.3.2 状态管理与快捷键（`src/renderer/src/views/StudioView.tsx`）
- 状态：
  - `sidebarWidth`：初始从 `localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)` 读取并通过 `clampSidebarWidth` 校验，默认 `380`；
  - `sidebarCollapsed`：初始从 `localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true'` 读取，默认 `false`；
  - `isResizingSidebar`：拖拽态布尔值，用于高亮手柄和禁用页面文字选中（`user-select: none`）。
- 窗口宽度监听：监听 `window` `resize`，若当前 `sidebarWidth` 超出新窗口 `50%`，平滑钳制渲染宽度（不强行覆盖用户存储的宽屏偏好，或按渲染宽度计算 `effectiveSidebarWidth = clampSidebarWidth(sidebarWidth, viewportWidth)`）。
- 拖拽交互（Pointer Events，兼容鼠标与触控板，无事件丢失）：
  - 手柄元素 `<div id="sidebar-resizer" className={...} role="separator" aria-orientation="vertical" aria-label="调整左侧文章列表宽度" aria-valuemin={280} aria-valuemax={560} aria-valuenow={effectiveSidebarWidth} tabIndex={0} />`；
  - `onPointerDown` 记录起始 `clientX` 和 `startWidth`，在 `window` 上挂载 `pointermove` / `pointerup` / `pointercancel`，实时更新宽度并在结束时持久化 `localStorage`；
  - `onDoubleClick` 一键复位至 `DEFAULT_SIDEBAR_WIDTH`（`380`）并写回 `localStorage`；
  - 键盘无障碍支持：`onKeyDown` 支持左右方向键每次微调 `±16px`、`Home` 最小、`End` 最大、`Enter` 复位 `380px`。
- 快捷键切换（`StudioView.tsx`）：
  - `window.addEventListener('keydown', ...)` 监听 `(e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === '\\'` → `e.preventDefault()` 并切换 `sidebarCollapsed` 且写回 `localStorage`。
- 布局 CSS（`src/renderer/src/index.css`）：
  - `.studio-layout` 改为支持动态 CSS 变量 `--sidebar-width` 与折叠态类 `.sidebar-collapsed`：
    - 展开态：`grid-template-columns: var(--sidebar-width, 380px) 1fr;`（侧栏内部右侧挂绝对定位 6px 命中热区、视觉 1px 的 `.studio-sidebar-resizer`——或者使用 3 列 grid `var(--sidebar-width) 0px 1fr` / 把手柄挂在 `.studio-sidebar` 右边缘 `position: relative` 上最干净不占列宽！注意 `.studio-sidebar` 当前是 `overflow: hidden`，所以放一个独立 5px 宽的 `.studio-sidebar-resizer` 作为 `.studio-layout` 的第 2 列（`grid-template-columns: var(--sidebar-width, 380px) 5px 1fr`），视觉中心画 1px `--line` 分隔线，hover/dragging 变 2px `--cinnabar`，命中精准绝不被裁切！）；
    - 折叠态：`.studio-layout.sidebar-collapsed { grid-template-columns: 1fr; }`，不渲染 `TweetListPane` 与手柄。
- 折叠/展开按钮（`StudioDataSourceBar.tsx`）：
  - 新增 Props：`sidebarCollapsed: boolean`、`onToggleSidebar: () => void`；
  - 在顶部数据源栏最左侧（`#studio-source-chips` 之前）放置极简图标按钮 `#btn-toggle-sidebar`，使用 `lucide-react` 的 `PanelLeftClose` / `PanelLeftOpen`（16px），加右侧细分隔线区分主数据源按钮；
  - `aria-pressed={sidebarCollapsed}`、`aria-label={sidebarCollapsed ? '展开文章列表侧边栏' : '隐藏文章列表侧边栏'}`、`title={sidebarCollapsed ? '展开侧边栏 (⌘\\)' : '隐藏侧边栏 (⌘\\)'}`。
- 沉浸阅读正文放宽（`TweetDetailPane.tsx`）：
  - 新增可选 Prop：`immersive?: boolean`（默认 `false`）；
  - 正文内层容器 `maxWidth: immersive ? '860px' : '720px'`，配合轻微 `transition: max-width 0.16s ease`。

---

## 3. 接口变更说明

均为内部组件 Props 增量变更，无后端 IPC / CLI / 数据库变更：
- `StudioDataSourceBarProps`：新增 `sidebarCollapsed: boolean`、`onToggleSidebar: () => void`；
- `TweetDetailPaneProps`：新增 `immersive?: boolean`；
- `src/renderer/src/views/studio/logic.ts`：新增导出 `DEFAULT_SIDEBAR_WIDTH`、`MIN_SIDEBAR_WIDTH`、`MAX_SIDEBAR_WIDTH`、`SIDEBAR_WIDTH_STORAGE_KEY`、`SIDEBAR_COLLAPSED_STORAGE_KEY`、`clampSidebarWidth`。

---

## 4. 关键决策记录

| 决策 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- |
| **折叠/展开按钮固定在顶部数据源栏最左侧** | 无论侧边栏展开还是隐藏，按钮物理坐标永远不变，用户点一次隐藏、原位再点即可展开，零寻找成本 | 交互可预期，侧栏不被额外按钮挤压，详情区无悬浮遮挡物 | 未在详情区正文上方放二次悬浮展开按钮 |
| **拖拽手柄作为 `.studio-layout` 独立 5px 列（中间绘制 1px 分隔线）** | `.studio-sidebar` 有 `overflow: hidden`，手柄放内部会被裁切；独立 5px 列既有舒适的 5px 命中热区，视觉上又是克制的 1px 细线 | 好拖不费劲，平时零视觉噪音 | 放弃了 0px 绝对定位叠加方案 |
| **侧栏隐藏时正文 `maxWidth` 从 `720px` 放宽到 `860px`** | 若仍锁 `720px`，隐藏侧栏后宽 Markdown 表格和代码块依然受限；`860px` 兼顾表格舒展与中文段落舒适行长 | 沉浸阅读模式下表格/代码块观感明显提升 | 不铺满整屏 100% 宽度（防止超宽屏单行过长难扫读） |
| **最小宽度定为 `280px`（非 `260px`）** | 实测侧栏工具条含「全选 + 来源徽标 + 计数 + 2 个筛选 select」，`280px` 是不挤爆控件的最小安全下限 | 拖到最窄时筛选器依然完整可用 | 不允许把侧栏拖成极窄 200px 缩略条 |

---

## 5. 测试策略

### 5.1 单元测试（`tests/studio-sidebar-layout.test.ts`）
1. `clampSidebarWidth` 默认值、非法值（`NaN`/`Infinity`）回退 `380`；
2. 低于 `280` 钳制为 `280`，高于 `560` 钳制为 `560`；
3. 窄容器（如 `containerWidth = 900`）上限钳制为 `450`；极窄容器（如 `containerWidth = 500`）不低于 `280`；
4. 四舍五入为整数像素。

### 5.2 Renderer UI 契约 E2E（`tests/gui-workbench.e2e.test.ts`）
- 更新原检查「访达定位 ↗」的断言为检查顶部 `#btn-reveal-local-file`（「本地文件」），并断言页面不存在「📁 归档包:」横幅与 `#tweet-stat-likes` 底部大卡片。

### 5.3 真实 Electron 全栈 E2E（`tests/electron-gui.e2e.test.ts`）
在真实 Electron 窗口中端到端验证：
1. **F28 切文回顶 & 同篇收藏不回顶**：选中长文（300001）向下滚动 `.studio-main`（确认 `scrollTop > 0`），点击收藏确认 `scrollTop` 保持未回顶；再切换至另一篇文章（300002），断言 `.studio-main` 的 `scrollTop === 0`；
2. **F29 无重复元素**：断言详情页存在 `#btn-reveal-local-file` 与 `#tweet-detail-stats`，且不存在「📁 归档包:」横幅、不存在「访达定位 ↗」按钮、不存在 `#tweet-stat-likes` 底部大卡片；
3. **F30 侧栏折叠/展开与拖拽调宽**：
   - 点击 `#btn-toggle-sidebar` 隐藏侧栏（断言 `#feed-list-container` 不可见、`localStorage` 写入 `'true'`、正文容器 `maxWidth` 为 `860px`），再按快捷键/再点按钮展开恢复；
   - 拖拽 `#sidebar-resizer` 改变宽度并验证 `localStorage` 持久化与双击复位 `380px`。

### 5.4 交付门禁
- `pnpm verify` 六道门禁 100% 通过。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **T1** | TDD 红灯：新增 `tests/studio-sidebar-layout.test.ts` 覆盖 `clampSidebarWidth` 全边界用例，运行确认红灯 | AC30.1 | Spec & Prototype Approved | ✅ 完成（5/5 failed，均为未实现） |
| **T2** | TDD 绿灯：在 `logic.ts` 实现 `clampSidebarWidth` 与常量；在 `TweetDetailPane.tsx` 实现切文回顶、移除两处重复块并支持 `immersive` 宽度；在 `StudioDataSourceBar.tsx`、`StudioView.tsx`、`index.css` 实现侧栏拖拽调宽、双击复位、一键/快捷键隐藏与持久化 | AC28.1–AC30.3 | T1 | ✅ 完成（5/5 passed，`tsc --noEmit` 0 error） |
| **T3** | 同步更新 `tests/gui-workbench.e2e.test.ts` 访达定位断言，并在 `tests/electron-gui.e2e.test.ts` 新增切文回顶、详情精简、侧栏折叠与拖拽调宽的真实 Electron E2E 断言 | AC28.1–AC30.4 | T2 | ✅ 完成 |
| **T4** | 同步 `package.json` 版本号至 `0.2.4`，跑通全量 `pnpm verify` 六道门禁并准备交付记录 | AC30.4 | T3 | ✅ 完成（`pnpm verify` 全量通过，exit=0） |

---

## 7. 界面与 F/AC 映射（涉及前端 UI）

| 原型界面区域（`prototype-v0.2.4-m1.html`） | 覆盖 F/AC | 关键交互与视觉规范 |
| :--- | :--- | :--- |
| 顶部数据源栏最左侧 `#btn-toggle-sidebar` | F30 / AC30.2 | 16px 极简面板图标按钮，带细竖线分隔；hover 变朱砂微亮，支持点击与 `⌘\`/`Ctrl+\` |
| 侧栏右边缘拖拽手柄 `#sidebar-resizer` | F30 / AC30.1 | 5px 热区 + 居中 1px `--line` 细线，hover/dragging 呈现 2px `--cinnabar`；双击复位 380px |
| 精简后的详情区头部与正文区 | F28, F29, F30 / AC28.1–AC30.3 | 仅保留「作者与操作栏（含 `本地文件` tooltip 完整路径）→ 紧凑互动胶囊 → 正文」；无归档横幅、无底部互动大卡；切文回顶；隐藏侧栏正文扩至 `860px` |

---

## 8. 验收记录

- **执行命令**：`pnpm verify`（`pnpm lint && pnpm test && tsc --noEmit && pnpm build && pnpm test:electron && pnpm package:dir && pnpm smoke`）
- **运行结果**：exit code `0`，总耗时约 `1m5s`
- **六道门禁明细**：
  | 门禁 | 结果 |
  | :--- | :--- |
  | 1. `pnpm lint` | ✅ 0 errors（15 warnings，均为存量 React Hook 警告，零新增 warning） |
  | 2. `pnpm test` | ✅ **36/36 files，464/464 passed（100%）** |
  | 3. `tsc --noEmit` | ✅ 0 error |
  | 4. `pnpm build` | ✅ 0 error（renderer JS 511.44 kB / gzip 153.56 kB） |
  | 5. `pnpm test:electron` | ✅ **1/1 file，5/5 passed（8.01s）**（验证切文回顶、同篇收藏不回顶、去除重复归档横幅/底部大卡、侧栏折叠沉浸 860px、拖拽调宽持久化与双击复位 380px） |
  | 6. `pnpm package:dir && pnpm smoke` | ✅ **4/4 passed**（`--version` 输出 `0.2.4`） |
- **宿主机配置保护复核**：跑完全量 `pnpm verify` 后，宿主机 `~/Documents/Xtract/config.env` 时间戳与 `FETCH_CONTENT_TYPES=article,note` 均未被改动。
- **遗留问题**：无阻塞缺陷。
