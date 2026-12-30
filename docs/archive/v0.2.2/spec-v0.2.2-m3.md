---
doc: spec
product: v0.2.2
milestone: m3
date: 2026-12-30
status: approved
---

# Xtract M3 技术设计规格：核心大文件按痛点模块化拆分与去重

> **所属版本**：[PRD-v0.2.2.md](../prd/PRD-v0.2.2.md)  
> **里程碑**：M3  
> **状态**：✅ 已评审通过（Approved）  
> **前端原型**：本里程碑纯属主进程模块解耦重构，对外行为零变更，跳过 prototype。

---

## 1. 本里程碑目标与覆盖的 F / AC

按真实痛点优先级依次拆分 3 个核心大文件：先拆 `src/main/storage/index.ts`（消除单篇导出与合并导出之间约 180 行高度重复的媒体/Markdown 逻辑，并抽离数据库迁移）；再按高变动域拆 `src/main/client/parser.ts`；最后抽离 `src/main/client/index.ts` 的纯 helper 与纯 HTTP SSR 直取通道。所有外部导入路径、方法签名与运行行为保持 100% 兼容。

- **覆盖功能**：`F25`
- **覆盖验收标准**：`AC25.1`、`AC25.2`、`AC25.3`

---

## 2. 关键功能设计思路

### 2.1 优先拆分 `src/main/storage/`（AC25.1）

将 `src/main/storage/index.ts`（1,609 行）拆为 3 个职责清晰的模块（保留原有 `video-downloader.ts`）：

```text
src/main/storage/
├── index.ts             # Storage 类（SQLite CRUD / 查询 / 收藏 / 级联删除 + 导出薄委托），目标 < 700 行
├── migrations.ts        # initAndMigrateSchema(db)：建表与 6 段历史迁移/回填事务（约 260 行）
├── exporter.ts          # 统一 Markdown & 媒体导出引擎（单篇 / 合并 / 摘要导出 + 本地路径解析，消除 ~180 行重复）
└── video-downloader.ts  # 既有流式视频下载器（保持不变）
```

**`exporter.ts` 消除重复的核心抽象**：
抽出 5 个可独立单测的共享函数，供单篇导出（`exportSingleTweetBundle`）与合并导出（`exportMergedTweetsBundle`）共用：
1. `normalizeExportTweetBody(tweet: Tweet): string`：统一处理转义换行符、末尾残留媒体 `t.co` 短链清洗、以及 `urls` → `[hostname](url)` Markdown 转换；
2. `collectTweetVideoUrls(tweet: Tweet, tweetBody: string): string[]`：去重保序收集 `video_url`、`media_urls` 与正文内联 `🎬 [视频](...)`；
3. `deriveImageFilenameParts(mediaUrl: string, mIdx: number): { ext: string; cleanStem: string }`：统一解析图片扩展名（含 `?format=`）与安全文件名 stem；
4. `renderTweetChapterBlock(params)`：统一完成单章（含推文/追评篇章）的转推/引用头、视频缓存复用与流式下载、内联视频本地化、图片缓存复用与并发下载、以及 `#### 媒体附件:` 渲染（仅通过配置区分单篇与合并的图片命名规则及已有视频探测策略）；
5. `resolveLocalTweetMarkdownPath(baseOutputDir, tweet)`：统一单篇本地归档路径查找与防目录穿越校验。

`src/main/storage/index.ts` 继续重导出 `isVideoUrl`、`parseDurationMs`、`downloadImage` 与 `Storage` 全部公开方法，外部调用方零改动。

### 2.2 按领域拆分 `src/main/client/parser.ts`（AC25.2）

将 `src/main/client/parser.ts`（1,241 行）拆为 3 个高内聚领域文件 + 1 个 barrel 入口：

```text
src/main/client/
├── parser.ts            # 统一 barrel re-export（保持所有外部导入路径 100% 不变）
├── parser-article.ts    # X Article Draft.js 排版、嵌入推文卡片、视频 URL 与 Markdown 提取
├── parser-ssr.ts        # x-web SSR 解包通道（data-graphql-request-stream / $_TSR / legacy）、raw 载荷合并与 viewer 提取
└── parser-tweet.ts      # 单推/时间线/列表解析、t.co 富文本化、日期与推文 ID 归一化、内容类型分类与不完整判定
```

**依赖方向无环**：
`parser-article.ts`（零依赖其他 parser 子模块）← `parser-tweet.ts`（调用 `formatArticleContent` / `extractTweetVideos`）← `parser-ssr.ts`（调用 `parseTweetResult` / `parseTimelineInstructions` / `extractTimelineInstructions`）← `parser.ts`（纯 re-export）。

### 2.3 按边界拆分 `src/main/client/index.ts`（AC25.3）

将 `src/main/client/index.ts`（1,870 行）中的纯无状态逻辑与 HTTP SSR 通道拆出：

```text
src/main/client/
├── index.ts             # XClient 类（浏览器会话管理与时间线/详情抓取）+ 全量既有符号 re-export
├── helpers.ts           # URL 协议隔离判定、目标校验/归一化、DOM 空态识别、列表/博主滚动早停纯函数
├── http-ssr.ts          # fetchTweetThreadViaHttpSsr 纯 Node.js HTTP SSR 直取单推/专栏通道
└── hidden-browser.ts    # 既有 Electron 隐藏窗口 + CDP 会话层（保持不变）
```

