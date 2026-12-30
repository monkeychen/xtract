import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { Config } from '../config.js';
import {
  normalizeTweetDate,
  isArticleTweet,
  isNoteTweet,
  isLongContentTweet,
  extractTweetId,
} from '../client/parser.js';
import { initAndMigrateSchema } from './migrations.js';
import {
  isVideoUrl,
  downloadImage,
  resolveLocalTweetMarkdownPath,
  exportSummaryMarkdown,
  exportSingleTweetBundle,
  exportMergedTweetsBundle,
  type ExportVideoProgressHandler,
} from './exporter.js';
import type {
  Tweet,
  DeleteFilter,
  DeleteResult,
  TweetQueryOptions,
  BookmarkUpdateResult,
} from '../types.js';

export { isVideoUrl, downloadImage };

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
    initAndMigrateSchema(this.db);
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
    return exportSummaryMarkdown(this, options);
  }

  public resolveLocalMarkdownPath(
    tweet: Pick<Tweet, 'tweet_id' | 'author_username'>
  ): string | null {
    return resolveLocalTweetMarkdownPath(this.baseOutputDir, tweet);
  }

  public async exportSingleTweetMarkdown(
    tweetId: string,
    options: {
      outputPath?: string;
      downloadImages?: boolean;
      downloadVideos?: boolean;
      fetchAuthorReplies?: boolean;
      onVideoProgress?: ExportVideoProgressHandler;
    } = {}
  ): Promise<{
    filePath: string;
    downloadedImagesCount: number;
    downloadedVideosCount: number;
    downloadedVideos: string[];
  }> {
    return exportSingleTweetBundle(this, tweetId, options);
  }

  public async exportMergedTweetsMarkdown(
    tweetIds: string[],
    targetDir: string,
    options: {
      bundleName?: string;
      downloadImages?: boolean;
      downloadVideos?: boolean;
      fetchAuthorReplies?: boolean;
      onVideoProgress?: ExportVideoProgressHandler;
    } = {}
  ): Promise<{
    bundleDir: string;
    filePath: string;
    exportedCount: number;
    downloadedImagesCount: number;
    downloadedVideosCount: number;
    downloadedVideos: string[];
  }> {
    return exportMergedTweetsBundle(this, tweetIds, targetDir, options);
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
