import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { _electron as electron, type ElectronApplication, type Page } from 'playwright-core';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Storage } from '../src/main/storage/index.js';

/**
 * 真正基于 Electron 进程的 GUI 全栈端到端测试（Real Electron E2E）：
 * - 直接通过 playwright-core `_electron.launch` 启动编译后的 `dist-electron/main/index.js`
 *   并加载生产渲染构建 `dist/renderer/index.html`；
 * - 零 `window.xtractAPI` mock：所有交互 100% 穿透真实 Preload contextBridge → ipcMain →
 *   真实 SQLite (`better-sqlite3`) / `config.env` / 本地磁盘文件系统；
 * - 注入隔离临时目录 `XTRACT_STORAGE_ROOT`，绝不触碰用户真实的 `~/Documents/Xtract/`。
 */
describe('Real Electron Full-Stack GUI E2E (Zero xtractAPI Mock)', () => {
  let electronApp: ElectronApplication;
  let page: Page;
  let tmpRoot: string;
  let dbPath: string;
  let articlesDir: string;
  let exportDir: string;

  const ARTICLE_BODY_A =
    '# Deep Dive into Local-First Knowledge Architecture\n\n' +
    'Building resilient offline archives with SQLite and self-contained Markdown Page Bundles ensures permanent ownership of curated insights. '.repeat(
      6
    ) +
    '\n\n' +
    '| 模块 | 职责 | 状态 |\n' +
    '| :--- | :---: | ---: |\n' +
    '| **SQLite** | 索引去重 | `已就绪` |\n' +
    '| Bundle | 离线归档 | 100% |\n\n' +
    '```bash\n' +
    '# verify local archive\n' +
    '1. pnpm dev:cli -- list -n 10 --json\n' +
    '```\n\n' +
    '- 存储层\n' +
    '  - 本地数据库\n' +
    '  - 静态资源目录\n\n' +
    '- [x] 支持 GFM 表格\n' +
    '- [ ] 后续支持语法高亮\n\n' +
    Array.from(
      { length: 10 },
      (_, idx) =>
        `Paragraph ${idx + 1}: Long-form local reading verification content ensuring the right detail pane reliably overflows vertically for scroll-reset testing.`
    ).join('\n\n');
  const ARTICLE_BODY_B =
    '# Practical Agent CLI Contract Design\n\n' +
    'Single-layer verb commands paired with uniform JSON envelopes eliminate ambiguity for downstream automation pipelines and human operators alike. '.repeat(
      6
    );
  const NOTE_BODY =
    'A detailed engineering note tweet discussing protocol-level interception, deterministic pagination bounds, and zero-popup hidden browser sessions. '.repeat(
      4
    );

  beforeAll(async () => {
    const mainEntry = path.resolve('dist-electron/main/index.js');
    const rendererIndex = path.resolve('dist/renderer/index.html');
    if (!fs.existsSync(mainEntry) || !fs.existsSync(rendererIndex)) {
      throw new Error('缺少生产构建产物，请先执行 `pnpm build` 再运行 `pnpm test:electron`。');
    }

    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract-electron-e2e-'));
    dbPath = path.join(tmpRoot, 'data', 'tweets.db');
    articlesDir = path.join(tmpRoot, 'articles');
    exportDir = path.join(tmpRoot, 'exported');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.mkdirSync(articlesDir, { recursive: true });
    fs.mkdirSync(exportDir, { recursive: true });

    // 预置隔离的 config.env，覆盖开发态根目录 .env，保证测试初始状态 100% 确定
    fs.writeFileSync(
      path.join(tmpRoot, 'config.env'),
      'FETCH_CONTENT_TYPES=article\nAUTO_DOWNLOAD_VIDEOS=false\nFETCH_AUTHOR_REPLIES=false\n',
      'utf-8'
    );

    // 预置 X 列表配置以便验证「X 列表」数据源
    fs.writeFileSync(
      path.join(tmpRoot, 'data', 'user_lists.json'),
      JSON.stringify([{ id: '99887766', name: 'AI Core List', member_count: 18 }], null, 2),
      'utf-8'
    );

    // 通过真实 Storage 写入 5 维来源 + 3 种内容类型的完整测试数据
    const seedStorage = new Storage(dbPath, articlesDir);
    try {
      seedStorage.saveTweets(
        [
          {
            tweet_id: '300001',
            author_name: 'Alice Arch',
            author_username: 'alice_arch',
            text: ARTICLE_BODY_A,
            created_at: '2026-12-28T10:00:00.000Z',
            like_count: 1200,
            retweet_count: 300,
            reply_count: 45,
            view_count: 85000,
            is_article: true,
          },
          {
            tweet_id: '300002',
            author_name: 'Bob Builder',
            author_username: 'bob_builder',
            text: NOTE_BODY,
            created_at: '2026-12-27T10:00:00.000Z',
            like_count: 5400,
            retweet_count: 900,
            reply_count: 120,
            view_count: 420000,
            is_note_tweet: true,
          },
          {
            tweet_id: '300003',
            author_name: 'Short Writer',
            author_username: 'short_writer',
            text: 'Quick short update for cascade delete verification.',
            created_at: '2026-12-26T10:00:00.000Z',
            like_count: 150,
            retweet_count: 20,
            reply_count: 5,
            view_count: 6000,
          },
        ],
        'following'
      );

      seedStorage.saveTweets(
        [
          {
            tweet_id: '300004',
            author_name: 'Rec Author',
            author_username: 'rec_author',
            text: ARTICLE_BODY_B,
            created_at: '2026-12-28T09:00:00.000Z',
            like_count: 3100,
            retweet_count: 410,
            reply_count: 88,
            view_count: 190000,
            is_article: true,
          },
        ],
        'recommended'
      );

      seedStorage.saveTweets(
        [
          {
            tweet_id: '300005',
            author_name: 'Tracked Expert',
            author_username: 'tracked_expert',
            text: ARTICLE_BODY_B,
            created_at: '2026-12-28T08:00:00.000Z',
            like_count: 880,
            retweet_count: 110,
            reply_count: 19,
            view_count: 51000,
            is_article: true,
          },
        ],
        'user'
      );

      seedStorage.saveTweets(
        [
          {
            tweet_id: '300006',
            author_name: 'List Member',
            author_username: 'list_member',
            text: 'Signal from curated AI Core List.',
            created_at: '2026-12-28T07:00:00.000Z',
            like_count: 420,
            retweet_count: 60,
            reply_count: 12,
            view_count: 22000,
          },
        ],
        'list',
        '99887766'
      );

      // 为 300003 预先生成真实本地 Page Bundle，用于 Flow 5 校验级联删除对磁盘目录的真实销毁
      await seedStorage.exportSingleTweetMarkdown('300003', {
        downloadImages: false,
        downloadVideos: false,
      });
    } finally {
      seedStorage.close();
    }

    const childEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) childEnv[k] = v;
    }
    delete childEnv.VITE_DEV_SERVER_URL;
    delete childEnv.FETCH_CONTENT_TYPES;
    delete childEnv.AUTO_DOWNLOAD_VIDEOS;
    delete childEnv.FETCH_AUTHOR_REPLIES;
    childEnv.XTRACT_STORAGE_ROOT = tmpRoot;
    childEnv.NODE_ENV = 'test';

    const userDataDir = path.join(tmpRoot, 'electron-user-data');
    fs.mkdirSync(userDataDir, { recursive: true });

    electronApp = await electron.launch({
      args: [mainEntry, `--user-data-dir=${userDataDir}`],
      env: childEnv,
    });

    // 隔离 OS 原生窗口副作用：拦截 shell.showItemInFolder / openPath / openExternal，
    // 防止 E2E 测试在宿主机桌面弹出访达（Finder）或浏览器窗口，同时记录调用参数供断言验证。
    await electronApp.evaluate(({ shell }) => {
      const calls: Array<{ fn: string; target: string }> = [];
      (globalThis as any).__xtractE2eShellCalls = calls;
      shell.showItemInFolder = (fullPath: string) => {
        calls.push({ fn: 'showItemInFolder', target: fullPath });
      };
      shell.openPath = async (fullPath: string) => {
        calls.push({ fn: 'openPath', target: fullPath });
        return '';
      };
      shell.openExternal = async (url: string) => {
        calls.push({ fn: 'openExternal', target: url });
      };
    });

    page = await electronApp.firstWindow();
    await page.waitForSelector('#feed-list-container', { timeout: 20_000 });
    await page.waitForSelector('#feed-list-container .feed-item', { timeout: 15_000 });
  });

  afterAll(async () => {
    if (electronApp) {
      try {
        await electronApp.close();
      } catch {
        // ignore close race
      }
    }
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      try {
        fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
      } catch {
        // ignore cleanup race on Windows file locks
      }
    }
  });

  it('Flow 1: boots real Electron without fallback banner, switches 5 data sources, filters content types & sorts via real SQLite', async () => {
    // 1. 真实 Electron Preload 已注入 window.xtractAPI，绝无「浏览器降级演示模式」横幅
    const hasNativeBridge = await page.evaluate(() => Boolean((window as any).xtractAPI));
    expect(hasNativeBridge).toBe(true);
    await expect(page.locator('#fallback-mode-banner').count()).resolves.toBe(0);

    // 2. 默认在「关注流」，应渲染预置的 3 条 following 推文
    await expect(page.locator('#feed-source-badge').textContent()).resolves.toContain('关注流');
    await expect(page.locator('#feed-list-container .feed-item').count()).resolves.toBe(3);

    // 3. 内容类型筛选：仅专栏 -> 1 条（Alice Arch）；仅长推 -> 1 条（Bob Builder）；仅短推 -> 1 条（Short Writer）
    await page.selectOption('#feed-type-select', 'article');
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length === 1
    );
    await expect(page.locator('#feed-list-container .feed-item').first().textContent()).resolves.toContain(
      'Alice Arch'
    );

    await page.selectOption('#feed-type-select', 'note');
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length === 1
    );
    await expect(page.locator('#feed-list-container .feed-item').first().textContent()).resolves.toContain(
      'Bob Builder'
    );

    await page.selectOption('#feed-type-select', 'short');
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length === 1
    );
    await expect(page.locator('#feed-list-container .feed-item').first().textContent()).resolves.toContain(
      'Short Writer'
    );

    // 恢复全部类型，校验四维排序：按点赞最多 -> Bob Builder (5400) 排第 1；按最新发布 -> Alice Arch (12-28) 排第 1
    await page.selectOption('#feed-type-select', 'all');
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length === 3
    );

    await page.selectOption('#feed-sort-select', 'likes');
    await page.waitForFunction(() =>
      document.querySelector('#feed-list-container .feed-item')?.textContent?.includes('Bob Builder')
    );

    await page.selectOption('#feed-sort-select', 'created_at');
    await page.waitForFunction(() =>
      document.querySelector('#feed-list-container .feed-item')?.textContent?.includes('Alice Arch')
    );

    // 4. 切换其余 4 个数据源验证真实 SQLite 隔离查询
    await page.click('#chip-source-recommended');
    await page.waitForFunction(() =>
      document.querySelector('#feed-list-container .feed-item')?.textContent?.includes('Rec Author')
    );
    await expect(page.locator('#feed-list-container .feed-item').count()).resolves.toBe(1);

    await page.click('#chip-source-user');
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length >= 1
    );

    await page.click('#chip-source-lists');
    await page.waitForFunction(() =>
      document.querySelector('#feed-list-container .feed-item')?.textContent?.includes('List Member')
    );

    await page.click('#chip-source-search');
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length === 6
    );

    // 切回关注流
    await page.click('#chip-source-following');
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length === 3
    );
  });

  it('Flow 2: renders Markdown detail and persists bookmark toggle into real SQLite', async () => {
    // 选中 Alice Arch 的专栏文章（300001）
    const aliceItem = page.locator('#feed-list-container .feed-item', { hasText: 'Alice Arch' });
    await aliceItem.click();
    await page.waitForFunction(() =>
      document.querySelector('#tweet-detail-text')?.textContent?.includes('Local-First Knowledge Architecture')
    );

    // 校验完整 CommonMark + GFM 渲染：表格 / 围栏代码块 / 嵌套列表 / 任务清单
    const detail = page.locator('#tweet-detail-text');
    await expect(detail.locator('.tweet-markdown-table-wrapper[role="region"] table.tweet-markdown-table').count()).resolves.toBe(1);
    await expect(detail.locator('table.tweet-markdown-table thead th[scope="col"]').count()).resolves.toBe(3);
    await expect(detail.locator('table.tweet-markdown-table tbody tr').count()).resolves.toBe(2);
    await expect(detail.textContent()).resolves.not.toContain('| :--- |');

    await expect(detail.locator('.tweet-markdown-code-block pre code').count()).resolves.toBe(1);
    await expect(detail.locator('.tweet-markdown-code-lang').textContent()).resolves.toBe('bash');
    await expect(detail.locator('.tweet-markdown-code-copy').textContent()).resolves.toBe('复制');
    await expect(detail.locator('.tweet-markdown-code-block pre code').textContent()).resolves.toContain(
      '1. pnpm dev:cli -- list -n 10 --json'
    );
    await expect(detail.locator('.tweet-markdown-code-block ol').count()).resolves.toBe(0);

    await expect(detail.locator('ul.tweet-markdown-list ul.tweet-markdown-list').count()).resolves.toBe(1);
    await expect(detail.locator('li.task-list-item input[type="checkbox"]').count()).resolves.toBe(2);

    // v0.2.4 F29: 详情区已去除重复的「📁 归档包」横幅与底部 4 列互动大卡片，保留顶部紧凑按钮与指标胶囊
    await expect(page.locator('#btn-reveal-local-file').isVisible()).resolves.toBe(true);
    await expect(page.locator('#btn-reveal-local-file').getAttribute('title')).resolves.toContain('300001');
    await expect(page.locator('#tweet-detail-stats').isVisible()).resolves.toBe(true);
    await expect(page.locator('#tweet-stat-likes').count()).resolves.toBe(0);
    await expect(page.locator('.studio-main', { hasText: '📁 归档包:' }).count()).resolves.toBe(0);

    // v0.2.4 F28: 先将右侧正文向下滚动，验证同篇收藏不回顶、切换到另一篇文章时自动回顶
    const scrolledTop = await page.evaluate(() => {
      const main = document.querySelector('.studio-main') as HTMLElement | null;
      if (!main) return -1;
      main.scrollTop = 260;
      return main.scrollTop;
    });
    expect(scrolledTop).toBeGreaterThanOrEqual(150);

    // 点击左侧当前文章的收藏星标（触发同一篇文章对象更新，且不触碰右侧滚动容器 -> 不应把滚动条重置回顶部）
    await aliceItem.locator('.tweet-bookmark-btn').click();
    await page.waitForFunction(() =>
      document.querySelector('#btn-toggle-bookmark')?.textContent?.includes('已收藏')
    );
    await expect(page.locator('#masthead-bookmark-count').textContent()).resolves.toBe('1');
    const scrollAfterBookmark = await page.evaluate(
      () => (document.querySelector('.studio-main') as HTMLElement | null)?.scrollTop ?? -1
    );
    expect(scrollAfterBookmark).toBeGreaterThanOrEqual(150);

    // 切换到左侧另一篇文章（Bob Builder / 300002）-> 右侧正文必须自动回到顶部 (scrollTop === 0)
    await page.locator('#feed-list-container .feed-item', { hasText: 'Bob Builder' }).click();
    await page.waitForFunction(() =>
      document.querySelector('#tweet-detail-text')?.textContent?.includes('protocol-level interception')
    );
    const scrollAfterSwitch = await page.evaluate(
      () => (document.querySelector('.studio-main') as HTMLElement | null)?.scrollTop ?? -1
    );
    expect(scrollAfterSwitch).toBe(0);

    // v0.2.4 F30: 侧边栏一键隐藏进入沉浸阅读（正文放宽至 860px）与展开恢复，以及拖拽调宽 + 双击复位
    await page.click('#btn-toggle-sidebar');
    await expect(page.locator('#feed-list-container').count()).resolves.toBe(0);
    await expect(page.locator('#sidebar-resizer').count()).resolves.toBe(0);
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('#tweet-detail-inner') as HTMLElement).maxWidth === '860px'
    );
    const collapsedStorage = await page.evaluate(() =>
      window.localStorage.getItem('xtract:studio:sidebarCollapsed')
    );
    expect(collapsedStorage).toBe('true');

    await page.click('#btn-toggle-sidebar');
    await page.waitForSelector('#feed-list-container');
    await expect(page.locator('#sidebar-resizer').isVisible()).resolves.toBe(true);
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('#tweet-detail-inner') as HTMLElement).maxWidth === '720px'
    );

    const resizerBox = await page.locator('#sidebar-resizer').boundingBox();
    expect(resizerBox).not.toBeNull();
    if (resizerBox) {
      const startX = resizerBox.x + resizerBox.width / 2;
      const startY = resizerBox.y + resizerBox.height / 2;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + 80, startY, { steps: 5 });
      await page.mouse.up();
    }
    const resizedWidth = await page.evaluate(() =>
      Number(window.localStorage.getItem('xtract:studio:sidebarWidth') || '0')
    );
    expect(resizedWidth).toBeGreaterThanOrEqual(440);
    expect(resizedWidth).toBeLessThanOrEqual(480);

    // 双击分隔线复位默认 380px
    await page.locator('#sidebar-resizer').dblclick();
    const resetWidth = await page.evaluate(() =>
      Number(window.localStorage.getItem('xtract:studio:sidebarWidth') || '0')
    );
    expect(resetWidth).toBe(380);

    // 点击右上角全局「★ 收藏」进入专属收藏视图
    await page.click('#btn-masthead-bookmarks');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('#feed-list-container .feed-item').length === 1 &&
        Boolean(document.querySelector('#feed-list-container .feed-item')?.textContent?.includes('Alice Arch'))
    );

    // 直接只读打开真实 SQLite 校验持久化落盘
    const db = new Database(dbPath, { readonly: true });
    try {
      const row = db
        .prepare('SELECT is_bookmarked, bookmarked_at FROM tweets WHERE tweet_id = ?')
        .get('300001') as { is_bookmarked: number; bookmarked_at: string | null } | undefined;
      expect(row?.is_bookmarked).toBe(1);
      expect(typeof row?.bookmarked_at).toBe('string');
      expect((row?.bookmarked_at || '').length).toBeGreaterThan(0);
    } finally {
      db.close();
    }

    // 退出收藏视图回到关注流
    await page.click('#btn-masthead-bookmarks');
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length === 3
    );
  });

  it('Flow 3: Settings drawer reads & persists real config.env including retained LLM config', async () => {
    await page.click('#btn-masthead-settings');
    await page.waitForSelector('#settings-drawer');

    try {
      // 等待真实 IPC getConfig() 完成回填，验证存储路径指向隔离临时目录且保留的 LLM 配置存在
      await page.waitForFunction(
        (expectedRoot) =>
          (document.querySelector('#storage-root-input') as HTMLInputElement | null)?.value === expectedRoot,
        tmpRoot
      );
      await expect(page.locator('#input-model-name').isVisible()).resolves.toBe(true);
      await expect(page.locator('#content-type-article').getAttribute('aria-pressed')).resolves.toBe('true');
      await expect(page.locator('#content-type-note').getAttribute('aria-pressed')).resolves.toBe('false');

      // 勾选「长推文」内容类型（article -> article,note）
      await page.click('#content-type-note');
      await expect(page.locator('#content-type-note').getAttribute('aria-pressed')).resolves.toBe('true');

      // 开启「导出归档时自动下载视频」开关
      await page.locator('label.switch:has(#auto-download-videos-toggle)').click();
      await expect(page.locator('#auto-download-videos-toggle').isChecked()).resolves.toBe(true);

      // 点击底部「保存」按钮，SettingsDrawer 持久化完成后会自动关闭抽屉
      const saveBtn = page.locator('#settings-drawer button.cta-button').last();
      await saveBtn.click();
      await page.waitForSelector('#settings-drawer', { state: 'detached' });

      // 校验隔离目录下的真实 config.env 已写入
      const configEnvPath = path.join(tmpRoot, 'config.env');
      expect(fs.existsSync(configEnvPath)).toBe(true);
      const envContent = fs.readFileSync(configEnvPath, 'utf-8');
      expect(envContent).toContain('FETCH_CONTENT_TYPES=article,note');
      expect(envContent).toContain('AUTO_DOWNLOAD_VIDEOS=true');

      // 重开设置抽屉验证回显一致
      await page.click('#btn-masthead-settings');
      await page.waitForSelector('#settings-drawer');
      await page.waitForFunction(
        () => document.querySelector('#content-type-note')?.getAttribute('aria-pressed') === 'true'
      );
      await expect(page.locator('#auto-download-videos-toggle').isChecked()).resolves.toBe(true);

      // 恢复自动下载视频为关闭并保存，避免影响后续离线导出测试
      await page.locator('label.switch:has(#auto-download-videos-toggle)').click();
      await saveBtn.click();
      await page.waitForSelector('#settings-drawer', { state: 'detached' });
    } finally {
      if ((await page.locator('#settings-drawer').count()) > 0) {
        await page.locator('#settings-drawer button.secondary-button', { hasText: '取消' }).click();
        await page.waitForSelector('#settings-drawer', { state: 'detached' });
      }
    }
  });

  it('Flow 4: executes real batch export IPC (merged & separate) and verifies real files on disk', async () => {
    // 仅针对阻塞无头执行的 OS 原生文件选择窗注入返回临时目录，IPC 与落盘全走真实主进程代码
    await electronApp.evaluate(({ dialog }, targetPath) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [targetPath],
      });
    }, exportDir);

    // 勾选前 2 条完整推文（Alice Arch 300001 & Bob Builder 300002）
    const aliceCheck = page
      .locator('#feed-list-container .feed-item', { hasText: 'Alice Arch' })
      .locator('input.tweet-check');
    const bobCheck = page
      .locator('#feed-list-container .feed-item', { hasText: 'Bob Builder' })
      .locator('input.tweet-check');
    await aliceCheck.click();
    await bobCheck.click();
    await page.waitForSelector('#selbar');

    // 1. 测试 merged 合并导出
    await page.click('#btn-batch-export');
    await page.waitForSelector('#batch-export-dialog');
    await page.click('#btn-select-export-dir');
    await page.waitForFunction(
      (expected) =>
        (document.querySelector('#export-target-dir-input') as HTMLInputElement | null)?.value === expected,
      exportDir
    );
    await page.click('#export-mode-merged');
    await page.click('#btn-confirm-batch-export');
    await page.waitForSelector('#batch-export-dialog', { state: 'detached', timeout: 15_000 });

    const mergedDirs = fs
      .readdirSync(exportDir)
      .filter((name) => name.startsWith('xtract_export_'));
    expect(mergedDirs.length).toBeGreaterThanOrEqual(1);
    const mergedMdPath = path.join(exportDir, mergedDirs[0], 'index.md');
    expect(fs.existsSync(mergedMdPath)).toBe(true);
    const mergedMd = fs.readFileSync(mergedMdPath, 'utf-8');
    expect(mergedMd).toContain('Local-First Knowledge Architecture');
    expect(mergedMd).toContain('protocol-level interception');

    // 2. 测试 separate 独立目录导出
    await aliceCheck.click();
    await bobCheck.click();
    await page.waitForSelector('#selbar');
    await page.click('#btn-batch-export');
    await page.waitForSelector('#batch-export-dialog');
    await page.click('#export-mode-separate');
    await page.click('#btn-confirm-batch-export');
    await page.waitForSelector('#batch-export-dialog', { state: 'detached', timeout: 15_000 });

    const sepA = path.join(exportDir, 'alice_arch_300001', 'index.md');
    const sepB = path.join(exportDir, 'bob_builder_300002', 'index.md');
    expect(fs.existsSync(sepA)).toBe(true);
    expect(fs.existsSync(sepB)).toBe(true);
    expect(fs.readFileSync(sepA, 'utf-8')).toContain('Local-First Knowledge Architecture');
    expect(fs.readFileSync(sepB, 'utf-8')).toContain('protocol-level interception');
  });

  it('Flow 5: cascade delete removes real SQLite row and local Page Bundle directory while keeping bookmarked tweet intact', async () => {
    const bundleDir = path.join(articlesDir, 'short_writer', '300003');
    expect(fs.existsSync(path.join(bundleDir, 'index.md'))).toBe(true);

    // 选中 Short Writer（300003）并点击详情栏「删除」
    const shortItem = page.locator('#feed-list-container .feed-item', { hasText: 'Short Writer' });
    await shortItem.click();
    await page.waitForFunction(() =>
      document.querySelector('#tweet-detail-text')?.textContent?.includes('cascade delete verification')
    );

    await page.locator('button.secondary-button', { hasText: '删除' }).click();
    await page.waitForSelector('#delete-dialog');
    await page.locator('#delete-dialog button.cta-button', { hasText: '删除' }).click();
    await page.waitForSelector('#delete-dialog', { state: 'detached' });

    // UI 列表中 Short Writer 消失（关注流剩余 2 条）
    await page.waitForFunction(
      () => document.querySelectorAll('#feed-list-container .feed-item').length === 2
    );

    // 直接校验真实 SQLite 记录已删，且本地 Page Bundle 目录已被物理清除
    const db = new Database(dbPath, { readonly: true });
    try {
      const deletedRow = db.prepare('SELECT tweet_id FROM tweets WHERE tweet_id = ?').get('300003');
      expect(deletedRow).toBeUndefined();

      // 已收藏的 300001 依然完好且保持收藏态
      const keptRow = db
        .prepare('SELECT tweet_id, is_bookmarked FROM tweets WHERE tweet_id = ?')
        .get('300001') as { tweet_id: string; is_bookmarked: number } | undefined;
      expect(keptRow?.tweet_id).toBe('300001');
      expect(keptRow?.is_bookmarked).toBe(1);
    } finally {
      db.close();
    }

    expect(fs.existsSync(bundleDir)).toBe(false);
    await expect(page.locator('#masthead-bookmark-count').textContent()).resolves.toBe('1');
  });
});
