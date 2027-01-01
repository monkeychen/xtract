---
doc: spec
product: v0.2.5
milestone: m1
date: 2027-01-01
status: approved
---

# Xtract M1 技术设计 - v0.2.5（SSR 媒体实体级合并与残缺视频自愈）

## 1. 本里程碑目标与覆盖的 F/AC

本里程碑（`v0.2.5-m1`）完成 `v0.2.5` 全部目标，覆盖 **F31（AC31.1–AC31.4）**、**F32（AC32.1–AC32.3）** 与 **F33（AC33.1–AC33.3）**：
- 修复 `mergeRawTweetPayload` 中精简分片覆盖完整媒体/视频字段的缺陷；
- 支持基于 `indices` 剥离 `x-web` 媒体实体在正文末尾残留的 `t.co` 短链；
- 让 `isTweetContentIncomplete` 识别「有视频封面无视频直链」的残缺缓存，配合 `saveTweets` 实现按需自愈；
- 升级版本号至 `0.2.5`，补全 TDD 单测、真实样本探针验证并通过 `pnpm verify` 六道门禁。

---

## 2. 关键功能设计思路

### 2.1 `mergeRawTweetPayload` 媒体与链接数组实体级合并（F31 / AC31.1–AC31.2）

**问题现状**：
`src/main/client/parser-ssr.ts` 中 `mergeRawTweetPayload` 对 `media_entities2`、`legacy.extended_entities`、`url_entities` 均采用「后到非空则整项替换」策略。当 X `x-web` SSR 按顺序下发「完整载荷（含 `video_info.variants`）」与「精简元数据载荷（仅含 `indices` / `media_url_https` / `original_info` / `type`）」时，完整视频信息被整组抹除。

**实现方案**：
在 `src/main/client/parser-ssr.ts` 中新增纯函数 `mergeMediaEntities(existingList, incomingList)` 与 `mergeUrlEntities(existingList, incomingList)`：

1. **媒体实体匹配键（优先级从高到低）**：
   - `id_str` 或 `media_id`（转字符串）；
   - 其次 `media_url_https`；
   - 若两者皆无则退化到数组索引位置。
2. **单条媒体实体合并策略（`mergeSingleMediaEntity(base, patch)`）**：
   - 以 `{ ...base, ...patch }` 为基础，但对关键富字段做「保留更丰富者」的显式保护：
     - `video_info`：仅当 `patch.video_info?.variants?.length > 0` 时覆盖，否则保留 `base.video_info`（或深度合并 `variants` 非空的一方）；
     - `additional_media_info`、`allow_download_status`、`ext_media_availability`、`source_user_results`、`original_info`：对象级合并，不因 `patch` 缺失或为 `undefined` 丢失 `base` 字段；
     - `id_str`、`url`、`expanded_url`、`display_url`、`media_url_https`、`source_status_id_str`、`type`：优先非空字符串值（`patch[k] || base[k]`）。
3. **应用于全部相关容器**：
   - `media_entities2`：`mergeMediaEntities(a.media_entities2, b.media_entities2)`；
   - `legacy.entities.media`：`mergeMediaEntities(a.legacy?.entities?.media, b.legacy?.entities?.media)`；
   - `legacy.extended_entities.media`：`mergeMediaEntities(a.legacy?.extended_entities?.media, b.legacy?.extended_entities?.media)`；
   - `url_entities`：按 `url` 或 `expanded_url` 去重合并，保留 `expanded_url` 与 `display_url` 更完整的实体。

### 2.2 `formatTweetTextWithMarkdownUrls` 兼容 `indices` 剥离媒体 `t.co` 短链（F31 / AC31.4）

**问题现状**：
`x-web` 的 `media_entities2` 项包含 `indices: [4, 27]` 但不再下发 `url: "https://t.co/..."`，导致 `formatTweetTextWithMarkdownUrls` 中依赖 `m.url` 的短链剥离未命中。

**实现方案**：
在 `src/main/client/parser-tweet.ts` 的 `formatTweetTextWithMarkdownUrls` 中：
1. 扩展 `mediaEntities` 入参类型，兼容可选 `indices?: [number, number] | number[]`；
2. 保留原有基于 `m.url` 的剥离逻辑；
3. 当 `m?.url` 为空但 `Array.isArray(m?.indices) && m.indices.length >= 2` 时，基于原始文本（清洗换行前/对齐 Unicode 码点或直接从 `text` 切片）：
   - 提取 `rawSlice = Array.from(text).slice(start, end).join('').trim()`（Twitter `indices` 按 Unicode 码点计数，用 `Array.from` 避免中文 emoji 代理对偏移错位！）；
   - 仅当 `rawSlice` 严格匹配 `/^https:\/\/t\.co\/[A-Za-z0-9]+$/i` 时，将其加入待移除媒体短链集合（同样先删 `` ` ${slice}` `` 再删 `slice`）；
   - 若该区间不是合法 `t.co` 短链，绝不改动原文，确保零误删。

