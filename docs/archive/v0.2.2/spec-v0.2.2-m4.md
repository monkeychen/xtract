---
doc: spec
product: v0.2.2
milestone: m4
date: 2026-12-30
status: approved
---

# Xtract M4 技术设计规格：真正基于 Electron 进程的 GUI 端到端测试与全量门禁升级

> **所属版本**：[PRD-v0.2.2.md](../prd/PRD-v0.2.2.md)  
> **里程碑**：M4  
> **状态**：✅ 已评审通过（Approved）  
> **前端原型**：本里程碑不修改业务 UI，仅建设真实 Electron E2E 测试基建与文档分工标注，跳过 prototype。

---

## 1. 本里程碑目标与覆盖的 F / AC

落地一套真正通过 `playwright-core` `_electron.launch` 启动编译后 Electron 应用的端到端测试（`tests/electron-gui.e2e.test.ts`），不注入任何假 `window.xtractAPI`，完整穿透「React 生产构建 → Electron Preload `contextBridge` → `ipcMain` → 真实 SQLite / `config.env` / 本地磁盘文件系统」闭环；同时明确其与现有 UI 契约 E2E（`tests/gui-workbench.e2e.test.ts`）的互补分工，并接入 `pnpm verify` 质量门禁。

- **覆盖功能**：`F26`
- **覆盖验收标准**：`AC26.1`、`AC26.2`、`AC26.3`

---

## 2. 关键功能设计思路

### 2.1 Electron 真实启动架构与完全数据隔离（AC26.1）

1. **启动方式**：
   - 使用 `playwright-core` 内置 `_electron.launch` 直接启动本地 `electron` 二进制，传入编译产物 `dist-electron/main/index.js`（加载 `dist/renderer/index.html`，彻底清除 `VITE_DEV_SERVER_URL`）；
   - 环境变量注入独立临时目录 `XTRACT_STORAGE_ROOT = <tmpDir>`，绝不触碰用户真实的 `~/Documents/Xtract/`。
2. **启动参数防误入 CLI 核查（`src/main/cli/argv.ts`）**：
   - Playwright `_electron.launch` 在不同平台可能向 Electron 进程注入额外的 Chromium / 运行时参数（除已过滤的 `--remote-debugging*`、`--remote-allow-origins*`、`--inspect*` 外，还可能包含 `--no-sandbox`、`--disable-gpu`、`--user-data-dir=*`、`--enable-logging*`、`--force-color-profile=*`）。
   - 在 `src/main/cli/argv.ts` 核查并补齐 Chromium 启动开关过滤（并补充对应单测），确保 Electron E2E 启动时 `resolveUserArgs` 恒定返回 `[]`，绝不误入 CLI 模式。
3. **测试前真实 SQLite & 磁盘素材预置**：
   - 启动 Electron 前，在 `<tmpDir>/data/tweets.db` 中通过真实 `Storage` 类写入多条涵盖 5 大来源（`following` / `recommended` / `user` / `list` / `search`）与 3 种内容类型（`article` / `note` / `short`）的测试推文，并为其中 1 条推文提前落盘真实本地 Page Bundle 目录 `<tmpDir>/articles/<author>/<id>/index.md`，便于后续校验级联删除对磁盘目录的真实物理销毁；
   - 预置 `<tmpDir>/data/user_lists.json` 以便验证 X 列表数据源切换。
4. **零 `xtractAPI` Mock 原则**：
   - 全程不注入、不覆盖 `window.xtractAPI`；
   - 仅针对会阻塞无头自动化执行的原生操作系统文件选择对话框（`dialog.showOpenDialog`），通过 `electronApp.evaluate(({ dialog }) => ...)` 返回预先创建的临时导出目录路径，让「选择目录 → `DIALOG_SELECT_DIRECTORY` IPC → `TWEETS_BATCH_EXPORT` IPC → `Pipeline.exportSelectedTweets` → `Storage` 真实写盘」全链路 100% 走真实代码。
5. **优雅关闭防僵尸进程**：
   - `afterAll` 调用 `electronApp.close()` 并确保进程退出后清理 `<tmpDir>`。

### 2.2 真实跨进程 5 条端到端场景（AC26.2）

在 `tests/electron-gui.e2e.test.ts` 中覆盖以下 5 条顺序独立、互不污染的真实端到端测试：

