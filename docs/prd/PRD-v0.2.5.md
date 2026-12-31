---
doc: PRD
product: v0.2.5
milestone: -
date: 2027-01-01
status: approved
---

# Xtract PRD - v0.2.5（单推 SSR 视频分片合并修复与残缺视频缓存自愈）

> **版本标识**：v0.2.5（单推 SSR 视频解析热修复与残缺视频自愈）  
> **状态**：✅ 已评审通过（Approved）  
> **前置版本**：[release-v0.2.4.md](../archive/v0.2.4/release-v0.2.4.md)  
> **版本性质**：修复通过单推链接 / CLI `view` / `download` 走 `x-web` 纯 HTTP SSR 抓取带视频推文（短推及 Note Tweet 长推）时视频丢失的线上缺陷，并支持对已入库的残缺视频记录自动自愈补齐。

---

## 1. 背景与目标

在 `v0.2.4` 真机验证中发现：通过顶部搜索框粘贴单推链接（或 `xtract view` / `xtract download`）抓取带视频推文（如 `https://x.com/guanmo_ai/status/2138279187903291685`、`https://x.com/qihang_zeng6688/status/2138669509494141080`）时，仅解析出封面缩略图（`video_poster`），`video_url` 为 `null`，导致详情页无法渲染视频播放器与下载视频。

经真实 HTML 探针确认根因：
1. **SSR 双分片覆盖缺陷**：X 新版 `x-web` SSR 在同一页面内针对同一推文下发两段 `tweet_result_by_rest_id`——前段包含完整 `media_entities2[0].video_info.variants`，后段为精简元数据分片（同长度非空数组，但剥离了 `video_info`、`id_str`、`expanded_url`）。`mergeRawTweetPayload` 当前直接以后段非空数组整组覆盖前段，导致视频直链被抹除。
2. **残缺视频缓存不触发重拉**：`isTweetContentIncomplete` 未识别「存在视频封面缩略图但缺失视频直链」的残缺状态，已入库的受损记录再次查看或导出时直接命中旧缓存无法自动补齐。
3. **媒体短链残留**：`x-web` 精简了媒体实体中的 `url` 字段，仅保留 `indices` 位置信息，导致 `formatTweetTextWithMarkdownUrls` 无法剥离正文末尾的媒体附件 `t.co` 短链。

**本版目标**：确保任意带视频的短推、长推与专栏通过单推 SSR 通道抓取时都能完整保留最高码率 MP4 视频信息，可正常播放与一键下载，并让历史已落库的残缺视频记录自动自愈。

---

## 2. 用户故事

- **US1（单推视频即粘即播即下）**：作为 Xtract 用户，当我直接粘贴任意带视频的短推或长推链接到工作台（或通过 `xtract view` / `xtract download` 拉取）时，我希望视频被完整解析并渲染出播放器与下载按钮，无需改走时间线频道。
- **US2（历史受损记录自动自愈）**：作为此前已经抓过受损视频推文的用户，升级到 `v0.2.5` 后再次查看、下载或导出该推文时，我希望系统自动识别视频缺失并静默补齐，无需手动删库重抓。
- **US3（正文干净无多余短链）**：作为阅读者，我希望带媒体附件的 `x-web` 推文在落库和展示时自动剥离末尾的媒体 `t.co` 短链，同时保留正文中的真实外链。

---

## 3. 功能需求与验收标准 (F & AC)

> 功能编号全局连续，接续 `v0.2.4`（F30）。

