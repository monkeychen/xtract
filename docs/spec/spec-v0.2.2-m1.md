---
doc: spec
product: v0.2.2
milestone: m1
date: 2026-12-29
status: approved
---

# Xtract M1 技术设计规格：下线「AI 研报 / 全网热搜」业务代码与文档对齐

> **所属版本**：[PRD-v0.2.2.md](../prd/PRD-v0.2.2.md)  
> **里程碑**：M1  
> **状态**：✅ 已评审通过（Approved）  
> **前端原型**：本里程碑仅移除未挂载的孤儿视图与死类型，不新增或修改现有工作台 / 设置中心 UI，跳过 prototype。

---

## 1. 本里程碑目标与覆盖的 F / AC

彻底清理已无入口的「AI 研报」与「全网热搜」业务代码、孤儿 IPC 通道和过时文档宣传，同时完整保留通用 LLM 驱动底座（`src/main/llm/`）与设置中心的模型配置能力（`SettingsDrawer.tsx` + `Config.LLM_*`），保证零功能回归与存量用户数据兼容。

- **覆盖功能**：`F23`
- **覆盖验收标准**：`AC23.1`、`AC23.2`、`AC23.3`

---

## 2. 关键功能设计思路

### 2.1 精确删除清单（AC23.1）

| 层级 | 删除 / 清理目标 | 具体操作 |
| :--- | :--- | :--- |
| **前端视图与组件** | `src/renderer/src/views/ReportsView.tsx`<br>`src/renderer/src/views/TrendsView.tsx`<br>`src/renderer/src/components/ThinkingBlock.tsx` | 物理删除这 3 个 0 引用的孤儿文件 |
| **前端类型与服务** | `src/renderer/src/types.ts`<br>`src/renderer/src/services/api.ts` | 删除 `TrendTopic`、`ReportItem`、`ActiveTab`、`ReportJumpAction`、`MOCK_REPORTS`、`MOCK_TRENDS`；删除 `api.getTrends`、`api.generateDailyDigest`、`api.generateTrendsDigest` 及 `AppConfigView.reportsDir` 演示字段 |
| **Preload & IPC** | `src/preload/channels.ts`<br>`src/preload/index.ts`<br>`src/main/ipc/index.ts` | 删除 `TRENDS_FETCH`、`TRENDS_DIGEST`、`DIGEST_DAILY` 通道与 handler；`StreamEvent.stage` 移除不再使用的 `'refine_query'`；`AppConfigView` 移除 `reportsDir` |
| **主进程业务流水线** | `src/main/pipeline/summarizer.ts`<br>`src/main/pipeline/index.ts` | 物理删除 `summarizer.ts`；在 `Pipeline` 中删除 `generateReport`、`showTrends`、`runTrendsDigest`、`runDaily` 及 `GenerateReportOptions`、`RunTrendsDigestOptions`、`PipelineProgressEvent`、`isTweetWithinHours`（若无其他引用）与 `Summarizer` re-export |
| **采集与解析层** | `src/main/client/index.ts`<br>`src/main/client/parser.ts`<br>`src/main/cli/format.ts` | 删除 `XClient.fetchExploreTrends`（约 240 行）、`parseTrendsFromGraphQL`（约 70 行）、`formatTrendsTable`（约 25 行） |
| **存储与配置层** | `src/main/storage/index.ts`<br>`src/main/config.ts`<br>`src/main/types.ts` | 删除 `Storage.getUnsummarizedTweets`、`getCachedTrends`、`saveCachedTrends`，新库 `initDb()` 不再执行 `CREATE TABLE IF NOT EXISTS trends_cache`（对旧库不做 `DROP TABLE`）；`Config` 移除 `REPORTS_DIR` 属性及 `ensureDirectories()` / `ensureDirs()` 对 `reports/` 的自动创建；`src/main/types.ts` 删除 `TrendTopic` |
| **关联脚本与测试** | `scripts/capture-shots.ts`<br>`tests/pipeline.test.ts`<br>`tests/llm.test.ts`<br>`tests/storage.test.ts`<br>`tests/config-storage-root.test.ts`<br>`tests/ipc.test.ts`<br>`tests/studio-list-formatter.test.ts`<br>`tests/gui-workbench.e2e.test.ts` | 移除对已删除符号（`Summarizer`、`runTrendsDigest`、`getUnsummarizedTweets`、`formatTrendsTable`、`REPORTS_DIR`/`reportsDir`）的引用或测试；在 `tests/pipeline.test.ts` 中保留单推同步免受默认 article-only 过滤的核心断言 |

