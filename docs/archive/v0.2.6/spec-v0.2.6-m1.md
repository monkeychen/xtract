---
doc: spec
product: v0.2.6
milestone: m1
date: 2027-01-01
status: approved
---

# Xtract M1 技术设计 - v0.2.6（X Unified Card 视频与图片媒体解析支持）

## 1. 本里程碑目标与覆盖的 F/AC

本里程碑（`v0.2.6-m1`）完成 `v0.2.6` 全部需求，覆盖 **F34（AC34.1–AC34.3）**、**F35（AC35.1–AC35.3）** 与 **F36（AC36.1–AC36.3）**：
- 在 `parser-tweet.ts` 新增并导出 `extractUnifiedCardMediaEntities(card)`，覆盖主推、转推与引用推文的 Unified Card 视频/图片媒体解析；
- 在 `parser-ssr.ts` 的 `mergeRawTweetPayload` 保护 `card` 字段不被精简分片覆盖；
- 新增 `src/main/cli/video-progress.ts`，为 `xtract download` 与 `xtract view` 提供按 `isTTY` 自动分流的进度汇报器（TTY 单行动态刷新 + 非 TTY 里程碑严格去重）；
- 升级版本号至 `0.2.6`，补齐 TDD 回归测试、实测 `https://x.com/grok/status/2127845762830881151` 并跑通 `pnpm verify` 六道门禁。

---

## 2. 关键功能设计思路

### 2.1 `extractUnifiedCardMediaEntities(card)`（F34 / AC34.1）

**输入数据结构（真实探针样本 `2127845762830881151`）**：
```json
{
  "__typename": "Card",
  "legacy": {
    "name": "unified_card",
    "binding_values": [
      {
        "key": "unified_card",
        "value": {
          "string_value": "{\"type\":\"video_website\",\"component_objects\":{...},\"media_entities\":{\"13_2127826349029306368\":{...}}}",
          "type": "STRING"
        }
      }
    ]
  }
}
```

**实现步骤**：
1. 读取 `bindingValues = card?.legacy?.binding_values ?? card?.binding_values`；
2. 查找 `unified_card` 字符串值（兼容两种结构）：
   - 数组形态：`bindingValues.find((bv) => bv?.key === 'unified_card')?.value?.string_value`；
   - 对象形态：`bindingValues?.unified_card?.string_value`；
3. 若为非空字符串，使用 `try { JSON.parse(rawJson) } catch { return [] }` 解析为 `parsed`；
4. 检查 `parsed?.media_entities` 是否为非空对象（`Record<string, any>`）；
5. 保持稳定有序输出：
   - 若存在 `parsed.components` 与 `parsed.component_objects`，优先按组件引用顺序（`component_objects[cid]?.data?.id` 及轮播 `media_list[].id`）收集对应的 `media_entities[mediaId]`；
   - 再补充 `Object.values(parsed.media_entities)` 中尚未收录的其余媒体实体（按 `id_str` / `media_key` / `media_url_https` 去重）；
6. 仅保留有效对象元素并返回，供既有媒体/视频解析循环直接消费（因为 Unified Card 里的每条媒体对象天然具备 `type`、`media_url_https`、`video_info.variants` 等标准字段，与 `extended_entities.media` 完全同构）。

### 2.2 接入主推、转推与引用推文解析（F34 / AC34.2）

在 `src/main/client/parser-tweet.ts` 的 `parseTweetResult` 中：
- `primaryMediaEntities` 追加 `...extractUnifiedCardMediaEntities(tweetResult.card)`；
- `rtMediaEntities` 追加 `...extractUnifiedCardMediaEntities(rtResult.card)`；
- `qtMediaEntities` 追加 `...extractUnifiedCardMediaEntities(qResult.card)`。

