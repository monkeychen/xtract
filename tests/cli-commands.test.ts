import { describe, it, expect, vi, beforeEach } from 'vitest';
import { executeCli, type CliDependencies } from '../src/main/cli/index.js';
import type { Tweet } from '../src/main/types.js';

function createMockDeps() {
  let stdout = '';
  let stderr = '';
  const sampleTweet: Tweet = {
    tweet_id: '2136794692255703393',
    author_name: 'Rena',
    author_username: 'renagonzaga',
    text: '# 公众号 100W 收益实操全公开\n\n' + '正文内容详情。'.repeat(80),
    created_at: '2026-12-26T10:00:00.000Z',
    like_count: 200,
    retweet_count: 50,
    reply_count: 10,
    view_count: 5000,
    is_article: true,
    is_bookmarked: true,
    bookmarked_at: '2026-12-27T08:00:00.000Z',
  };

  const storage = {
    queryTweets: vi.fn(() => [sampleTweet]),
    getTweetById: vi.fn((id: string) => (id === sampleTweet.tweet_id ? sampleTweet : null)),
    getThreadTweets: vi.fn(() => [sampleTweet]),
    resolveLocalMarkdownPath: vi.fn(() => '/tmp/articles/renagonzaga/2136794692255703393/index.md'),
    exportSingleTweetMarkdown: vi.fn(async () => ({
      filePath: '/tmp/articles/renagonzaga/2136794692255703393/index.md',
      downloadedImagesCount: 2,
      downloadedVideosCount: 0,
      downloadedVideos: [] as string[],
    })),
    setTweetsBookmarked: vi.fn((ids: string[], bookmarked: boolean) => ({
      updatedCount: ids.length,
      bookmarkedCount: bookmarked ? ids.length : 0,
    })),
    deleteTweets: vi.fn(async (filter: { dryRun?: boolean }) => ({
      matchedCount: 2,
      deletedCount: filter.dryRun ? 0 : 2,
      deletedDirs: ['/tmp/a'],
      deletedFiles: [],
      dryRun: Boolean(filter.dryRun),
    })),
  };

  const client = {
    verifyAuth: vi.fn(async () => ({
      id: '1001',
      name: 'Demo User',
      screen_name: 'demo_user',
    })),
  };

  const pipeline = {
    fetchAndStore: vi.fn(async () => [10, 6, 4] as [number, number, number]),
    fetchRecommendedAndStore: vi.fn(async () => [8, 5, 3] as [number, number, number]),
    fetchUserAndStore: vi.fn(async () => ({
      tweets: [sampleTweet],
      fetched: 1,
      inserted: 1,
      skipped: 0,
    })),
    fetchListAndStore: vi.fn(async () => ({
      tweets: [sampleTweet],
      fetched: 1,
      inserted: 1,
      skipped: 0,
    })),
    fetchSearchAndStore: vi.fn(async () => ({
      tweets: [sampleTweet],
      fetched: 1,
      inserted: 1,
      skipped: 0,
    })),
    fetchTweetAndStore: vi.fn(async () => [sampleTweet]),
    exportTweetsByIds: vi.fn(async (ids: string[]) => ({
      exported: ids.map((id) => ({
        tweetId: id,
        filePath: `/tmp/dl/${id}/index.md`,
        downloadedImagesCount: 1,
        downloadedVideos: [],
      })),
      failed: [] as Array<{ tweetId: string; error: string }>,
    })),
    exportSelectedTweets: vi.fn(async (req: { mode: string; targetDir: string; tweetIds: string[] }) => ({
      mode: req.mode,
      outputPath: req.mode === 'merged' ? `${req.targetDir}/xtract_export_2026` : req.targetDir,
      exportedCount: req.tweetIds.length,
      failed: [],
      downloadedImagesCount: 2,
      downloadedVideosCount: 0,
    })),
  };

  const deps: CliDependencies = {
    version: '0.2.0',
    cmdHint: 'xtract',
    defaultArticlesDir: '/tmp/articles',
    defaultDownloadVideos: false,
    defaultFetchAuthorReplies: false,
    createRuntime: () => ({
      storage: storage as any,
      client: client as any,
      pipeline: pipeline as any,
    }),
    writeStdout: (text: string) => {
      stdout += text;
    },
    writeStderr: (text: string) => {
      stderr += text;
    },
    confirmPrompt: vi.fn(async () => true),
  };

  return {
    deps,
    storage,
    client,
    pipeline,
    sampleTweet,
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

describe('v0.2.0 CLI 8 命令单元测试 (executeCli)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('AC15.1: --help 仅展示 8 个一级动词且不含旧版扁平 flag / trends / report', async () => {
    const ctx = createMockDeps();
    const code = await executeCli(['--help'], ctx.deps);
    expect(code).toBe(0);
    const out = ctx.getStdout();
    for (const cmd of ['auth', 'fetch', 'view', 'download', 'export', 'list', 'bookmark', 'delete']) {
      expect(out).toContain(cmd);
    }
    expect(out).not.toContain('--fetch-only');
    expect(out).not.toContain('--trends');
    expect(out).not.toContain('--report-only');
  });

  it('AC15.1 / AC15.2: 旧版扁平 flag 或未知命令直接 exit 1，加 --json 输出统一错误信封', async () => {
    const ctx1 = createMockDeps();
    const code1 = await executeCli(['--list', '--json'], ctx1.deps);
    expect(code1).toBe(1);
    const parsed1 = JSON.parse(ctx1.getStdout());
    expect(parsed1.ok).toBe(false);
    expect(typeof parsed1.error).toBe('string');

    const ctx2 = createMockDeps();
    const code2 = await executeCli(['trends', '--json'], ctx2.deps);
    expect(code2).toBe(1);
    expect(JSON.parse(ctx2.getStdout()).ok).toBe(false);
  });

  it('AC16.1: auth --json 返回统一信封', async () => {
    const ctx = createMockDeps();
    const code = await executeCli(['auth', '--json'], ctx.deps);
    expect(code).toBe(0);
    expect(JSON.parse(ctx.getStdout())).toEqual({
      ok: true,
      data: {
        authenticated: true,
        id: '1001',
        name: 'Demo User',
        screen_name: 'demo_user',
      },
    });
  });

  it('AC17.1: fetch 未指定来源或传多个互斥来源立即报错', async () => {
    const ctx1 = createMockDeps();
    expect(await executeCli(['fetch', '--json'], ctx1.deps)).toBe(1);
    expect(JSON.parse(ctx1.getStdout()).ok).toBe(false);
    expect(JSON.parse(ctx1.getStdout()).error).toContain('--following');

    const ctx2 = createMockDeps();
    expect(await executeCli(['fetch', '--following', '--recommended', '--json'], ctx2.deps)).toBe(1);
    expect(JSON.parse(ctx2.getStdout()).ok).toBe(false);
    expect(JSON.parse(ctx2.getStdout()).error).toContain('互斥');
  });

  it('AC17.2: fetch 5 个来源分别路由至对应 Pipeline 方法并返回统一信封', async () => {
    const ctx1 = createMockDeps();
    expect(await executeCli(['fetch', '--following', '-n', '30', '--pages', '2', '--json'], ctx1.deps)).toBe(0);
    expect(ctx1.pipeline.fetchAndStore).toHaveBeenCalledWith({ maxPages: 2, limit: 30, timeout: undefined });
    expect(JSON.parse(ctx1.getStdout())).toEqual({
      ok: true,
      data: { source: 'following', fetched: 10, inserted: 6, skipped: 4 },
    });

    const ctx2 = createMockDeps();
    expect(await executeCli(['fetch', '--recommended', '--all-tweets', '--json'], ctx2.deps)).toBe(0);
    expect(ctx2.pipeline.fetchRecommendedAndStore).toHaveBeenCalled();
    expect(JSON.parse(ctx2.getStdout()).data.source).toBe('recommended');

    const ctx3 = createMockDeps();
    expect(await executeCli(['fetch', '--user', 'elonmusk', '-n', '15', '--json'], ctx3.deps)).toBe(0);
    expect(ctx3.pipeline.fetchUserAndStore).toHaveBeenCalledWith('elonmusk', 15, undefined);
    expect(JSON.parse(ctx3.getStdout()).data.source).toBe('user');

    const ctx4 = createMockDeps();
    expect(await executeCli(['fetch', '--list', '1903106960452620743', '--json'], ctx4.deps)).toBe(0);
    expect(ctx4.pipeline.fetchListAndStore).toHaveBeenCalledWith('1903106960452620743', 20, undefined);

    const ctx5 = createMockDeps();
    expect(
      await executeCli(
        ['fetch', '--search', 'Claude Agent', '--sort', 'top', '--min-likes', '50', '--json'],
        ctx5.deps
      )
    ).toBe(0);
    expect(ctx5.pipeline.fetchSearchAndStore).toHaveBeenCalledWith(
      'Claude Agent',
      expect.objectContaining({ searchType: 'top', minLikes: 50, limit: 20 })
    );
  });

  it('AC18.1 / AC18.3: view 默认保存本地且不下载视频/追评，支持 -o / --no-save / --videos / --replies', async () => {
    // 默认保存，视频和回复均关闭
    const ctx1 = createMockDeps();
    expect(await executeCli(['view', '2136794692255703393', '--json'], ctx1.deps)).toBe(0);
    expect(ctx1.storage.exportSingleTweetMarkdown).toHaveBeenCalledWith(
      '2136794692255703393',
      expect.objectContaining({
        outputPath: undefined,
        downloadImages: true,
        downloadVideos: false,
        fetchAuthorReplies: false,
      })
    );
    const body1 = JSON.parse(ctx1.getStdout());
    expect(body1.ok).toBe(true);
    expect(body1.data.saved_path).toContain('index.md');
    expect(body1.data.downloaded_images).toBe(2);
    expect(body1.data.stale).toBe(false);
    expect(body1.data.sync_error).toBeNull();

    // 显式 --no-save
    const ctx2 = createMockDeps();
    expect(await executeCli(['view', '2136794692255703393', '--no-save', '--json'], ctx2.deps)).toBe(0);
    expect(ctx2.storage.exportSingleTweetMarkdown).not.toHaveBeenCalled();
    expect(JSON.parse(ctx2.getStdout()).data.saved_path).toBeNull();

    // 显式 -o + --videos + --replies
    const ctx3 = createMockDeps();
    expect(
      await executeCli(
        ['view', '2136794692255703393', '-o', '/tmp/notes/a.md', '--videos', '--replies', '--json'],
        ctx3.deps
      )
    ).toBe(0);
    expect(ctx3.storage.exportSingleTweetMarkdown).toHaveBeenCalledWith(
      '2136794692255703393',
      expect.objectContaining({
        outputPath: '/tmp/notes/a.md',
        downloadVideos: true,
        fetchAuthorReplies: true,
      })
    );
  });

  it('AC24.1: view 在线补抓覆盖 4 种路径（无需补抓 / 补抓成功 / 降级返回旧缓存显式 stale+sync_error / 本地缺失彻底失败）', async () => {
    // 1. 本地已有不完整专栏预览，在线补抓成功 -> stale: false, sync_error: null
    const ctxSuccess = createMockDeps();
    const previewTweet = {
      tweet_id: '2136794692255703393',
      author_name: 'Alice',
      author_username: 'alice',
      text: 'Short preview https://x.com/i/article/123',
      is_article: true,
      created_at: '2026-12-28T00:00:00.000Z',
      like_count: 100,
      retweet_count: 20,
    };
    const fullTweet = { ...previewTweet, text: '# Full Article\n' + 'A'.repeat(600) };
    ctxSuccess.storage.getTweetById
      .mockReturnValueOnce(previewTweet)
      .mockReturnValueOnce(fullTweet);
    expect(await executeCli(['view', '2136794692255703393', '--no-save', '--json'], ctxSuccess.deps)).toBe(0);
    const bodySuccess = JSON.parse(ctxSuccess.getStdout());
    expect(bodySuccess.ok).toBe(true);
    expect(bodySuccess.data.stale).toBe(false);
    expect(bodySuccess.data.sync_error).toBeNull();
    expect(bodySuccess.data.tweet.text).toContain('# Full Article');

    // 2. 本地已有不完整预览，在线补抓失败 -> 降级返回旧缓存，但显式标明 stale: true + sync_error
    const ctxStaleJson = createMockDeps();
    ctxStaleJson.storage.getTweetById.mockReturnValue(previewTweet);
    ctxStaleJson.pipeline.fetchTweetAndStore.mockRejectedValueOnce(new Error('HTTP 429 rate limited'));
    expect(await executeCli(['view', '2136794692255703393', '--no-save', '--json'], ctxStaleJson.deps)).toBe(0);
    const bodyStale = JSON.parse(ctxStaleJson.getStdout());
    expect(bodyStale.ok).toBe(true);
    expect(bodyStale.data.stale).toBe(true);
    expect(bodyStale.data.sync_error).toContain('HTTP 429 rate limited');
    expect(ctxStaleJson.getStderr()).toContain('HTTP 429 rate limited');

    // 3. 文本模式降级 -> stderr 明确提示当前展示为本地缓存
    const ctxStaleText = createMockDeps();
    ctxStaleText.storage.getTweetById.mockReturnValue(previewTweet);
    ctxStaleText.pipeline.fetchTweetAndStore.mockRejectedValueOnce(new Error('network timeout'));
    expect(await executeCli(['view', '2136794692255703393', '--no-save'], ctxStaleText.deps)).toBe(0);
    expect(ctxStaleText.getStderr()).toContain('本地缓存');
    expect(ctxStaleText.getStderr()).toContain('network timeout');

    // 4. 本地无记录且在线抓取失败 -> exit 1 + ok: false
    const ctxMissFail = createMockDeps();
    ctxMissFail.storage.getTweetById.mockReturnValue(null);
    ctxMissFail.pipeline.fetchTweetAndStore.mockRejectedValueOnce(new Error('404 Not Found'));
    expect(await executeCli(['view', '2136794692255703393', '--no-save', '--json'], ctxMissFail.deps)).toBe(1);
    const bodyFail = JSON.parse(ctxMissFail.getStdout());
    expect(bodyFail.ok).toBe(false);
    expect(bodyFail.error).toContain('404 Not Found');
  });

  it('AC19.1: download 支持批量 ID/URL 与 -o 目录，拒绝多篇传 .md 文件，全败 exit 1', async () => {
    const ctx1 = createMockDeps();
    expect(
      await executeCli(
        ['download', '100001,https://x.com/u/status/100002', '-o', '/tmp/my_dl', '--videos', '--json'],
        ctx1.deps
      )
    ).toBe(0);
    expect(ctx1.pipeline.exportTweetsByIds).toHaveBeenCalledWith(
      ['100001', '100002'],
      expect.objectContaining({ outputDir: '/tmp/my_dl', downloadVideos: true, fetchAuthorReplies: false })
    );
    const out1 = JSON.parse(ctx1.getStdout());
    expect(out1.ok).toBe(true);
    expect(out1.data.downloaded).toHaveLength(2);

    // 多篇传入 .md 单文件路径应报错
    const ctx2 = createMockDeps();
    expect(await executeCli(['download', '100001', '100002', '-o', '/tmp/single.md', '--json'], ctx2.deps)).toBe(1);
    expect(JSON.parse(ctx2.getStdout()).ok).toBe(false);

    // 全部失败 exit 1 且 ok: false
    const ctx3 = createMockDeps();
    ctx3.pipeline.exportTweetsByIds.mockResolvedValueOnce({
      exported: [],
      failed: [{ tweetId: '100001', error: '404 Not Found' }],
    });
    expect(await executeCli(['download', '100001', '--json'], ctx3.deps)).toBe(1);
    const out3 = JSON.parse(ctx3.getStdout());
    expect(out3.ok).toBe(false);
    expect(out3.data.failed).toHaveLength(1);
  });

  it('AC20.1 / AC20.2: export 校验 ID 与筛选条件互斥、禁止无条件导出、支持 separate/merged 双模式', async () => {
    // 既不传 ID 也不传任何筛选条件 -> 报错
    const ctxEmpty = createMockDeps();
    expect(await executeCli(['export', '--json'], ctxEmpty.deps)).toBe(1);
    expect(JSON.parse(ctxEmpty.getStdout()).ok).toBe(false);

    // 同时传 ID 和 --bookmarked -> 互斥报错
    const ctxConflict = createMockDeps();
    expect(await executeCli(['export', '100001', '--bookmarked', '--json'], ctxConflict.deps)).toBe(1);
    expect(JSON.parse(ctxConflict.getStdout()).ok).toBe(false);

    // 按 --bookmarked + merged 导出到指定目录
    const ctxMerged = createMockDeps();
    expect(
      await executeCli(
        ['export', '--bookmarked', '--mode', 'merged', '-o', '/tmp/obsidian', '--json'],
        ctxMerged.deps
      )
    ).toBe(0);
    expect(ctxMerged.storage.queryTweets).toHaveBeenCalledWith(
      expect.objectContaining({ bookmarkedOnly: true, sortBy: 'bookmarked_at' })
    );
    expect(ctxMerged.pipeline.exportSelectedTweets).toHaveBeenCalledWith(
      expect.objectContaining({
        tweetIds: ['2136794692255703393'],
        targetDir: '/tmp/obsidian',
        mode: 'merged',
        downloadVideos: false,
        fetchAuthorReplies: false,
      })
    );
    const resMerged = JSON.parse(ctxMerged.getStdout());
    expect(resMerged.ok).toBe(true);
    expect(resMerged.data.mode).toBe('merged');
    expect(resMerged.data.exported_count).toBe(1);
  });

  it('AC21.1: list --bookmarked --brief --json 返回统一信封和精简 6 字段', async () => {
    const ctx = createMockDeps();
    expect(await executeCli(['list', '--bookmarked', '--brief', '-n', '50', '--json'], ctx.deps)).toBe(0);
    expect(ctx.storage.queryTweets).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 50, bookmarkedOnly: true, sortBy: 'bookmarked_at' })
    );
    const parsed = JSON.parse(ctx.getStdout());
    expect(parsed).toEqual({
      ok: true,
      data: [
        {
          tweet_id: '2136794692255703393',
          title: '公众号 100W 收益实操全公开',
          author_username: 'renagonzaga',
          url: 'https://x.com/renagonzaga/status/2136794692255703393',
          bookmarked_at: '2026-12-27T08:00:00.000Z',
          local_markdown_path: '/tmp/articles/renagonzaga/2136794692255703393/index.md',
        },
      ],
    });
  });

  it('AC21.2: bookmark 支持收藏与 --remove 取消收藏', async () => {
    const ctx1 = createMockDeps();
    expect(await executeCli(['bookmark', '100001', 'https://x.com/a/status/100002', '--json'], ctx1.deps)).toBe(0);
    expect(ctx1.storage.setTweetsBookmarked).toHaveBeenCalledWith(['100001', '100002'], true);
    expect(JSON.parse(ctx1.getStdout())).toEqual({
      ok: true,
      data: { action: 'add', updated_count: 2, bookmarked_count: 2 },
    });

    const ctx2 = createMockDeps();
    expect(await executeCli(['bookmark', '100001', '--remove', '--json'], ctx2.deps)).toBe(0);
    expect(ctx2.storage.setTweetsBookmarked).toHaveBeenCalledWith(['100001'], false);
    expect(JSON.parse(ctx2.getStdout()).data.action).toBe('remove');
  });

  it('AC22.1: delete 禁止无条件清空，支持 --dry-run 与 -y 并返回统一信封', async () => {
    const ctxEmpty = createMockDeps();
    expect(await executeCli(['delete', '--json'], ctxEmpty.deps)).toBe(1);
    expect(JSON.parse(ctxEmpty.getStdout()).ok).toBe(false);

    const ctxDry = createMockDeps();
    expect(await executeCli(['delete', '--older-than', '30d', '--only-short', '--dry-run', '--json'], ctxDry.deps)).toBe(0);
    expect(JSON.parse(ctxDry.getStdout())).toEqual({
      ok: true,
      data: {
        matched_count: 2,
        deleted_count: 0,
        deleted_dirs: ['/tmp/a'],
        deleted_files: [],
        dry_run: true,
      },
    });

    const ctxExec = createMockDeps();
    expect(await executeCli(['delete', '100001', '-y', '--json'], ctxExec.deps)).toBe(0);
    expect(JSON.parse(ctxExec.getStdout()).data.deleted_count).toBe(2);
  });
});
