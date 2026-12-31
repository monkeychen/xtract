import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { Storage } from '../src/main/storage/index.js';
import { isArticleTweet, isTweetContentIncomplete } from '../src/main/client/parser.js';
import type { Tweet } from '../src/main/types.js';

describe('Storage Module', () => {
  let tmpDir: string;
  let dbPath: string;
  let storage: Storage;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract-test-storage-'));
    dbPath = path.join(tmpDir, 'test_tweets.db');
    storage = new Storage(dbPath);
  });

  afterEach(() => {
    storage.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('test_storage_init_and_deduplication', () => {
    const sampleTweets: Partial<Tweet>[] = [
      {
        tweet_id: '1001',
        author_id: 'user1',
        author_name: 'Alice',
        author_username: 'alice',
        text: 'Hello world from Alice',
        created_at: '2026-09-10T08:00:00Z',
        is_retweet: false,
        is_quote: false,
        like_count: 10,
        retweet_count: 2,
        reply_count: 1,
        view_count: 100,
        urls: ['https://example.com/a'],
        media_urls: [],
      },
      {
        tweet_id: '1002',
        author_id: 'user2',
        author_name: 'Bob',
        author_username: 'bob',
        text: 'Hello world from Bob',
        created_at: '2026-09-10T08:30:00Z',
        is_retweet: true,
        retweeted_author: 'charlie',
        retweeted_text: 'Original tweet from Charlie',
        is_quote: false,
        like_count: 5,
        retweet_count: 0,
        reply_count: 0,
        view_count: 50,
        urls: [],
        media_urls: ['https://example.com/img.jpg'],
      },
    ];

    // First insert: 2 inserted, 0 skipped
    const res1 = storage.saveTweets(sampleTweets);
    expect(res1.inserted).toBe(2);
    expect(res1.skipped).toBe(0);
    expect(storage.getTotalCount()).toBe(2);

    // Second insert with 1 duplicate and 1 new
    const newBatch: Partial<Tweet>[] = [
      sampleTweets[0],
      {
        tweet_id: '1003',
        author_id: 'user3',
        author_name: 'David',
        author_username: 'david',
        text: 'New tweet from David',
        created_at: '2026-09-10T09:00:00Z',
      },
    ];

    const res2 = storage.saveTweets(newBatch);
    expect(res2.inserted).toBe(1);
    expect(res2.skipped).toBe(1);
    expect(storage.getTotalCount()).toBe(3);

    // Query recent tweets
    const recent = storage.getRecentTweets({ limit: 10 });
    expect(recent.length).toBe(3);
    const ids = recent.map((t) => t.tweet_id);
    expect(ids).toContain('1001');
    expect(ids).toContain('1002');
    expect(ids).toContain('1003');

    // Test get_recent_tweets with limit
    const paged = storage.getRecentTweets({ limit: 2 });
    expect(paged.length).toBe(2);

    // Test engagement filtering (min_likes & min_retweets)
    const highLikeTweets = storage.getRecentTweets({ minLikes: 8 });
    expect(highLikeTweets.length).toBe(1);
    expect(highLikeTweets[0].tweet_id).toBe('1001');

    const highRtTweets = storage.getRecentTweets({ minRetweets: 1 });
    expect(highRtTweets.length).toBe(1);
    expect(highRtTweets[0].tweet_id).toBe('1001');

    // Test get_tweet_by_id
    const t = storage.getTweetById('1001');
    expect(t).not.toBeNull();
    expect(t?.author_name).toBe('Alice');
    expect(storage.getTweetById('non_existent')).toBeNull();

    // Test get_tweets_by_user
    const aliceTweets = storage.getTweetsByUser('alice');
    expect(aliceTweets.length).toBe(1);
    expect(aliceTweets[0].author_username).toBe('alice');

    // Case-insensitive and leading @ symbol handling
    const aliceTweetsAt = storage.getTweetsByUser('@ALICE');
    expect(aliceTweetsAt.length).toBe(1);
    expect(aliceTweetsAt[0].tweet_id).toBe('1001');

    // Fuzzy matching by username substring or author display name
    const fuzzyUserTweets = storage.getTweetsByUser('lic');
    expect(fuzzyUserTweets.length).toBe(1);
    expect(fuzzyUserTweets[0].author_username).toBe('alice');

    const fuzzyNameTweets = storage.getTweetsByUser('lice');
    expect(fuzzyNameTweets.length).toBe(1);
    expect(fuzzyNameTweets[0].author_name).toBe('Alice');

    const nonUserTweets = storage.getTweetsByUser('unknown_user');
    expect(nonUserTweets.length).toBe(0);

    // Test export_markdown
    const outFile = path.join(tmpDir, 'test_export.md');
    const exportedPath = storage.exportMarkdown({ outputFile: outFile });
    expect(fs.existsSync(exportedPath)).toBe(true);
    const content = fs.readFileSync(exportedPath, 'utf-8');
    expect(content).toContain('Alice');
    expect(content).toContain('1001');

    // Test export_single_tweet_markdown without downloading images
    const singleMdPath = path.join(tmpDir, 'single.md');
    return storage
      .exportSingleTweetMarkdown('1002', {
        outputPath: singleMdPath,
        downloadImages: false,
      })
      .then(({ filePath, downloadedImagesCount }) => {
        expect(fs.existsSync(filePath)).toBe(true);
        expect(downloadedImagesCount).toBe(0);
        const singleContent = fs.readFileSync(filePath, 'utf-8');
        expect(singleContent).toContain('Bob');
        expect(singleContent).toContain('1002');
        expect(singleContent).toContain('转推自 @charlie');
        expect(singleContent).toContain('https://example.com/img.jpg');

        // Test export_single_tweet_markdown with pre-existing local image in images subdirectory
        const subImgDir = path.join(tmpDir, 'images');
        fs.mkdirSync(subImgDir, { recursive: true });
        const localImg = path.join(subImgDir, '1_img.jpg');
        fs.writeFileSync(localImg, 'mock_image_bytes');

        const singleMd2Path = path.join(tmpDir, 'single2.md');
        return storage
          .exportSingleTweetMarkdown('1002', {
            outputPath: singleMd2Path,
            downloadImages: true,
          })
          .then(({ filePath: filePath2, downloadedImagesCount: dlCount2 }) => {
            expect(fs.existsSync(filePath2)).toBe(true);
            expect(dlCount2).toBe(1);
            const singleContent2 = fs.readFileSync(filePath2, 'utf-8');
            expect(singleContent2).toContain('images/1_img.jpg');

            // Test default Scheme B Page Bundle path: output/{author}/{tweet_id}/index.md
            return storage
              .exportSingleTweetMarkdown('1002', { downloadImages: false })
              .then(({ filePath: bundlePath }) => {
                expect(fs.existsSync(bundlePath)).toBe(true);
                expect(path.basename(bundlePath)).toBe('index.md');
                expect(path.basename(path.dirname(bundlePath))).toBe('1002');
                expect(path.basename(path.dirname(path.dirname(bundlePath)))).toBe('bob');
              });
          });
      });
  });

  it('test_storage_upgrade_and_article_markdown_export', async () => {
    const upgradeTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract-upgrade-test-'));
    const upgradeDb = path.join(upgradeTmpDir, 'upgrade_test.db');
    const upgradeStorage = new Storage(upgradeDb);

    try {
      // 1. Initial insert with truncated short link (as fetched from timeline)
      const truncatedTweet = {
        tweet_id: '2094624092015992854',
        author_id: 'u_dotey',
        author_name: '宝玉',
        author_username: 'dotey',
        text: 'https://t.co/w9w8G0m6Fv',
        created_at: 'Tue Sep 01 03:11:14 +0000 2026',
        media_urls: [],
        urls: ['https://t.co/w9w8G0m6Fv'],
        like_count: 100,
      };
      upgradeStorage.saveTweets([truncatedTweet]);
      const tBefore = upgradeStorage.getTweetById('2094624092015992854');
      expect(tBefore?.text.length).toBe(23);

      // 2. Upgrade insert with full X Article content and images
      const fullArticleTweet = {
        tweet_id: '2094624092015992854',
        author_id: 'u_dotey',
        author_name: '宝玉',
        author_username: 'dotey',
        text: '# 腾讯学堂：AI 原生思维\n\n![封面图](https://pbs.twimg.com/media/cover.jpg)\n\n## 一、找需求\n\n完整万字正文内容...',
        created_at: 'Tue Sep 01 03:11:14 +0000 2026',
        media_urls: ['https://pbs.twimg.com/media/cover.jpg'],
        urls: ['https://x.com/i/article/2094620108811390976'],
        like_count: 1090,
        retweet_count: 221,
      };
      upgradeStorage.saveTweets([fullArticleTweet]);
      const tAfter = upgradeStorage.getTweetById('2094624092015992854');
      expect(tAfter?.text).toContain('腾讯学堂：AI 原生思维');
      expect(tAfter?.text.length).toBeGreaterThan(50);
      expect(tAfter?.like_count).toBe(1090);

      // 3. Export markdown with pre-existing local image to check path substitution
      const imgDir = path.join(upgradeTmpDir, 'images');
      fs.mkdirSync(imgDir, { recursive: true });
      const localCover = path.join(imgDir, '1_cover.jpg');
      fs.writeFileSync(localCover, 'cover_bytes');

      const outMdPath = path.join(upgradeTmpDir, 'article.md');
      const { filePath: exportedPath } = await upgradeStorage.exportSingleTweetMarkdown(
        '2094624092015992854',
        {
          outputPath: outMdPath,
          downloadImages: true,
        }
      );
      expect(fs.existsSync(exportedPath)).toBe(true);
      const mdText = fs.readFileSync(exportedPath, 'utf-8');
      expect(mdText).toContain('images/1_cover.jpg');
      // Inlined image should be replaced in place and not duplicated under 附图
      expect(mdText).not.toContain('### 🖼️ 附图');
    } finally {
      upgradeStorage.close();
      fs.rmSync(upgradeTmpDir, { recursive: true, force: true });
    }
  });

  it('test_storage_delete_tweets (cascade file cleanup and multi-condition filtering)', async () => {
    const delTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract-del-test-'));
    const delOutputDir = path.join(delTmpDir, 'output');
    const delDb = path.join(delTmpDir, 'del_test.db');
    const delStorage = new Storage(delDb, delOutputDir);

    try {
      // 1. Insert test tweets:
      // Tweet 1: user 'alice', 40 days old
      // Tweet 2: user 'alice', 5 days old
      // Tweet 3: user 'bob', 2 days old
      const now = Date.now();
      const d40 = new Date(now - 40 * 24 * 3600 * 1000).toISOString();
      const d5 = new Date(now - 5 * 24 * 3600 * 1000).toISOString();
      const d2 = new Date(now - 2 * 24 * 3600 * 1000).toISOString();

      delStorage.saveTweets([
        {
          tweet_id: '101',
          author_name: 'Alice',
          author_username: 'alice',
          text: 'Alice tweet 1 (40d ago)',
          created_at: d40,
        },
        {
          tweet_id: '102',
          author_name: 'Alice',
          author_username: 'alice',
          text: 'Alice tweet 2 (5d ago)',
          created_at: d5,
        },
        {
          tweet_id: '103',
          author_name: 'Bob',
          author_username: 'bob',
          text: 'Bob tweet (2d ago)',
          created_at: d2,
        },
      ]);

      expect(delStorage.getTotalCount()).toBe(3);

      // Create page bundle files for all 3 tweets
      await delStorage.exportSingleTweetMarkdown('101', { downloadImages: false });
      await delStorage.exportSingleTweetMarkdown('102', { downloadImages: false });
      await delStorage.exportSingleTweetMarkdown('103', { downloadImages: false });

      const alice101Dir = path.join(delOutputDir, 'alice', '101');
      const alice102Dir = path.join(delOutputDir, 'alice', '102');
      const bob103Dir = path.join(delOutputDir, 'bob', '103');

      expect(fs.existsSync(path.join(alice101Dir, 'index.md'))).toBe(true);
      expect(fs.existsSync(path.join(alice102Dir, 'index.md'))).toBe(true);
      expect(fs.existsSync(path.join(bob103Dir, 'index.md'))).toBe(true);

      // 2. Test safety: error when no condition is provided
      await expect(delStorage.deleteTweets({})).rejects.toThrow('至少一个筛选条件');

      // 3. Test dry-run on older-than 30d
      const dryRes = await delStorage.deleteTweets({ olderThan: '30d', dryRun: true });
      expect(dryRes.matchedCount).toBe(1);
      expect(dryRes.deletedCount).toBe(0);
      expect(dryRes.dryRun).toBe(true);
      expect(dryRes.deletedDirs).toContain(alice101Dir);
      // Ensure file and DB row still exist after dry-run
      expect(fs.existsSync(alice101Dir)).toBe(true);
      expect(delStorage.getTotalCount()).toBe(3);

      // 4. Test actual deletion with older-than 30d (should delete tweet 101)
      const realRes = await delStorage.deleteTweets({ olderThan: '30d' });
      expect(realRes.matchedCount).toBe(1);
      expect(realRes.deletedCount).toBe(1);
      expect(fs.existsSync(alice101Dir)).toBe(false);
      expect(delStorage.getTweetById('101')).toBeNull();
      expect(delStorage.getTotalCount()).toBe(2);
      // Alice still has tweet 102, so alice directory still exists
      expect(fs.existsSync(path.join(delOutputDir, 'alice'))).toBe(true);

      // 5. Test deletion by single tweet ID (tweet 102)
      const del102Res = await delStorage.deleteTweets({ tweetId: '102' });
      expect(del102Res.deletedCount).toBe(1);
      expect(fs.existsSync(alice102Dir)).toBe(false);
      expect(delStorage.getTweetById('102')).toBeNull();
      // Alice has no more tweets, so author directory should be pruned
      expect(fs.existsSync(path.join(delOutputDir, 'alice'))).toBe(false);
      expect(delStorage.getTotalCount()).toBe(1);

      // 6. Test deletion by username (bob) with @ symbol
      const delBobRes = await delStorage.deleteTweets({ username: '@BOB' });
      expect(delBobRes.deletedCount).toBe(1);
      expect(fs.existsSync(bob103Dir)).toBe(false);
      expect(fs.existsSync(path.join(delOutputDir, 'bob'))).toBe(false);
      expect(delStorage.getTotalCount()).toBe(0);
    } finally {
      delStorage.close();
      fs.rmSync(delTmpDir, { recursive: true, force: true });
    }
  });

  it('test_source_type_first_crawl_invariance_and_multi_source_queries', async () => {
    // 1. First crawl via 'following'
    const tweet1: Partial<Tweet> = {
      tweet_id: '9001',
      author_name: 'Alpha',
      author_username: 'alpha',
      text: 'Alpha tweet about AI',
      created_at: '2026-09-20T10:00:00Z',
      like_count: 100,
    };
    const res1 = storage.saveTweets([tweet1], 'following');
    expect(res1.inserted).toBe(1);
    expect(res1.skipped).toBe(0);

    const saved1 = storage.getTweetById('9001');
    expect(saved1?.source_type).toBe('following');

    // 2. Second crawl for the same tweet via 'search' -> must be ignored / skipped without tampering source_type
    const res2 = storage.saveTweets([tweet1], 'search');
    expect(res2.inserted).toBe(0);
    expect(res2.skipped).toBe(1);

    const saved2 = storage.getTweetById('9001');
    expect(saved2?.source_type).toBe('following'); // Invariance preserved!

    // 3. Insert other tweets with different source_types and timestamps
    const tweet2: Partial<Tweet> = {
      tweet_id: '9002',
      author_name: 'Beta',
      author_username: 'beta',
      text: 'Beta search result tweet',
      created_at: '2026-09-21T12:00:00Z',
      like_count: 50,
    };
    const tweet3: Partial<Tweet> = {
      tweet_id: '9003',
      author_name: 'Charlie',
      author_username: 'charlie',
      text: 'Charlie blogger tweet',
      created_at: '2026-09-22T14:00:00Z',
      like_count: 250,
    };
    storage.saveTweets([tweet2], 'search');
    storage.saveTweets([tweet3], 'user');

    // 4. Test multi-source isolated querying & reverse-chronological order (created_at DESC)
    const followingList = storage.queryTweets({ sourceType: 'following' });
    expect(followingList.length).toBe(1);
    expect(followingList[0].tweet_id).toBe('9001');

    const searchList = storage.queryTweets({ sourceType: 'search' });
    expect(searchList.length).toBe(1);
    expect(searchList[0].tweet_id).toBe('9002');

    const userList = storage.queryTweets({ sourceType: 'user' });
    expect(userList.length).toBe(1);
    expect(userList[0].tweet_id).toBe('9003');

    // 5. Test countTweets across filters
    expect(storage.countTweets({ sourceType: 'following' })).toBe(1);
    expect(storage.countTweets({ sourceType: 'search' })).toBe(1);
    expect(storage.countTweets({ sourceType: 'user' })).toBe(1);
    expect(storage.countTweets({ minLikes: 200 })).toBe(1);
    expect(storage.countTweets({})).toBe(3);

    // 6. Test batch cascade deletion by tweetIds
    await storage.exportSingleTweetMarkdown('9001', { downloadImages: false });
    await storage.exportSingleTweetMarkdown('9002', { downloadImages: false });

    const batchDelRes = await storage.deleteTweets({ tweetIds: ['9001', '9002'] });
    expect(batchDelRes.deletedCount).toBe(2);
    expect(storage.getTweetById('9001')).toBeNull();
    expect(storage.getTweetById('9002')).toBeNull();
    expect(storage.getTweetById('9003')).not.toBeNull();
    expect(storage.countTweets({})).toBe(1);
  });

  it('test_legacy_data_compatibility_and_promotion_on_recrawl', async () => {
    // 1. Simulate existing legacy tweet in SQLite database (prior to source_type introduction)
    const legacyTweet: Partial<Tweet> = {
      tweet_id: '9901',
      author_name: 'Andrej Karpathy',
      author_username: 'karpathy',
      text: 'Historical LLM research note by Karpathy',
      created_at: '2026-09-15T08:00:00Z',
      like_count: 500,
    };
    storage.saveTweets([legacyTweet], 'legacy');

    const loaded1 = storage.getTweetById('9901');
    expect(loaded1?.source_type).toBe('legacy');

    // 2. Compatibility check: should be visible in 'following' feed
    const followingFeed = storage.queryTweets({ sourceType: 'following' });
    expect(followingFeed.some((t) => t.tweet_id === '9901')).toBe(true);

    // 3. Compatibility check: should be visible in 'user' feed when specifying user='karpathy'
    const karpathyFeed = storage.queryTweets({ sourceType: 'user', user: 'karpathy' });
    expect(karpathyFeed.some((t) => t.tweet_id === '9901')).toBe(true);
    expect(storage.countTweets({ sourceType: 'user', user: 'karpathy' })).toBe(1);

    // 4. When user re-crawls karpathy from 'user' data source -> should promote source_type to 'user'
    const crawlRes = storage.saveTweets([legacyTweet], 'user');
    expect(crawlRes.skipped).toBe(1);

    const loaded2 = storage.getTweetById('9901');
    expect(loaded2?.source_type).toBe('user'); // Promoted from legacy to user!

    // 5. Subsequent crawl from another source (e.g. 'search') must NOT overwrite 'user'
    storage.saveTweets([legacyTweet], 'search');
    const loaded3 = storage.getTweetById('9901');
    expect(loaded3?.source_type).toBe('user'); // Invariance preserved after promotion!
  });

  it('test_date_normalization_and_chronological_ordering', () => {
    // 1. Raw Twitter RFC2822 dates:
    // Notice 'Wed Aug 26' vs 'Tue Sep 29' vs 'Wed May 17 2017'
    const tweetAug = {
      tweet_id: '2092507856914600018',
      author_username: 'XBusiness',
      text: 'August promotion',
      created_at: 'Wed Aug 26 07:02:04 +0000 2026',
    };
    const tweetSep = {
      tweet_id: '2104859974845501896',
      author_username: 'AndyL5cc',
      text: 'September recent tweet',
      created_at: 'Tue Sep 29 09:04:59 +0000 2026',
    };
    const tweetOld = {
      tweet_id: '864773165104246784',
      author_username: 'cza55007',
      text: 'Old 2017 tweet',
      created_at: 'Wed May 17 09:22:43 +0000 2017',
    };

    storage.saveTweets([tweetAug, tweetSep, tweetOld], 'following');

    // Dates should be strictly normalized to ISO strings
    const loadedSep = storage.getTweetById('2104859974845501896');
    expect(loadedSep?.created_at).toBe('2026-09-29T09:04:59.000Z');

    const loadedAug = storage.getTweetById('2092507856914600018');
    expect(loadedAug?.created_at).toBe('2026-08-26T07:02:04.000Z');

    const loadedOld = storage.getTweetById('864773165104246784');
    expect(loadedOld?.created_at).toBe('2017-05-17T09:22:43.000Z');

    // Query must return in true chronological DESC order: Sep 29 -> Aug 26 -> 2017
    const list = storage.queryTweets();
    expect(list.length).toBe(3);
    expect(list[0].author_username).toBe('AndyL5cc'); // Sep 29 must be FIRST
    expect(list[1].author_username).toBe('XBusiness'); // Aug 26 must be SECOND
    expect(list[2].author_username).toBe('cza55007'); // 2017 must be LAST
  });

  it('test_article_and_incomplete_detection', () => {
    // 1. Article tweet with only title and cover image in timeline
    const articlePreview: Partial<Tweet> = {
      tweet_id: '2104416896070320549',
      text: '# GPT-6 使用手册\n\n![封面图](https://pbs.twimg.com/media/HTPITRQa8AAKSFJ.jpg)',
      urls: ['https://x.com/i/article/2104245126881230849'],
    };
    expect(isArticleTweet(articlePreview)).toBe(true);
    expect(isTweetContentIncomplete(articlePreview)).toBe(true); // Must require sync!

    // 2. Full Article tweet already synchronized (11k characters)
    const fullArticle: Partial<Tweet> = {
      tweet_id: '2104416896070320549',
      text: '# GPT-6 使用手册\n\n> 核心摘要: Astra适合高风险任务...\n\n' + '详细章节内容...'.repeat(200),
      urls: ['https://x.com/i/article/2104245126881230849'],
    };
    expect(isArticleTweet(fullArticle)).toBe(true);
    expect(isTweetContentIncomplete(fullArticle)).toBe(false); // Already complete!

    // 3. Normal short tweet
    const normalTweet: Partial<Tweet> = {
      tweet_id: '12345',
      text: '今天天气真好，去公园散步！',
      urls: [],
    };
    expect(isArticleTweet(normalTweet)).toBe(false);
    expect(isTweetContentIncomplete(normalTweet)).toBe(false);

    // 4. Truncated Note tweet
    const truncatedNote: Partial<Tweet> = {
      tweet_id: '67890',
      text: '今天发布了重大更新，支持多种新模型… https://t.co/abcdef',
      urls: ['https://t.co/abcdef'],
    };
    expect(isArticleTweet(truncatedNote)).toBe(false);
    expect(isTweetContentIncomplete(truncatedNote)).toBe(true);
  });

  it('test_four_data_sources_relaxed_search_and_list_id', () => {
    // 1. Prepare sample tweets across different source types
    const tweetFromFollowing: Partial<Tweet> = {
      tweet_id: '10001',
      author_username: 'AndyL5cc',
      author_name: 'Andy',
      text: 'WiFi一连就能上X，VPN都不用开',
      source_type: 'following',
      like_count: 10,
    };
    const tweetFromSearch: Partial<Tweet> = {
      tweet_id: '10002',
      author_username: 'other_user',
      author_name: 'Other',
      text: '分享一个优秀的 VPN 工具',
      source_type: 'search',
      like_count: 5,
    };
    const tweetListA: Partial<Tweet> = {
      tweet_id: '10003',
      author_username: 'dev_guy',
      author_name: 'Dev',
      text: '独立开发者必看的工具集合',
      source_type: 'list',
      list_id: 'LIST_INDEPENDENT_DEV',
      like_count: 20,
    };
    const tweetListB: Partial<Tweet> = {
      tweet_id: '10004',
      author_username: 'writer_guy',
      author_name: 'Writer',
      text: '文学作品赏析',
      source_type: 'list',
      list_id: 'LIST_LITERATURE',
      like_count: 30,
    };

    storage.saveTweets([tweetFromFollowing, tweetFromSearch, tweetListA, tweetListB]);

    // Test A: Search mode relaxes source_type when query is present (Full-library search)
    // Both tweetFromFollowing and tweetFromSearch should be matched for 'VPN'!
    const vpnResults = storage.queryTweets({ sourceType: 'search', query: 'VPN' });
    expect(vpnResults.length).toBe(2);
    expect(vpnResults.some((t) => t.tweet_id === '10001')).toBe(true);
    expect(vpnResults.some((t) => t.tweet_id === '10002')).toBe(true);
    expect(storage.countTweets({ sourceType: 'search', query: 'VPN' })).toBe(2);

    // Test B: User mode aggregates author across all sources (even if captured via following)
    const andyResults = storage.queryTweets({ sourceType: 'user', user: 'AndyL5cc' });
    expect(andyResults.length).toBe(1);
    expect(andyResults[0].tweet_id === '10001').toBe(true);
    expect(storage.countTweets({ sourceType: 'user', user: 'AndyL5cc' })).toBe(1);

    // Test C: List mode accurately partitions by list_id
    const listAResults = storage.queryTweets({ sourceType: 'list', listId: 'LIST_INDEPENDENT_DEV' });
    expect(listAResults.length).toBe(1);
    expect(listAResults[0].tweet_id).toBe('10003');

    const listBResults = storage.queryTweets({ sourceType: 'list', listId: 'LIST_LITERATURE' });
    expect(listBResults.length).toBe(1);
    expect(listBResults[0].tweet_id).toBe('10004');

    // Test D: Following mode with query scopes within following feed
    const followingVpn = storage.queryTweets({ sourceType: 'following', query: 'VPN' });
    expect(followingVpn.length).toBe(1);
    expect(followingVpn[0].tweet_id).toBe('10001');
  });

  it('test_storage_video_fields_persistence', () => {
    const videoTweet: Partial<Tweet> = {
      tweet_id: 'video_999',
      author_name: 'Video Creator',
      author_username: 'creator',
      text: 'Check out this awesome demo video!',
      created_at: '2026-09-10T12:00:00Z',
      like_count: 50,
      retweet_count: 10,
      media_urls: ['https://pbs.twimg.com/thumb.jpg', 'https://video.twimg.com/demo.mp4'],
      video_url: 'https://video.twimg.com/demo.mp4',
      video_poster: 'https://pbs.twimg.com/thumb.jpg',
    };

    const res = storage.saveTweets([videoTweet]);
    expect(res.inserted).toBe(1);

    const retrieved = storage.getTweetById('video_999');
    expect(retrieved).not.toBeNull();
    expect(retrieved?.video_url).toBe('https://video.twimg.com/demo.mp4');
    expect(retrieved?.video_poster).toBe('https://pbs.twimg.com/thumb.jpg');
    expect(retrieved?.media_urls).toContain('https://video.twimg.com/demo.mp4');
  });

  it('test_storage_legacy_tco_links_migration_and_markdown_export', async () => {
    // 1. Manually insert an unformatted legacy tweet with t.co shortlink and media shortlink
    const rawTweet: Partial<Tweet> = {
      tweet_id: 'link_test_101',
      author_name: 'Tech Blogger',
      author_username: 'tech_blogger',
      text: '重大发布！点击https://t.co/abcXYZ查看产品官网 https://t.co/imgXYZ',
      created_at: '2026-09-30T00:00:00Z',
      urls: ['https://superai.com/launch'],
      media_urls: ['https://pbs.twimg.com/media/pic.jpg'],
    };

    storage.saveTweets([rawTweet]);

    // 2. Export markdown and verify tweet body has converted [hostname](url) and stripped media shortlink
    const { filePath } = await storage.exportSingleTweetMarkdown('link_test_101', {
      downloadImages: false,
    });
    expect(fs.existsSync(filePath)).toBe(true);

    const mdContent = fs.readFileSync(filePath, 'utf-8');
    // Media attachment t.co is stripped
    expect(mdContent).not.toContain('https://t.co/imgXYZ');
    // Link t.co is converted to markdown link
    expect(mdContent).toContain('[superai.com](https://superai.com/launch)');
  });

  it('test_storage_escaped_newlines_migration_and_healing', () => {
    // Save tweet with literal escaped '\n\n'
    const tweetWithEscapes: Partial<Tweet> = {
      tweet_id: 'escape_101',
      author_name: 'Test Dev',
      author_username: 'testdev',
      text: '第一行\\n\\n第二行\\r\\n第三行',
      quoted_text: '引用第一行\\n\\n引用第二行',
      created_at: '2026-09-30T02:00:00Z',
    };

    storage.saveTweets([tweetWithEscapes]);

    const retrieved = storage.getTweetById('escape_101');
    expect(retrieved).not.toBeNull();
    // Literal '\n' characters should be healed to real physical newlines
    expect(retrieved?.text).toBe('第一行\n\n第二行\n第三行');
    expect(retrieved?.quoted_text).toBe('引用第一行\n\n引用第二行');
    expect(retrieved?.text).not.toContain('\\n');
  });

  it('test_storage_note_and_article_flags_persistence', () => {
    const articleTweet: Partial<Tweet> = {
      tweet_id: 'art_flag_1',
      author_name: 'Article Author',
      author_username: 'author_art',
      text: '# Deep Architecture Overview\n\nFull article body...',
      created_at: '2026-09-30T03:00:00Z',
      is_article: true,
      is_note_tweet: false,
    };

    const noteTweet: Partial<Tweet> = {
      tweet_id: 'note_flag_1',
      author_name: 'Note Author',
      author_username: 'author_note',
      text: 'Short preview text… https://t.co/noteLink',
      urls: ['https://t.co/noteLink'],
      created_at: '2026-09-30T03:05:00Z',
      is_note_tweet: true,
      is_article: false,
    };

    storage.saveTweets([articleTweet, noteTweet]);

    const art = storage.getTweetById('art_flag_1');
    expect(art?.is_article).toBe(true);

    const note = storage.getTweetById('note_flag_1');
    expect(note?.is_note_tweet).toBe(true);
  });

  it('test_storage_delete_short_tweets_cascade_and_preserves_long_content', async () => {
    // 1. Insert 1 short tweet, 1 note tweet, and 1 article
    const shortTweet: Partial<Tweet> = {
      tweet_id: 'short_delete_1',
      author_name: 'Short Author',
      author_username: 'short_author',
      text: 'Just a casual short chat!',
      created_at: '2026-09-30T04:00:00Z',
    };
    const longTweet: Partial<Tweet> = {
      tweet_id: 'long_keep_1',
      author_name: 'Long Author',
      author_username: 'long_author',
      text: 'Important deep breakdown… https://t.co/deep1',
      urls: ['https://t.co/deep1'],
      created_at: '2026-09-30T04:10:00Z',
      is_note_tweet: true,
    };
    const articleTweet: Partial<Tweet> = {
      tweet_id: 'article_keep_1',
      author_name: 'Article Author',
      author_username: 'article_author',
      text: '# Official Architecture Document\n\nFull deep thoughts...',
      created_at: '2026-09-30T04:20:00Z',
      is_article: true,
    };

    storage.saveTweets([shortTweet, longTweet, articleTweet]);

    // 2. Export markdown page bundle for shortTweet and longTweet
    const { filePath: shortBundleFile } = await storage.exportSingleTweetMarkdown('short_delete_1', {
      downloadImages: false,
    });
    const { filePath: longBundleFile } = await storage.exportSingleTweetMarkdown('long_keep_1', {
      downloadImages: false,
    });
    expect(fs.existsSync(shortBundleFile)).toBe(true);
    expect(fs.existsSync(longBundleFile)).toBe(true);

    // 3. Dry-run delete only short tweets
    const dryRunRes = await storage.deleteTweets({ onlyShortTweets: true, dryRun: true });
    expect(dryRunRes.matchedCount).toBe(1);
    expect(dryRunRes.deletedCount).toBe(0);
    expect(dryRunRes.dryRun).toBe(true);

    // 4. Actual cascade deletion
    const deleteRes = await storage.deleteTweets({ onlyShortTweets: true, dryRun: false });
    expect(deleteRes.matchedCount).toBe(1);
    expect(deleteRes.deletedCount).toBe(1);

    // Short tweet should be removed from database and disk
    expect(storage.getTweetById('short_delete_1')).toBeNull();
    expect(fs.existsSync(shortBundleFile)).toBe(false);

    // Long tweet & Article should remain intact
    expect(storage.getTweetById('long_keep_1')).not.toBeNull();
    expect(storage.getTweetById('article_keep_1')).not.toBeNull();
    expect(fs.existsSync(longBundleFile)).toBe(true);
  });

  it('test_query_tweets_sort_by_options', () => {
    const tweets: Partial<Tweet>[] = [
      {
        tweet_id: 's_old_viral',
        author_username: 'a1',
        text: 'Oldest published, most likes, fetched last',
        created_at: '2026-09-01T10:00:00.000Z',
        like_count: 900,
        view_count: 5000,
      },
      {
        tweet_id: 's_mid_views',
        author_username: 'a2',
        text: 'Middle published, most views, fetched first',
        created_at: '2026-09-15T10:00:00.000Z',
        like_count: 200,
        view_count: 80000,
      },
      {
        tweet_id: 's_new_quiet',
        author_username: 'a3',
        text: 'Newest published, fewest likes, fetched middle',
        created_at: '2026-09-28T10:00:00.000Z',
        like_count: 10,
        view_count: 300,
      },
    ];
    storage.saveTweets(tweets, 'following');

    // Set deterministic fetched_at values so fetched_at order differs from created_at
    (storage as any).db
      .prepare(`UPDATE tweets SET fetched_at = ? WHERE tweet_id = ?`)
      .run('2026-10-01T01:00:00.000Z', 's_mid_views');
    (storage as any).db
      .prepare(`UPDATE tweets SET fetched_at = ? WHERE tweet_id = ?`)
      .run('2026-10-01T02:00:00.000Z', 's_new_quiet');
    (storage as any).db
      .prepare(`UPDATE tweets SET fetched_at = ? WHERE tweet_id = ?`)
      .run('2026-10-01T03:00:00.000Z', 's_old_viral');

    // 1. Default / created_at: newest published first
    expect(storage.queryTweets().map((t) => t.tweet_id)).toEqual([
      's_new_quiet',
      's_mid_views',
      's_old_viral',
    ]);
    expect(storage.queryTweets({ sortBy: 'created_at' }).map((t) => t.tweet_id)).toEqual([
      's_new_quiet',
      's_mid_views',
      's_old_viral',
    ]);

    // 2. fetched_at: most recently fetched first
    expect(storage.queryTweets({ sortBy: 'fetched_at' }).map((t) => t.tweet_id)).toEqual([
      's_old_viral',
      's_new_quiet',
      's_mid_views',
    ]);

    // 3. likes: highest like_count first
    expect(storage.queryTweets({ sortBy: 'likes' }).map((t) => t.tweet_id)).toEqual([
      's_old_viral',
      's_mid_views',
      's_new_quiet',
    ]);

    // 4. views: highest view_count first
    expect(storage.queryTweets({ sortBy: 'views' }).map((t) => t.tweet_id)).toEqual([
      's_mid_views',
      's_old_viral',
      's_new_quiet',
    ]);

    // 5. Unknown / injection value safely falls back to created_at DESC
    expect(
      storage.queryTweets({ sortBy: 'created_at; DROP TABLE tweets;--' as any }).map((t) => t.tweet_id)
    ).toEqual(['s_new_quiet', 's_mid_views', 's_old_viral']);
  });

  it('test_recommended_source_type_is_strictly_isolated_from_following', () => {
    storage.saveTweets(
      [
        {
          tweet_id: 'rec_1',
          author_username: 'unfollowed_author',
          text: 'For You recommended tweet',
          created_at: '2026-10-02T10:00:00.000Z',
          like_count: 300,
        },
      ],
      'recommended'
    );
    storage.saveTweets(
      [
        {
          tweet_id: 'fol_1',
          author_username: 'followed_author',
          text: 'Strictly followed tweet',
          created_at: '2026-10-02T09:00:00.000Z',
          like_count: 100,
        },
      ],
      'following'
    );

    const recList = storage.queryTweets({ sourceType: 'recommended' });
    expect(recList.map((t) => t.tweet_id)).toEqual(['rec_1']);
    expect(recList[0].source_type).toBe('recommended');
    expect(storage.countTweets({ sourceType: 'recommended' })).toBe(1);

    const folList = storage.queryTweets({ sourceType: 'following' });
    expect(folList.map((t) => t.tweet_id)).toEqual(['fol_1']);
    expect(storage.countTweets({ sourceType: 'following' })).toBe(1);
  });

  it('test_query_and_count_tweets_filter_by_content_type_mutually_exclusively', () => {
    storage.saveTweets(
      [
        {
          tweet_id: 'ct_article',
          author_username: 'a1',
          text: '# Deep Dive X Article\nFull body text here.',
          created_at: '2026-10-03T10:00:00.000Z',
          is_article: true,
          like_count: 500,
        },
        {
          tweet_id: 'ct_note',
          author_username: 'a2',
          text: '长推文内容 '.repeat(70),
          created_at: '2026-10-03T09:00:00.000Z',
          is_note_tweet: true,
          like_count: 200,
        },
        {
          tweet_id: 'ct_short',
          author_username: 'a3',
          text: '一条普通短推文',
          created_at: '2026-10-03T08:00:00.000Z',
          like_count: 50,
        },
        {
          tweet_id: 'ct_rt_shell',
          author_username: 'a4',
          text: 'RT @a1: 转发了专栏 https://x.com/i/article/999999',
          created_at: '2026-10-03T07:00:00.000Z',
          is_retweet: true,
          is_article: true, // 模拟历史脏数据，不应被归入 article
          like_count: 10,
        },
      ],
      'following'
    );

    expect(storage.queryTweets({ contentType: 'article' }).map((t) => t.tweet_id)).toEqual(['ct_article']);
    expect(storage.countTweets({ contentType: 'article' })).toBe(1);

    expect(storage.queryTweets({ contentType: 'note' }).map((t) => t.tweet_id)).toEqual(['ct_note']);
    expect(storage.countTweets({ contentType: 'note' })).toBe(1);

    expect(storage.queryTweets({ contentType: 'short' }).map((t) => t.tweet_id)).toEqual([
      'ct_short',
      'ct_rt_shell',
    ]);
    expect(storage.countTweets({ contentType: 'short' })).toBe(2);

    expect(storage.countTweets({ contentType: 'all' })).toBe(4);
  });

  it('test_export_merged_tweets_markdown_creates_single_bundle_dir_with_media_subfolders', async () => {
    const tmpExportRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract_merged_export_'));
    try {
      // Seed 2 tweets (one with local cached image & video in baseOutputDir, one plain article)
      const t1Id = 'merge_101';
      const t2Id = 'merge_102';
      const imgUrl = 'https://pbs.twimg.com/media/MergeTestImg.jpg';
      const vidUrl = 'https://video.twimg.com/amplify_video/555001/vid/avc1/720x720/demo.mp4';

      // Pre-populate canonical Page Bundle cache for t1 so export reuses it without hitting network
      const cachedBundleDir = path.join(storage.baseOutputDir, 'alice', t1Id);
      fs.mkdirSync(path.join(cachedBundleDir, 'images'), { recursive: true });
      fs.mkdirSync(path.join(cachedBundleDir, 'videos'), { recursive: true });
      fs.writeFileSync(path.join(cachedBundleDir, 'images', '1_MergeTestImg.jpg'), Buffer.from('fake-jpg'));
      fs.writeFileSync(path.join(cachedBundleDir, 'videos', '555001_demo.mp4'), Buffer.from('fake-mp4'));

      storage.saveTweets(
        [
          {
            tweet_id: t1Id,
            author_name: 'Alice',
            author_username: 'alice',
            text: `# First Article\n\n![](${imgUrl})\n\n🎬 [视频](${vidUrl})`,
            created_at: '2026-11-25T10:00:00.000Z',
            is_article: true,
            media_urls: [imgUrl, vidUrl],
            video_url: vidUrl,
            like_count: 320,
          },
          {
            tweet_id: t2Id,
            author_name: 'Bob',
            author_username: 'bob',
            text: '# Second Article\n\nSecond body content.',
            created_at: '2026-11-25T11:00:00.000Z',
            is_article: true,
            like_count: 150,
          },
        ],
        'following'
      );

      const res = await storage.exportMergedTweetsMarkdown([t1Id, t2Id], tmpExportRoot, {
        downloadImages: true,
        downloadVideos: false,
      });

      expect(res.exportedCount).toBe(2);
      expect(fs.existsSync(res.bundleDir)).toBe(true);
      expect(fs.existsSync(res.filePath)).toBe(true);
      expect(path.dirname(res.filePath)).toBe(res.bundleDir);
      expect(path.dirname(res.bundleDir)).toBe(tmpExportRoot);

      const md = fs.readFileSync(res.filePath, 'utf-8');
      expect(md).toContain('First Article');
      expect(md).toContain('Second Article');
      expect(md).toContain(`images/${t1Id}_1_MergeTestImg.jpg`);
      expect(fs.existsSync(path.join(res.bundleDir, 'images', `${t1Id}_1_MergeTestImg.jpg`))).toBe(true);
      // downloadVideos=false -> should NOT copy/download video into merged videos/
      expect(fs.existsSync(path.join(res.bundleDir, 'videos'))).toBe(false);

      // With downloadVideos=true -> cached video is copied into merged videos/ and linked relatively
      const resWithVid = await storage.exportMergedTweetsMarkdown([t1Id], tmpExportRoot, {
        downloadImages: true,
        downloadVideos: true,
        bundleName: 'merged_with_video',
      });
      expect(resWithVid.downloadedVideosCount).toBe(1);
      const mdVid = fs.readFileSync(resWithVid.filePath, 'utf-8');
      expect(mdVid).toContain('videos/555001_demo.mp4');
      expect(fs.existsSync(path.join(resWithVid.bundleDir, 'videos', '555001_demo.mp4'))).toBe(true);
    } finally {
      fs.rmSync(tmpExportRoot, { recursive: true, force: true });
    }
  });

  it('UT-1 (v0.1.6): bookmark persistence, recrawl invariance, bookmarkedOnly filter and bookmarked_at sort', () => {
    storage.saveTweets(
      [
        {
          tweet_id: 'bm_1',
          author_username: 'a1',
          text: '# Classic Old Article\nLong body',
          created_at: '2026-01-01T10:00:00.000Z',
          is_article: true,
          like_count: 500,
        },
        {
          tweet_id: 'bm_2',
          author_username: 'a2',
          text: '# Recent Article\nLong body',
          created_at: '2026-11-29T10:00:00.000Z',
          is_article: true,
          like_count: 200,
        },
        {
          tweet_id: 'bm_3',
          author_username: 'a3',
          text: 'Unbookmarked tweet',
          created_at: '2026-11-30T10:00:00.000Z',
          like_count: 100,
        },
      ],
      'following'
    );

    expect(storage.getBookmarkedCount()).toBe(0);
    expect(storage.setTweetBookmarked('bm_2', true)).toBe(true);
    // Deterministic timestamps so bm_1 is bookmarked AFTER bm_2 even though bm_1 was created much earlier
    (storage as any).db
      .prepare('UPDATE tweets SET bookmarked_at = ? WHERE tweet_id = ?')
      .run('2026-11-30T01:00:00.000Z', 'bm_2');

    const batchRes = storage.setTweetsBookmarked(['bm_1', 'nonexistent_id'], true);
    expect(batchRes.updatedCount).toBe(1);
    expect(batchRes.bookmarkedCount).toBe(2);
    (storage as any).db
      .prepare('UPDATE tweets SET bookmarked_at = ? WHERE tweet_id = ?')
      .run('2026-11-30T02:00:00.000Z', 'bm_1');

    // Re-crawling bm_1 must NOT wipe is_bookmarked or bookmarked_at
    storage.saveTweets(
      [
        {
          tweet_id: 'bm_1',
          author_username: 'a1',
          text: '# Classic Old Article\nLong body with extra details',
          created_at: '2026-01-01T10:00:00.000Z',
          is_article: true,
          like_count: 550,
        },
      ],
      'following'
    );
    const reloaded = storage.getTweetById('bm_1');
    expect(reloaded?.is_bookmarked).toBe(true);
    expect(reloaded?.bookmarked_at).toBe('2026-11-30T02:00:00.000Z');

    // Query bookmarkedOnly sorted by bookmarked_at DESC -> bm_1 (most recently bookmarked) first
    const bmList = storage.queryTweets({ bookmarkedOnly: true, sortBy: 'bookmarked_at' });
    expect(bmList.map((t) => t.tweet_id)).toEqual(['bm_1', 'bm_2']);
    expect(storage.countTweets({ bookmarkedOnly: true })).toBe(2);

    // Unbookmark bm_1
    const unbm = storage.setTweetsBookmarked(['bm_1'], false);
    expect(unbm.updatedCount).toBe(1);
    expect(unbm.bookmarkedCount).toBe(1);
    expect(storage.getTweetById('bm_1')?.is_bookmarked).toBe(false);
    expect(storage.getTweetById('bm_1')?.bookmarked_at).toBeUndefined();
  });

  it('UT-2 (v0.1.6): conditional bulk delete protects bookmarked tweets, explicit ID delete still allows deletion', async () => {
    const oldDate = new Date(Date.now() - 45 * 24 * 3600 * 1000).toISOString();
    storage.saveTweets(
      [
        {
          tweet_id: 'prot_1',
          author_username: 'keeper',
          text: 'Short old bookmarked gem',
          created_at: oldDate,
          like_count: 50,
        },
        {
          tweet_id: 'prot_2',
          author_username: 'keeper',
          text: 'Short old unbookmarked noise',
          created_at: oldDate,
          like_count: 5,
        },
      ],
      'following'
    );
    storage.setTweetBookmarked('prot_1', true);

    // Conditional cleanup (olderThan + onlyShortTweets) must skip bookmarked prot_1
    const condRes = await storage.deleteTweets({ olderThan: '30d', onlyShortTweets: true });
    expect(condRes.deletedCount).toBe(1);
    expect(storage.getTweetById('prot_1')).not.toBeNull();
    expect(storage.getTweetById('prot_2')).toBeNull();

    // Explicit deletion by tweetId still deletes prot_1
    const expRes = await storage.deleteTweets({ tweetId: 'prot_1' });
    expect(expRes.deletedCount).toBe(1);
    expect(storage.getTweetById('prot_1')).toBeNull();
  });

  it('resolveLocalMarkdownPath: resolves page bundle, falls back to legacy md, returns null when absent or unsafe', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract_resolve_md_'));
    try {
      const customStorage = new Storage(
        path.join(tmpRoot, 'data', 'tweets.db'),
        path.join(tmpRoot, 'articles')
      );
      customStorage.saveTweets([
        {
          tweet_id: 'md_1',
          author_username: 'alice',
          text: '# Article One\nBody',
          created_at: '2026-12-01T10:00:00.000Z',
          is_article: true,
        },
        {
          tweet_id: 'md_2',
          author_username: 'bob',
          text: '# Article Two\nBody',
          created_at: '2026-12-02T10:00:00.000Z',
          is_article: true,
        },
        {
          tweet_id: 'md_3',
          author_username: '',
          text: 'Unknown author tweet',
          created_at: '2026-12-03T10:00:00.000Z',
        },
      ]);

      // 1. Not exported yet -> null
      expect(customStorage.resolveLocalMarkdownPath({ tweet_id: 'md_1', author_username: 'alice' })).toBeNull();

      // 2. Legacy flat markdown exists -> returns legacy path
      const articlesDir = path.join(tmpRoot, 'articles');
      fs.mkdirSync(articlesDir, { recursive: true });
      const legacyMd = path.join(articlesDir, 'tweet_md_2_bob.md');
      fs.writeFileSync(legacyMd, '# Legacy', 'utf-8');
      expect(customStorage.resolveLocalMarkdownPath({ tweet_id: 'md_2', author_username: 'bob' })).toBe(
        path.resolve(legacyMd)
      );

      // 3. Page bundle exported -> returns canonical bundle index.md (and takes priority over legacy)
      const exported = await customStorage.exportSingleTweetMarkdown('md_1', {
        downloadImages: false,
        downloadVideos: false,
      });
      expect(customStorage.resolveLocalMarkdownPath({ tweet_id: 'md_1', author_username: 'alice' })).toBe(
        path.resolve(exported.filePath)
      );

      const bobBundleDir = path.join(articlesDir, 'bob', 'md_2');
      fs.mkdirSync(bobBundleDir, { recursive: true });
      const bobBundleMd = path.join(bobBundleDir, 'index.md');
      fs.writeFileSync(bobBundleMd, '# Canonical', 'utf-8');
      expect(customStorage.resolveLocalMarkdownPath({ tweet_id: 'md_2', author_username: 'bob' })).toBe(
        path.resolve(bobBundleMd)
      );

      // 4. Missing author_username falls back to 'unknown'
      const unknownBundleDir = path.join(articlesDir, 'unknown', 'md_3');
      fs.mkdirSync(unknownBundleDir, { recursive: true });
      const unknownMd = path.join(unknownBundleDir, 'index.md');
      fs.writeFileSync(unknownMd, '# Unknown Author', 'utf-8');
      expect(customStorage.resolveLocalMarkdownPath({ tweet_id: 'md_3', author_username: '' })).toBe(
        path.resolve(unknownMd)
      );

      // 5. Path traversal attempt is safely rejected
      expect(
        customStorage.resolveLocalMarkdownPath({ tweet_id: '../../etc', author_username: '..' })
      ).toBeNull();

      customStorage.close();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('v0.2.0 exportSingleTweetMarkdown: treats non-.md outputPath as directory even if not yet created, and .md file places images/videos beside it', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract_out_target_'));
    try {
      const customStorage = new Storage(
        path.join(tmpRoot, 'data', 'tweets.db'),
        path.join(tmpRoot, 'articles')
      );
      customStorage.saveTweets([
        {
          tweet_id: '777888',
          author_username: 'alice',
          author_name: 'Alice',
          text: '# Output Target Test\nBody content',
          created_at: '2026-12-28T10:00:00.000Z',
          is_article: true,
        },
      ]);

      // 1. Non-existent directory path (no .md suffix) -> creates {newDir}/{author}/{tweet_id}/index.md
      const brandNewDir = path.join(tmpRoot, 'brand_new_export_dir');
      expect(fs.existsSync(brandNewDir)).toBe(false);
      const resDir = await customStorage.exportSingleTweetMarkdown('777888', {
        outputPath: brandNewDir,
        downloadImages: true,
        downloadVideos: false,
      });
      expect(resDir.filePath).toBe(path.join(brandNewDir, 'alice', '777888', 'index.md'));
      expect(fs.existsSync(resDir.filePath)).toBe(true);
      expect(fs.existsSync(path.join(brandNewDir, 'alice', '777888', 'images'))).toBe(true);

      // 2. Explicit .md file path -> writes to file.md and creates sibling images/ directory
      const customFile = path.join(tmpRoot, 'custom_folder', 'note.md');
      const resFile = await customStorage.exportSingleTweetMarkdown('777888', {
        outputPath: customFile,
        downloadImages: true,
        downloadVideos: false,
      });
      expect(resFile.filePath).toBe(path.resolve(customFile));
      expect(fs.existsSync(customFile)).toBe(true);
      expect(fs.existsSync(path.join(tmpRoot, 'custom_folder', 'images'))).toBe(true);

      customStorage.close();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('test_save_tweets_self_heals_broken_video_record_and_cleans_text', () => {
    const thumbUrl =
      'https://pbs.twimg.com/amplify_video_thumb/2138200323902881792/img/nWdAfAZrA-_cKp1o.jpg';
    const mp4Url =
      'https://video.twimg.com/amplify_video/2138200323902881792/vid/avc1/720x1280/GYnCmv-nOWt5izrW.mp4?tag=29';

    // 1. Insert damaged record (poster present, video_url missing, trailing t.co left in text)
    storage.saveTweets([
      {
        tweet_id: '2138279187903291685',
        author_id: '2025547057646493696',
        author_name: '观默',
        author_username: 'guanmo_ai',
        text: '好创意 https://t.co/LVfdBmk4uu',
        created_at: '2026-12-30T14:21:00.000Z',
        media_urls: [thumbUrl],
        video_poster: thumbUrl,
        video_url: undefined,
      },
    ]);

    const broken = storage.getTweetById('2138279187903291685');
    expect(broken?.video_url).toBeUndefined();
    expect(isTweetContentIncomplete(broken!)).toBe(true);

    // 2. Re-save with healed video_url, full media_urls, and stripped text
    storage.saveTweets([
      {
        tweet_id: '2138279187903291685',
        author_id: '2025547057646493696',
        author_name: '观默',
        author_username: 'guanmo_ai',
        text: '好创意',
        created_at: '2026-12-30T14:21:00.000Z',
        media_urls: [thumbUrl, mp4Url],
        video_poster: thumbUrl,
        video_url: mp4Url,
      },
    ]);

    const healed = storage.getTweetById('2138279187903291685');
    expect(healed?.video_url).toBe(mp4Url);
    expect(healed?.video_poster).toBe(thumbUrl);
    expect(healed?.media_urls).toContain(mp4Url);
    expect(healed?.text).toBe('好创意');
    expect(isTweetContentIncomplete(healed!)).toBe(false);
  });
});


