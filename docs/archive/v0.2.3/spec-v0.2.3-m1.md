---
doc: spec
product: v0.2.3
milestone: m1
date: 2026-12-31
status: approved
---

# Xtract 技术设计 - v0.2.3 M1（完整 CommonMark + GFM 渲染引擎升级）

> **对应 PRD**：[PRD-v0.2.3.md](PRD-v0.2.3.md)  
> **状态**：✅ 已评审通过（Approved）  
> **原型文件**：[prototype-v0.2.3-m1.html](prototype-v0.2.3-m1.html)

---

## 1. 本里程碑目标与覆盖的 F/AC

- **目标**：以 `react-markdown` + `remark-gfm` 替换 `src/renderer/src/components/TweetMarkdown.tsx` 中的手写块级/行内正则解析器，一次性完整支持 CommonMark + GFM（含表格、围栏代码块、嵌套列表、任务列表、H1–H6、分割线、全量行内语法与转义），同时 100% 保留 Xtract 专属增强能力。
- **覆盖需求**：`F27`（`AC27.1`–`AC27.5`）。

---

## 2. 关键功能设计思路

### 2.1 真实探针与审计结论
对样例文章 `2133765101400601028` 的本地落盘 `index.md` 做全量元素统计：
- `headings`: 8（H1/H2）、`hr`: 11、`blockquote`: 4、`ul`: 28、`ol`: 24、**`nestedList`: 5**、**`tableDelim`: 4**、**`codeFence`: 2（1 段 Prompt 代码块）**、`images`: 7、`bold`: 3、`inlineCode`: 4。
- 现有手写解析器存在表格缺失、围栏代码块缺失（导致内部 `1.` 被误拆成列表）、嵌套列表被 `.trim()` 拍平、`h5`/`h6` 与 `___` 和任务列表缺失等系统性缺口。

### 2.2 分层渲染架构
保持 `TweetMarkdownProps` 外部签名完全不变，内部改为 3 层清晰管线：

```
raw content
  ↓ 1. normalizeTweetMarkdown(content, urls)
  │    - \\r\\n / \\n / \r\n → \n
  │    - 剥离末尾冗余 https://t.co/... (若不在 urls 保留列表内)
  ↓ 2. ReactMarkdown (remarkPlugins={[remarkGfm]}, skipHtml={true})
  │    - 标准 CommonMark + GFM AST 解析
  │    - 禁用原始 HTML（XSS 防护）
  ↓ 3. 自定义 components（Warm Editorial + Xtract 专属扩展）
```

### 2.3 Xtract 专属扩展与自定义组件设计

1. **标题 `h1`–`h6`**：按 Warm Editorial 排版层级渲染；`h1` 带底部分割线。
2. **段落 `p` 与独立媒体 / 视频 / 中文章节标题**：
   - 检查段落是否仅包含单个 `🎬 ` + 视频链接（由 `remark-gfm` 解析为 `[🎬 ...] / 文本 + <a>`，且 `title` 可选形如 `poster=https://...`）；若命中视频标记且传入 `renderVideo`，直接调用 `renderVideo(videoUrl, posterUrl)`（覆盖正文独立行与引用块内嵌入视频！）；
   - 检查段落是否仅包含单个 `<img>`，若是则渲染为居中圆角块级图片卡片（带非默认 alt 说明条），点击触发 `onPreviewImage`；
   - 检查段落首行文本是否匹配 `/^[一二三四五六七八九十]+[、.．]\s*.+$/`，若是则应用中文节次标题加粗排版（与既有行为一致）。
3. **链接 `a`**：
   - 执行 `t.co` 短链智能解绑：若 `href` 含 `https://t.co/` 且 `urls` 含非 `t.co` 真实地址，则替换为首个真实地址；
   - 显示文本：Markdown 显式链接保留原文本 + ` ↗`；自动链接/裸 URL 与原文本相同时按 hostname + 短路径缩写显示；
   - 点击阻止默认导航并调用 `onOpenUrl(targetUrl)`；
   - 防护 `javascript:` 等非 `http(s)` 危险协议（`react-markdown` 默认 `defaultUrlTransform` 已过滤危险协议，保持默认行为不放开）。
