---
doc: PRD
product: v0.2.6
milestone: -
date: 2027-01-01
status: approved
---

# Xtract PRD - v0.2.6（X Unified Card 视频与图片媒体解析支持）

> **版本标识**：v0.2.6（Unified Card 媒体解析补齐）  
> **状态**：✅ 已评审通过（Approved）  
> **前置版本**：[release-v0.2.5.md](../archive/v0.2.5/release-v0.2.5.md)  
> **版本性质**：补齐 X 官方与品牌账号高频使用的 Unified Card（`video_website` / `image_website` / 轮播卡片等）媒体解析能力，解决此类产品演示推文丢失视频与配图、无法播放与下载的问题。

---

## 1. 背景与目标

在 `v0.2.5` 真机排查中发现，抓取 `@grok` 发布的产品演示视频推文 `https://x.com/grok/status/2127845762830881151` 时，`media_urls` 为空且 `video_url` / `video_poster` 均为 `null`。

经真实 SSR 载荷探针确认：
1. 该推文属于 X **Unified Card（`video_website`）** 形态，常规 `media_entities2` 与 `legacy.entities.media` 均为空数组；
2. 真正的视频（含最高 720p MP4 直链）与封面图嵌套在 `tweetResult.card.legacy.binding_values` 中 `key === "unified_card"` 的 JSON 字符串 `media_entities` 字典内；
3. 当前 `parseTweetResult` 未解析 `card` 字段，且 `mergeRawTweetPayload` 在多段 SSR 分片合并时对 `card` 采用简单覆盖策略，存在精简分片（仅含 `{ id }`）覆写完整 `card.legacy.binding_values` 的风险。

**本版目标**：让包含 Unified Card 的主推、转推与引用推文都能完整解析出视频（最高码率 MP4）与配图，支持桌面工作台正常播放、流式下载与离线归档。

---

## 2. 用户故事

- **US1（品牌/产品演示视频完整播放与下载）**：作为关注 AI 与科技官方账号（如 `@grok`、`@OpenAI`、`@AnthropicAI` 等）的 Xtract 用户，当我抓取或查看带有官网跳转卡片的视频/图文推文时，我希望视频与配图自动解析并呈现完整播放器与下载按钮。
- **US2（转推与引用不丢卡片媒体）**：作为用户，当博主转推或引用了一条带 Unified Card 视频/图片的推文时，我希望其媒体同样被正常提取。
- **US3（解析容错不崩主链路）**：作为用户，遇到畸形或非标准 `card` 载荷时，推文正文与其余字段仍能正常入库展示，不因卡片解析异常导致整条推文失败。

---

## 3. 功能需求与验收标准 (F & AC)

> 功能编号全局连续，接续 `v0.2.5`（F33）。

### F34：解析 X Unified Card（`card.legacy.binding_values`）媒体并保护 SSR 卡片合并
- **AC34.1（Unified Card 媒体提取器）**：在 `src/main/client/parser-tweet.ts` 新增纯函数 `extractUnifiedCardMediaEntities(card)`，从 `card.legacy.binding_values`（兼容数组 `[{ key, value: { string_value } }]` 与 `Record<string, { string_value }>` 两种结构）查找 `key === 'unified_card'`，解析其 JSON 字符串中的 `media_entities` 字典（支持 `video_website`、`image_website`、`video_carousel_website`、`image_carousel_website` 等形态），按卡片组件顺序（或字典顺序）返回标准媒体实体数组；遇到空值、非 `unified_card` 或畸形 JSON 时安全返回空数组，绝不抛出异常。
- **AC34.2（全载体接入解析）**：`parseTweetResult` 对主推（`tweetResult.card`）、转推（`rtResult.card`）与引用推文（`qResult.card`）统一调用 `extractUnifiedCardMediaEntities`，将提取出的视频（按最高码率选择 MP4）与图片并入 `video_url`、`video_poster`、`media_urls` 提取流程。
- **AC34.3（SSR 多分片 `card` 保护合并）**：`mergeRawTweetPayload`（`src/main/client/parser-ssr.ts`）合并 `card` 字段时，优先保留包含有效 `legacy.binding_values` 的完整卡片，防止仅含 `{ __typename, id }` 的精简 SSR 分片覆盖已有完整卡片。

