---
doc: spec
product: v0.2.2
milestone: m2
date: 2026-12-30
status: approved
---

# Xtract M2 技术设计规格：补齐关键工程短板（CLI 可观测性、真测试重构、CI 门禁）

> **所属版本**：[PRD-v0.2.2.md](../prd/PRD-v0.2.2.md)  
> **里程碑**：M2  
> **状态**：✅ 已评审通过（Approved）  
> **前端原型**：本里程碑不涉及 UI 界面变更，跳过 prototype。

---

## 1. 本里程碑目标与覆盖的 F / AC

消除 3 个已暴露的工程质量短板：让 `xtract view --json` 在在线补抓失败降级返回本地缓存时显式透出 `stale` 与 `sync_error`；清理 `tests/known-defects.test.ts` 中不调用生产代码的恒真假断言并改写为真实回归护栏；新增 Push / PR 自动化 CI 工作流并消除 `vitest.config.ts` 的 `__dirname` 原生配置警告。

- **覆盖功能**：`F24`
- **覆盖验收标准**：`AC24.1`、`AC24.2`、`AC24.3`

---

## 2. 关键功能设计思路

### 2.1 `view` 命令降级可观测性（AC24.1）

修改 [`src/main/cli/commands/view.ts`](../../src/main/cli/commands/view.ts)：
- 引入两个显式追踪变量：
  - `let stale = false;`
  - `let syncError: string | null = null;`
- 在线补抓 `catch (err)` 分支：
  - 提取可读错误 `const errMsg = err?.message || String(err);`
  - 写入 stderr：`❌ 抓取推文失败: ${errMsg}\n`
  - 若本地无记录（`!tweet`），维持原有逻辑直接 `throw err`（exit `1` 且 `--json` 输出 `{ ok: false, error }`）；
  - 若本地已有旧缓存记录（降级返回），设置 `stale = true`、`syncError = errMsg`。
- `--json` 输出信封 `data` 固定包含新增字段：
  ```json
  {
    "ok": true,
    "data": {
      "tweet": { ... },
      "saved_path": "...",
      "downloaded_images": 0,
      "downloaded_videos": [],
      "stale": false,
      "sync_error": null
    }
  }
  ```
  当在线补抓失败并降级返回本地缓存时：`stale: true`，`sync_error: "<可读原因>"`。
- 文本模式：当 `stale === true` 时，在 stderr 追加明确提示 `⚠️ 当前展示的是本地缓存内容（在线补抓失败：${syncError}）\n`。
- 同步更新 `docs/cli-reference.md` 与 `.agents/skills/xtract/SKILL.md` 中的 `view --json` 返回字段说明。

### 2.2 清除假断言，改写为真实回归测试（AC24.2）

重构 [`tests/known-defects.test.ts`](../../tests/known-defects.test.ts)：
- **保留有效用例**：缺陷 1（调用 `isAllSelected`）与缺陷 8（源码扫描防硬编码假凭据）为真实有效测试，继续保留。
- **彻底替换假断言（原缺陷 2、3、4-7）**：
  1. **导出路径派生与无作者名兜底（原缺陷 2 & 4-7）**：改为直接调用真实生产函数 [`resolveSingleOutputTarget`](../../src/main/cli/argv.ts) 与真实的 `Storage.exportSingleTweetMarkdown`（隔离临时 SQLite + 临时目录），验证当 `author_username` 为空/缺失时真实落盘路径回退至 `tweet/{tweetId}/index.md`，有作者名时落盘至 `{author}/{tweetId}/index.md`，且兼容 `-o <dir>` 与 `-o <file.md>`。
  2. **切源重置悬空浮层（原缺陷 3）**：在 [`src/renderer/src/views/studio/logic.ts`](../../src/renderer/src/views/studio/logic.ts) 抽离纯函数 `resetStudioOverlays(setters)`（统一关闭 `deleteConfirmOpen`、`batchDeleteConfirmOpen`、`batchExportDialogOpen` 与 `previewImage`），在 [`useStudioData.ts`](../../src/renderer/src/views/studio/useStudioData.ts) 的 `handleSwitchDataSource` 中直接调用它；`tests/known-defects.test.ts` 直接调用 `resetStudioOverlays` 并验证 4 个浮层状态全部被重置为关闭态（破坏生产代码即必红）。

### 2.3 新增 Push / PR 自动化 CI 与清理 Vitest 告警（AC24.3）

1. **新增 `.github/workflows/ci.yml`**：
   - 触发条件：`push`（`branches: [main]`）与 `pull_request`（`branches: [main]`），配置 `concurrency` 自动取消同分支旧运行；
   - 平台矩阵：`macos-latest` 与 `windows-latest`（`fail-fast: false`）；
   - 执行步骤：Checkout → `pnpm/action-setup@v4` → Node 24 + pnpm cache → `pnpm install --frozen-lockfile` → `pnpm lint` → `pnpm test` → `npx tsc --noEmit` → `pnpm build`。
   - 注：与 `.github/workflows/release.yml` 职责清晰分离（`ci.yml` 保障日常提交与 PR 质量门禁，`release.yml` 专注打 tag 后的双平台打包、Smoke 与 GitHub Release 发布）。
2. **修复 `vitest.config.ts` 原生加载告警**：
   - 将 `path.resolve(__dirname, ...)` 替换为 ESM 原生 `import.meta.dirname`（Node 22+ / Vite 8 原生支持），消除每次跑测试时的 `Your Vite config uses features that are unsupported by configLoader: 'native'` 告警。