4. **图片 `img`**：
   - 行内图片渲染圆角边框容器，`loading="lazy"`，`cursor: zoom-in`，点击触发 `onPreviewImage(src)`。
5. **引用块 `blockquote` 与「核心摘要 / 提要」卡片**：
   - 提取 `node` 的纯文本首行（递归提取 AST text 节点或 React children）；
   - 若命中 `核心摘要` / `提要` / `Executive Summary`，渲染为 `.tweet-markdown-summary-card`（保留蓝色左竖线与 `⚡` 图标卡片样式，去除标题行加粗符号与末尾冒号）；
   - 普通引用块维持左侧朱砂竖线样式（支持内部嵌套引用、列表、表格、视频卡片 `renderVideo`）。
6. **GFM 表格 `table`**：
   - 外层包裹 `<div className="tweet-markdown-table-wrapper" role="region" aria-label="Markdown 表格" tabIndex={0}>`；
   - 内部 `<table className="tweet-markdown-table">`；
   - `thead th` 自动补充 `scope="col"`；
   - `th` / `td` 尊重 `remark-gfm` 解析出的 `style={{ textAlign }}`（`left` / `center` / `right`）；
   - 样式全部迁移至 `src/renderer/src/index.css`（Warm Editorial 纸底、表头 `--paper-sunken`、细线 `--line` / `--line-strong`、偶数行斑马纹、悬停 `--cinnabar-wash`、焦点环与横向滚动）。
7. **围栏代码块 `pre` + `code`（新建小组件 `MarkdownCodeBlock`）**：
   - `code` 组件区分：
     - **行内代码**（无 `language-*` 类且不在 `<pre>` 内）：渲染为 `.tweet-markdown-inline-code`（等宽字体、暖灰底、朱砂文字）；
     - **代码块**（位于 `<pre>` 内）：通过 `pre` 组件接管整体渲染，提取 `code` 子元素的 `className`（`language-(\S+)`）得到语言标签（如 `ts`、`bash`、`json`）和纯文本内容；
   - 顶部工具栏（`.tweet-markdown-code-header`）：左侧显示语言标识（无语言时显示 `text` 或 `代码`），右侧提供简洁「复制」按钮（使用 `navigator.clipboard.writeText`，降级容错，点击后 1.5s 切换为「已复制」反馈）；
   - 主体 `<pre className="tweet-markdown-code-pre"><code>{rawCode}</code></pre>`，`overflow-x: auto`，`white-space: pre`，保留完整缩进与换行。
8. **列表 `ul` / `ol` / `li`（含嵌套列表与任务列表）**：
   - 保留完整原生嵌套缩进（`margin: 8px 0`、`padding-left: 22px`）；
   - GFM 任务列表（`remark-gfm` 生成 `className="task-list-item"` 与 `<input type="checkbox" disabled checked>`）：去掉默认圆点，优雅对齐复选框与文字。
9. **水平分割线 `hr`**：`border: none; border-top: 1px solid var(--line); margin: 24px 0;`。

### 2.4 `renderInlineMarkdown` 清理说明
- 全仓审计确认 `renderInlineMarkdown` 已被 `ReactMarkdown` 主路径完全替代，生产代码零引用，仅剩 2 条老单测绑定；
- 本版直接删除约 155 行 `renderInlineMarkdown` 死代码，将其原本保护的链接/裸 URL/`t.co` 智能解绑行为完整并入 `TweetMarkdown` 组件真实渲染测试。