### F35：v0.2.6 全量自动化回归与真机实测
- **AC35.1（TDD 单元测试）**：在 `tests/xweb-timeline.test.ts` 补齐覆盖 AC34.1–AC34.3 的单元测试（真实 `@grok` `video_website` 载荷、`image_website` 图片卡片、多视频轮播卡片、转推/引用 `card`、畸形 JSON 容错、以及 SSR 精简 `card` 覆盖保护），并补齐 F36 进度汇报器单测。
- **AC35.2（真机端到端实测）**：对 `https://x.com/grok/status/2127845762830881151` 执行纯 HTTP SSR 解析与 `view --videos --json` 下载验证，确认解析出 720p MP4 直链与封面图并成功流式落盘（约 2.1 MB）。
- **AC35.3（版本升级与六道质量门禁）**：`package.json` 版本号更新为 `0.2.6`，全量 `pnpm verify` 六道质量门禁 100% 通过。

### F36：CLI 视频下载进度按 TTY / 非 TTY 智能分流与里程碑去重
- **AC36.1（TTY 动态单行刷新）**：当 `process.stderr.isTTY === true` 时，`xtract view --videos` 与 `xtract download --videos` 以 `\r\x1b[K` 原地单行动态刷新实时百分比与已下载/总大小（如 `⬇️ [id] 下载视频 (1/1): 42% · 38.2 / 90.4 MB`），到达 `100%` 时换行定格且仅换行一次；多视频切换时不覆写前一段视频文本。
- **AC36.2（非 TTY 里程碑严格去重）**：当 `process.stderr.isTTY === false`（Agent 管道、cron、日志重定向）时，按 `0% / 25% / 50% / 75% / 100%` 五档里程碑归档并严格去重，同一视频同一档位绝不重复输出，且不输出 `\r` 或 ANSI 控制序列；遇到无 `Content-Length`（`totalBytes === 0`）的流时 `0%` 仅输出一次。
- **AC36.3（统一接入全部 CLI 下载路径）**：`src/main/pipeline/index.ts`（`exportTweetsByIds` / `xtract download`）与 `src/main/cli/commands/view.ts`（`xtract view`）统一复用同一进度汇报器工厂函数。

---

## 4. 里程碑划分

| 里程碑 | 目标 | 覆盖 F / AC | 涉及前端 UI | 涉及外部系统 / 接口 |
| :--- | :--- | :--- | :---: | :---: |
| **M1** | 实现 `extractUnifiedCardMediaEntities`、接入主推/转推/引用解析与 `mergeRawTweetPayload` 卡片保护，升级 CLI 视频进度汇报器（TTY 动态单行刷新 + 非 TTY 里程碑去重），完成 TDD 单测、真机视频下载验证与 `pnpm verify` 六道门禁 | F34–F36（全部 AC） | 否（纯主进程解析器与 CLI stderr 进度输出增强） | 是（真实 X `@grok` Unified Card SSR 页面与 `video.twimg.com` 流式下载验证） |

---

## 5. 非目标 (Out of Scope)

为防止范围蔓延，以下内容明确不纳入 `v0.2.6`：
- **不将广告/追踪宏参数 URL 写入正文或 `urls`**：Unified Card `destination_objects` 中常含带 `{{campaign_name}}` 等投放宏参数的链接，本版不将其拼接到推文正文，保持正文纯净；
- **不做前端专属 Unified Card 卡片样式组件**：解析出的视频与配图统一复用现有 `TweetVideoPlayer` 与图片预览流；
- **不改动数据库 Schema 与 CLI 命令契约**。
