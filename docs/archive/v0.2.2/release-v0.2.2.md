---
doc: release
product: v0.2.2
milestone: -
date: 2026-12-30
status: approved
---

# Xtract v0.2.2 发版说明

## 1. 版本内容摘要

`v0.2.2` 是一次聚焦架构治理、工程质量加固与真机级测试闭环的版本。本版彻底清理已下线的「AI 研报 / 全网热搜」业务死代码（完整保留通用 7 大模型底层驱动与设置页配置底座），补齐 `view --json` 降级可观测性、真实回归测试与 Push/PR CI 门禁，按真实痛点完成 `storage`/`parser`/`client` 模块化拆分与导出去重，并落地零 `xtractAPI` mock 的真实 Electron 全栈 GUI 端到端测试。

---

## 2. 变更记录

### Added
- **真实 Electron 全栈 GUI E2E 测试套件**（`tests/electron-gui.e2e.test.ts` + `vitest.electron.config.ts`）：通过 `playwright-core` `_electron.launch` 直接启动编译后的 Electron 应用与生产渲染构建，零 `window.xtractAPI` mock，在隔离临时 `XTRACT_STORAGE_ROOT` 下端到端验证五维数据源切换/筛选/排序、收藏持久化至真实 SQLite、设置中心写入 `config.env`、`merged`/`separate` 双模式批量导出落盘以及级联删除（SQLite + 磁盘 Page Bundle 同步清理）。
- **新增 `pnpm test:electron` 并升级 `pnpm verify` 为六道门禁**：`lint → test → tsc --noEmit → build → test:electron → package:dir → smoke`。
- **新增日常持续集成 CI 工作流**（`.github/workflows/ci.yml`）：`push`（`main`）与 `pull_request` 在 `macos-latest` 与 `windows-latest` 自动执行 `lint + test + tsc + build`。
- **`view --json` 降级可观测字段**：返回 `data` 固定包含 `stale: boolean` 与 `sync_error: string | null`（正常为 `false / null`；本地已有旧缓存且在线补抓失败降级时返回 `true / "<错误原因>"`，文本模式同时在 stderr 输出缓存提示）。

### Changed
- **核心大文件按痛点模块化拆分与去重**（对外接口 100% 兼容）：
  - `src/main/storage/index.ts`（1,609 → 728 行）：抽离 `migrations.ts`（建表与 6 段历史迁移）与 `exporter.ts`（统一共享章节渲染与图文/视频缓存复用逻辑，消除单篇与合并导出约 180 行重复代码）；
  - `src/main/client/parser.ts`（1,241 → 34 行 barrel）：拆分为无环依赖的 `parser-article.ts`、`parser-tweet.ts`、`parser-ssr.ts`；
  - `src/main/client/index.ts`（1,870 → 1,630 行）：抽离无状态纯函数 `helpers.ts` 与纯 HTTP SSR 通道 `http-ssr.ts`。
- **测试分层诚实清晰**：`tests/gui-workbench.e2e.test.ts` 明确标明为 Renderer UI Contract E2E（27 条细粒度 UI 交互契约），与真实 Electron 全栈 E2E（5 条）互补；重构 `tests/known-defects.test.ts`，清除恒真假断言，改为直连真实生产函数与真实 SQLite。
- **文档与产品定位全面对齐**：同步更新 `README.md`、`GEMINI.md`、`docs/architecture.md`、`docs/detailed_design.md`、`docs/operations.md`、`docs/cli-reference.md` 与 `.agents/skills/xtract/SKILL.md`。

### Fixed
- **Playwright Electron 启动参数防误入 CLI**（`src/main/cli/argv.ts`）：补充过滤 `--no-sandbox`、`--disable-gpu`、`--disable-dev-shm-usage`、`--user-data-dir`、`--enable-logging`、`--force-color-profile`。
- **消除 Vitest 原生配置加载告警**（`vitest.config.ts`）：将 `__dirname` 替换为 ESM 原生 `import.meta.dirname`。

