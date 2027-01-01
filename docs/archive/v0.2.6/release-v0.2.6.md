---
doc: release
product: v0.2.6
milestone: -
date: 2027-01-01
status: approved
---

# Xtract v0.2.6 发版说明

## 1. 版本内容摘要

`v0.2.6` 补齐了 X 品牌与官方产品账号常用的 **Unified Card**（`video_website`、`image_website`、多视频轮播等）视频与配图媒体解析能力，并全面升级了 CLI 视频下载进度体验：交互终端下实现单行动态实时刷新，非交互管道与 Agent 环境下严格按五档里程碑去重输出，彻底消除重复进度行。同时隔离了 Electron GUI E2E 的 `userData` 目录，避免与宿主机侧栏偏好相互干扰。

---

## 2. 变更记录

### Added
- **X Unified Card 视频与图片媒体解析**（[`src/main/client/parser-tweet.ts`](../../../src/main/client/parser-tweet.ts)）：
  - 新增 `extractUnifiedCardMediaEntities(card)`，安全解析 `card.legacy.binding_values` 中 `unified_card` JSON 字符串内的 `media_entities`（按组件与轮播 `media_list` 顺序保留媒体次序，畸形 JSON 静默容错）；
  - 统一接入主推、转推与引用推文的媒体提取流程，使 `@grok` 等官方产品演示推文自动解析最高码率 MP4 视频与封面图，完整支持桌面播放与流式下载。
- **CLI 视频下载进度按 TTY / 非 TTY 智能分流**（[`src/main/cli/video-progress.ts`](../../../src/main/cli/video-progress.ts)）：
  - **交互终端（`stderr.isTTY === true`）**：使用 `\r\x1b[K` 原地单行动态刷新实时百分比与已下载/总体积（如 `⬇️ [id] 下载视频 (1/1): 42% · 38.2 / 90.4 MB`），`100%` 时自动换行定格；
  - **非交互管道 / Agent（`stderr.isTTY === false`）**：按 `0% / 25% / 50% / 75% / 100%` 里程碑归档并严格去重，每段视频每档最多输出 1 行，无 `\r` 与 ANSI 控制符污染，彻底消除大视频连续吐出多行重复进度的现象；
  - 统一接入 `xtract download`（[`src/main/pipeline/index.ts`](../../../src/main/pipeline/index.ts)）与 `xtract view`（[`src/main/cli/commands/view.ts`](../../../src/main/cli/commands/view.ts)）。

### Fixed
- **SSR 多分片 `card` 合并保护**（[`src/main/client/parser-ssr.ts`](../../../src/main/client/parser-ssr.ts)）：`mergeRawTweetPayload` 新增 `mergeCardPayload`，优先保留包含完整 `legacy.binding_values` 的卡片，防止仅含 `{ id }` 的精简 SSR 分片覆写已有卡片数据。
- **隔离 Electron E2E `userData` 目录**（[`tests/electron-gui.e2e.test.ts`](../../../tests/electron-gui.e2e.test.ts)）：启动测试进程时传入隔离的 `--user-data-dir`，避免宿主机已保存的侧边栏宽度/折叠偏好影响 E2E 拖拽断言或被测试反向覆盖。

### Tests
- 在 `tests/xweb-timeline.test.ts` 新增 3 组 Unified Card 与 `card` 分片合并回归单测，新增 `tests/cli-video-progress.test.ts`（4 项 TTY / 非 TTY 进度汇报器单测）；总测试用例增至 **481 项（38 个测试文件）**。

---

## 3. 交付物清单与获取方式

本仓库无远程 CI/CD，统一本地双平台构建（`pnpm package:all`）并通过 `gh release create` 本地发版：
- macOS (Apple Silicon)：`release/Xtract-0.2.6-arm64.dmg`（`pnpm package:mac` 或 `pnpm package:all`）
- Windows (x64)：`release/Xtract-Setup-0.2.6.exe`（`pnpm package:win` 或 `pnpm package:all`）
- CLI / GUI 单二进制双模运行（`xtract --version` 输出 `0.2.6`）

---

## 4. 验收汇总

### 里程碑验收
- **M1**：✅ 通过 — 详见 [spec-v0.2.6-m1.md](spec-v0.2.6-m1.md)

### 真实 Unified Card 视频推文端到端实测
- `https://x.com/grok/status/2127845762830881151`（`@grok` `video_website` 卡片）：纯 HTTP SSR 直取完整解析出 1280×720 MP4 与封面图，流式下载落盘 `2,215,931 bytes`（2.11 MB）。

### 全量六道质量门禁实测（`pnpm verify` @ `0.2.6`）
| 门禁 | 命令 | 结果 |
| :--- | :--- | :--- |
| 1. 代码风格 | `pnpm lint` | ✅ 0 Error（15 存量 warning） |
| 2. 单元/集成/CLI & UI 契约 E2E | `pnpm test` | ✅ **37/37 文件、476/476 用例通过（100%）** |
| 3. 静态类型 | `tsc --noEmit` | ✅ 0 Error |
| 4. 生产构建 | `pnpm build` | ✅ 0 Error |
| 5. 真实 Electron 全栈 E2E | `pnpm test:electron` | ✅ **1/1 文件、5/5 真实跨进程流程通过（3.36s，隔离 `--user-data-dir`）** |
| 6. 打包产物 Smoke | `pnpm package:dir && pnpm smoke && pnpm package:clean` | ✅ **4/4 通过（`--version` = `0.2.6`）** |

**总计**：**38 个测试文件、481 项自动化用例 + 4 项打包 Smoke，100% 通过，0 Failed。**

---

## 5. 已知问题与下版建议 Backlog

- **ESLint 存量 React Hook 警告（15 条 warning，0 error）**：延续自早期组件，与本版改动无关。
- **Smoke 脚本完全隔离**：`scripts/smoke-packaged.ts` 启动时可补充 `NODE_ENV=test`，避免宿主 `config.env` 显式配置 `XTRACT_STORAGE_ROOT` 时只读 Smoke 读到真实库。

---

## 交付检查单

- [x] 全量自动化测试通过（38 文件 / 481 用例 + 4 项打包 Smoke，含真实 Electron E2E）
- [x] M1 Spec 的验收记录经人工确认
- [x] release 文档完整且 status 为 `approved`
- [x] 本版全部文档（PRD / Spec / Release）整组归档至 `docs/archive/v0.2.6/`
- [x] `git status` 干净并打本地 tag `v0.2.6`