---

## 3. 接口 / 契约变更定义

- **CLI `view --json` `data` 新增 2 个向后兼容字段**：
  - `stale: boolean`（`true` 表示本次在线补抓失败，返回的是本地缓存；`false` 表示无需补抓或在线补抓成功）；
  - `sync_error: string | null`（降级时的错误原因，正常时为 `null`）。
- **Studio 纯函数新增**（`src/renderer/src/views/studio/logic.ts`）：
  ```ts
  export interface StudioOverlaySetters {
    setDeleteConfirmOpen: (open: boolean) => void;
    setBatchDeleteConfirmOpen: (open: boolean) => void;
    setBatchExportDialogOpen: (open: boolean) => void;
    setPreviewImage: (url: string | null) => void;
  }
  export function resetStudioOverlays(setters: StudioOverlaySetters): void;
  ```

---

## 4. 关键决策记录

| 决策项 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- |
| **`view --json` 降级仍保持 `ok: true` 但附带 `stale: true` + `sync_error`** | 本地已有可读内容且可能已落盘，直接返 `ok: false` 会中断容错型管道；显式返回 `stale` + `sync_error` 既保留数据可用性又彻底消除隐性误导 | Agent 管道可根据 `data.stale` 自主决定继续消费或报警重试，不再把旧预览当完整正文 | 不做破坏性 exit 1 变更，保持现有脚本向后兼容 |
| **抽离 `resetStudioOverlays` 纯函数供 `useStudioData` 与单测共用** | 避免引入重型 React Hook 测试依赖，同时确保 `known-defects.test.ts` 测的是真实生产逻辑而非自建对象字面量 | 切源时 4 个浮层关闭逻辑单一事实源，回归护栏真正有效 | 极少量函数抽象（<15 行） |
| **`ci.yml` 仅跑 `lint + test + tsc + build`，不做全量 DMG/NSIS 打包** | 保持 PR/Push 反馈在 2–3 分钟内完成，打包 + Smoke 留在 `release.yml` 与本地 `pnpm verify` | 每次提交/PR 都有双平台自动化防线，不拖慢开发节奏 | PR 阶段不生成安装包产物 |

---

## 5. 测试策略（TDD）

1. **M2-T1（TDD 红灯）**：
   - 在 `tests/cli-commands.test.ts` 新增 `AC24.1` 用例，覆盖 4 条路径：① 无需补抓（`stale: false, sync_error: null`）；② 在线补抓成功（`stale: false, sync_error: null`）；③ 本地已有不完整记录但补抓失败降级（`ok: true, stale: true, sync_error: "..."`，文本模式 stderr 明确提示缓存）；④ 本地无记录且补抓失败（exit `1`, `ok: false`）。
   - 在 `tests/known-defects.test.ts` 重写缺陷 2/3/4-7 为调用真实 `resetStudioOverlays`、`resolveSingleOutputTarget` 与 `Storage.exportSingleTweetMarkdown` 的断言（此时 `resetStudioOverlays` 尚未实现 → 明确红灯）。
2. **M2-T2（转绿 + 同步文档）**：实现 `view.ts` 降级可观测性、`logic.ts` + `useStudioData.ts` 浮层重置抽取，更新 `docs/cli-reference.md` 与 `.agents/skills/xtract/SKILL.md`，验证上述测试转绿。
3. **M2-T3（CI 与配置清理 + 验收）**：新增 `.github/workflows/ci.yml`、修复 `vitest.config.ts` 的 `__dirname` 告警，验证告警消失并全量跑通 `pnpm lint && pnpm test && npx tsc --noEmit && pnpm build`。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **M2-T1** | TDD 红灯：在 `tests/cli-commands.test.ts` 补充 `view --json` 4 路径断言，重写 `tests/known-defects.test.ts` 为真实生产代码断言并确认红灯 | AC24.1, AC24.2 | - | done |
| **M2-T2** | 实现 `view.ts` 的 `stale` / `sync_error` 输出与文本模式降级提示；抽离 `resetStudioOverlays` 并在 `useStudioData.ts` 接入；同步更新 `docs/cli-reference.md` 与 `.agents/skills/xtract/SKILL.md` | AC24.1, AC24.2 | M2-T1 | done |
| **M2-T3** | 新增 `.github/workflows/ci.yml`（macOS + Windows PR/Push 门禁）；改用 `import.meta.dirname` 消除 `vitest.config.ts` 告警；跑通全量验证并记录 M2 验收 | AC24.3 | M2-T2 | done |

---

## 7. 验收记录

- **执行时间**：2026-12-30
- **TDD 红灯证据**：`npx vitest run tests/cli-commands.test.ts tests/known-defects.test.ts` → 4 failed（命中 `stale` 未返回、`resetStudioOverlays` 未导出，并当场暴露旧假测试声称的 `'tweet'` 兜底与真实 `Storage` 的 `'unknown'` 兜底不一致）。
- **全量验证命令**：`pnpm lint && pnpm test && npx tsc --noEmit && pnpm build`
- **验收结果**：
  - `pnpm lint`：✅ 0 Error
  - `pnpm test`：✅ **34/34 测试文件、448/448 用例通过（100%）**，Vitest 原生配置 `__dirname` 告警已彻底消除
  - `npx tsc --noEmit`：✅ 0 Error
  - `pnpm build`：✅ 0 Error
- **遗留问题**：无。