### 2.2 明确完整保留的基础能力（AC23.2）

1. **`src/main/llm/index.ts`**：原样保留全部 7 大厂商驱动、双轨认证（API-Key / 账号订阅）、`applyReasoningParameters`、`PROVIDER_CONFIGS`、`getLLMProvider` 与 SSE 流式生成逻辑。
2. **`src/main/types.ts`**：保留 `LLMMessage`、`StreamChunk`；保留 `Tweet.source_type` 与 `TweetQueryOptions.sourceType` 中的 `'trends'` 联合字面量，防止历史 SQLite 数据库中曾因趋势抓入的推文记录在类型或查询层出现不兼容。
3. **`src/main/config.ts` & `src/renderer/src/components/SettingsDrawer.tsx`**：保留全部 `LLM_PROVIDER`、`LLM_AUTH_MODE`、`LLM_MODEL`、`LLM_API_KEY`、`LLM_REASONING_ENABLED`、`LLM_REASONING_EFFORT` 配置项与设置面板 UI 交互。
4. **`tests/llm.test.ts`**：保留所有针对 `getLLMProvider`、`OpenAICompatProvider`、`GeminiAccountProvider`、Token Plan / Code Plan 端点路由、多模态图片输入及思考链参数的单元测试（仅删除调用已下线 `Summarizer.refineSearchQueries` 的那 1 条用例）。

### 2.3 文档诚实对齐（AC23.3）

同步更新以下 5 份权威文档：
- `README.md`：头部摘要与能力表移除「全网实时热搜雷达 / AI 早报与趋势研报」及 `reports/` 目录树说明，改为准确描述「五维情报采集 + 沉浸阅读 + 自包含归档 + 预置 7 大模型通用底座配置」。
- `docs/architecture.md`：版本对齐更新至 `v0.2.2`，更新 5 层架构图与职责表（体现 `src/main/cli/`、无 `summarizer.ts`/热搜流水线、数据目录 `~/Documents/Xtract/`）。
- `docs/detailed_design.md`、`docs/operations.md`、`GEMINI.md`：移除已失效的 `reports/`、早报/热搜调度描述，保持各文档之间零自相矛盾。

---

## 3. 接口 / 契约变更定义

- **`IPC_CHANNELS`**（`src/preload/channels.ts`）：移除 `TRENDS_FETCH`、`TRENDS_DIGEST`、`DIGEST_DAILY`。
- **`XtractAPI`**（`src/preload/index.ts`）：移除 `getTrends`、`generateTrendsDigest`、`generateDailyDigest`。
- **`AppConfigView`**（`src/preload/index.ts`）：移除 `reportsDir`，保留全部 `llmProvider` / `llmAuthMode` / `llmModel` / `reasoningEnabled` / `reasoningEffort` 等字段。
- **CLI（8 个单层动词）**：零变更（`v0.2.0` 已剥离趋势与早报 CLI 入口）。

---

## 4. 关键决策记录