由于现有 `allMediaContainers = [primaryMediaEntities, rtMediaEntities, qtMediaEntities]` 循环已统一处理：
- 封面图 / 图片 `m.media_url_https` 收集；
- `m.type === 'video' || m.type === 'animated_gif'` 时按 `bit_rate ?? bitrate` 降序选最高画质 MP4 写入 `videoUrl` 与 `mediaUrls`；
- 因此无需重复造轮子，一次接入即可覆盖单视频、多视频轮播、图片卡片与图文混排卡片。

### 2.3 `mergeRawTweetPayload` 保护 `card` 字段（F34 / AC34.3）

在 `src/main/client/parser-ssr.ts` 中新增 `mergeCardPayload(existingCard, incomingCard)`：
- 判定 `hasBindingValues(c)`：`Boolean(c?.legacy?.binding_values?.length || c?.binding_values?.length || (c?.legacy?.binding_values && typeof c.legacy.binding_values === 'object' && Object.keys(c.legacy.binding_values).length > 0))`；
- 若 `incomingCard` 含 `binding_values`，合并 `{ ...existingCard, ...incomingCard }`；
- 若 `existingCard` 含 `binding_values` 而 `incomingCard` 不含（例如精简分片仅带 `{ __typename: 'Card', id: '...' }`），保留 `existingCard.legacy` 与 `binding_values`，不被精简分片覆盖。

---

## 3. 数据模型 / 接口定义

- 无数据库 Schema 变更、无 IPC / CLI 契约变更；
- 新增导出纯函数 `extractUnifiedCardMediaEntities(card: any): any[]`（从 `src/main/client/parser-tweet.ts` 及 barrel `src/main/client/parser.ts` 导出便于单测）。

---

## 4. 关键决策记录

| 决策项 | 为什么这么选 | 对用户的影响 | 放弃了什么 |
| :--- | :--- | :--- | :--- |
| 复用现有 `allMediaContainers` 视频与图片提取逻辑 | Unified Card 内的 `media_entities` 单项结构与 `extended_entities.media` 完全同构（同样含 `type`、`media_url_https`、`video_info.variants`） | 一处接入同时打通桌面播放、流式下载、本地归档与 CLI `--videos` | 放弃了另起一套平行视频提取逻辑导致维护分裂 |
| 不把 `destination_objects` 里的投放跳转 URL 写进正文 | 真实载荷里的 URL 含 `utm_campaign={{campaign_name}}` 等广告宏模板，直接塞进正文会污染阅读体验 | 推文正文保持干净，聚焦文字与视频/图片内容本身 | 放弃了自动拼接官网卡片按钮文案进正文 |
| `mergeRawTweetPayload` 同步保护 `card` 字段 | 参照 `v0.2.5` 坑 28 教训，避免 X 某些页面的精简 SSR 分片仅带 `card: { id }` 把前段完整 `card.legacy.binding_values` 覆盖掉 | 单推 SSR 遇到双分片时卡片视频同样抗脆弱不丢失 | 放弃了只改解析器不管分片合并的局部打补丁 |

---

## 5. 测试策略（TDD 红-绿-重构）

### 单元测试清单（`tests/xweb-timeline.test.ts`）
1. **[单元] Unified Card `video_website` 解析**：使用真实 `@grok` 推文 `2127845762830881151` 的 `card.legacy.binding_values` 结构，断言 `parseTweetResult` 正确提取 720p 最高码率 MP4 `video_url`、`video_poster` 并收录进 `media_urls`。
2. **[单元] Unified Card `image_website` 与多视频轮播解析**：验证图片卡片提取 `media_url_https`，以及多视频卡片按组件顺序提取全部 MP4 变体。
3. **[单元] 转推与引用推文内的 Unified Card 解析**：验证 `rtResult.card` 与 `qResult.card` 均能正常提取视频。
4. **[单元] 畸形 JSON / 非 Unified Card 容错**：验证 `binding_values` 损坏或为普通 `summary_large_image` 卡片时 `extractUnifiedCardMediaEntities` 返回 `[]` 且不抛异常。
5. **[单元] `mergeRawTweetPayload` 保护 `card.legacy.binding_values`**：完整 `card` 分片在前、仅含 `{ id }` 的精简 `card` 分片在后（及反向顺序），合并后均保留完整 `binding_values` 与视频直链。