| 场景 | 真实 UI 操作 | 真实后端 / 磁盘断言 |
| :--- | :--- | :--- |
| **Flow 1：真实 Electron 启动 + 五维数据源 + 内容类型筛选 + 四维排序** | 校验主窗口标题、无 `#fallback-mode-banner` 降级横幅；逐一点击关注流 / 推荐流 / 博主追踪 / X 列表 / 全网搜索；切换 `#feed-type-select`（`article`/`note`/`short`/`all`）与 `#feed-sort-select`（`likes`/`views`/`created_at`） | 断言列表项标题/数量与预置 SQLite 记录严格一致，按点赞/浏览排序首项与真实字段顺序一致 |
| **Flow 2：详情沉浸阅读 + 收藏持久化至真实 SQLite** | 选中预置专栏文章，校验详情区 Markdown 正文渲染；点击收藏星标按钮，校验顶部 Masthead「★ 收藏」计数变为 `1`；点击进入全局收藏视图确认该篇可见 | 直接用 `better-sqlite3` 只读打开 `<tmpDir>/data/tweets.db`，查询该 `tweet_id` 确认 `is_bookmarked === 1` 且 `bookmarked_at` 非空 |
| **Flow 3：设置中心真实读取与 `config.env` 持久化** | 打开设置抽屉，校验当前存储目录指向 `<tmpDir>` 且保留的 LLM 配置项（Provider / Model / 思考链）正常显示；修改拉取内容类型（加选「长推文」）与自动下载视频开关并点击保存；关闭并重开抽屉 | 直接读取 `<tmpDir>/config.env` 文件文本，断言 `FETCH_CONTENT_TYPES=article,note` 与 `AUTO_DOWNLOAD_VIDEOS=true` 已真实落盘；重开抽屉回显一致 |
| **Flow 4：批量导出真实落盘（`merged` 与 `separate` 双模式）** | 勾选 2 篇已完整推文 → 点击「导出 Markdown」→ 点击「选择目录」（Electron `dialog.showOpenDialog` 返回 `<tmpDir>/exported`）→ 先测 `merged` 确认导出，再测 `separate` 确认导出 | 直接校验 `<tmpDir>/exported` 磁盘产物：`merged` 下生成 `xtract_export_*/index.md` 且包含 2 篇正文；`separate` 下生成 `{author}_{id}/index.md` 两个独立目录 |
| **Flow 5：级联删除真实生效（SQLite + 磁盘 Page Bundle 同步清理）** | 对预置了本地 Page Bundle 目录的非收藏推文触发删除确认 | 校验 UI 列表条目消失；直接查 `<tmpDir>/data/tweets.db` 确认记录已删除；直接查文件系统确认 `<tmpDir>/articles/<author>/<id>` 目录已被物理销毁；校验 Flow 2 已收藏推文仍在库中且收藏数保持不变 |

### 2.3 分层测试配置与门禁接入（AC26.3）

1. **明确分工**：
   - `tests/gui-workbench.e2e.test.ts`：更新顶部 `describe` 标题与注释，诚实标明为 **Renderer UI Contract E2E（Vite + Headless Chrome + 契约 Mock Bridge）**，专注于 27 条细粒度 UI 交互及需模拟外部 X 网络抓取/视频下载流转的场景；
   - `tests/electron-gui.e2e.test.ts`：作为 **Real Electron Full-Stack E2E**，专攻真实 Electron 进程 + Preload + `ipcMain` + SQLite + 磁盘持久化闭环。
2. **独立配置与命令（解决先测试后构建的顺序依赖）**：
   - 在 `vitest.config.ts` 中默认排除 `tests/electron-gui.e2e.test.ts`（确保 `pnpm test` 在 `pnpm build` 前即可独立运行）；
   - 新增 `vitest.electron.config.ts` 专门包含 `tests/electron-gui.e2e.test.ts`（放宽 `hookTimeout` / `testTimeout` 适配 Electron 启动）；
   - 在 `package.json` 新增：
     - `"test:electron": "vitest run --config vitest.electron.config.ts"`
     - 更新 `"verify": "pnpm lint && pnpm test && tsc --noEmit && pnpm build && pnpm test:electron && pnpm package:dir && pnpm smoke"`
   - 同步更新 `GEMINI.md`、`README.md` 与 `docs/prd/README.md` 中对测试分层与门禁的说明。

---

## 3. 接口 / 契约变更定义

- `src/main/cli/argv.ts`：`isChromiumSwitch` 补充兼容 `--no-sandbox`、`--disable-gpu`、`--user-data-dir`、`--enable-logging`、`--force-color-profile` 等 Electron/Chromium 内核开关。
- `package.json`：新增 `test:electron` 脚本，升级 `verify` 门禁串联 `test:electron`。

---

## 4. 关键决策记录