### 2.3 残缺视频缓存检测与自愈（F32 / AC32.1–AC32.3）

**实现方案**：
1. 在 `src/main/client/parser-tweet.ts` 的 `isTweetContentIncomplete(tweet)` 中追加视频完整性检查：
   - 定义视频缩略图特征匹配：`/(?:amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb)/i`；
   - 定义有效视频 URL 判断（复用同一规则：含 `.mp4` / `.m3u8` / `video.twimg.com`）；
   - 若 `hasVideoIndicator`（`Boolean(tweet.video_poster?.trim())` 或 `(tweet.media_urls || []).some(isVideoThumbUrl)`）为 `true`，且 `!hasPlayableVideo`（既无有效 `tweet.video_url`，`media_urls` 中也无有效视频链接），则返回 `true`。
2. 校验 `src/main/storage/index.ts` 的 `saveTweets` 主键冲突更新分支：
   - 已有 `Boolean(item.video_url && !existing.video_url)` 触发 `hasRicherContent = true`，从而同步更新 `text`、`media_urls`、`urls`、`video_url`、`video_poster`；
   - 在单测中显式验证：旧库中存有 `{ text: "好创意 https://t.co/LVfdBmk4uu", video_url: null, video_poster: "...jpg", media_urls: ["...jpg"] }`，调用 `saveTweets` 写入修复后的 `{ text: "好创意", video_url: "...mp4", video_poster: "...jpg", media_urls: ["...jpg", "...mp4"] }` 后，数据库 4 个字段全部正确刷新。

---

## 3. 数据模型 / 接口定义

- **无数据库 Schema 变更**，无 IPC 通道新增或变更，对外 CLI / GUI 契约 100% 向后兼容；
- `formatTweetTextWithMarkdownUrls` 第三参数类型扩展为 `Array<{ url?: string; indices?: number[] }>`（严格向下兼容）。

---

## 4. 关键决策记录

| 决策项 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- |
| 媒体数组按实体标识做字段级深度合并而非简单挑长数组 | Payload 2 与 Payload 3 的 `media_entities2` 长度相同（均为 1），按长度比较仍无法区分哪个带 `video_info` | 无论 X 未来如何增删 SSR 局部元数据分片，完整视频与扩展字段都能稳定保留 | 放弃了按数组长度拍脑袋选边站 |
| `indices` 提取采用 `Array.from(text)` 码点切片并强校验 `^https://t\.co/` | Twitter 的 `indices` 按 Unicode 码点计算，遇到 Emoji 时 UTF-16 `.slice()` 会错位；同时强校验 `t.co` 防止异常索引误删正文 | 中文及含 Emoji 的带视频推文都能干净剥离末尾媒体短链，绝不吞正文 | 放弃了无校验直接按索引切除或正则粗暴删所有 `t.co`（会误伤外链） |
| 残缺视频自愈直接合入 `isTweetContentIncomplete` | 桌面端、CLI `view`、`download`、`export` 均统一依赖该函数判断是否补抓，一处修复全链路生效 | 历史抓坏的推文再次查看或导出时无感自动修复，无需用户手工清理数据库 | 放弃了单独新增「修复数据库」菜单按钮增加用户心智负担 |

---

## 5. 测试策略（TDD 红-绿-重构）

### 单元测试清单（`tests/xweb-timeline.test.ts` & `tests/storage.test.ts`）
1. **[单元] `mergeRawTweetPayload` 双分片合并保留 `video_info`**：Payload 2 含完整 `media_entities2[0].video_info.variants`，Payload 3 仅含缩略图/宽高/type（复现 `2138279187903291685` 与 `2138669509494141080` 真实顺序），合并后 `parseTweetResult` 必须产出最高码率 MP4 `video_url` 与完整 `media_urls`。
2. **[单元] 反向顺序分片合并**：精简分片先到、完整分片后到，合并结果同样完整保留 `video_info` 与两方独有字段。
3. **[单元] `legacy.extended_entities.media` 与 `url_entities` 合并保护**：后到精简 `legacy.extended_entities` 不覆盖前段完整 `video_info`；后到精简 `url_entities` 不抹除已有 `expanded_url`。
4. **[单元] `formatTweetTextWithMarkdownUrls` 通过 `indices` 剥离媒体 `t.co` 短链**：覆盖纯中文 + `indices`、含 Emoji 代理对 + `indices`、以及正文同时包含真实外链 `url_entities` 和媒体短链时只剥离媒体短链不误删外链。
5. **[单元] `isTweetContentIncomplete` 残缺视频检测与边界**：
   - 有 `video_poster` 无 `video_url` → `true`；
   - 无 `video_poster` 但 `media_urls` 含 `amplify_video_thumb` 且无视频直链 → `true`；
   - 已有 `video_url` → `false`；
   - 纯图文推文（普通 `pbs.twimg.com/media/...jpg`）→ `false`。