所有既有从 `src/main/client/index.ts` 导入的工具函数与类型均通过 `export { ... } from ...` 完整保留，零破坏。

---

## 3. 接口 / 契约变更定义

- **零破坏性变更**：`Storage`、`XClient`、`parser.ts` 对外公开的所有类、函数与类型签名保持 100% 不变。
- **新增内部可测试纯导出**（`src/main/storage/exporter.ts`）：
  - `normalizeExportTweetBody(tweet: Pick<Tweet, 'text' | 'media_urls' | 'urls'>): string`
  - `collectTweetVideoUrls(tweet: Pick<Tweet, 'video_url' | 'media_urls'>, tweetBody: string): string[]`
  - `deriveImageFilenameParts(mediaUrl: string, mIdx: number): { ext: string; cleanStem: string }`

---

## 4. 关键决策记录

| 决策项 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- |
| **保留 `parser.ts` 与 `client/index.ts` 的 barrel 重导出** | 全项目测试与业务代码有几十处引用旧路径，纯 re-export 可在零调用方改动下完成物理拆分 | 零行为变化、零合并冲突风险 | 不在本次强行修改所有上游 import 路径 |
| **先通过统一 `renderTweetChapterBlock` 消除导出重复，再拆分文件** | 如果只“剪切粘贴”搬家而不去重，只是把重复藏到另一个文件里 | 后续修复图片/视频导出逻辑时单篇与合并模式自动同步受益，杜绝一处修一处漏 | 需要更细致地验证单篇与合并模式在文件名和未开启下载时的已有视频行为差异 |
| **`client/index.ts` 不把 `XClient` 拆成 5 个继承类** | `XClient` 的抓取方法共享 `openCrawlSession`/`safeNavigate` 与节流逻辑，拆掉纯 helper 和 HTTP SSR 后内聚度已合理，过度拆分反而碎片化 | 保持浏览器抓取代码可读、好调试 | 不追求机械的“每个文件 < 300 行” |

---

## 5. 测试策略（TDD）

1. **M3-T1（TDD 红灯）**：新增 `tests/storage-exporter.test.ts`，直接针对即将抽离的 `src/main/storage/exporter.ts` 核心共享 helper（`normalizeExportTweetBody`、`collectTweetVideoUrls`、`deriveImageFilenameParts`）与单篇/合并双模式一致性编写单元测试，运行确认红灯（模块尚未创建）。
2. **M3-T2（`storage` 拆分转绿）**：创建 `src/main/storage/migrations.ts` 与 `src/main/storage/exporter.ts`，瘦身 `src/main/storage/index.ts`，运行 `tests/storage-exporter.test.ts` + `tests/storage.test.ts` + `tests/pipeline.test.ts` 全绿，核验 `storage/index.ts` 行数显著收敛（< 750 行）。
3. **M3-T3（`parser` 与 `client` 拆分 + 全量回归）**：完成 `parser-{article,ssr,tweet}.ts` 与 `client/{helpers,http-ssr}.ts` 拆分，运行全量 `pnpm lint && pnpm test && npx tsc --noEmit && pnpm build` 确认 0 Error / 0 Failed，并记录各文件拆分前后行数对比于验收记录中。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **M3-T1** | TDD 红灯：编写 `tests/storage-exporter.test.ts` 覆盖导出共享 helper（正文清洗、视频收集、图片命名派生）并验证红灯 | AC25.1 | - | done |
| **M3-T2** | 拆分 `src/main/storage/index.ts` → 抽出 `migrations.ts` 与去重后的 `exporter.ts`，验证存储/导出全量测试转绿且行数 < 750 | AC25.1 | M3-T1 | done |
| **M3-T3** | 按领域拆分 `src/main/client/parser.ts` → `parser-article.ts` / `parser-tweet.ts` / `parser-ssr.ts`（`parser.ts` 做 barrel） | AC25.2 | M3-T2 | done |
| **M3-T4** | 拆分 `src/main/client/index.ts` → 抽出 `helpers.ts` 与 `http-ssr.ts`，跑通全量验证（lint/test/tsc/build）并补齐 M3 验收记录 | AC25.3 | M3-T3 | done |

---

## 7. 验收记录

- **执行时间**：2026-12-30
- **TDD 红灯证据**：`npx vitest run tests/storage-exporter.test.ts` → 失败（`Cannot find module '../src/main/storage/exporter.js'`）。
- **拆分前后行数对比**：
  - `src/main/storage/index.ts`：**1,609 行 → 728 行**（拆分出 `exporter.ts` 665 行 + `migrations.ts` 318 行，消除单篇/合并导出约 180 行重复逻辑）；
  - `src/main/client/parser.ts`：**1,241 行 → 34 行 barrel**（拆分出 `parser-article.ts` 288 行 + `parser-ssr.ts` 251 行 + `parser-tweet.ts` 704 行，无环依赖）；
  - `src/main/client/index.ts`：**1,870 行 → 1,630 行**（拆分出 `helpers.ts` 195 行 + `http-ssr.ts` 72 行，所有既有导出 100% 兼容）。
- **全量验证命令**：`pnpm lint && npx tsc --noEmit && pnpm build && pnpm test`
- **验收结果**：
  - `pnpm lint`：✅ 0 Error
  - `pnpm test`：✅ **35/35 测试文件、452/452 用例通过（100%）**（含新增 `tests/storage-exporter.test.ts` 4 项）
  - `npx tsc --noEmit` & `pnpm build`：✅ 0 Error
- **遗留问题**：无。