| 决策项 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- |
| **将真实 Electron E2E 独立为 `pnpm test:electron` 并在 `pnpm verify` 中置于 `pnpm build` 之后** | 真实 Electron E2E 启动的是编译后的 `dist-electron/main/index.js` 与 `dist/renderer/index.html`；若混在 `pnpm test`（位于 `build` 之前）中会测试陈旧或不存在的构建产物 | 本地 `pnpm verify` 一键跑完全部 6 道防线，且 `pnpm test` 保持 30 秒内快速反馈 | CI 中无图形显示器的常规 runner 暂不强制跑 Electron 窗口测试，打包 Smoke 仍在 `release.yml` 保障 |
| **仅对 OS 原生 `dialog.showOpenDialog` 在 Electron 主进程做返回路径注入，其余 100% 真实 IPC + 磁盘** | macOS/Windows 原生文件选择弹窗属于 OS 模态窗，Playwright 无法点击操作系统原生面板；而 `xtractAPI`、Preload、`ipcMain`、`Pipeline`、`Storage`、SQLite 与文件写入全部走 100% 真实生产链路 | 零伪造 IPC 契约，真正验证了批量导出从 UI 按钮到磁盘产物的完整闭环 | 不测试操作系统原生 Finder 窗口 UI 本身 |

---

## 5. 测试策略（TDD）

1. **M4-T1（TDD 红灯）**：在 `tests/cli-argv.test.ts` 补充 Electron/Playwright 附加 Chromium 开关过滤的红灯用例，并创建 `vitest.electron.config.ts` 与 `tests/electron-gui.e2e.test.ts` 覆盖 5 条真实 Electron E2E 场景。
2. **M4-T2（实现与转绿）**：补齐 `src/main/cli/argv.ts` 开关过滤，完善 `tests/electron-gui.e2e.test.ts`、`package.json`（`test:electron` + 升级 `verify`）、更新 `tests/gui-workbench.e2e.test.ts` 分工注释，运行 `pnpm build && pnpm test:electron` 确认 5/5 真实 Electron 场景全绿且无残留进程。
3. **M4-T3（最终版本收口与全量门禁验收）**：更新 `package.json` 版本号至 `0.2.2`、同步 `README.md` / `GEMINI.md` / `docs/prd/README.md`，跑通完整 `pnpm verify`（`lint` + `test` + `tsc` + `build` + `test:electron` + `package:dir` + `smoke`）全绿并记录 M4 验收。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **M4-T1** | TDD 红灯：在 `tests/cli-argv.test.ts` 补充 Playwright Electron 启动参数过滤断言，创建 `vitest.electron.config.ts` 并更新 `vitest.config.ts` 排除规则 | AC26.1, AC26.3 | - | done |
| **M4-T2** | 补齐 `src/main/cli/argv.ts` Chromium 开关过滤；编写并调通 `tests/electron-gui.e2e.test.ts` 全部 5 条真实 Electron 端到端场景（零 `xtractAPI` mock）；明确标注 `tests/gui-workbench.e2e.test.ts` 契约 E2E 分工 | AC26.1, AC26.2, AC26.3 | M4-T1 | done |
| **M4-T3** | 接入 `package.json`（`test:electron` 与升级版 `verify`），同步版本号 `0.2.2` 与 `README.md` / `GEMINI.md` / `docs/prd/README.md`，跑通全量 `pnpm verify`（含真 Electron E2E + 打包 Smoke）并记录 M4 验收 | AC26.3 | M4-T2 | done |

---

## 7. 验收记录

- **执行时间**：2026-12-30
- **TDD 红灯证据**：`npx vitest run tests/cli-argv.test.ts` → 1 failed（`--no-sandbox` / `--disable-gpu` / `--user-data-dir` / `--enable-logging` / `--force-color-profile` 未过滤）。
- **全量六道门禁验收命令**：`pnpm verify`（总耗时 57s，退出码 `0`）
- **六道门禁实测结果**：
  1. `pnpm lint`：✅ 0 Error
  2. `pnpm test`：✅ **35/35 测试文件、452/452 用例通过（100%）**
  3. `npx tsc --noEmit`：✅ 0 Error
  4. `pnpm build`：✅ 0 Error（Renderer + Main + Preload 编译通过）
  5. `pnpm test:electron`：✅ **1/1 测试文件、5/5 真实 Electron 全栈 E2E 场景通过（2.60s，零 `window.xtractAPI` mock）**
     - Flow 1：真实启动无降级横幅 + 五维数据源 + 内容类型筛选 + 四维排序（真实 SQLite）
     - Flow 2：详情 Markdown 渲染 + 收藏开关 + 收藏视图 + 直查 SQLite `is_bookmarked = 1`
     - Flow 3：设置抽屉读取（含保留 LLM 配置）与持久化写临时 `config.env` + 重开回显一致
     - Flow 4：批量导出真实 IPC（`merged` & `separate` 双模式）真实写盘校验
     - Flow 5：级联删除真实清理 SQLite 记录与磁盘 Page Bundle 目录，且已收藏文章保持完好
  6. `pnpm package:dir && pnpm smoke`：✅ **4/4 打包产物 Smoke 通过**（`--version` 输出 `0.2.2`、`--help` 8 动词完整、`list -n 1 --json` 打包态读 SQLite 正常、无参启动 GUI 进程存活）
- **遗留问题**：无。
