---
doc: release
product: v0.2.5
milestone: -
date: 2027-01-01
status: approved
---

# Xtract v0.2.5 发版说明

## 1. 版本内容摘要

`v0.2.5` 修复了通过单推链接或 CLI `view` / `download` 走 `x-web` 纯 HTTP SSR 通道抓取带视频推文（短推及 Note Tweet 长推）时视频丢失的缺陷。本版将 SSR 多分片合并升级为实体级字段合并以完整保留 `video_info.variants`，支持按 Unicode 码点 `indices` 剥离 `x-web` 媒体实体末尾残留的 `t.co` 短链，并新增残缺视频缓存自动检测与自愈补齐能力。

---

## 2. 变更记录

### Fixed
- **修复单推 SSR 双分片覆盖导致视频丢失**（[`src/main/client/parser-ssr.ts`](../../../src/main/client/parser-ssr.ts)）：
  - `mergeRawTweetPayload` 新增 `mergeMediaEntities` 与 `mergeUrlEntities`，按 `id_str` → `media_url_https` → 下标执行实体级字段合并，完整保护 `media_entities2`、`legacy.entities.media`、`legacy.extended_entities.media` 与 `url_entities` 中的 `video_info.variants` 及扩展元数据，防止后续精简 SSR 分片覆写完整视频载荷。
- **修复 `x-web` 推文正文末尾残留媒体 `t.co` 短链**（[`src/main/client/parser-tweet.ts`](../../../src/main/client/parser-tweet.ts)）：
  - `formatTweetTextWithMarkdownUrls` 在换行符规范化前基于原始文本 Unicode 码点（`Array.from(text)`）读取媒体实体 `indices`，当媒体项省略 `url` 字段时安全剥离对应的 `t.co` 附件短链（兼容 Emoji 代理对，且不误删正文文字与真实外链）。
- **新增残缺视频缓存自动检测与自愈**（[`src/main/client/parser-tweet.ts`](../../../src/main/client/parser-tweet.ts)）：
  - `isTweetContentIncomplete` 识别「存在 `video_poster` 或 `*_video_thumb` 缩略图但缺失可播放/可下载视频直链」的受损记录，使历史已落库的残缺视频推文在下次 `view` / `download` / `export` 或桌面端同步时自动重拉补齐并刷新本地 SQLite 与 `index.md`。

### Tests
- 在 `tests/xweb-timeline.test.ts` 新增 4 项回归单元测试（双分片完整→精简合并、双分片双向顺序合并、`indices` 短链剥离含 Emoji 与外链保护、残缺视频完整性判定边界），在 `tests/storage.test.ts` 新增 1 项 SQLite 残缺视频覆写自愈集成测试；总测试用例增至 **474 项（37 个文件）**。

---

## 3. 交付物清单与获取方式

本仓库无远程 CI/CD，统一本地双平台构建（`pnpm package:all`）并通过 `gh release create` 本地发版：
- macOS (Apple Silicon)：`release/Xtract-0.2.5-arm64.dmg`（`pnpm package:mac` 或 `pnpm package:all`）
- Windows (x64)：`release/Xtract-Setup-0.2.5.exe`（`pnpm package:win` 或 `pnpm package:all`）
- CLI / GUI 单二进制双模运行（`xtract --version` 输出 `0.2.5`）

---

## 4. 验收汇总

### 里程碑验收
- **M1**：✅ 通过 — 详见 [spec-v0.2.5-m1.md](spec-v0.2.5-m1.md)

### 真实视频推文端到端实测
- `https://x.com/guanmo_ai/status/2138279187903291685?2N=cUAVoZZTYijWCYQk298&s=19`（短推视频）：自动触发受损缓存自愈，正文清洗为 `"好创意"`，解析并流式下载 720×1280 MP4（**1.6 MB**）。
- `https://x.com/qihang_zeng6688/status/2138669509494141080`（长推视频）：纯 HTTP SSR 直取完整解析并流式下载 1920×1080 MP4（**170 MB**）。

### 全量六道质量门禁实测（`pnpm verify` @ `0.2.5`）
| 门禁 | 命令 | 结果 |
| :--- | :--- | :--- |
| 1. 代码风格 | `pnpm lint` | ✅ 0 Error（15 存量 warning） |
| 2. 单元/集成/CLI & UI 契约 E2E | `pnpm test` | ✅ **36/36 文件、469/469 用例通过（100%）** |
| 3. 静态类型 | `tsc --noEmit` | ✅ 0 Error |
| 4. 生产构建 | `pnpm build` | ✅ 0 Error |
| 5. 真实 Electron 全栈 E2E | `pnpm test:electron` | ✅ **1/1 文件、5/5 真实跨进程流程通过（3.06s）** |
| 6. 打包产物 Smoke | `pnpm package:dir && pnpm smoke && pnpm package:clean` | ✅ **4/4 通过（`--version` = `0.2.5`）** |

**总计**：**37 个测试文件、474 项自动化用例 + 4 项打包 Smoke，100% 通过，0 Failed。**

---

## 5. 已知问题与下版建议 Backlog

- **ESLint 存量 React Hook 警告（15 条 warning，0 error）**：延续自早期组件，与本版改动无关。
- **Smoke 脚本完全隔离**：`scripts/smoke-packaged.ts` 启动时可补充 `NODE_ENV=test`，避免宿主 `config.env` 显式配置 `XTRACT_STORAGE_ROOT` 时只读 Smoke 读到真实库。

---

## 交付检查单

- [x] 全量自动化测试通过（37 文件 / 474 用例 + 4 项打包 Smoke，含真实 Electron E2E）
- [x] M1 Spec 的验收记录经人工确认
- [x] release 文档完整且 status 为 `approved`
- [x] 本版全部文档（PRD / Spec / Release）整组归档至 `docs/archive/v0.2.5/`
- [x] `git status` 干净并打本地 tag `v0.2.5`（不自动 `git push`）
