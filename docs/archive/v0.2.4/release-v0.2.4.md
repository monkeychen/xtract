---
doc: release
product: v0.2.4
milestone: -
date: 2026-12-31
status: approved
---

# Xtract v0.2.4 发版说明

## 1. 版本内容摘要

`v0.2.4` 聚焦推文工作台长文阅读体验打磨。本版修复了切换文章时右侧正文不回到顶部的缺陷，移除了详情页首尾两处功能/数据重复的冗余区块（重复的「归档包」横幅与正文底部 4 列互动大卡片），并新增左侧文章列表边栏的自由拖拽调宽与一键/快捷键隐藏进入沉浸阅读模式。

---

## 2. 变更记录

### Added
- **左侧文章列表边栏拖拽调宽**：在列表右边缘增加 5px 命中热区（视觉 1px 细线、悬停/拖拽朱砂高亮），支持在 `280px–560px`（且不超过窗口 50%）范围内自由拖拽调宽，双击分隔线瞬间复位默认 `380px`，支持键盘方向键微调，宽度自动持久化至 `localStorage`。
- **一键隐藏/展开侧边栏与沉浸阅读模式**：在顶部数据源栏最左侧新增固定位置折叠/展开图标按钮（支持 `⌘\` / `Ctrl+\` 快捷键），状态持久化至 `localStorage`；侧边栏隐藏时，右侧正文最大宽度自动从 `720px` 放宽至 `860px`，提升宽 Markdown 表格与代码块阅读体验。

### Changed
- **精简推文详情阅读区**：顶部操作栏 **`本地文件`** 按钮悬停 `title` 直接展示完整本地归档路径，详情页头部收敛为「作者与操作栏 → 一行紧凑互动胶囊（含 ID）→ 直接进入正文」。

### Fixed
- **修复切换文章正文不回顶**：在左侧列表切换至另一篇文章（`tweet_id` 变化）时，右侧 `.studio-main` 滚动容器自动归零回到文章开头；停留在同一篇文章内点击收藏或异步加载视频状态时保持当前阅读位置不误回顶。
- **修复 Electron E2E 测试弹出宿主机访达窗口**：在 `tests/electron-gui.e2e.test.ts` 中隔离 `shell.showItemInFolder` / `openPath` / `openExternal` 的 OS 桌面弹窗副作用，避免批量导出测试污染桌面访达窗口。
- **门禁自动清理临时打包产物**：`pnpm verify` 末尾追加 `pnpm package:clean`，每次验证结束后自动释放约 350 MB 的临时目录包，避免垃圾文件残留。

### Removed
- 移除推文详情页互动指标下方与顶部「本地文件」完全重复的「📁 归档包 + 访达定位 ↗」整行横幅。
- 移除推文正文底部与顶部互动胶囊完全重复的 4 列「点赞/转发/回复/浏览量」大卡片。

---

## 3. 交付物清单与获取方式

本仓库无远程 CI/CD，统一本地双平台构建（`pnpm package:all`）并通过 `gh release create` 本地发版：
- macOS (Apple Silicon)：`release/Xtract-0.2.4-arm64.dmg`（`pnpm package:mac` 或 `pnpm package:all`）
- Windows (x64)：`release/Xtract-Setup-0.2.4.exe`（`pnpm package:win` 或 `pnpm package:all`）
- CLI / GUI 单二进制双模运行（`xtract --version` 输出 `0.2.4`）

---

## 4. 验收汇总

### 里程碑验收
- **M1**：✅ 通过 — 详见 [spec-v0.2.4-m1.md](spec-v0.2.4-m1.md)

### 全量六道质量门禁实测（`pnpm verify` @ `0.2.4`）
| 门禁 | 命令 | 结果 |
| :--- | :--- | :--- |
| 1. 代码风格 | `pnpm lint` | ✅ 0 Error（15 存量 warning） |
| 2. 单元/集成/CLI & UI 契约 E2E | `pnpm test` | ✅ **36/36 文件、464/464 用例通过（100%）** |
| 3. 静态类型 | `tsc --noEmit` | ✅ 0 Error |
| 4. 生产构建 | `pnpm build` | ✅ 0 Error |
| 5. 真实 Electron 全栈 E2E | `pnpm test:electron` | ✅ **1/1 文件、5/5 真实跨进程流程通过（8.01s）** |
| 6. 打包产物 Smoke | `pnpm package:dir && pnpm smoke` | ✅ **4/4 通过（`--version` = `0.2.4`）** |

**总计**：**37 个测试文件、469 项自动化用例 + 4 项打包 Smoke，100% 通过，0 Failed。**

---

## 5. 已知问题与下版建议 Backlog

- **ESLint 存量 React Hook 警告（15 条 warning，0 error）**：延续自早期组件，与本版改动无关。
- **Smoke 脚本完全隔离**：`scripts/smoke-packaged.ts` 启动时可补充 `NODE_ENV=test`，避免用户在宿主 `config.env` 显式写入 `XTRACT_STORAGE_ROOT` 后被只读 Smoke 读到真实库。

---

## 交付检查单

- [x] 全量自动化测试通过（37 文件 / 469 用例 + 4 项打包 Smoke，含真实 Electron E2E）
- [x] M1 Spec 验收记录经人工确认
- [x] release 文档状态置为 `approved`
- [x] 本版全部文档（PRD / Spec / Prototype / Release）整组归档至 `docs/archive/v0.2.4/`
- [x] `git status` 干净并打本地 tag `v0.2.4`