### F31：SSR 多分片实体级合并，完整保留视频与媒体元数据
- **AC31.1（`media_entities2` 实体级深度合并）**：`mergeRawTweetPayload(existing, incoming)` 合并 `media_entities2` 时，按 `id_str` → `media_url_https` → 下标匹配同一媒体实体并进行字段级合并；完整分片中的 `video_info`（含 `variants`）、`additional_media_info`、`allow_download_status`、`expanded_url`、`source_status_id_str`、`url` 等字段，不得被后续精简分片抹除。
- **AC31.2（`legacy` 媒体与 `url_entities` 合并保护）**：`mergeRawTweetPayload` 对 `legacy.extended_entities.media`、`legacy.entities.media` 与 `url_entities` 执行同类实体级/去重合并，防止后到精简分片覆盖已有完整媒体或外链映射。
- **AC31.3（单推 SSR 视频完整解析）**：针对包含「完整 `media_entities2` + 精简 `media_entities2`」两段 `tweet_result_by_rest_id` 的 SSR HTML（覆盖短推 `2138279187903291685` 与长推 `2138669509494141080` 结构），`extractSsrTweetPayloadsFromHtml` + `parseTweetResult` 必须解析出最高码率 MP4 `video_url` 并收录入 `media_urls`。
- **AC31.4（基于 `indices` 剥离 `x-web` 媒体附件 `t.co` 短链）**：当媒体实体缺失 `url` 但包含 `indices: [start, end]` 时，`formatTweetTextWithMarkdownUrls` 识别该区间对应的 `https://t.co/...` 短链并安全剥离，绝不误删非 `t.co` 的正文文字或正文中的真实外链。

### F32：残缺视频记录自动检测与缓存自愈
- **AC32.1（残缺视频判定）**：`isTweetContentIncomplete(tweet)` 在推文满足「存在非空 `video_poster`，或 `media_urls` 包含视频缩略图（`amplify_video_thumb` / `ext_tw_video_thumb` / `tweet_video_thumb`）」且「`video_url` 为空且 `media_urls` 不含任何视频链接（`.mp4` / `.m3u8` / `video.twimg.com`）」时，返回 `true`。
- **AC32.2（无误伤边界）**：纯图文推文（无 `video_poster` 且无视频缩略图）以及视频链接已完整的推文，`isTweetContentIncomplete` 保持返回 `false`，不引入多余网络请求。
- **AC32.3（SQLite 覆写补齐与归档更新）**：`TweetStorage.saveTweets` 对已存在的主键记录在补齐 `video_url` 时，同步更新 `video_url`、`media_urls` 与清洗后的 `text`；通过 `view` / `download` / `export` 触发补抓后，本地 SQLite 与 `index.md` 均更新为含完整视频信息的版本。

### F33：版本交付与六道质量门禁
- **AC33.1（TDD 单元测试覆盖）**：补齐覆盖 AC31.1–AC31.4 与 AC32.1–AC32.3 的自动化单元/集成测试，并验证此前全部测试零回归。
- **AC33.2（真实样本端到端实测）**：在隔离环境下对 `https://x.com/guanmo_ai/status/2138279187903291685?2N=cUAVoZZTYijWCYQk298&s=19` 与 `https://x.com/qihang_zeng6688/status/2138669509494141080` 执行纯 HTTP SSR 解析与视频下载验证，均成功拿到 MP4 并落盘可播。
- **AC33.3（全量门禁与版本更新）**：`package.json` 版本号更新为 `0.2.5`，`pnpm verify` 六道门禁（lint / test / tsc / build / real Electron E2E / packaged smoke）100% 通过。

---

## 4. 里程碑划分

| 里程碑 | 目标 | 覆盖 F / AC | 涉及前端 UI | 涉及外部系统 / 接口 |
| :--- | :--- | :--- | :---: | :---: |
| **M1** | 修复 `mergeRawTweetPayload` 实体级合并、补齐 `indices` 短链清洗与残缺视频自愈判定，完成 TDD 测试、真机探针验证与 `pnpm verify` 六道门禁 | F31–F33（全部 AC） | 否（纯主进程解析器与存储层修复，前端已有完整视频播放器与下载交互） | 是（真实 X `x-web` SSR 页面与 `video.twimg.com` 流式下载验证） |

---

## 5. 非目标 (Out of Scope)

为防止范围蔓延，以下内容明确不纳入 `v0.2.5`：
- **不改动前端视频播放器 UI 或下载交互**（现有 `TweetVideoPlayer` 只要收到合法 `video_url` / `media_urls` 即可直接播放与流式下载）；
- **不新增全库批量历史视频回扫命令**（残缺记录在用户查看 / 下载 / 导出或点击「同步全文」时按需自愈）；
- **不引入新的外部下载依赖**（继续保持纯 Node.js `undici` 流式下载架构）。