### 2.5 视频标记提取辅助函数
`STANDALONE_VIDEO_LINE_REGEX` 原先直接匹配字符串行；切到 `ReactMarkdown` 后，`🎬 [视频](url "poster=...")` 会变成：
- `children` 为 `['🎬 ', <a href="url" title="poster=...">视频</a>]`（或 `本地视频`）。
编写纯函数 `extractVideoMarkerFromChildren(children)`：
- 仅当有效子节点为「可选的前导 `🎬 ` 文本」+「一个 `<a>` 元素（文本为 `视频` 或 `本地视频`，`href` 为 `http(s)://...`）」时返回 `{ videoUrl, posterUrl }`（从 `title` 匹配 `/^poster=(https?:\/\/.+)$/`）；
- 同时兼容在 `p` 内（包括 `blockquote > p` 内）调用 `renderVideo`，确保引用推文内嵌视频与正文独立视频 100% 正常工作！

---

## 3. 依赖与构建影响

- 新增运行时依赖（仅 Renderer 使用，纯 ESM/JS 无原生模块，兼容 Electron 打包与 Vite 构建）：
  - `react-markdown`（`^10.1.0` 或当前 latest 兼容 React 19）
  - `remark-gfm`（`^4.0.1` 或当前 latest）
- 打包检查：确认 `vite build`、`tsc --noEmit`、`pnpm test:electron` 与 `pnpm smoke` 均正常通过（无 CJS/ESM 冲突）。
- 注：React 19 环境下 `react-markdown` v10 原生支持，且零 `node_modules` 原生编译开销。

---

## 4. 关键决策记录

| 决策 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- |
| **切换到 `react-markdown` + `remark-gfm` 而非继续手写解析器** | 用户明确要求「包含 md 元素就要完整解析」。手写正则在表格、围栏代码块、嵌套列表、任务列表、转义和行内嵌套上维护成本极高且必然反复漏边界；`react-markdown` + `remark-gfm` 是 React 生态标准方案，完整遵循 CommonMark + GFM 且默认防 XSS | 一次到位，表格/代码块/嵌套列表/任务清单/H1–H6 等全部可靠渲染，后续不再频繁碰解析 Bug | 引入两个轻量纯 JS 依赖（`react-markdown` + `remark-gfm`） |
| **代码块配备语言角标 + 一键复制，暂不引入语法高亮库** | X 上常见代码块大量是 Prompt 文本与 shell 命令；等宽清晰排版 + 一键复制解决 95% 核心痛点，且避免引入 `shiki`/`highlight.js` 带来的体积膨胀 | 复制 Prompt/命令丝滑直接，应用启动和打包体积不受影响 | 暂不支持彩色关键字语法高亮 |
| **保持 `skipHtml={true}`（不引入 `rehype-raw`）** | 推文内容来自外部不可信网页，启用 raw HTML 会引入 XSS 风险 | 安全可靠 | 不渲染推文中夹带的原始 HTML 标签 |
| **二维表格 + 横向滚动容器** | 推文/专栏表格列数与长度不定，二维对照最清晰，桌面端配合 `overflow-x: auto` 与键盘聚焦滚动体验最佳 | 表格阅读直观，宽表不撑破界面 | 不做窄屏自动堆叠卡片 |

---

## 5. 测试策略

