import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { Config } from '../config.js';
import { normalizeTweetDate, isArticleTweet, isNoteTweet, isLongContentTweet, extractTweetId } from '../client/parser.js';
import {
  downloadVideoStream,
  getLocalVideoIfExists,
  resolveVideoDestPath,
  type VideoDownloadProgress,
} from './video-downloader.js';
import type {
  Tweet,
  TrendTopic,
  DeleteFilter,
  DeleteResult,
  TweetQueryOptions,
  BookmarkUpdateResult,
} from '../types.js';

export function isVideoUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return lower.includes('.mp4') || lower.includes('.m3u8') || lower.includes('video.twimg.com');
}

export function parseDurationMs(durationStr: string): number | null {
  const match = durationStr.trim().match(/^(\d+)\s*([dhwm])$/i);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  switch (unit) {
    case 'm':
      return num * 60 * 1000;
    case 'h':
      return num * 3600 * 1000;
    case 'd':
      return num * 24 * 3600 * 1000;
    case 'w':
      return num * 7 * 24 * 3600 * 1000;
    default:
      return null;
  }
}

export async function downloadImage(
  url: string,
  destPath: string,
  timeoutMs = 15000
): Promise<boolean> {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
    return true;
  }

  const dir = path.dirname(destPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fetchOptions: any = {
      headers: {
        // 不设 User-Agent：图片 CDN 不校验 UA（实测有无 UA 均返回 200），
        // 而任何硬编码的版本号都可能与实际客户端不符。
        Referer: 'https://x.com/',
      },
      signal: controller.signal,
    };
    let fetchFn: typeof fetch = fetch;
    if (Config.HTTP_PROXY && !(process as any).versions?.electron) {
      try {
        // 必须与 ProxyAgent 同源导入 undici.fetch，避免 Node 内置 undici 与项目依赖 undici 版本不一致导致
        // `TypeError: invalid onRequestStart method`
        const { fetch: undiciFetch, ProxyAgent } = await import('undici');
        fetchOptions.dispatcher = new ProxyAgent(Config.HTTP_PROXY);
        fetchFn = undiciFetch as unknown as typeof fetch;
      } catch {
        // ignore
      }
    }

    const res = await fetchFn(url, fetchOptions);

    if (res.ok) {
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length > 0) {
        fs.writeFileSync(destPath, buffer);
        return true;
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export class Storage {
  private db: Database.Database;
  public readonly dbPath: string;
  public readonly baseOutputDir: string;

  constructor(dbPath?: string, baseOutputDir?: string) {
    this.dbPath = dbPath || Config.DB_PATH;
    this.baseOutputDir = baseOutputDir || Config.ARTICLES_DIR;
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new Database(this.dbPath);
    this.initDb();
  }

  private initDb(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tweets (
        tweet_id TEXT PRIMARY KEY,
        author_id TEXT,
        author_name TEXT,
        author_username TEXT,
        text TEXT NOT NULL,
        created_at TEXT,
        is_retweet INTEGER DEFAULT 0,
        retweeted_author TEXT,
        retweeted_text TEXT,
        is_quote INTEGER DEFAULT 0,
        quoted_author TEXT,
        quoted_text TEXT,
        like_count INTEGER DEFAULT 0,
        retweet_count INTEGER DEFAULT 0,
        reply_count INTEGER DEFAULT 0,
        view_count INTEGER DEFAULT 0,
        urls TEXT,
        media_urls TEXT,
        video_url TEXT,
        video_poster TEXT,
        is_note_tweet INTEGER DEFAULT 0,
        is_article INTEGER DEFAULT 0,
        source_type TEXT DEFAULT 'legacy',
        list_id TEXT,
        fetched_at TEXT NOT NULL,
        is_bookmarked INTEGER DEFAULT 0,
        bookmarked_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_created_at ON tweets(created_at);
      CREATE INDEX IF NOT EXISTS idx_fetched_at ON tweets(fetched_at);
      CREATE TABLE IF NOT EXISTS trends_cache (
        category TEXT PRIMARY KEY,
        trends_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    // 自动平滑迁移已有历史数据库表结构
    try {
      const columns = this.db.pragma('table_info(tweets)') as { name: string }[];
      const hasSourceType = columns.some((c) => c.name === 'source_type');
      if (!hasSourceType) {
        this.db.exec(`ALTER TABLE tweets ADD COLUMN source_type TEXT DEFAULT 'legacy'`);
      }
      const hasVideoUrl = columns.some((c) => c.name === 'video_url');
      if (!hasVideoUrl) {
        this.db.exec(`ALTER TABLE tweets ADD COLUMN video_url TEXT`);
      }
      const hasVideoPoster = columns.some((c) => c.name === 'video_poster');
      if (!hasVideoPoster) {
        this.db.exec(`ALTER TABLE tweets ADD COLUMN video_poster TEXT`);
      }
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_source_type ON tweets(source_type)`);

      const hasListId = columns.some((c) => c.name === 'list_id');
      if (!hasListId) {
        this.db.exec(`ALTER TABLE tweets ADD COLUMN list_id TEXT`);
      }
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_list_id ON tweets(list_id)`);

      const hasIsNoteTweet = columns.some((c) => c.name === 'is_note_tweet');
      if (!hasIsNoteTweet) {
        this.db.exec(`ALTER TABLE tweets ADD COLUMN is_note_tweet INTEGER DEFAULT 0`);
      }
      const hasIsArticle = columns.some((c) => c.name === 'is_article');
      if (!hasIsArticle) {
        this.db.exec(`ALTER TABLE tweets ADD COLUMN is_article INTEGER DEFAULT 0`);
      }
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_is_note_tweet ON tweets(is_note_tweet)`);
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_is_article ON tweets(is_article)`);

      const hasIsBookmarked = columns.some((c) => c.name === 'is_bookmarked');
      if (!hasIsBookmarked) {
        this.db.exec(`ALTER TABLE tweets ADD COLUMN is_bookmarked INTEGER DEFAULT 0`);
      }
      const hasBookmarkedAt = columns.some((c) => c.name === 'bookmarked_at');
      if (!hasBookmarkedAt) {
        this.db.exec(`ALTER TABLE tweets ADD COLUMN bookmarked_at TEXT`);
      }
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_is_bookmarked ON tweets(is_bookmarked)`);

      // 自动清洗并规范化存量非 ISO-8601 格式的推文时间 (如推特原生 "Wed Aug 26 ...")
      // 确保 SQLite 中字符串排序 ORDER BY created_at DESC 与物理真实时间完全一致
      const nonIsoRows = this.db.prepare(`
        SELECT tweet_id, created_at FROM tweets 
        WHERE created_at NOT LIKE '____-__-__T__:__:__.___Z' 
          AND created_at NOT LIKE '____-__-__T__:__:__Z'
      `).all() as { tweet_id: string; created_at: string }[];

      if (nonIsoRows.length > 0) {
        const updateStmt = this.db.prepare('UPDATE tweets SET created_at = ? WHERE tweet_id = ?');
        const migrateTx = this.db.transaction(() => {
          for (const row of nonIsoRows) {
            const normalized = normalizeTweetDate(row.created_at);
            if (normalized !== row.created_at) {
              updateStmt.run(normalized, row.tweet_id);
            }
          }
        });
        migrateTx();
      }

      // 自动回填历史存量推文的视频链接 (video_url) 与封面图 (video_poster)
      const unpopulatedVideos = this.db.prepare(`
        SELECT tweet_id, media_urls FROM tweets 
        WHERE (video_url IS NULL OR video_url = '') 
          AND media_urls IS NOT NULL 
          AND (media_urls LIKE '%.mp4%' OR media_urls LIKE '%video%')
      `).all() as { tweet_id: string; media_urls: string }[];

      if (unpopulatedVideos.length > 0) {
        const updateVideoStmt = this.db.prepare(
          'UPDATE tweets SET video_url = ?, video_poster = ? WHERE tweet_id = ?'
        );
        const backfillTx = this.db.transaction(() => {
          for (const item of unpopulatedVideos) {
            try {
              const urls = JSON.parse(item.media_urls || '[]') as string[];
              const videoUrl = urls.find((u) => typeof u === 'string' && (u.includes('.mp4') || u.includes('video.twimg.com')));
              const posterUrl = urls.find((u) => typeof u === 'string' && (u.includes('video_thumb') || u.includes('ext_tw_video_thumb')));
              if (videoUrl) {
                updateVideoStmt.run(videoUrl, posterUrl || null, item.tweet_id);
              }
            } catch {
              // ignore malformed json
            }
          }
        });
        backfillTx();
      }

      // 自动清洗历史存量推文中残留的裸短链并转换为 Markdown 超链接，剔除末尾多余媒体短链
      const unformattedRows = this.db.prepare(`
        SELECT tweet_id, text, urls, media_urls FROM tweets
        WHERE text LIKE '%https://t.co/%'
      `).all() as { tweet_id: string; text: string; urls: string; media_urls: string }[];

      if (unformattedRows.length > 0) {
        const updateTextStmt = this.db.prepare('UPDATE tweets SET text = ? WHERE tweet_id = ?');
        const migrateTextTx = this.db.transaction(() => {
          for (const row of unformattedRows) {
            let nextText = row.text;
            // 剔除末尾媒体短链
            if (row.media_urls) {
              nextText = nextText.replace(/\s*https:\/\/t\.co\/[a-zA-Z0-9]+$/g, (match) => {
                const raw = match.trim();
                if (row.urls && row.urls.includes(raw)) return match;
                return '';
              });
            }
            // 转换真实外链为 Markdown 格式 [hostname](url)
            try {
              const parsedUrls = JSON.parse(row.urls || '[]') as string[];
              const validUrls = parsedUrls.filter((u) => typeof u === 'string' && !u.includes('https://t.co/'));
              if (validUrls.length > 0) {
                for (const u of validUrls) {
                  try {
                    const uObj = new URL(u);
                    const label = uObj.hostname.replace(/^www\./, '');
                    nextText = nextText.replace(/https:\/\/t\.co\/[a-zA-Z0-9]+/g, `[${label}](${u})`);
                  } catch {}
                }
              }
            } catch {}

            if (nextText !== row.text) {
              updateTextStmt.run(nextText, row.tweet_id);
            }
          }
        });
        migrateTextTx();
      }

      // 自动清洗历史存量推文中残留的转义换行符字面量 (如 \\n\\n 或 \\r\\n) 还原为物理真实换行符
      const escapedNewlineRows = this.db.prepare(`
        SELECT tweet_id, text, quoted_text, retweeted_text FROM tweets
        WHERE text LIKE '%\\n%' OR quoted_text LIKE '%\\n%' OR retweeted_text LIKE '%\\n%'
      `).all() as { tweet_id: string; text: string; quoted_text?: string; retweeted_text?: string }[];

      if (escapedNewlineRows.length > 0) {
        const updateNewlineStmt = this.db.prepare(
          'UPDATE tweets SET text = ?, quoted_text = ?, retweeted_text = ? WHERE tweet_id = ?'
        );
        const fixNewlineTx = this.db.transaction(() => {
          for (const row of escapedNewlineRows) {
            const cleanText = row.text ? row.text.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n') : row.text;
            const cleanQuoted = row.quoted_text ? row.quoted_text.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n') : row.quoted_text;
            const cleanRetweeted = row.retweeted_text ? row.retweeted_text.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n') : row.retweeted_text;
            updateNewlineStmt.run(cleanText, cleanQuoted || null, cleanRetweeted || null, row.tweet_id);
          }
        });
        fixNewlineTx();
      }

      // 自动回填历史存量推文的 is_note_tweet 与 is_article 属性
      const unclassifiedRows = this.db.prepare(`
        SELECT tweet_id, text, urls FROM tweets
        WHERE (is_note_tweet IS NULL OR is_note_tweet = 0)
          AND (is_article IS NULL OR is_article = 0)
      `).all() as { tweet_id: string; text: string; urls: string }[];

      if (unclassifiedRows.length > 0) {
        const updateClassStmt = this.db.prepare(
          'UPDATE tweets SET is_note_tweet = ?, is_article = ? WHERE tweet_id = ?'
        );
        const classifyTx = this.db.transaction(() => {
          for (const row of unclassifiedRows) {
            let parsedUrls: string[] = [];
            try { parsedUrls = JSON.parse(row.urls || '[]'); } catch {}
            const art = isArticleTweet({ text: row.text, urls: parsedUrls });
            const note = isNoteTweet({ text: row.text, urls: parsedUrls });
            if (art || note) {
              updateClassStmt.run(note ? 1 : 0, art ? 1 : 0, row.tweet_id);
            }
          }
        });
        classifyTx();
      }

      // 自动回填历史存量转推推文中残缺的 retweeted_text (若同博主库中存在对应的专栏长文或原推文)
      const emptyRetweets = this.db
        .prepare(
          `
        SELECT tweet_id, author_username, retweeted_author, text, urls FROM tweets
        WHERE is_retweet = 1 AND (retweeted_text IS NULL OR length(retweeted_text) < 150 OR retweeted_text LIKE 'https://t.co/%')
      `
        )
        .all() as {
        tweet_id: string;
        author_username: string;
        retweeted_author: string;
        text: string;
        urls: string;
      }[];

      if (emptyRetweets.length > 0) {
        const updateRtTextStmt = this.db.prepare(
          'UPDATE tweets SET retweeted_text = ? WHERE tweet_id = ?'
        );
        const backfillRtTx = this.db.transaction(() => {
          for (const rt of emptyRetweets) {
            const author = rt.retweeted_author || rt.author_username;
            const target = this.db
              .prepare(
                `
              SELECT text FROM tweets
              WHERE LOWER(author_username) = LOWER(?) AND is_retweet = 0 AND length(text) > 300
              ORDER BY created_at DESC
              LIMIT 1
            `
              )
              .get(author) as { text: string } | undefined;

            if (target && target.text) {
              updateRtTextStmt.run(target.text, rt.tweet_id);
            }
          }
        });
        backfillRtTx();
      }
    } catch {
      // 忽略迁移警告
    }
  }

  public saveTweets(
    tweets: Partial<Tweet>[],
    defaultSourceType: 'following' | 'recommended' | 'search' | 'trends' | 'user' | 'list' | 'legacy' = 'following',
    listId?: string
  ): { inserted: number; skipped: number } {
    let inserted = 0;
    let skipped = 0;
    const nowIso = new Date().toISOString();

    const insertStmt = this.db.prepare(`
      INSERT INTO tweets (
        tweet_id, author_id, author_name, author_username,
        text, created_at, is_retweet, retweeted_author, retweeted_text,
        is_quote, quoted_author, quoted_text, like_count, retweet_count,
        reply_count, view_count, urls, media_urls, video_url, video_poster,
        is_note_tweet, is_article, source_type, list_id, fetched_at
      ) VALUES (
        @tweet_id, @author_id, @author_name, @author_username,
        @text, @created_at, @is_retweet, @retweeted_author, @retweeted_text,
        @is_quote, @quoted_author, @quoted_text, @like_count, @retweet_count,
        @reply_count, @view_count, @urls, @media_urls, @video_url, @video_poster,
        @is_note_tweet, @is_article, @source_type, @list_id, @fetched_at
      )
    `);

    const transaction = this.db.transaction((items: Partial<Tweet>[]) => {
      for (const item of items) {
        if (!item.tweet_id || !item.text) continue;
        const isArticle = item.is_article !== undefined ? (item.is_article ? 1 : 0) : isArticleTweet(item) ? 1 : 0;
        const isNote = item.is_note_tweet !== undefined ? (item.is_note_tweet ? 1 : 0) : isNoteTweet(item) ? 1 : 0;
        try {
          insertStmt.run({
            tweet_id: item.tweet_id,
            author_id: item.author_id || '',
            author_name: item.author_name || 'Unknown',
            author_username: item.author_username || 'unknown',
            text: item.text,
            created_at: normalizeTweetDate(item.created_at),
            is_retweet: item.is_retweet ? 1 : 0,
            retweeted_author: item.retweeted_author || null,
            retweeted_text: item.retweeted_text || null,
            is_quote: item.is_quote ? 1 : 0,
            quoted_author: item.quoted_author || null,
            quoted_text: item.quoted_text || null,
            like_count: item.like_count || 0,
            retweet_count: item.retweet_count || 0,
            reply_count: item.reply_count || 0,
            view_count: item.view_count || 0,
            urls: JSON.stringify(item.urls || []),
            media_urls: JSON.stringify(item.media_urls || []),
            video_url: item.video_url || null,
            video_poster: item.video_poster || null,
            is_note_tweet: isNote,
            is_article: isArticle,
            source_type: item.source_type || defaultSourceType || 'following',
            list_id: item.list_id || listId || null,
            fetched_at: item.fetched_at || nowIso,
          });
          inserted++;
        } catch (err: unknown) {
          if (err && typeof err === 'object' && 'code' in err && err.code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
            const existing = this.getTweetById(item.tweet_id!);
            if (existing) {
              // 1. 防死锁与历史认领晋级 (Legacy Promotion)：
              // 若该推文在库中当前为 'legacy' 状态，而本次抓取来自明确数据源 (defaultSourceType !== 'legacy')
              // 则将其 source_type 晋级更新为明确的正式来源，彻底解开历史数据死锁！
              const shouldPromoteSource =
                existing.source_type === 'legacy' && defaultSourceType && defaultSourceType !== 'legacy';
              const targetSourceType = shouldPromoteSource ? defaultSourceType : existing.source_type;

              // 2. 富文本与媒体补齐
              const hasRicherContent =
                item.text &&
                (item.text.length > (existing.text || '').length ||
                  (item.media_urls?.length || 0) > (existing.media_urls?.length || 0) ||
                  Boolean(item.video_url && !existing.video_url));

              this.db
                .prepare(
                  `
                UPDATE tweets SET
                  text = CASE WHEN ? THEN ? ELSE text END,
                  media_urls = CASE WHEN ? THEN ? ELSE media_urls END,
                  urls = CASE WHEN ? THEN ? ELSE urls END,
                  video_url = COALESCE(?, video_url),
                  video_poster = COALESCE(?, video_poster),
                  is_note_tweet = CASE WHEN ? THEN ? ELSE is_note_tweet END,
                  is_article = CASE WHEN ? THEN ? ELSE is_article END,
                  source_type = ?,
                  list_id = COALESCE(?, list_id),
                  like_count = ?,
                  retweet_count = ?,
                  reply_count = ?,
                  view_count = ?,
                  fetched_at = ?
                WHERE tweet_id = ?
              `
                )
                .run(
                  hasRicherContent ? 1 : 0,
                  item.text || existing.text,
                  hasRicherContent ? 1 : 0,
                  JSON.stringify(item.media_urls || existing.media_urls || []),
                  hasRicherContent ? 1 : 0,
                  JSON.stringify(item.urls || existing.urls || []),
                  item.video_url || null,
                  item.video_poster || null,
                  isNote ? 1 : 0,
                  isNote,
                  isArticle ? 1 : 0,
                  isArticle,
                  targetSourceType,
                  item.list_id || listId || null,
                  item.like_count ?? existing.like_count,
                  item.retweet_count ?? existing.retweet_count,
                  item.reply_count ?? existing.reply_count,
                  item.view_count ?? existing.view_count,
                  nowIso,
                  item.tweet_id!
                );
            }
            skipped++;
          } else {
            throw err;
          }
        }
      }
    });

    transaction(tweets);
    return { inserted, skipped };
  }

  public getUnsummarizedTweets(options: {
    hours?: number;
    limit?: number;
    minLikes?: number;
    minRetweets?: number;
  } = {}): Tweet[] {
    const hours = options.hours ?? 24;
    const limit = options.limit ?? 150;
    const minLikes = options.minLikes ?? 0;
    const minRetweets = options.minRetweets ?? 0;

    const cutoff = new Date(Date.now() - hours * 3600 * 1000).toISOString();

    const stmt = this.db.prepare(`
      SELECT * FROM tweets
      WHERE fetched_at >= ? AND like_count >= ? AND retweet_count >= ?
      ORDER BY created_at DESC, tweet_id DESC
      LIMIT ?
    `);

    const rows = stmt.all(cutoff, minLikes, minRetweets, limit) as Record<string, unknown>[];
    return rows.map(this.mapRowToTweet);
  }

  public getTotalCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) as count FROM tweets').get() as { count: number };
    return row ? row.count : 0;
  }

  public getBookmarkedCount(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM tweets WHERE is_bookmarked = 1')
      .get() as { count: number };
    return row ? row.count : 0;
  }

  public setTweetBookmarked(tweetId: string, bookmarked: boolean): boolean {
    const cleanId = extractTweetId(tweetId) || tweetId.trim();
    if (!cleanId) return false;
    const info = this.db
      .prepare('UPDATE tweets SET is_bookmarked = ?, bookmarked_at = ? WHERE tweet_id = ?')
      .run(bookmarked ? 1 : 0, bookmarked ? new Date().toISOString() : null, cleanId);
    return info.changes > 0;
  }

  public setTweetsBookmarked(tweetIds: string[], bookmarked: boolean): BookmarkUpdateResult {
    const uniqueIds = Array.from(
      new Set(
        (tweetIds || [])
          .map((id) => extractTweetId(id) || id.trim())
          .filter(Boolean)
      )
    );
    if (uniqueIds.length === 0) {
      return { updatedCount: 0, bookmarkedCount: this.getBookmarkedCount() };
    }
    const nowIso = bookmarked ? new Date().toISOString() : null;
    const stmt = this.db.prepare(
      'UPDATE tweets SET is_bookmarked = ?, bookmarked_at = ? WHERE tweet_id = ?'
    );
    let updatedCount = 0;
    const tx = this.db.transaction(() => {
      for (const id of uniqueIds) {
        const res = stmt.run(bookmarked ? 1 : 0, nowIso, id);
        updatedCount += res.changes;
      }
    });
    tx();
    return {
      updatedCount,
      bookmarkedCount: this.getBookmarkedCount(),
    };
  }

  private buildWhereClauses(options: TweetQueryOptions): {
    whereClauses: string[];
    params: (string | number)[];
  } {
    const minLikes = options.minLikes ?? 0;
    const minRetweets = options.minRetweets ?? 0;

    const whereClauses: string[] = ['like_count >= ?', 'retweet_count >= ?'];
    const params: (string | number)[] = [minLikes, minRetweets];

    // 0. 收藏维度筛选（独立正交布尔维，可叠加类型/关键词/互动阈值筛选）
    if (options.bookmarkedOnly) {
      whereClauses.push('is_bookmarked = 1');
    }

    // 1. 博主追踪维度：若显式指定了博主，彻底放开 source_type 限制，聚合该博主在全库的所有推文（关注流、搜索或列表）
    // 支持模糊匹配博主用户名（账号ID）或博主昵称（author_name）
    if (options.user && options.user.trim()) {
      const u = `%${options.user.replace(/^@/, '').trim().toLowerCase()}%`;
      whereClauses.push('(LOWER(author_username) LIKE ? OR LOWER(author_name) LIKE ?)');
      params.push(u, u);
    } else if (options.sourceType && options.sourceType !== 'all') {
      // 2. 按数据源筛选
      if (options.sourceType === 'following') {
        whereClauses.push(`source_type IN ('following', 'legacy')`);
      } else if (options.sourceType === 'user') {
        whereClauses.push(`(source_type = 'user' OR source_type = 'legacy')`);
      } else if (options.sourceType === 'list') {
        // 监控列表：若指定了具体 listId，精准匹配 list_id
        if (options.listId && options.listId.trim()) {
          whereClauses.push('(list_id = ? OR (source_type = \'list\' AND list_id IS NULL))');
          params.push(options.listId.trim());
        } else {
          whereClauses.push(`source_type = 'list'`);
        }
      } else if (options.sourceType === 'search') {
        // 全网搜索：
        // 若带有 query，彻底放开 source_type 限制，直接对本地全库执行全文搜索！
        // 若未提供 query，则退化展示已抓取的 search 或全量推文
        if (!options.query || !options.query.trim()) {
          whereClauses.push(`(source_type = 'search' OR source_type = 'legacy')`);
        }
      } else {
        whereClauses.push('source_type = ?');
        params.push(options.sourceType);
      }
    }

    // 3. 按内容类型互斥筛选（优先级：article > note > short，并排除历史脏数据中纯 RT 转发壳）
    if (options.contentType && options.contentType !== 'all') {
      const isArticleSql = `(is_article = 1 AND NOT ((is_retweet = 1 OR text LIKE 'RT @%') AND text NOT LIKE '# %'))`;
      const isNoteSql = `(is_note_tweet = 1 OR length(text) > 280)`;
      if (options.contentType === 'article') {
        whereClauses.push(isArticleSql);
      } else if (options.contentType === 'note') {
        whereClauses.push(`(NOT ${isArticleSql} AND ${isNoteSql})`);
      } else if (options.contentType === 'short') {
        whereClauses.push(`(NOT ${isArticleSql} AND NOT ${isNoteSql})`);
      }
    }

    // 4. 关键词全文模糊检索：智能命中推文 ID、URL 提取 ID、正文、作者名或 Handle
    if (options.query && options.query.trim()) {
      const raw = options.query.trim();
      const matchTweetId = raw.match(/status\/(\d{5,})/) || raw.match(/^(\d{5,})$/);
      if (matchTweetId) {
        whereClauses.push('(tweet_id = ? OR LOWER(text) LIKE ?)');
        params.push(matchTweetId[1], `%${raw.toLowerCase()}%`);
      } else {
        const q = `%${raw.toLowerCase()}%`;
        whereClauses.push(
          '(tweet_id = ? OR LOWER(text) LIKE ? OR LOWER(author_username) LIKE ? OR LOWER(author_name) LIKE ?)'
        );
        params.push(raw, q, q, q);
      }
    }

    return { whereClauses, params };
  }

  public static resolveOrderBySql(sortBy?: TweetQueryOptions['sortBy']): string {
    switch (sortBy) {
      case 'bookmarked_at':
        return 'bookmarked_at DESC, created_at DESC, tweet_id DESC';
      case 'fetched_at':
        return 'fetched_at DESC, tweet_id DESC';
      case 'likes':
        return 'like_count DESC, created_at DESC, tweet_id DESC';
      case 'views':
        return 'view_count DESC, created_at DESC, tweet_id DESC';
      case 'created_at':
      default:
        return 'created_at DESC, tweet_id DESC';
    }
  }

  public queryTweets(options: TweetQueryOptions = {}): Tweet[] {
    const limit = options.limit ?? 50;
    const offset = options.offset ?? 0;

    const { whereClauses, params } = this.buildWhereClauses(options);
    const orderBySql = Storage.resolveOrderBySql(options.sortBy);

    const sql = `
      SELECT * FROM tweets
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY ${orderBySql}
      LIMIT ? OFFSET ?
    `;

    const rows = this.db.prepare(sql).all(...params, limit, offset) as Record<string, unknown>[];
    return rows.map(this.mapRowToTweet.bind(this));
  }

  public countTweets(options: TweetQueryOptions = {}): number {
    const { whereClauses, params } = this.buildWhereClauses(options);

    const sql = `SELECT COUNT(*) as total FROM tweets WHERE ${whereClauses.join(' AND ')}`;
    const row = this.db.prepare(sql).get(...params) as { total: number } | undefined;
    return row?.total ?? 0;
  }

  public getRecentTweets(options: {
    limit?: number;
    offset?: number;
    minLikes?: number;
    minRetweets?: number;
    sourceType?: 'following' | 'search' | 'trends' | 'user' | 'list' | 'all';
  } = {}): Tweet[] {
    return this.queryTweets(options);
  }

  public getTweetById(tweetId: string): Tweet | null {
    const row = this.db.prepare('SELECT * FROM tweets WHERE tweet_id = ?').get(tweetId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRowToTweet(row) : null;
  }

  public getTweetsByUser(
    username: string,
    options: { limit?: number; offset?: number; minLikes?: number; minRetweets?: number } = {}
  ): Tweet[] {
    return this.queryTweets({ ...options, user: username });
  }

  public searchLocalTweets(
    query: string,
    options: { limit?: number; offset?: number; minLikes?: number; minRetweets?: number } = {}
  ): Tweet[] {
    return this.queryTweets({ ...options, query });
  }

  public getCachedTrends(category: string): { trends: TrendTopic[]; updatedAt: string } | null {
    const row = this.db
      .prepare('SELECT trends_json, updated_at FROM trends_cache WHERE category = ?')
      .get(category.toLowerCase()) as { trends_json: string; updated_at: string } | undefined;
    if (!row) return null;
    try {
      const trends = JSON.parse(row.trends_json) as TrendTopic[];
      return { trends, updatedAt: row.updated_at };
    } catch {
      return null;
    }
  }

  public saveCachedTrends(category: string, trends: TrendTopic[]): void {
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `
      INSERT INTO trends_cache (category, trends_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(category) DO UPDATE SET
        trends_json = excluded.trends_json,
        updated_at = excluded.updated_at
    `
      )
      .run(category.toLowerCase(), JSON.stringify(trends), nowIso);
  }

  public getThreadTweets(tweetId: string): Tweet[] {
    const primary = this.getTweetById(tweetId);
    if (!primary || !primary.fetched_at) return [];

    const stmt = this.db.prepare(`
      SELECT * FROM tweets
      WHERE LOWER(author_username) = LOWER(?) AND fetched_at = ?
      ORDER BY tweet_id ASC
    `);

    const rows = stmt.all(primary.author_username, primary.fetched_at) as Record<string, unknown>[];
    return rows.map(this.mapRowToTweet);
  }

  public exportMarkdown(options: {
    outputFile?: string;
    limit?: number;
    minLikes?: number;
    minRetweets?: number;
  } = {}): string {
    const limit = options.limit ?? 200;
    const minLikes = options.minLikes ?? 0;
    const minRetweets = options.minRetweets ?? 0;

    const tweets = this.getRecentTweets({ limit, minLikes, minRetweets });
    const today = new Date().toISOString().slice(0, 10);
    const defaultFile = path.join(this.baseOutputDir, `tweets_${today}.md`);
    let filePath = options.outputFile || defaultFile;

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, `tweets_${today}.md`);
    }

    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const filterDesc: string[] = [];
    if (minLikes > 0) filterDesc.push(`赞数 ≥ ${minLikes}`);
    if (minRetweets > 0) filterDesc.push(`转发 ≥ ${minRetweets}`);
    const filterStr = filterDesc.length ? `（筛选: ${filterDesc.join(', ')}）` : '';

    const lines: string[] = [
      `# 📚 X 推文存档 (${today})`,
      `\n> 本地数据库共计 **${this.getTotalCount()}** 条推文，本文件展示符合条件的最近 **${tweets.length}** 条推文${filterStr}。\n`,
      '---\n',
    ];

    tweets.forEach((t, idx) => {
      const urlTwitter = `https://x.com/${t.author_username}/status/${t.tweet_id}`;
      lines.push(`### ${idx + 1}. [${t.author_name} (@${t.author_username})](${urlTwitter})`);
      lines.push(
        `- **发布时间**: \`${t.created_at}\` | **互动**: ❤️ \`${t.like_count}\`  🔁 \`${t.retweet_count}\`  👁️ \`${t.view_count || 0}\` | **ID**: \`${t.tweet_id}\``
      );
      lines.push(`\n${t.text}\n`);

      if (t.is_retweet) {
        lines.push(`> 🔁 **转推自 @${t.retweeted_author}**:\n> ${t.retweeted_text}\n`);
      } else if (t.is_quote) {
        lines.push(`> 💬 **引用推文 @${t.quoted_author}**:\n> ${t.quoted_text}\n`);
      }

      if (t.urls && t.urls.length > 0) {
        lines.push(`- 🔗 包含链接: ${t.urls.map((u) => `[${u}](${u})`).join(', ')}`);
      }
      if (t.media_urls && t.media_urls.length > 0) {
        lines.push(
          `- 🖼️ 媒体附件: ${t.media_urls.map((m, i) => `[附件 ${i + 1}](${m})`).join(', ')}`
        );
      }
      lines.push('\n---\n');
    });

    fs.writeFileSync(filePath, lines.join('\n'), 'utf-8');
    return filePath;
  }

  /**
   * 解析推文对应的本地已导出 Markdown 绝对路径。
   * 优先命中标准 Page Bundle `{baseOutputDir}/{author}/{tweet_id}/index.md`，
   * 其次兼容旧版平铺归档 `{baseOutputDir}/tweet_{tweet_id}_{author}.md`；
   * 磁盘尚未落盘或路径非法时返回 null。
   */
  public resolveLocalMarkdownPath(
    tweet: Pick<Tweet, 'tweet_id' | 'author_username'>
  ): string | null {
    const primaryId = String(tweet.tweet_id || '').trim();
    if (!primaryId) return null;
    const authorUser = (tweet.author_username || '').trim() || 'unknown';

    const rootAbs = path.resolve(this.baseOutputDir);
    const isWithinRoot = (candidate: string): boolean => {
      const resolved = path.resolve(candidate);
      const rel = path.relative(rootAbs, resolved);
      return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
    };

    const canonicalMd = path.resolve(rootAbs, authorUser, primaryId, 'index.md');
    if (isWithinRoot(canonicalMd) && fs.existsSync(canonicalMd) && fs.statSync(canonicalMd).isFile()) {
      return canonicalMd;
    }

    const legacyMd = path.resolve(rootAbs, `tweet_${primaryId}_${authorUser}.md`);
    if (isWithinRoot(legacyMd) && fs.existsSync(legacyMd) && fs.statSync(legacyMd).isFile()) {
      return legacyMd;
    }

    return null;
  }

  public async exportSingleTweetMarkdown(
    tweetId: string,
    options: {
      outputPath?: string;
      downloadImages?: boolean;
      downloadVideos?: boolean;
      fetchAuthorReplies?: boolean;
      onVideoProgress?: (info: { videoUrl: string; index: number; total: number } & VideoDownloadProgress) => void;
    } = {}
  ): Promise<{
    filePath: string;
    downloadedImagesCount: number;
    downloadedVideosCount: number;
    downloadedVideos: string[];
  }> {
    const primaryTweet = this.getTweetById(tweetId);
    if (!primaryTweet) {
      throw new Error(`推文 ID \`${tweetId}\` 不存在于本地数据库中。`);
    }

    const shouldIncludeReplies = options.fetchAuthorReplies ?? Config.FETCH_AUTHOR_REPLIES;
    const thread = shouldIncludeReplies ? this.getThreadTweets(tweetId) : [];
    const allTweets = thread.length ? thread : [primaryTweet];

    const authorUser = primaryTweet.author_username || 'unknown';
    const primaryId = String(primaryTweet.tweet_id);

    let bundleDir = path.join(this.baseOutputDir, authorUser, primaryId);
    let mdFile = path.join(bundleDir, 'index.md');

    if (options.outputPath) {
      const p = path.resolve(options.outputPath);
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        bundleDir = path.join(p, authorUser, primaryId);
        mdFile = path.join(bundleDir, 'index.md');
      } else {
        mdFile = p;
        bundleDir = path.dirname(mdFile);
      }
    }

    if (!fs.existsSync(bundleDir)) fs.mkdirSync(bundleDir, { recursive: true });

    const tweetImagesDir = path.join(bundleDir, 'images');
    const shouldDownload = options.downloadImages ?? true;
    const shouldDownloadVideos = options.downloadVideos ?? Config.AUTO_DOWNLOAD_VIDEOS;

    if (shouldDownload && !fs.existsSync(tweetImagesDir)) {
      fs.mkdirSync(tweetImagesDir, { recursive: true });
    }

    let dlCount = 0;
    const downloadedVideos: string[] = [];
    const lines: string[] = [
      `# 📝 推文归档: @${authorUser} (${primaryTweet.tweet_id})`,
      `\n> 来源博主: **${primaryTweet.author_name}** (@${authorUser}) | 原文链接: https://x.com/${authorUser}/status/${primaryId}\n`,
      '---\n',
    ];

    const isMultiChapter = allTweets.length > 1;
    const inlineVideoRegex = /🎬\s*\[视频\]\((https?:\/\/[^\s)"]+)(?:\s+"poster=[^\s"]+")?\)/g;

    for (let idx = 0; idx < allTweets.length; idx++) {
      const t = allTweets[idx];
      if (isMultiChapter) {
        lines.push(`### 篇章 ${idx + 1} (ID: \`${t.tweet_id}\`)`);
      }
      lines.push(
        `- **发布时间**: \`${t.created_at}\` | **互动**: ❤️ \`${t.like_count}\`  🔁 \`${t.retweet_count}\`  👁️ \`${t.view_count || 0}\``
      );
      let tweetBody = (t.text || '').replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
      // 1. 若正文末尾残留媒体短链且该推文含配图，安全剔除末尾多余短链
      if (t.media_urls && t.media_urls.length > 0) {
        tweetBody = tweetBody.replace(/\s*https:\/\/t\.co\/[a-zA-Z0-9]+$/g, (match) => {
          const raw = match.trim();
          if (t.urls && t.urls.includes(raw)) return match;
          return '';
        });
      }
      // 2. 若推文含有 urls 且正文中存在未转换的 t.co 短链，自动对齐为 Markdown 链接 [hostname](url)
      if (t.urls && t.urls.length > 0 && tweetBody.includes('https://t.co/')) {
        const validUrls = t.urls.filter((u) => !u.includes('https://t.co/'));
        if (validUrls.length > 0) {
          for (const u of validUrls) {
            try {
              const uObj = new URL(u);
              const label = uObj.hostname.replace(/^www\./, '');
              tweetBody = tweetBody.replace(/https:\/\/t\.co\/[a-zA-Z0-9]+/g, `[${label}](${u})`);
            } catch {}
          }
        }
      }

      const extraMediaLines: string[] = [];

      if (t.is_retweet) {
        lines.push(`> 🔁 **转推自 @${t.retweeted_author}**:\n> ${t.retweeted_text}\n`);
      } else if (t.is_quote) {
        lines.push(`> 💬 **引用推文 @${t.quoted_author}**:\n> ${t.quoted_text}\n`);
      }

      // 收集本推文全部视频 URL（video_url + media_urls + 正文内联视频，去重保序）
      const tweetVideoUrls: string[] = [];
      const addVideoUrl = (u?: string) => {
        if (u && isVideoUrl(u) && !tweetVideoUrls.includes(u)) {
          tweetVideoUrls.push(u);
        }
      };
      addVideoUrl(t.video_url);
      for (const m of t.media_urls || []) addVideoUrl(m);
      let inlineMatch: RegExpExecArray | null;
      inlineVideoRegex.lastIndex = 0;
      while ((inlineMatch = inlineVideoRegex.exec(tweetBody)) !== null) {
        addVideoUrl(inlineMatch[1]);
      }

      // 按需流式下载视频至 Page Bundle videos/（若目标目录非默认归档目录，优先复用默认归档目录中的已缓存视频）
      const canonicalBundleDir = path.join(this.baseOutputDir, authorUser, primaryId);
      if (shouldDownloadVideos && tweetVideoUrls.length > 0) {
        for (let vIdx = 0; vIdx < tweetVideoUrls.length; vIdx++) {
          const vUrl = tweetVideoUrls[vIdx];
          const destPath = resolveVideoDestPath(bundleDir, vUrl);
          if (bundleDir !== canonicalBundleDir && !fs.existsSync(destPath)) {
            const cachedVid = getLocalVideoIfExists(canonicalBundleDir, vUrl);
            if (cachedVid && fs.existsSync(cachedVid.localPath)) {
              fs.mkdirSync(path.dirname(destPath), { recursive: true });
              fs.copyFileSync(cachedVid.localPath, destPath);
            }
          }
          const dlRes = await downloadVideoStream({
            url: vUrl,
            destPath,
            onProgress: (p) =>
              options.onVideoProgress?.({
                videoUrl: vUrl,
                index: vIdx,
                total: tweetVideoUrls.length,
                ...p,
              }),
          });
          if (dlRes.success && dlRes.localPath && !downloadedVideos.includes(dlRes.localPath)) {
            downloadedVideos.push(dlRes.localPath);
          }
        }
      }

      // 建立本地已落盘视频映射（无论本次是否触发新下载，均自动关联已有本地视频）
      const localVideoRelMap = new Map<string, string>();
      for (const vUrl of tweetVideoUrls) {
        const existing = getLocalVideoIfExists(bundleDir, vUrl);
        if (existing) {
          const rel = `videos/${path.basename(existing.localPath)}`;
          localVideoRelMap.set(vUrl, rel);
        }
      }

      // 将正文中已落盘的视频标记同步关联到本地相对路径，同时保留原视频链接
      if (localVideoRelMap.size > 0) {
        inlineVideoRegex.lastIndex = 0;
        tweetBody = tweetBody.replace(inlineVideoRegex, (fullMatch, matchedUrl: string) => {
          const rel = localVideoRelMap.get(matchedUrl);
          if (!rel) return fullMatch;
          return `🎬 [本地视频](${rel})（[原视频链接](${matchedUrl})）`;
        });
      }

      if (t.media_urls && t.media_urls.length > 0) {
        const mediaEntries = t.media_urls.map((mediaUrl, mIdx) => {
          let ext = '.jpg';
          let rawStem = `img_${mIdx + 1}`;
          try {
            const urlObj = new URL(mediaUrl);
            const cleanPath = urlObj.pathname;
            const origName = path.basename(cleanPath);
            const detectedExt = path.extname(origName).toLowerCase();
            if (detectedExt && ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(detectedExt)) {
              ext = detectedExt;
            } else {
              const format = urlObj.searchParams.get('format');
              ext = format ? `.${format.toLowerCase()}` : '.jpg';
            }
            const stem = path.basename(origName, path.extname(origName));
            if (stem) rawStem = stem;
          } catch {
            // fallback to default
          }
          const cleanStem = rawStem.replace(/[^\w\-_.]/g, '_').slice(0, 30) || `img_${mIdx + 1}`;
          const isPrimary = idx === 0;
          const imgFilename = isPrimary
            ? `${mIdx + 1}_${cleanStem}${ext}`
            : `${t.tweet_id}_${mIdx + 1}_${cleanStem}${ext}`;
          const localDest = path.join(tweetImagesDir, imgFilename);
          const localRel = `images/${imgFilename}`;
          return { mediaUrl, mIdx, localDest, localRel };
        });

        // Concurrently copy cached images or download non-video images
        const downloadResults = await Promise.all(
          mediaEntries.map(async (entry) => {
            if (isVideoUrl(entry.mediaUrl) || !shouldDownload) return false;
            if (bundleDir !== canonicalBundleDir && !fs.existsSync(entry.localDest)) {
              const cachedImg = path.join(canonicalBundleDir, 'images', path.basename(entry.localDest));
              if (fs.existsSync(cachedImg) && fs.statSync(cachedImg).size > 0) {
                fs.mkdirSync(path.dirname(entry.localDest), { recursive: true });
                fs.copyFileSync(cachedImg, entry.localDest);
                return true;
              }
            }
            return await downloadImage(entry.mediaUrl, entry.localDest);
          })
        );

        for (let mIdx = 0; mIdx < mediaEntries.length; mIdx++) {
          const entry = mediaEntries[mIdx];
          const ok = downloadResults[mIdx];
          if (isVideoUrl(entry.mediaUrl)) {
            const localRel = localVideoRelMap.get(entry.mediaUrl);
            if (!tweetBody.includes(entry.mediaUrl)) {
              if (localRel) {
                extraMediaLines.push(`- 🎥 [本地视频](${localRel})（[原视频链接](${entry.mediaUrl})）`);
              } else {
                extraMediaLines.push(`- 🎥 [视频/音频流](${entry.mediaUrl})`);
              }
            }
          } else if (shouldDownload && ok) {
            dlCount++;
            if (tweetBody.includes(entry.mediaUrl)) {
              tweetBody = tweetBody.replaceAll(entry.mediaUrl, entry.localRel);
            } else {
              extraMediaLines.push(`![图片 ${mIdx + 1}](${entry.localRel})`);
            }
          } else {
            if (!tweetBody.includes(entry.mediaUrl)) {
              extraMediaLines.push(`![图片 ${mIdx + 1}](${entry.mediaUrl})`);
            }
          }
        }
      }

      // 若推文仅存在 video_url 而 media_urls 为空，也补录到附件区
      if (t.video_url && isVideoUrl(t.video_url) && !(t.media_urls || []).includes(t.video_url)) {
        if (!tweetBody.includes(t.video_url)) {
          const localRel = localVideoRelMap.get(t.video_url);
          if (localRel) {
            extraMediaLines.push(`- 🎥 [本地视频](${localRel})（[原视频链接](${t.video_url})）`);
          } else {
            extraMediaLines.push(`- 🎥 [视频/音频流](${t.video_url})`);
          }
        }
      }

      lines.push(`\n${tweetBody}\n`);
      if (extraMediaLines.length > 0) {
        lines.push(`\n#### 媒体附件:`);
        lines.push(...extraMediaLines);
      }
      lines.push('\n---\n');
    }

    fs.writeFileSync(mdFile, lines.join('\n'), 'utf-8');
    return {
      filePath: mdFile,
      downloadedImagesCount: dlCount,
      downloadedVideosCount: downloadedVideos.length,
      downloadedVideos,
    };
  }

  /**
   * 将多篇已选推文合并导出到一个单一自包含目录：
   * `{targetDir}/{bundleName}/index.md` + `images/` +（按开关/缓存）`videos/`。
   * 优先复用默认归档目录中的本地缓存图片/视频，避免重复下载；文件名带 tweet_id 前缀防止跨篇冲突。
   */
  public async exportMergedTweetsMarkdown(
    tweetIds: string[],
    targetDir: string,
    options: {
      bundleName?: string;
      downloadImages?: boolean;
      downloadVideos?: boolean;
      fetchAuthorReplies?: boolean;
      onVideoProgress?: (info: { videoUrl: string; index: number; total: number } & VideoDownloadProgress) => void;
    } = {}
  ): Promise<{
    bundleDir: string;
    filePath: string;
    exportedCount: number;
    downloadedImagesCount: number;
    downloadedVideosCount: number;
    downloadedVideos: string[];
  }> {
    const resolvedTarget = path.resolve(targetDir);
    if (!fs.existsSync(resolvedTarget)) {
      fs.mkdirSync(resolvedTarget, { recursive: true });
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const bundleName = options.bundleName?.trim() || `xtract_export_${stamp}`;
    const bundleDir = path.join(resolvedTarget, bundleName);
    if (!fs.existsSync(bundleDir)) {
      fs.mkdirSync(bundleDir, { recursive: true });
    }

    const mdFile = path.join(bundleDir, 'index.md');
    const imagesDir = path.join(bundleDir, 'images');
    const shouldDownloadImages = options.downloadImages ?? true;
    const shouldDownloadVideos = options.downloadVideos ?? Config.AUTO_DOWNLOAD_VIDEOS;
    const shouldIncludeReplies = options.fetchAuthorReplies ?? Config.FETCH_AUTHOR_REPLIES;

    let dlImagesCount = 0;
    const downloadedVideos: string[] = [];
    const inlineVideoRegex = /🎬\s*\[视频\]\((https?:\/\/[^\s)"]+)(?:\s+"poster=[^\s"]+")?\)/g;

    const validPrimaryTweets: Tweet[] = [];
    for (const id of tweetIds) {
      const t = this.getTweetById(id);
      if (t) validPrimaryTweets.push(t);
    }

    const tocLines: string[] = [];
    const sectionBlocks: string[] = [];

    for (let artIdx = 0; artIdx < validPrimaryTweets.length; artIdx++) {
      const primaryTweet = validPrimaryTweets[artIdx];
      const authorUser = primaryTweet.author_username || 'unknown';
      const primaryId = String(primaryTweet.tweet_id);
      const canonicalBundleDir = path.join(this.baseOutputDir, authorUser, primaryId);
      const thread = shouldIncludeReplies ? this.getThreadTweets(primaryId) : [];
      const allTweets = thread.length ? thread : [primaryTweet];

      const rawFirstLine = (primaryTweet.text || '')
        .split('\n')
        .map((l) => l.replace(/^#+\s*/, '').trim())
        .find((l) => l.length > 0 && !l.startsWith('![')) || `推文 ${primaryId}`;
      const displayTitle = rawFirstLine.slice(0, 80);

      tocLines.push(`${artIdx + 1}. **@${authorUser}** — ${displayTitle}（[原文](https://x.com/${authorUser}/status/${primaryId})）`);

      const lines: string[] = [
        `## ${artIdx + 1}. ${displayTitle}`,
        `\n> 作者: **${primaryTweet.author_name}** (@${authorUser}) | 发布时间: \`${primaryTweet.created_at}\` | 互动: ❤️ \`${primaryTweet.like_count}\` 🔁 \`${primaryTweet.retweet_count}\` 👁️ \`${primaryTweet.view_count || 0}\` | [原文链接](https://x.com/${authorUser}/status/${primaryId})\n`,
      ];

      const isMultiChapter = allTweets.length > 1;
      for (let idx = 0; idx < allTweets.length; idx++) {
        const t = allTweets[idx];
        if (isMultiChapter) {
          lines.push(`### 篇章 ${idx + 1} (ID: \`${t.tweet_id}\`)`);
        }

        let tweetBody = (t.text || '').replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
        if (t.media_urls && t.media_urls.length > 0) {
          tweetBody = tweetBody.replace(/\s*https:\/\/t\.co\/[a-zA-Z0-9]+$/g, (match) => {
            const raw = match.trim();
            if (t.urls && t.urls.includes(raw)) return match;
            return '';
          });
        }
        if (t.urls && t.urls.length > 0 && tweetBody.includes('https://t.co/')) {
          const validUrls = t.urls.filter((u) => !u.includes('https://t.co/'));
          for (const u of validUrls) {
            try {
              const uObj = new URL(u);
              const label = uObj.hostname.replace(/^www\./, '');
              tweetBody = tweetBody.replace(/https:\/\/t\.co\/[a-zA-Z0-9]+/g, `[${label}](${u})`);
            } catch {}
          }
        }

        if (t.is_retweet) {
          lines.push(`> 🔁 **转推自 @${t.retweeted_author}**:\n> ${t.retweeted_text}\n`);
        } else if (t.is_quote) {
          lines.push(`> 💬 **引用推文 @${t.quoted_author}**:\n> ${t.quoted_text}\n`);
        }

        const extraMediaLines: string[] = [];
        const tweetVideoUrls: string[] = [];
        const addVideoUrl = (u?: string) => {
          if (u && isVideoUrl(u) && !tweetVideoUrls.includes(u)) {
            tweetVideoUrls.push(u);
          }
        };
        addVideoUrl(t.video_url);
        for (const m of t.media_urls || []) addVideoUrl(m);
        let inlineMatch: RegExpExecArray | null;
        inlineVideoRegex.lastIndex = 0;
        while ((inlineMatch = inlineVideoRegex.exec(tweetBody)) !== null) {
          addVideoUrl(inlineMatch[1]);
        }

        const localVideoRelMap = new Map<string, string>();
        if (shouldDownloadVideos && tweetVideoUrls.length > 0) {
          for (let vIdx = 0; vIdx < tweetVideoUrls.length; vIdx++) {
            const vUrl = tweetVideoUrls[vIdx];
            const destPath = resolveVideoDestPath(bundleDir, vUrl);
            if (!fs.existsSync(destPath)) {
              const cachedVid = getLocalVideoIfExists(canonicalBundleDir, vUrl);
              if (cachedVid && fs.existsSync(cachedVid.localPath)) {
                fs.mkdirSync(path.dirname(destPath), { recursive: true });
                fs.copyFileSync(cachedVid.localPath, destPath);
              }
            }
            const dlRes = await downloadVideoStream({
              url: vUrl,
              destPath,
              onProgress: (p) =>
                options.onVideoProgress?.({
                  videoUrl: vUrl,
                  index: vIdx,
                  total: tweetVideoUrls.length,
                  ...p,
                }),
            });
            if (dlRes.success && dlRes.localPath) {
              if (!downloadedVideos.includes(dlRes.localPath)) {
                downloadedVideos.push(dlRes.localPath);
              }
              localVideoRelMap.set(vUrl, `videos/${path.basename(dlRes.localPath)}`);
            }
          }
        }

        if (localVideoRelMap.size > 0) {
          inlineVideoRegex.lastIndex = 0;
          tweetBody = tweetBody.replace(inlineVideoRegex, (fullMatch, matchedUrl: string) => {
            const rel = localVideoRelMap.get(matchedUrl);
            if (!rel) return fullMatch;
            return `🎬 [本地视频](${rel})（[原视频链接](${matchedUrl})）`;
          });
        }

        if (t.media_urls && t.media_urls.length > 0) {
          const mediaEntries = t.media_urls.map((mediaUrl, mIdx) => {
            let ext = '.jpg';
            let rawStem = `img_${mIdx + 1}`;
            try {
              const urlObj = new URL(mediaUrl);
              const origName = path.basename(urlObj.pathname);
              const detectedExt = path.extname(origName).toLowerCase();
              if (detectedExt && ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(detectedExt)) {
                ext = detectedExt;
              } else {
                const format = urlObj.searchParams.get('format');
                ext = format ? `.${format.toLowerCase()}` : '.jpg';
              }
              const stem = path.basename(origName, path.extname(origName));
              if (stem) rawStem = stem;
            } catch {}
            const cleanStem = rawStem.replace(/[^\w\-_.]/g, '_').slice(0, 30) || `img_${mIdx + 1}`;
            const canonicalFilename =
              idx === 0 ? `${mIdx + 1}_${cleanStem}${ext}` : `${t.tweet_id}_${mIdx + 1}_${cleanStem}${ext}`;
            const mergedFilename = `${t.tweet_id}_${mIdx + 1}_${cleanStem}${ext}`;
            const localDest = path.join(imagesDir, mergedFilename);
            const localRel = `images/${mergedFilename}`;
            return { mediaUrl, mIdx, canonicalFilename, localDest, localRel };
          });

          const downloadResults = await Promise.all(
            mediaEntries.map(async (entry) => {
              if (isVideoUrl(entry.mediaUrl) || !shouldDownloadImages) return false;
              const cachedImg = path.join(canonicalBundleDir, 'images', entry.canonicalFilename);
              if (fs.existsSync(cachedImg) && fs.statSync(cachedImg).size > 0) {
                fs.mkdirSync(imagesDir, { recursive: true });
                fs.copyFileSync(cachedImg, entry.localDest);
                return true;
              }
              return await downloadImage(entry.mediaUrl, entry.localDest);
            })
          );

          for (let mIdx = 0; mIdx < mediaEntries.length; mIdx++) {
            const entry = mediaEntries[mIdx];
            const ok = downloadResults[mIdx];
            if (isVideoUrl(entry.mediaUrl)) {
              const localRel = localVideoRelMap.get(entry.mediaUrl);
              if (!tweetBody.includes(entry.mediaUrl)) {
                if (localRel) {
                  extraMediaLines.push(`- 🎥 [本地视频](${localRel})（[原视频链接](${entry.mediaUrl})）`);
                } else {
                  extraMediaLines.push(`- 🎥 [视频/音频流](${entry.mediaUrl})`);
                }
              }
            } else if (shouldDownloadImages && ok) {
              dlImagesCount++;
              if (tweetBody.includes(entry.mediaUrl)) {
                tweetBody = tweetBody.replaceAll(entry.mediaUrl, entry.localRel);
              } else {
                extraMediaLines.push(`![图片 ${mIdx + 1}](${entry.localRel})`);
              }
            } else if (!tweetBody.includes(entry.mediaUrl)) {
              extraMediaLines.push(`![图片 ${mIdx + 1}](${entry.mediaUrl})`);
            }
          }
        }

        if (t.video_url && isVideoUrl(t.video_url) && !(t.media_urls || []).includes(t.video_url)) {
          if (!tweetBody.includes(t.video_url)) {
            const localRel = localVideoRelMap.get(t.video_url);
            if (localRel) {
              extraMediaLines.push(`- 🎥 [本地视频](${localRel})（[原视频链接](${t.video_url})）`);
            } else {
              extraMediaLines.push(`- 🎥 [视频/音频流](${t.video_url})`);
            }
          }
        }

        lines.push(`\n${tweetBody}\n`);
        if (extraMediaLines.length > 0) {
          lines.push(`\n#### 媒体附件:`);
          lines.push(...extraMediaLines);
        }
      }

      lines.push('\n---\n');
      sectionBlocks.push(lines.join('\n'));
    }

    const header = [
      `# 📦 Xtract 批量精选归档（共 ${validPrimaryTweets.length} 篇）`,
      `\n> 导出时间: ${now.toLocaleString('zh-CN', { hour12: false })} | 包含图片: ${dlImagesCount} 张 | 本地视频: ${downloadedVideos.length} 个\n`,
      '## 目录\n',
      ...tocLines,
      '\n---\n',
    ].join('\n');

    fs.writeFileSync(mdFile, `${header}\n${sectionBlocks.join('\n')}`, 'utf-8');
    return {
      bundleDir,
      filePath: mdFile,
      exportedCount: validPrimaryTweets.length,
      downloadedImagesCount: dlImagesCount,
      downloadedVideosCount: downloadedVideos.length,
      downloadedVideos,
    };
  }

  public async deleteTweets(filter: DeleteFilter): Promise<DeleteResult> {
    const { tweetId, tweetIds, username, since, until, olderThan, onlyShortTweets, dryRun } = filter;

    if (
      !tweetId &&
      (!tweetIds || tweetIds.length === 0) &&
      !username &&
      !since &&
      !until &&
      !olderThan &&
      !onlyShortTweets
    ) {
      throw new Error(
        '删除操作必须指定至少一个筛选条件（推文ID/URL、tweetIds、--user、--since、--until、--older-than 或 --only-short）。'
      );
    }

    let sql = 'SELECT * FROM tweets WHERE 1=1';
    const params: unknown[] = [];

    if (tweetId) {
      const match = extractTweetId(tweetId) || tweetId.trim();
      sql += ' AND tweet_id = ?';
      params.push(match);
    }

    if (tweetIds && tweetIds.length > 0) {
      const placeholders = tweetIds.map(() => '?').join(',');
      sql += ` AND tweet_id IN (${placeholders})`;
      params.push(...tweetIds);
    }

    if (username) {
      const cleanUser = username.replace(/^@/, '').trim();
      sql += ' AND LOWER(author_username) = LOWER(?)';
      params.push(cleanUser);
    }

    // 条件批量清理（未显式指定 tweetId / tweetIds）默认跳过已收藏文章，防止误删珍藏
    const isExplicitIdDeletion = Boolean(tweetId || (tweetIds && tweetIds.length > 0));
    if (!isExplicitIdDeletion) {
      sql += ' AND (is_bookmarked IS NULL OR is_bookmarked = 0)';
    }

    const rows = this.db.prepare(sql).all(...params) as Record<string, unknown>[];
    let candidates = rows.map((r) => this.mapRowToTweet(r));

    const now = Date.now();

    if (olderThan) {
      const ms = parseDurationMs(olderThan);
      if (ms === null) {
        throw new Error(`无效的时间跨度格式 '${olderThan}'，请使用如 '30d'、'48h'、'7d'。`);
      }
      const cutoffTime = now - ms;
      candidates = candidates.filter((t) => {
        let time = NaN;
        if (t.created_at) time = new Date(t.created_at).getTime();
        if (isNaN(time) && t.fetched_at) time = new Date(t.fetched_at).getTime();
        return !isNaN(time) && time <= cutoffTime;
      });
    }

    if (since) {
      const sinceTime = new Date(`${since.slice(0, 10)}T00:00:00.000Z`).getTime();
      if (!isNaN(sinceTime)) {
        candidates = candidates.filter((t) => {
          let time = NaN;
          if (t.created_at) time = new Date(t.created_at).getTime();
          if (isNaN(time) && t.fetched_at) time = new Date(t.fetched_at).getTime();
          return !isNaN(time) && time >= sinceTime;
        });
      }
    }

    if (until) {
      const untilTime = new Date(`${until.slice(0, 10)}T23:59:59.999Z`).getTime();
      if (!isNaN(untilTime)) {
        candidates = candidates.filter((t) => {
          let time = NaN;
          if (t.created_at) time = new Date(t.created_at).getTime();
          if (isNaN(time) && t.fetched_at) time = new Date(t.fetched_at).getTime();
          return !isNaN(time) && time <= untilTime;
        });
      }
    }

    if (onlyShortTweets) {
      candidates = candidates.filter((t) => !isLongContentTweet(t));
    }

    const matchedCount = candidates.length;
    const deletedDirs: string[] = [];
    const deletedFiles: string[] = [];
    const affectedAuthors = new Set<string>();

    for (const t of candidates) {
      const author = t.author_username || 'unknown';
      affectedAuthors.add(author);

      // Page bundle directory: output/{author}/{tweet_id}
      const bundleDir = path.join(this.baseOutputDir, author, t.tweet_id);
      if (fs.existsSync(bundleDir)) {
        deletedDirs.push(bundleDir);
      }

      // Legacy flat markdown: output/tweet_{tweet_id}_{author}.md
      const legacyMd = path.join(this.baseOutputDir, `tweet_${t.tweet_id}_${author}.md`);
      if (fs.existsSync(legacyMd)) {
        deletedFiles.push(legacyMd);
      }

      // Legacy images directory: output/images/{tweet_id}
      const legacyImgDir = path.join(this.baseOutputDir, 'images', t.tweet_id);
      if (fs.existsSync(legacyImgDir)) {
        deletedDirs.push(legacyImgDir);
      }
    }

    if (dryRun) {
      return {
        matchedCount,
        deletedCount: 0,
        deletedDirs,
        deletedFiles,
        dryRun: true,
      };
    }

    if (matchedCount === 0) {
      return {
        matchedCount: 0,
        deletedCount: 0,
        deletedDirs: [],
        deletedFiles: [],
        dryRun: false,
      };
    }

    // 1. Remove files and bundle directories
    for (const dirPath of deletedDirs) {
      try {
        if (fs.existsSync(dirPath)) {
          fs.rmSync(dirPath, { recursive: true, force: true });
        }
      } catch (err) {
        console.error(`Failed to delete directory ${dirPath}:`, err);
      }
    }

    for (const filePath of deletedFiles) {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch (err) {
        console.error(`Failed to delete file ${filePath}:`, err);
      }
    }

    // 2. Prune empty author directories & empty images directory
    for (const author of affectedAuthors) {
      const authorDir = path.join(this.baseOutputDir, author);
      if (fs.existsSync(authorDir)) {
        try {
          if (fs.readdirSync(authorDir).length === 0) {
            fs.rmdirSync(authorDir);
          }
        } catch {}
      }
    }
    const legacyImagesDir = path.join(this.baseOutputDir, 'images');
    if (fs.existsSync(legacyImagesDir)) {
      try {
        if (fs.readdirSync(legacyImagesDir).length === 0) {
          fs.rmdirSync(legacyImagesDir);
        }
      } catch {}
    }

    // 3. Delete records from SQLite in transaction
    const deleteTx = this.db.transaction((tweetIds: string[]) => {
      const stmt = this.db.prepare('DELETE FROM tweets WHERE tweet_id = ?');
      for (const id of tweetIds) {
        stmt.run(id);
      }
    });

    deleteTx(candidates.map((t) => t.tweet_id));

    return {
      matchedCount,
      deletedCount: matchedCount,
      deletedDirs,
      deletedFiles,
      dryRun: false,
    };
  }

  public close(): void {
    this.db.close();
  }

  private mapRowToTweet(row: Record<string, unknown>): Tweet {
    let urls: string[] = [];
    let mediaUrls: string[] = [];
    try {
      urls = JSON.parse((row.urls as string) || '[]');
    } catch {}
    try {
      mediaUrls = JSON.parse((row.media_urls as string) || '[]');
    } catch {}
    const rawText = String(row.text || '')
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\r\n/g, '\n');
    const rawQuoted = row.quoted_text
      ? String(row.quoted_text).replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
      : undefined;
    const rawRetweeted = row.retweeted_text
      ? String(row.retweeted_text).replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
      : undefined;

    return {
      tweet_id: String(row.tweet_id),
      author_id: (row.author_id as string) || undefined,
      author_name: String(row.author_name || 'Unknown'),
      author_username: String(row.author_username || 'unknown'),
      text: rawText,
      created_at: String(row.created_at || ''),
      is_retweet: Boolean(row.is_retweet),
      retweeted_author: (row.retweeted_author as string) || undefined,
      retweeted_text: rawRetweeted,
      is_quote: Boolean(row.is_quote),
      quoted_author: (row.quoted_author as string) || undefined,
      quoted_text: rawQuoted,
      like_count: Number(row.like_count || 0),
      retweet_count: Number(row.retweet_count || 0),
      reply_count: Number(row.reply_count || 0),
      view_count: Number(row.view_count || 0),
      urls,
      media_urls: mediaUrls,
      video_url: (row.video_url as string) || undefined,
      video_poster: (row.video_poster as string) || undefined,
      is_note_tweet: Boolean(row.is_note_tweet) || rawText.length > 280,
      is_article: Boolean(row.is_article) || isArticleTweet({ text: rawText, urls }),
      source_type: (row.source_type as any) || 'following',
      list_id: (row.list_id as string) || undefined,
      fetched_at: String(row.fetched_at || ''),
      is_bookmarked: Boolean(row.is_bookmarked),
      bookmarked_at: row.bookmarked_at ? String(row.bookmarked_at) : undefined,
    };
  }
}
