/**
 * README 截图生成器：启动真实 Vite + Chrome（注入与 E2E 相同结构的 mock IPC 桥），
 * 对工作台核心场景截图到 docs/assets/。UI 改版后重跑即可刷新截图。
 *
 * 用法：pnpm exec tsx scripts/capture-shots.ts
 */
import { createServer, type ViteDevServer } from 'vite';
import { chromium, type Page } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const OUT_DIR = path.join(projectRoot, 'docs/assets');
const PORT = 5199;
const PKG_VERSION: string = JSON.parse(
  fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8')
).version;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MOCK_TWEETS = [
  {
    tweet_id: '2133765101400601028',
    author_name: 'Andrej Karpathy',
    author_username: 'karpathy',
    text: [
      '# 推理模型预算控制：静态配额、动态裁剪与本地归档实践',
      '',
      '显式思维链让模型在代码与复杂分析任务上跨越式提升，但推理预算需要精细治理。下表对比三种主流策略在工程落地中的表现：',
      '',
      '| 策略类型 | 精度保持 | 成本节省 | 适用场景 |',
      '| :--- | :---: | ---: | :--- |',
      '| **静态配额** | 98.8% | -43% | 批处理与常规长文归纳 |',
      '| **动态裁剪** | `99.4%` | -56% | 混合难度实时问答 |',
      '| **自我验证回路** | 100.0% | -18% | 高可靠代码审查与数学推演 |',
      '',
      '## 本地快速验证命令',
      '',
      '```bash',
      'xtract fetch --following -n 20',
      'xtract export --bookmarked --mode merged -o ~/Obsidian/Xtract',
      '```',
      '',
      '- 工程落地三步法',
      '  - 先沉淀高信噪比本地知识库（SQLite + Page Bundle）',
      '  - 再按需导出至 Obsidian / NotebookLM 复盘',
    ].join('\n'),
    created_at: new Date(Date.now() - 3600 * 1000).toISOString(),
    like_count: 3420,
    retweet_count: 890,
    reply_count: 146,
    view_count: 184500,
    is_article: true,
    is_bookmarked: true,
    source_type: 'following',
  },
  {
    tweet_id: '2002',
    author_name: 'Dotey',
    author_username: 'dotey',
    text: 'AI Agent 的 2026：从对话到自主执行，工作流编排正在成为新的操作系统。真正的护城河不是模型本身，而是领域数据的飞轮。',
    created_at: new Date(Date.now() - 7200 * 1000).toISOString(),
    like_count: 1250,
    retweet_count: 340,
    reply_count: 58,
    view_count: 68200,
    is_note_tweet: true,
    source_type: 'following',
  },
  {
    tweet_id: '2003',
    author_name: 'Swyx',
    author_username: 'swyx',
    text: 'The transition from pre-training heavy AI models to test-time reasoning compute is fundamentally changing developer ergonomics.',
    created_at: new Date(Date.now() - 10800 * 1000).toISOString(),
    like_count: 980,
    retweet_count: 210,
    reply_count: 32,
    view_count: 49300,
    is_article: true,
    source_type: 'following',
  },
  {
    tweet_id: '2004',
    author_name: 'Sam Altman',
    author_username: 'sama',
    text: 'excited for what comes next. the compute curves look unlike anything else in the economy.',
    created_at: new Date(Date.now() - 14400 * 1000).toISOString(),
    like_count: 8600,
    retweet_count: 1420,
    reply_count: 512,
    view_count: 920000,
    source_type: 'following',
  },
  {
    tweet_id: '2005',
    author_name: 'Gabor Celle',
    author_username: 'gaborcselle',
    text: 'A clean desktop tool with zero API keys required (access to your own data, local first) is a rare thing. Ship more of those.',
    created_at: new Date(Date.now() - 18000 * 1000).toISOString(),
    like_count: 640,
    retweet_count: 95,
    reply_count: 24,
    view_count: 31800,
    is_bookmarked: true,
    source_type: 'following',
  },
  {
    tweet_id: '2006',
    author_name: 'Lenny Rachitsky',
    author_username: 'lennysan',
    text: 'The best AI products of 2026 share one trait: they remove a step, not add a feature.',
    created_at: new Date(Date.now() - 21600 * 1000).toISOString(),
    like_count: 2100,
    retweet_count: 480,
    reply_count: 91,
    view_count: 142000,
    is_note_tweet: true,
    source_type: 'following',
  },
];

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server: ViteDevServer = await createServer({
    server: { port: PORT, host: '127.0.0.1' },
  });
  await server.listen();

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 850 },
    deviceScaleFactor: 2,
  });
  const page: Page = await context.newPage();

  // mock IPC 桥：结构与 src/preload/index.ts 的 XtractAPI 对齐。
  // 必须用纯 JS 字符串而非 TS 函数：tsx/esbuild 会向转译后的函数注入 __name helper，
  // 该 helper 在浏览器 initScript 上下文不存在，会导致桥脚本 ReferenceError 静默失效。
  const bridgeScript = `
    const tweets = ${JSON.stringify(MOCK_TWEETS)};
    (window).xtractAPI = {
      listTweets: async (opts) => {
        if (opts && opts.bookmarkedOnly) return tweets.filter((t) => t.is_bookmarked);
        return tweets;
      },
      countTweets: async (opts) => {
        if (opts && opts.bookmarkedOnly) return tweets.filter((t) => t.is_bookmarked).length;
        return tweets.length;
      },
      viewTweet: async (id) => {
        const found = tweets.find((t) => t.tweet_id === id) || tweets[0];
        return { tweet: found, exportPath: 'articles/' + found.author_username + '/' + found.tweet_id + '/index.md' };
      },
      setTweetsBookmark: async (ids, bookmarked) => {
        for (const t of tweets) {
          if (ids.includes(t.tweet_id)) t.is_bookmarked = bookmarked;
        }
        return { updatedCount: ids.length, bookmarkedCount: tweets.filter((t) => t.is_bookmarked).length };
      },
      fetchFollowing: async () => ({ fetched: 0, inserted: 0, skipped: 0 }),
      fetchRecommended: async () => ({ fetched: 0, inserted: 0, skipped: 0 }),
      fetchUser: async () => ({ fetched: 0, inserted: 0, skipped: 0 }),
      fetchList: async () => ({ fetched: 0, inserted: 0, skipped: 0 }),
      searchTweets: async () => ({ fetched: 0, inserted: 0, skipped: 0 }),
      getUserLists: async () => [{ id: '2100985900734062922', name: 'AI 与自媒体', member_count: 6 }],
      saveUserList: async () => ({ success: true }),
      getVideoStatus: async () => ({}),
      getConfig: async () => ({
        appVersion: ${JSON.stringify(PKG_VERSION)},
        httpProxy: 'http://127.0.0.1:8118',
        llmProvider: 'qwen-token-plan',
        llmAuthMode: 'api_key',
        llmModel: 'qwen3.8-flash',
        reasoningEnabled: true,
        reasoningEffort: 'high',
        hasXCredentials: true,
        xAuthTokenMasked: 'a91f••••••7c02',
        xCt0Masked: 'e48b••••••11d9',
        fetchContentTypes: ['article', 'note'],
        onlyLongTweets: true,
        fetchAuthorReplies: false,
        autoDownloadVideos: false,
        storageRoot: '~/Documents/Xtract',
        dataDir: '~/Documents/Xtract/data',
        articlesDir: '~/Documents/Xtract/articles',
        configEnvPath: '~/Documents/Xtract/config.env',
      }),
      updateConfig: async () => ({ success: true, config: {} }),
      checkAuth: async () => ({ isValid: true, screenName: 'dev', name: 'Developer' }),
      createCliShortcut: async () => ({ ok: true, pathFixed: true, message: '' }),
      openExternal: async () => ({ success: true }),
      showItemInFolder: async () => ({ success: true }),
      openPath: async () => ({ success: true }),
      selectDirectory: async () => null,
      onStreamEvent: () => () => {},
    };
  `;
  await page.addInitScript(bridgeScript);

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await sleep(1000);

  // 场景 1：v0.2.4 情报工作台全景（可折叠/可调宽侧栏 + 精简详情区 + GFM 表格与围栏代码块）
  await page.locator('.feed-item').first().click();
  await sleep(800);
  await page.screenshot({ path: path.join(OUT_DIR, 'workbench.png') });
  console.log('✓ workbench.png');

  // 场景 2：设置中心抽屉（X 账号 / 内容类型多选 / 模型服务 / 命令行快捷方式）
  await page.locator('#btn-masthead-settings').click();
  await sleep(700);
  await page.screenshot({ path: path.join(OUT_DIR, 'settings.png') });
  console.log('✓ settings.png');

  await browser.close();
  await server.close();
  console.log(`🎉 截图完成 (v${PKG_VERSION}) → ${OUT_DIR}`);
}

main().catch((err) => {
  console.error('💥', err?.message || err);
  process.exit(1);
});