### Removed
- **彻底下线「AI 研报 / 全网热搜」业务死代码（净删 2,331 行）**：移除未挂载的 `ReportsView.tsx`、`TrendsView.tsx`、`ThinkingBlock.tsx`、`summarizer.ts`、`TRENDS_*`/`DIGEST_*` IPC 通道、`fetchExploreTrends`/`parseTrendsFromGraphQL`/`formatTrendsTable`、`Config.REPORTS_DIR` 自动建空目录及前端 `MOCK_REPORTS`/`MOCK_TRENDS` 死类型（完整保留 `src/main/llm/index.ts` 7 大模型底层驱动、设置中心模型配置及历史 SQLite `source_type = 'trends'` 兼容读取，不删除用户磁盘历史文件）。

---

## 3. 交付物清单与获取方式

- macOS (Apple Silicon)：`Xtract-0.2.2-arm64.dmg`（`pnpm package:mac` 或推 tag 后 GitHub Releases）
- Windows (x64)：`Xtract-Setup-0.2.2.exe`（`pnpm package:win` 或推 tag 后 GitHub Releases）
- 命令行开发态 / 打包态单二进制双模运行（`xtract --version` 输出 `0.2.2`）

---

## 4. 验收汇总

### 各里程碑验收结论
- **M1（`67f5985`）**：✅ 通过 — 详见 [spec-v0.2.2-m1.md](spec-v0.2.2-m1.md)（下线研报/热搜业务代码、保留 LLM 底座、文档对齐）
- **M2（`91aa357`）**：✅ 通过 — 详见 [spec-v0.2.2-m2.md](spec-v0.2.2-m2.md)（`view` 降级可观测性、清除假断言、新增 CI、消除 Vitest 告警）
- **M3（`52c2f93`）**：✅ 通过 — 详见 [spec-v0.2.2-m3.md](spec-v0.2.2-m3.md)（`storage`/`parser`/`client` 按痛点拆分与去重）
- **M4（`fcfc77a`）**：✅ 通过 — 详见 [spec-v0.2.2-m4.md](spec-v0.2.2-m4.md)（零 mock 真实 Electron 全栈 E2E + 六道门禁全绿）

### 全量六道质量门禁实测（`pnpm verify` @ `0.2.2`）
| 门禁 | 命令 | 结果 |
| :--- | :--- | :--- |
| 1. 代码风格 | `pnpm lint` | ✅ 0 Error |
| 2. 单元/集成/CLI & UI 契约 E2E | `pnpm test` | ✅ **35/35 文件、452/452 用例通过（100%）** |
| 3. 静态类型 | `tsc --noEmit` | ✅ 0 Error |
| 4. 生产构建 | `pnpm build` | ✅ 0 Error |
| 5. 真实 Electron 全栈 E2E | `pnpm test:electron` | ✅ **1/1 文件、5/5 真实跨进程流程通过（2.60s）** |
| 6. 打包产物 Smoke | `pnpm package:dir && pnpm smoke` | ✅ **4/4 通过（`--version` = `0.2.2`）** |

**总计**：**36 个测试文件、457 项自动化用例 + 4 项打包 Smoke，100% 通过，0 Failed。**

---

## 5. 已知问题与下版建议 Backlog

- **ESLint 存量 React Hook 警告（15 条 warning，0 error）**：主要来自早期 `useEffect` 中的 `setState` 与依赖数组提示，建议后续在前端迭代中按需消除。
- **后续 AI 能力接入**：底层 `src/main/llm/index.ts`（7 大模型双轨认证 + SSE 长思维链）与设置中心配置底座已保持完整且有单测看护，下个功能版本可直接在此干净底座上接入新一代 AI 能力（如单篇精读/问答/知识库联动）。

---

## 交付检查单

- [x] 全量自动化测试通过（36 文件 / 457 用例 + 4 项打包 Smoke，含真实 Electron E2E）
- [x] 全部里程碑 M1–M4 Spec 的验收记录经人工确认
- [x] release 文档状态置为 `approved`
- [x] 本版全部文档（PRD / M1–M4 Spec / Release）整组归档至 `docs/archive/v0.2.2/`
- [x] `git status` 干净并打本地 tag `v0.2.2`（不自动 `git push`）
