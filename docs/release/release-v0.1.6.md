---
doc: release
product: v0.1.6
milestone: -
date: 2026-11-30
status: reviewing
---

# Xtract v0.1.6 发版说明

## 1. 版本内容摘要

`v0.1.6` 新增「文章收藏」与独立收藏视图：在桌面工作台右上角「⚙️ 设置」右侧提供全局「★ 收藏」入口（带实时收藏数角标），支持在详情栏、文章列表星标及底部浮动批量条一键收藏/取消收藏；底层采用 SQLite 独立正交字段 `is_bookmarked` / `bookmarked_at` 持久化，重抓不覆盖且自动豁免条件批量清理误删；同步扩展 Headless CLI `--list --bookmarked` 检索能力。

---

## 2. 变更记录

### Added
- **文章收藏持久化与防误删保护（F8）**：
  - SQLite `tweets` 表自动平滑迁移新增 `is_bookmarked`（含 `idx_is_bookmarked` 索引）与 `bookmarked_at` 字段；
  - 重复抓取或强制同步全文时自动保留既有收藏状态与收藏时间，不改写原 `source_type`；
  - 条件批量清理（如 `--older-than`、`--only-short`、`--since`/`--until`、`--user`）自动跳过已收藏文章；显式按 ID 删除仍允许并在确认弹窗中醒目警示。
- **右上角全局「★ 收藏」入口与独立收藏视图（F9）**：
  - Masthead 右上角紧邻「⚙️ 设置」右侧新增「★ 收藏」按钮与实时数量角标，任意视图下单击进入独立收藏视图、再次点击或点击左侧任意数据源即返回常规视图；
  - 收藏视图顶部上下文栏仅展示本地关键词搜索框（无抓取按钮），侧栏自动切换并默认选中「最近收藏（`bookmarked_at`）」排序，退出时自动恢复用户的常规排序偏好；
  - 原生复用类型筛选（全部/专栏文章/长推文/短推文）、点赞门槛胶囊与 v0.1.5 批量导出 Markdown 链路；
  - 支持三处快捷触发：详情栏顶栏「☆ 收藏 / ★ 已收藏」主按钮、左侧列表项 inline 星标（已收藏常驻暖金 `★`、未收藏悬停显现 `☆`）以及底部浮动条「☆ 收藏所选 / 取消收藏」。
- **IPC 契约与 Headless CLI 支持（F10）**：
  - 新增 `tweets:set-bookmark` IPC 通道与 `window.xtractAPI.setTweetsBookmark(tweetIds, bookmarked)`；
  - CLI 新增 `--bookmarked` 参数，`xtract --list --bookmarked [--json]` 仅输出已收藏推文并按最近收藏时间倒序排列。

### Changed
- **详情页顶栏类型徽章与单行防折行优化**：
  - 详情页顶部类型标签精简为纯中文（`📰 专栏文章`、`📝 长推文`），去掉英文括号后缀并与左侧列表保持一致；
  - 顶栏作者信息区与类型标签强制单行省略/防折行，避免右侧操作栏按钮增多时挤压折行。

---

## 3. 交付物清单与获取方式

- macOS (Apple Silicon)：`Xtract-0.1.6-arm64.dmg`（`pnpm pack:mac` 或 GitHub Releases）
- Windows (x64)：`Xtract-Setup-0.1.6.exe`（`pnpm pack:win` 或 GitHub Releases）

---

## 4. 验收汇总

详见 [spec-v0.1.6-m1.md §8 验收记录](../spec/spec-v0.1.6-m1.md#8-验收记录)：
- `pnpm lint` / `tsc --noEmit` / `pnpm build`：✅ 0 Error
- `pnpm test`：✅ **29/29 测试文件、382/382 用例通过**（含 **26/26 GUI E2E Flow**）
- `pnpm pack:dir && pnpm smoke`：✅ 自动清理历史 `release/` 后打包，Smoke **4/4 通过**（`--version` 输出 `0.1.6`）

### 交付检查单
- [x] 全量自动化测试通过（单元 + 集成 + E2E，含回归）
- [x] PRD / Spec / Prototype 经人类评审通过（`status: approved`）
- [ ] Release 文档经人类评审通过（当前 `status: reviewing`，待审批）
- [ ] git 打本地 tag `v0.1.6`（待审批后执行）
- [ ] 本版全部文档（PRD / spec / prototype / release）整组归档至 `docs/archive/v0.1.6/`（待审批后执行）

---

## 5. 已知问题与下版建议 Backlog

- 当前收藏为扁平单一收藏夹，若后续收藏量超过百篇，可按需规划收藏标签/分组或基于收藏库定向生成 AI 专题研报。
