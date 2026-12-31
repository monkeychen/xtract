---
doc: release
product: v0.2.3
milestone: -
date: 2026-12-31
status: approved
---

# Xtract v0.2.3 发版说明

## 1. 版本内容摘要

`v0.2.3` 将推文详情 UI 渲染器 `TweetMarkdown` 从手写正则解析升级为 **CommonMark + GFM 标准引擎（`react-markdown` + `remark-gfm`）**。本版彻底修复了推文与 X Article 专栏中的 Markdown 表格、围栏代码块、嵌套列表、任务清单、H5/H6 标题与 `___` 分割线等元素无法完整解析的问题，同时完整保留 Xtract 专属增强体验（核心摘要卡片、`t.co` 短链解绑、内嵌视频播放器钩子、图片全屏预览与中文章节标题）。

---

## 2. 变更记录

### Added
- **GFM Pipe Table 语义化渲染**：支持表头/分隔行/对齐（`:---` / `:---:` / `---:`）/行内富文本/转义 `\|`/空单元格/列数容错；外层容器支持键盘聚焦与横向滚动（`role="region"`、`tabIndex={0}`），适配 Warm Editorial 纸底与朱砂主题。
- **围栏代码块（```` ``` ```` / `~~~`）**：显示语言角标、配备一键复制按钮（「复制 / 已复制」反馈）、保留缩进换行与内部原始 Markdown 字符（不被误解析为列表/标题/表格）、超宽行横向滚动。
- **完整 CommonMark + GFM 块级与行内语法**：保留多级嵌套无序/有序/混合列表层级、支持 GFM 任务清单（只读复选框）、`h5`/`h6` 标题、`___` 分割线、`_斜体_`/`__加粗__`/嵌套行内样式与默认防 XSS（`skipHtml`）。

### Changed
- **解析引擎升级**：`src/renderer/src/components/TweetMarkdown.tsx` 改用 `react-markdown@10.1.0` + `remark-gfm@4.0.1` + 轻量 `remarkSoftBreaks`（保留短推文单回车换行），并通过 `TweetMarkdownContext` + 模块级静态 `MARKDOWN_COMPONENTS` 保持跨渲染引用稳定（防止父组件重渲染打断内嵌视频播放或重置滚动位置）；自定义安全白名单 `tweetUrlTransform` 放行 Electron 本地媒体协议 `xtract-media://`；相关表格/代码块/列表/引用/摘要卡片样式收敛至 `src/renderer/src/index.css`。
- **测试套件增强**：`tests/tweet-markdown.test.ts` 扩展至 13 项真实 `renderToStaticMarkup` 断言（含样例文章 `2133765101400601028` 回归、代码块 `\n` 保护、单段摘要卡、短推软换行、`xtract-media://` 协议与组件引用稳定性校验）；`tests/electron-gui.e2e.test.ts` Flow 2 新增真实 Electron 详情栏表格/代码块/嵌套列表/任务清单 DOM 断言。

### Fixed
- 修复推文详情页将 GFM Markdown 表格直接渲染为原始 `| --- |` 文本段的缺陷。
- 修复围栏代码块内编号行（如 `1. ...`）被误解析为有序列表、嵌套子列表缩进被抹平，以及 `\\n` 规整误伤代码块/行内代码转义字符的问题。
- 修复单段式 X Article「核心摘要 / 提要」卡片标题与正文粘连重复渲染、以及长中文段落被误判为节次标题的问题。
- 修复 `tests/ipc.test.ts` 在测试收尾传 `XTRACT_STORAGE_ROOT: ''` 导致每次本地发版执行 `pnpm verify` 时静默改写宿主机真实 `~/Documents/Xtract/config.env`（把用户已选的 `FETCH_CONTENT_TYPES=article,note` 重置回默认 `article`）的缺陷，并在 `Config.savePersistentConfig()` 中新增测试环境宿主默认配置写入硬防线。

### Removed
- 移除不再被生产代码使用的历史辅助函数 `renderInlineMarkdown`（约 155 行死代码），其覆盖的链接、裸 URL 与 `t.co` 解绑行为已完整并入 `TweetMarkdown` 真实组件单测。

---

## 3. 交付物清单与获取方式

本仓库无远程 CI/CD，统一本地双平台构建（`pnpm package:all`）并通过 `gh release create` 本地发版：
- macOS (Apple Silicon)：`release/Xtract-0.2.3-arm64.dmg`（`pnpm package:mac` 或 `pnpm package:all`）
- Windows (x64)：`release/Xtract-Setup-0.2.3.exe`（`pnpm package:win` 或 `pnpm package:all`）
- CLI / GUI 单二进制双模运行（`xtract --version` 输出 `0.2.3`）

---

## 4. 验收汇总

### 里程碑验收
- **M1**：✅ 通过 — 详见 [spec-v0.2.3-m1.md](spec-v0.2.3-m1.md)

### 全量六道质量门禁实测（`pnpm verify` @ `0.2.3`）
| 门禁 | 命令 | 结果 |
| :--- | :--- | :--- |
| 1. 代码风格 | `pnpm lint` | ✅ 0 Error（15 存量 warning） |
| 2. 单元/集成/CLI & UI 契约 E2E | `pnpm test` | ✅ **35/35 文件、459/459 用例通过（100%）** |
| 3. 静态类型 | `tsc --noEmit` | ✅ 0 Error |
| 4. 生产构建 | `pnpm build` | ✅ 0 Error |
| 5. 真实 Electron 全栈 E2E | `pnpm test:electron` | ✅ **1/1 文件、5/5 真实跨进程流程通过（4.73s）** |
| 6. 打包产物 Smoke | `pnpm package:dir && pnpm smoke` | ✅ **4/4 通过（`--version` = `0.2.3`）** |

**总计**：**36 个测试文件、464 项自动化用例 + 4 项打包 Smoke，100% 通过，0 Failed。**

---

## 5. 已知问题与下版建议 Backlog

- **Renderer 单包体积略超 Vite 500 kB 默认阈值**（当前 506.71 kB / gzip 151.27 kB）：不影响运行与加载速度，后续如再增加前端重依赖可考虑 `manualChunks` 拆分。
- **代码块语法高亮**：当前提供语言角标 + 等宽横向滚动 + 一键复制，后续如确有需求可按需评估轻量高亮方案。
- **ESLint 存量 React Hook 警告（15 条 warning，0 error）**：延续自早期组件，与本版改动无关。

---

## 交付检查单

- [x] 全量自动化测试通过（36 文件 / 464 用例 + 4 项打包 Smoke，含真实 Electron E2E）
- [x] M1 Spec 验收记录经人工确认
- [x] release 文档状态置为 `approved`
- [x] 本版全部文档（PRD / Spec / Prototype / Release）整组归档至 `docs/archive/v0.2.3/`
- [x] `git status` 干净并打本地 tag `v0.2.3`（不自动 `git push`）
