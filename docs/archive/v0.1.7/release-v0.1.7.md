---
doc: release
product: v0.1.7
milestone: -
date: 2026-12-12
status: approved
---

# Xtract v0.1.7 发版说明

## 1. 版本内容摘要

`v0.1.7` 全面加固了桌面工作台与 Headless CLI 的抓取稳定性与入口交互边界：重构「博主追踪」为专栏直连 `/articles` + 纯 HTTP SSR 1 秒快车道，补齐各入口误贴单推链接的 0 秒拦截提示与「全网搜索」单推按钮自适应，并将全局 Toast 移至顶部 Masthead 留白区防遮挡。同时紧急适配 X 官方 `x-web` 将 SSR 枚举压缩为 `kind:0` 的线上改版，修复 X 列表成员数解析与当前 Cookie 真实账号同步，并解决 Electron CLI 多隐藏窗口提前退出与 WebRTC STUN 噪声日志问题。

---

## 2. 变更记录

### Added
- **全入口输入边界守卫与单推抓取交互引导（F11）**：
  - 「博主追踪」与「X 列表」入口粘贴单篇推文链接（`/status/<id>` 或 `/statuses/<id>`）时 **0 秒拦截**，明确提示切至「全网搜索」抓取（博主追踪同时提示正确 `@handle`）；粘贴博主主页链接（含 `/articles` 等子路径）自动提取纯 handle 正常抓取；
  - 「全网搜索」识别推文 URL 或 ≥5 位纯数字 ID 时，主按钮自动切换为 `⚡ 抓取该篇推文` 并隐藏条数下拉菜单，同时透传完整 URL 给后端；
  - 后端 `parseUserTarget` / `parseListTarget` 同步对齐，CLI 误用立即报错提示改用 `--view` 或 `--x-list`。
- **博主追踪「专栏直连 `/articles` + 纯 HTTP SSR 快车道」（F12）**：
  - 移除会空等 30 秒的 `from:<handle>` 搜索前置轨；仅抓专栏模式（`FETCH_CONTENT_TYPES=article`）直指 `https://x.com/{handle}/articles`，其余模式直指 `https://x.com/{handle}`；
  - 优先纯 HTTP SSR ~1 秒直出首屏，不足 `limit` 时保留首屏并启隐藏窗口动态翻页补齐，内置账号不存在 / 封禁 / 无专栏 5 秒早停与连续 2 轮无新增早停。

### Changed
- **顶部 Toast 定位与防抖优化**：
  - 全局提示浮层移至顶部 Masthead（68px）正中留白区（`pointer-events: none`），不再遮挡第二行工具栏的抓取按钮与筛选药丸；
  - `showToast` 补齐 `clearTimeout` 防抖，普通轻提示停留 3 秒、拦截/错误引导提示停留 5 秒。
- **X 列表线上同步提速与真实账号对齐**：
  - 移除 `fetchUserLists` 硬编码旧账号兜底，改为先走 `/i/lists` 纯 HTTP SSR 识别当前 `config.env` Cookie 的真实登录账号（同步更新 `auth_user.json` 缓存），再直取该账号 `/lists` 全量覆盖同步（置顶排前，~1.8 秒完成）。

### Fixed
- **适配 X 官方 `x-web` SSR `kind:0` 线上改版**：`extractSsrPayloadsFromHtml` 同时兼容旧版 `kind:"Result.Ok"` 与 2026-12 新版数字枚举 `kind:0`，并新增 `value:"{\"data\":...}"` 抗脆弱兜底，修复单推与全站 SSR 首屏抓取归零问题。
- **恢复 X 列表成员人数与置顶标识**：新增 `parseMemberCountFromContext` 解析 `x-web` 新字段 `members_context`（中英文数字、千分位、万/K/M 缩写）并兼容 `pinning` 字段。
- **消除全网搜索空结果硬等 60 秒（F13）**：`fetchSearchTimeline` 新增中英文空结果 DOM 早停与空 `SearchTimeline` 响应早停（≤ 6 秒返回 `[]`）。
- **修复 Electron CLI 多隐藏窗口静默退出（F14）**：CLI 模式下注册 `window-all-closed` 保护，防止销毁第 1 个隐藏抓取窗口时触发默认退出中断多会话任务。
- **消除 `stun.l.google.com (-105)` 终端噪声日志**：Electron 启动前禁用非代理 WebRTC UDP 探针（`force-webrtc-ip-handling-policy=disable_non_proxied_udp`）。

---

## 3. 交付物清单与获取方式

- macOS (Apple Silicon)：`Xtract-0.1.7-arm64.dmg`（`pnpm pack:mac` 或推送 `v0.1.7` tag 触发 GitHub Releases 自动构建）
- Windows (x64)：`Xtract-Setup-0.1.7.exe`（`pnpm pack:win` 或 GitHub Releases）

---

## 4. 验收汇总

详见 [spec-v0.1.7-m1.md §8 验收记录](spec-v0.1.7-m1.md#8-验收记录)：
- `pnpm lint` / `tsc --noEmit` / `pnpm build`：✅ **0 Error**
- `pnpm test`：✅ **30/30 测试文件、419/419 用例通过**（含 **27/27 Playwright 真实浏览器 GUI E2E Flow**）
- `pnpm pack:dir && pnpm smoke`：✅ 自动清理历史 `release/` 后完成打包，Smoke **4/4 通过**（`--version` 输出 `0.1.7`）
- 真机实测验证：
  - `--user` 传入单推链接 1 秒拦截提示 `--view`；
  - `--user MoonInAI --limit 10` 1 秒 SSR 直出 10 篇纯专栏；
  - `--user 3three_AI --limit 20` 7 秒 SSR + 翻页早停拉回 12 篇纯专栏；
  - 单推 `gelen5_young/status/2130681191816892575`（`kind:0` SSR）1 秒直取 12,803 字完整专栏；
  - `fetchUserLists()` 1.8 秒识别当前 Cookie 账号并同步 6 个列表及完整成员人数。

### 交付检查单
- [x] 全量自动化测试通过（单元 + 集成 + E2E，含回归）
- [x] PRD / Spec / Prototype / Release 经人类评审通过（`status: approved`）
- [x] git 打本地 tag `v0.1.7`，commit 干净（无未提交变更）
- [x] 本版全部文档（PRD / spec / prototype / release）整组归档至 `docs/archive/v0.1.7/`

---

## 5. 已知问题与下版建议 Backlog

- 如需在设置抽屉切换 X 账号 Cookie 后立即刷新顶部或设置中的账号显示，可在「保存设置」成功后顺手异步触发一次轻量 `/i/lists` viewer 校验刷新 `auth_user.json`。
- 后续大版本演进规划仍以 [`v0.2.0.md`](../../prd/v0.2.0.md) 为主线（Local RAG、后台定时巡检与跨平台生态联动）。