### 真机与全量门禁验证
- **真机实测**：对 `https://x.com/grok/status/2127845762830881151` 执行纯 HTTP SSR 解析及 `view --videos --json` 流式下载，确认 720p MP4 成功落盘（约 2.1 MB）；
- **六道质量门禁**：执行 `pnpm verify` 100% 通过。

---

## 6. Task 拆分

| 编号 | 内容 | 覆盖 AC | 依赖 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **T1** | TDD 实现 `extractUnifiedCardMediaEntities` 并接入 `parseTweetResult`（主推/转推/引用）及 `mergeRawTweetPayload` 的 `card` 保护合并，补齐 `tests/xweb-timeline.test.ts` 回归测试 | AC34.1, AC34.2, AC34.3, AC35.1 | - | ✅ 已完成（`vitest tests/xweb-timeline.test.ts` 20/20 + `lint` 0 error + `tsc` 0 error） |
| **T2** | 升级版本号至 `0.2.6`，真机实测 `https://x.com/grok/status/2127845762830881151` 的 SSR 解析与 `--videos` 下载，跑通 `pnpm verify` 六道门禁，记录验收记录与踩坑日志 | AC35.2, AC35.3 | T1 | ✅ 已完成（真机下载 2.11 MB 720p MP4 + `pnpm verify` 六道门禁 100% 通过） |
| **T3** | TDD 实现 `createCliVideoProgressReporter`（TTY `\r\x1b[K` 单行动态刷新 + 非 TTY `0/25/50/75/100%` 严格去重）并接入 `pipeline/index.ts` 与 `cli/commands/view.ts`，隔离 Electron E2E `--user-data-dir`，重跑 `pnpm verify` 更新验收记录 | AC36.1, AC36.2, AC36.3 | T2 | ✅ 已完成（4 项单测全绿 + Electron E2E `userData` 隔离 + `pnpm verify` 六道门禁 100% 通过） |

---

## 7. 验收记录（2027-01-01）

### 7.1 真实 Unified Card 视频推文实测
- **`https://x.com/grok/status/2127845762830881151`**（`@grok` `video_website` Unified Card）：
  - 纯 HTTP SSR 通道成功解析出 `video_url`（`1280x720`、`2.18 Mbps` MP4：`2127826349029306368_JyvOXAr-gEhKeM2-.mp4`）与封面图 `video_poster`；
  - 隔离临时库执行 `exportSingleTweetMarkdown(..., { downloadImages: true, downloadVideos: true })` 流式下载落盘，封面图 `1` 张 + MP4 视频 `2,215,931 bytes`（2.11 MB）完整落地。

### 7.2 全量六道质量门禁（`pnpm verify` @ `0.2.6`）
| 门禁 | 命令 | 结果 |
| :--- | :--- | :--- |
| 1. 代码风格 | `pnpm lint` | ✅ 0 Error（15 存量 warning） |
| 2. 单元/集成/CLI & UI 契约 E2E | `pnpm test` | ✅ **37/37 文件、476/476 用例通过（100%）** |
| 3. 静态类型 | `tsc --noEmit` | ✅ 0 Error |
| 4. 生产构建 | `pnpm build` | ✅ 0 Error |
| 5. 真实 Electron 全栈 E2E | `pnpm test:electron` | ✅ **1/1 文件、5/5 真实跨进程流程通过（隔离 `--user-data-dir`）** |
| 6. 打包产物 Smoke | `pnpm package:dir && pnpm smoke && pnpm package:clean` | ✅ **4/4 通过（`--version` = `0.2.6`，自动清理临时产物）** |

**总计**：**38 个测试文件、481 项自动化用例 + 4 项打包 Smoke，100% 通过，0 Failed。**
**遗留问题**：无新增缺陷（15 条 ESLint 存量 React Hook warning 与本版无关）。