### 5.1 单元测试清单（`tests/tweet-markdown.test.ts`，使用 `renderToStaticMarkup` 验证真实 HTML 输出）
> 注：既有测试保持全绿，同时补充完整 CommonMark + GFM 元素断言：
1. **GFM 表格（标准 + 对齐 + 富文本）**：验证 `div[role="region"][tabindex="0"] > table > thead > th[scope="col"]`、`tbody > td`、`text-align: left/center/right`、行内加粗/代码/链接。
2. **GFM 表格边界**：无首尾竖线、转义 `\|`、行内代码 `` `a | b` ``、空单元格、列数不足补齐/超出截断、仅含 `|` 无分隔行不误判、无表体仅表头。
3. **围栏代码块（```` ``` ```` 与 `~~~`）**：语言标签显示、复制按钮存在、内部 `1. 标题` / `# 标题` / `| a | b |` 保持原文不被误解析、保留缩进与换行。
4. **嵌套列表与任务列表**：多级 `ul`/`ol` 嵌套（不再拍平）；`- [ ]` / `- [x]` 渲染只读复选框。
5. **标题与分割线**：`h1`–`h6` 全部正确渲染；`---` / `***` / `___` 渲染为 `<hr>`。
6. **行内样式与安全**：`**bold**`/`__bold__`、`*italic*`/`_italic_`、`~~strike~~`、行内代码、链接、`t.co` 短链解绑、裸 URL 自动链接、以及 `<script>alert(1)</script>` 不被执行/渲染为 HTML 元素。
7. **Xtract 专属能力回归**：核心摘要卡片 `.tweet-markdown-summary-card`、中文节次标题、独立图片（含 alt）、独立与引用块内视频标记 `renderVideo` 回调、字面 `\\n\\n` 规整与尾部冗余 `t.co` 清理。
8. **样例文章 `2133765101400601028` 真实内容回归**：构造包含真实 4 张表格 + Prompt 围栏代码块 + 嵌套子列表的片段（或直接包含全量结构），断言渲染出 `4` 个 `<table>`、`1` 个 `<pre><code>`（内部 `1. 【高频问题排行榜】` 未被拆成 `<ol>`）、嵌套 `<ul>`、且无残留 `| --- |` 或 ```` ``` ````。

### 5.2 真实 Electron E2E 测试（`tests/electron-gui.e2e.test.ts`）
- 在隔离 SQLite 预置一条同时包含 **GFM 表格 + 围栏代码块 + 嵌套列表** 的文章，真实启动 Electron 窗口选中该推文，断言：
  - DOM 中渲染出 `table.tweet-markdown-table`、`thead th` 与 `tbody tr` 且无 `| --- |` 原始文本；
  - 渲染出 `.tweet-markdown-code-block pre code` 且包含复制按钮；
  - 渲染出嵌套 `ul ul` 列表结构。

### 5.3 交付门禁
- `pnpm verify` 全量通过（`lint` + `test` + `tsc --noEmit` + `build` + `test:electron` + `package:dir` + `smoke`）。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **T1** | 安装依赖 `react-markdown` 与 `remark-gfm`（更新 `package.json` / `pnpm-lock.yaml`）并确认与 React 19 / Vite 兼容 | AC27.1–AC27.3 | Spec & Prototype Approved | ✅ 完成（`react-markdown@10.1.0`、`remark-gfm@4.0.1`） |
| **T2** | TDD 红灯：更新/扩展 `tests/tweet-markdown.test.ts`，覆盖表格、代码块、嵌套列表、任务列表、H1–H6、XSS 防护、Xtract 专属能力与样例文章真实回归；运行确认红灯失败 | AC27.1–AC27.5 | T1 | ✅ 完成（7 failed / 6 passed，均为未实现） |
| **T3** | TDD 绿灯与重构：基于 `react-markdown` + `remark-gfm` 重构 `TweetMarkdown.tsx`，在 `index.css` 新增表格/代码块/嵌套列表/任务列表 Warm Editorial 样式，运行单测全绿并清理冗余代码 | AC27.1–AC27.5 | T2 | ✅ 完成（13/13 passed，`tsc --noEmit` 0 error） |
| **T4** | 在 `tests/electron-gui.e2e.test.ts` 新增真实 Electron 详情栏 Markdown 全元素（表格 + 代码块 + 嵌套列表）渲染 E2E 断言（TDD 红→绿校验） | AC27.1, AC27.2, AC27.5 | T3 | ✅ 完成（真实 Electron E2E 5/5 passed） |
| **T5** | 同步 `package.json` 版本号至 `0.2.3`，运行全量 `pnpm verify` 六道门禁并准备交付记录 | AC27.5 | T4 | ✅ 完成（`pnpm verify` 全量通过，exit=0） |

---

## 7. 界面与 F/AC 映射（涉及前端 UI）

| 原型界面区域（`prototype-v0.2.3-m1.html`） | 覆盖 F/AC | 关键交互与视觉规范 |
| :--- | :--- | :--- |
| GFM 表格（样例文章真实表格 + 对齐/富文本/转义） | F27 / AC27.1, AC27.5 | `--paper-raised` 卡片底、`--paper-sunken` 表头、`--line-strong` 外框、隔行斑马纹、悬停 `--cinnabar-wash` |
| 围栏代码块（样例文章 Prompt 代码块 + 语言标签示例） | F27 / AC27.2, AC27.5 | 顶部栏显示语言标签与「复制 / 已复制」按钮、等宽字体、横向滚动、内部标记不误解析 |
| 嵌套列表 & 任务列表 | F27 / AC27.3, AC27.5 | 缩进层级清晰、`task-list-item` 去圆点复选框对齐 |
| 窄栏横向滚动测试（460px 切换按钮） | F27 / AC27.1, AC27.2, AC27.5 | 表格与代码块均独立横向滚动，不撑破阅读栏 |
| 边界与专属能力（非表格竖线文本、核心摘要卡片） | F27 / AC27.3, AC27.4 | 非表格竖线保持原文；核心摘要卡片样式保持不变 |

---

## 8. 验收记录

- **执行命令**：`pnpm verify`（`pnpm lint && pnpm test && tsc --noEmit && pnpm build && pnpm test:electron && pnpm package:dir && pnpm smoke`）
- **运行结果**：exit code `0`，总耗时约 `57s`
- **六道门禁明细**：
  | 门禁 | 结果 |
  | :--- | :--- |
  | 1. `pnpm lint` | ✅ 0 errors（15 warnings，均为存量 React Hook 警告，`TweetMarkdown.tsx` 0 warning） |
  | 2. `pnpm test` | ✅ **35/35 files，458/458 passed（100%）** |
  | 3. `tsc --noEmit` | ✅ 0 error |
  | 4. `pnpm build` | ✅ 0 error（renderer JS 506.71 kB / gzip 151.27 kB） |
  | 5. `pnpm test:electron` | ✅ **1/1 file，5/5 passed（2.68s）**（含 Flow 2 真实 Electron 详情页 GFM 表格/代码块/嵌套列表/任务清单 DOM 断言） |
  | 6. `pnpm package:dir && pnpm smoke` | ✅ **4/4 passed**（`--version` 输出 `0.2.3`） |
- **Code Review 加固记录（均先写红灯测试再转绿）**：
  1. 将 `MARKDOWN_COMPONENTS` 与 `REMARK_PLUGINS` 提升为模块级静态常量并经 `TweetMarkdownContext` 传参，杜绝父组件重渲染导致内嵌视频中断、复制态丢失与宽表滚动条重置；为 `MarkdownCodeBlock` 补齐 timer 卸载清理；
  2. 重写 `normalizeTweetMarkdown`，按行跳过围栏代码块与行内代码，保护代码中 `"\n"` / `"\r\n"` 转义字面量不被破坏；
  3. 预处理分离 X Article 单段「核心摘要 / 提要」的标题行与正文段，消除标题吞正文及双份重复渲染；
  4. 新增零依赖轻量插件 `remarkSoftBreaks`，保留 X 短推文单回车换行视觉体验（不触碰代码块）；
  5. 自定义 `tweetUrlTransform` 白名单放行 `xtract-media://` 本地媒体协议（保持 `defaultUrlTransform` 对危险协议的拦截）并放行视频标记解析、拦截空 `src` 警告；
  6. 限定中文节次标题单行且 `<= 40` 字符防误伤长段落；彻底删除 155 行已废弃 `renderInlineMarkdown` 死代码。
- **TDD 异常修正说明**：
  - 初次表格测试误将非转义 `` `a | b` `` 写入单元格，按 GFM §4.10 规范修正为 `` `a \| b` ``；
  - 摘要卡防重复正则 `[\s\S]*` 跨过了标题 `</div>` 误匹配到正文，已改为精确提取 `.tweet-markdown-summary-title` 内部文本断言。
- **遗留问题**：无阻塞缺陷。样例文章末尾 Prompt 代码块首行 `text角色：` 为源站原文内容，按最小变更原则原样保留。