| 决策项 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- |
| **保留 `src/main/llm/` 与设置页 LLM 配置** | 用户明确规划后续版本会重新引入 AI 能力，这两块属于与具体业务解耦的通用底座 | 已有 `config.env` 中的模型 Key 与配置完全保留，无须重复配置 | 暂时存在未在当前 UI 直接发起调用的底层 LLM 模块（由单测持续看护防退化） |
| **不对存量 SQLite 执行 `DROP TABLE trends_cache`** | 遵循非破坏性存储演化原则，新库不再建表，老库无感打开 | 升级后现有 `tweets.db` 与历史磁盘 `reports/` 文件 100% 安全不受损 | 旧库中会保留一张不再读写的空/旧表（体积可忽略） |
| **移除 `Config.REPORTS_DIR` 自动建目录** | 既然研报功能已下线，新建用户数据目录时再创建空 `reports/` 文件夹会造成界面与磁盘困惑 | 新安装用户目录更干净（仅 `data/`、`articles/`、`config.env`）；老用户既有 `reports/` 不被删 | 后续新 AI 能力如需独立输出目录，届时按新语义重新引入 |

---

## 5. 测试策略（TDD）

遵循红-绿-重构循环：
1. **先写回归边界测试（红灯）**：新增或扩展测试断言（覆盖 `AC23.1` 与 `AC23.2`）：
   - 断言已删除的 4 个孤儿文件不存在；
   - 断言 `IPC_CHANNELS` 不包含 `TRENDS_FETCH` / `TRENDS_DIGEST` / `DIGEST_DAILY`，且 `xtractApiImplementation` 不暴露对应方法；
   - 断言新初始化的 `Storage` 数据库不再创建 `trends_cache` 表，且可正常读取历史 `source_type = 'trends'` 记录；
   - 断言 `Config.ensureDirectories()` 不再创建 `reports/` 目录，且 `src/main/llm/index.ts` 工厂与 `IPC_CHANNELS.CONFIG_GET/UPDATE` 的 LLM 字段读写完整可用。
2. **清理实现与过时测试（转绿）**：删除目标代码、更新引用测试，运行 `pnpm test` 全绿。
3. **文档与全量门禁复核**：运行 `pnpm lint && pnpm test && npx tsc --noEmit && pnpm build`。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **M1-T1** | TDD 红灯：编写下线边界与保留底座的自动化断言测试，验证清理前红灯失败 | AC23.1, AC23.2 | - | done |
| **M1-T2** | 删除前端孤儿视图/组件（`ReportsView`/`TrendsView`/`ThinkingBlock`）、死类型与 `api.ts`/Preload/IPC 研报热搜通道 | AC23.1, AC23.2 | M1-T1 | done |
| **M1-T3** | 删除后端 `summarizer.ts` 及 `Pipeline`/`XClient`/`parser`/`Storage`/`Config`/`cli/format` 中的研报热搜代码，同步更新关联单测并确保 `tests/llm.test.ts` 与全量测试全绿 | AC23.1, AC23.2 | M1-T2 | done |
| **M1-T4** | 同步更新 `README.md`、`docs/architecture.md`、`docs/detailed_design.md`、`docs/operations.md`、`GEMINI.md`，跑通 M1 验收门禁并补充验收记录 | AC23.3 | M1-T3 | done |

---

## 7. 验收记录

- **执行时间**：2026-12-29
- **TDD 红灯证据**：`npx vitest run tests/retire-trends-reports.test.ts` → 4 failed / 1 passed（精确命中孤儿文件、IPC 通道、`trends_cache` 表与 `REPORTS_DIR`）。
- **全量验证命令**：`pnpm lint && pnpm test && npx tsc --noEmit && pnpm build`
- **验收结果**：
  - `pnpm lint`：✅ 0 Error
  - `pnpm test`：✅ **34/34 测试文件、449/449 用例通过（100%）**（含新增 `tests/retire-trends-reports.test.ts` 5 项、`tests/llm.test.ts` 5 项与全部 27 条 UI 契约 E2E + 10 条 CLI E2E）
  - `npx tsc --noEmit`：✅ 0 Error
  - `pnpm build`：✅ 0 Error（Renderer + Main + Preload 编译通过）
- **保留能力核验**：`src/main/llm/index.ts`（7 大模型驱动工厂 / 双轨认证 / 推理参数 / SSE 流式）、`Config.LLM_*`、`SettingsDrawer.tsx` 模型配置区及历史 SQLite `source_type = 'trends'` 读兼容全部保持完好。
- **遗留问题**：无。