6. **[集成] `TweetStorage.saveTweets` 残缺视频自愈覆写**：向临时 SQLite 先写入无 `video_url` 且带残留 `t.co` 的受损推文，再写入补齐 `video_url` 的新推文，断言 `video_url`、`media_urls` 与清洗后 `text` 全部更新。

### 真机与全量自动化验证
- **真机实测**：隔离临时 `XTRACT_STORAGE_ROOT` 下分别对 `https://x.com/guanmo_ai/status/2138279187903291685?2N=cUAVoZZTYijWCYQk298&s=19` 与 `https://x.com/qihang_zeng6688/status/2138669509494141080` 执行 `view --videos --json`，确认解析出 MP4 并实际下载落盘（文件大小 > 0）；
- **六道质量门禁**：运行 `pnpm verify` 全量绿灯。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **T1** | TDD 实现 `mergeRawTweetPayload` 实体级媒体/外链合并，补齐 `tests/xweb-timeline.test.ts` 双分片与反向合并回归测试 | AC31.1, AC31.2, AC31.3 | - | ✅ 已完成（`vitest tests/xweb-timeline.test.ts` 15/15 + `lint` 0 error + `tsc` 0 error） |
| **T2** | TDD 实现 `formatTweetTextWithMarkdownUrls` 的 `indices` 媒体短链剥离与 `isTweetContentIncomplete` 残缺视频判定，并验证 `saveTweets` 覆写自愈 | AC31.4, AC32.1, AC32.2, AC32.3 | T1 | ✅ 已完成（`vitest xweb-timeline + storage` 39/39 + `lint` 0 error + `tsc` 0 error） |
| **T3** | 版本号升至 `0.2.5`，真机实测两条目标推文的解析与 `--videos` 下载，跑通 `pnpm verify` 六道门禁，记录踩坑日志与验收记录 | AC33.1, AC33.2, AC33.3 | T2 | ✅ 已完成（真机两条视频落盘 1.6 MB & 170 MB + `pnpm verify` 六道门禁 100% 通过） |

---

## 7. 验收记录（2027-01-01）

### 7.1 真实线上视频推文实测
- **`https://x.com/guanmo_ai/status/2138279187903291685?2N=cUAVoZZTYijWCYQk298&s=19`**（短推视频 + 历史受损记录自愈）：
  - `view --videos --json` 自动检测到本地受损缓存（有 `video_poster` 无 `video_url`），触发纯 HTTP SSR 重拉并覆写 SQLite；
  - `text` 自动剥离末尾媒体短链恢复为 `"好创意"`，解析出 720×1280 MP4 直链并流式下载落盘（`1.6 MB`）；
  - 纯内存 `fetchTweetThreadViaHttpSsr` 同样直出干净正文与完整 `video_url`。
- **`https://x.com/qihang_zeng6688/status/2138669509494141080`**（长推 Note Tweet 视频）：
  - 纯内存 `fetchTweetThreadViaHttpSsr` 走单推 SSR 通道成功解析出 1920×1080 MP4 直链（`video_url` 不再被 Payload 3 覆盖）；
  - `view --videos --json` 流式下载落盘 `170 MB` 1080p MP4。

### 7.2 全量六道质量门禁（`pnpm verify` @ `0.2.5`）
| 门禁 | 命令 | 结果 |
| :--- | :--- | :--- |
| 1. 代码风格 | `pnpm lint` | ✅ 0 Error（15 存量 warning） |
| 2. 单元/集成/CLI & UI 契约 E2E | `pnpm test` | ✅ **36/36 文件、469/469 用例通过（100%）** |
| 3. 静态类型 | `tsc --noEmit` | ✅ 0 Error |
| 4. 生产构建 | `pnpm build` | ✅ 0 Error |
| 5. 真实 Electron 全栈 E2E | `pnpm test:electron` | ✅ **1/1 文件、5/5 真实跨进程流程通过（3.06s）** |
| 6. 打包产物 Smoke | `pnpm package:dir && pnpm smoke && pnpm package:clean` | ✅ **4/4 通过（`--version` = `0.2.5`，自动清理 351.3 MB 临时产物）** |

**总计**：**37 个测试文件、474 项自动化用例 + 4 项打包 Smoke，100% 通过，0 Failed。**
**遗留问题**：无新增缺陷（15 条 ESLint 存量 React Hook warning 与本版无关）。
