---
doc: release
product: v0.2.1
milestone: -
date: 2026-12-29
status: approved
---

# Xtract v0.2.1 发版说明（热修复）

## 1. 版本内容摘要

`v0.2.1` 为紧急热修复版本，适配 X 官方前端 `x-web`（2026-12-29）将 SSR GraphQL 内联结果迁移至纯 JSON `<script type="application/json" data-graphql-request-stream>` 标签的改版，恢复单推、X Article 长文全文以及博主/列表首屏纯 HTTP SSR 抓取能力。

经核查（`git diff v0.1.7..52c57d0 --stat -- src/main/client/` 为空），本次故障并非 `v0.2.0` CLI 重构引入的回归问题，而是外部平台 SSR 序列化格式变化导致。

---

## 2. 变更记录

### Fixed
- **适配 X `x-web` `data-graphql-request-stream` SSR 新格式**（[`src/main/client/parser.ts`](../../../src/main/client/parser.ts)）：
  - 移除 `extractSsrPayloadsFromHtml` 入口处 `!html.includes('value:')` 的过早短路判断（仅在旧通道兜底前保留）；
  - 新增主解析通道：扫描 `<script ... data-graphql-request-stream ...>` 标签内的 JSON 数组，提取 `result.kind` 为 `0` 或 `'Result.Ok'` 且含合法 `data` 对象的载荷（兼容 `result.value` 为对象或 JSON 字符串，自动跳过畸形 JSON、`Result.Err` 与非 `data` 请求描述符）；
  - 若新通道无有效载荷，继续保留原有 `$_TSR` 转义字符串字面量与 `value:"{\"data\":..."` 兜底通道，保障对旧格式页面的向后兼容。

### Tests
- 在 [`tests/xweb-timeline.test.ts`](../../../tests/xweb-timeline.test.ts) 新增 2 条回归用例（覆盖 `data-graphql-request-stream` 纯 JSON 数组解析、过滤 `Result.Err`/请求描述符/畸形 JSON、以及旧格式兜底），总测试用例由 449 项增至 **451 项**。

---

## 3. 交付物清单与获取方式

- macOS (Apple Silicon)：`Xtract-0.2.1-arm64.dmg`（约 135 MB / 141,273,219 bytes，`pnpm package:mac` 或 GitHub Releases）
- Windows (x64)：`Xtract-Setup-0.2.1.exe`（`pnpm package:win` 或 GitHub Releases）

---

## 4. 验收汇总

### 4.1 真实推文 / 专栏 SSR 实测
- `https://x.com/Hamburgerai/status/2137751711074943433`：✅ 纯 HTTP SSR（约 1s），抓取正文 **7,707 字**、5 张配图
- `https://x.com/Khazix0918/status/2137783884465201645`：✅ 纯 HTTP SSR（约 1s），抓取正文 **10,932 字**、14 张正文图（25 个图片 URL 含缩略图）、**11 段内嵌视频**（含 1 段 4K 3840×2160）
- `fetch --user Hamburgerai -n 5 --json`：✅ 返回 `{ ok: true, fetched: 5, inserted: 4, skipped: 1 }`

### 4.2 五道自动化质量门禁（`pnpm verify` @ `0.2.1`）
- `pnpm lint`：✅ 0 Error
- `pnpm test`：✅ **33/33 测试文件、451/451 用例通过（100%）**
- `tsc --noEmit` & `pnpm build`：✅ 0 Error
- `pnpm package:dir && pnpm smoke`：✅ **4/4 通过**（`--version` 输出 `0.2.1`）

### 交付检查单
- [x] 根因已定位并排除 `v0.2.0` 重构回归
- [x] TDD 补充回归测试并通过 `pnpm verify` 五道门禁
- [x] 真实推文/专栏纯 HTTP SSR 端到端实测通过
- [x] 本地 `Xtract-0.2.1-arm64.dmg` 构建完成并通过 smoke 验证
- [x] 已提交 `8776232` 并打 tag `v0.2.1`

---

## 5. 已知问题与后续观察

- 若某篇推文在本地 SQLite 中已存有不完整预览，且执行 `view` 时线上刷新失败，stderr 会打印抓取错误但 stdout JSON 仍返回旧预览（`ok: true`）；后续可评估增加 `sync_error` 字段提升可观测性。
- 本机若仍在使用旧版 `/Applications/Xtract.app`，需以 `release/Xtract-0.2.1-arm64.dmg` 覆盖安装，以让 `~/bin/xtract` 生效为 `v0.2.1`。
- 排查过程已沉淀至 [`docs/vibe-coding-log.md`](../../vibe-coding-log.md)「坑 27」。
