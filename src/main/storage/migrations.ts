import type Database from 'better-sqlite3';
import { normalizeTweetDate, isArticleTweet, isNoteTweet } from '../client/parser.js';

/**
 * 初始化 SQLite `tweets` 主表与索引，并对历史存量库执行非破坏性字段补齐与数据规范化迁移。
 */
export function initAndMigrateSchema(db: Database.Database): void {
  db.exec(`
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
  `);

  // 自动平滑迁移已有历史数据库表结构
  try {
    const columns = db.pragma('table_info(tweets)') as { name: string }[];
    const hasColumn = (name: string) => columns.some((c) => c.name === name);

    if (!hasColumn('source_type')) {
      db.exec(`ALTER TABLE tweets ADD COLUMN source_type TEXT DEFAULT 'legacy'`);
    }
    if (!hasColumn('video_url')) {
      db.exec(`ALTER TABLE tweets ADD COLUMN video_url TEXT`);
    }
    if (!hasColumn('video_poster')) {
      db.exec(`ALTER TABLE tweets ADD COLUMN video_poster TEXT`);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_source_type ON tweets(source_type)`);

    if (!hasColumn('list_id')) {
      db.exec(`ALTER TABLE tweets ADD COLUMN list_id TEXT`);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_list_id ON tweets(list_id)`);

    if (!hasColumn('is_note_tweet')) {
      db.exec(`ALTER TABLE tweets ADD COLUMN is_note_tweet INTEGER DEFAULT 0`);
    }
    if (!hasColumn('is_article')) {
      db.exec(`ALTER TABLE tweets ADD COLUMN is_article INTEGER DEFAULT 0`);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_is_note_tweet ON tweets(is_note_tweet)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_is_article ON tweets(is_article)`);

    if (!hasColumn('is_bookmarked')) {
      db.exec(`ALTER TABLE tweets ADD COLUMN is_bookmarked INTEGER DEFAULT 0`);
    }
    if (!hasColumn('bookmarked_at')) {
      db.exec(`ALTER TABLE tweets ADD COLUMN bookmarked_at TEXT`);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_is_bookmarked ON tweets(is_bookmarked)`);

    migrateNonIsoCreatedAt(db);
    backfillVideoFields(db);
    migrateBareTcoLinks(db);
    fixEscapedNewlines(db);
    backfillContentTypeFlags(db);
    backfillEmptyRetweetText(db);
  } catch {
    // 忽略迁移警告
  }
}

/** 1. 清洗并规范化存量非 ISO-8601 格式的推文时间（如 "Wed Aug 26 ..."） */
function migrateNonIsoCreatedAt(db: Database.Database): void {
  const nonIsoRows = db
    .prepare(
      `
      SELECT tweet_id, created_at FROM tweets
      WHERE created_at NOT LIKE '____-__-__T__:__:__.___Z'
        AND created_at NOT LIKE '____-__-__T__:__:__Z'
    `
    )
    .all() as { tweet_id: string; created_at: string }[];

  if (nonIsoRows.length === 0) return;

  const updateStmt = db.prepare('UPDATE tweets SET created_at = ? WHERE tweet_id = ?');
  const migrateTx = db.transaction(() => {
    for (const row of nonIsoRows) {
      const normalized = normalizeTweetDate(row.created_at);
      if (normalized !== row.created_at) {
        updateStmt.run(normalized, row.tweet_id);
      }
    }
  });
  migrateTx();
}

/** 2. 回填历史存量推文的视频链接 (video_url) 与封面图 (video_poster) */
function backfillVideoFields(db: Database.Database): void {
  const unpopulatedVideos = db
    .prepare(
      `
      SELECT tweet_id, media_urls FROM tweets
      WHERE (video_url IS NULL OR video_url = '')
        AND media_urls IS NOT NULL
        AND (media_urls LIKE '%.mp4%' OR media_urls LIKE '%video%')
    `
    )
    .all() as { tweet_id: string; media_urls: string }[];

  if (unpopulatedVideos.length === 0) return;

  const updateVideoStmt = db.prepare(
    'UPDATE tweets SET video_url = ?, video_poster = ? WHERE tweet_id = ?'
  );
  const backfillTx = db.transaction(() => {
    for (const item of unpopulatedVideos) {
      try {
        const urls = JSON.parse(item.media_urls || '[]') as string[];
        const videoUrl = urls.find(
          (u) => typeof u === 'string' && (u.includes('.mp4') || u.includes('video.twimg.com'))
        );
        const posterUrl = urls.find(
          (u) =>
            typeof u === 'string' &&
            (u.includes('video_thumb') || u.includes('ext_tw_video_thumb'))
        );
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

/** 3. 清洗历史存量推文中残留的裸短链并转换为 Markdown 超链接，剔除末尾多余媒体短链 */
function migrateBareTcoLinks(db: Database.Database): void {
  const unformattedRows = db
    .prepare(
      `
      SELECT tweet_id, text, urls, media_urls FROM tweets
      WHERE text LIKE '%https://t.co/%'
    `
    )
    .all() as { tweet_id: string; text: string; urls: string; media_urls: string }[];

  if (unformattedRows.length === 0) return;

  const updateTextStmt = db.prepare('UPDATE tweets SET text = ? WHERE tweet_id = ?');
  const migrateTextTx = db.transaction(() => {
    for (const row of unformattedRows) {
      let nextText = row.text;
      if (row.media_urls) {
        nextText = nextText.replace(/\s*https:\/\/t\.co\/[a-zA-Z0-9]+$/g, (match) => {
          const raw = match.trim();
          if (row.urls && row.urls.includes(raw)) return match;
          return '';
        });
      }
      try {
        const parsedUrls = JSON.parse(row.urls || '[]') as string[];
        const validUrls = parsedUrls.filter(
          (u) => typeof u === 'string' && !u.includes('https://t.co/')
        );
        if (validUrls.length > 0) {
          for (const u of validUrls) {
            try {
              const uObj = new URL(u);
              const label = uObj.hostname.replace(/^www\./, '');
              nextText = nextText.replace(/https:\/\/t\.co\/[a-zA-Z0-9]+/g, `[${label}](${u})`);
            } catch {
              // ignore invalid url
            }
          }
        }
      } catch {
        // ignore malformed json
      }

      if (nextText !== row.text) {
        updateTextStmt.run(nextText, row.tweet_id);
      }
    }
  });
  migrateTextTx();
}

/** 4. 还原历史存量推文中残留的转义换行符字面量（\\n / \\r\\n）为真实换行符 */
function fixEscapedNewlines(db: Database.Database): void {
  const escapedNewlineRows = db
    .prepare(
      `
      SELECT tweet_id, text, quoted_text, retweeted_text FROM tweets
      WHERE text LIKE '%\\n%' OR quoted_text LIKE '%\\n%' OR retweeted_text LIKE '%\\n%'
    `
    )
    .all() as { tweet_id: string; text: string; quoted_text?: string; retweeted_text?: string }[];

  if (escapedNewlineRows.length === 0) return;

  const updateNewlineStmt = db.prepare(
    'UPDATE tweets SET text = ?, quoted_text = ?, retweeted_text = ? WHERE tweet_id = ?'
  );
  const fixNewlineTx = db.transaction(() => {
    for (const row of escapedNewlineRows) {
      const cleanText = row.text
        ? row.text.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
        : row.text;
      const cleanQuoted = row.quoted_text
        ? row.quoted_text.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
        : row.quoted_text;
      const cleanRetweeted = row.retweeted_text
        ? row.retweeted_text.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
        : row.retweeted_text;
      updateNewlineStmt.run(cleanText, cleanQuoted || null, cleanRetweeted || null, row.tweet_id);
    }
  });
  fixNewlineTx();
}

/** 5. 回填历史存量推文的 is_note_tweet 与 is_article 属性 */
function backfillContentTypeFlags(db: Database.Database): void {
  const unclassifiedRows = db
    .prepare(
      `
      SELECT tweet_id, text, urls FROM tweets
      WHERE (is_note_tweet IS NULL OR is_note_tweet = 0)
        AND (is_article IS NULL OR is_article = 0)
    `
    )
    .all() as { tweet_id: string; text: string; urls: string }[];

  if (unclassifiedRows.length === 0) return;

  const updateClassStmt = db.prepare(
    'UPDATE tweets SET is_note_tweet = ?, is_article = ? WHERE tweet_id = ?'
  );
  const classifyTx = db.transaction(() => {
    for (const row of unclassifiedRows) {
      let parsedUrls: string[] = [];
      try {
        parsedUrls = JSON.parse(row.urls || '[]');
      } catch {
        // ignore
      }
      const art = isArticleTweet({ text: row.text, urls: parsedUrls });
      const note = isNoteTweet({ text: row.text, urls: parsedUrls });
      if (art || note) {
        updateClassStmt.run(note ? 1 : 0, art ? 1 : 0, row.tweet_id);
      }
    }
  });
  classifyTx();
}

/** 6. 回填历史存量转推中残缺的 retweeted_text */
function backfillEmptyRetweetText(db: Database.Database): void {
  const emptyRetweets = db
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

  if (emptyRetweets.length === 0) return;

  const updateRtTextStmt = db.prepare('UPDATE tweets SET retweeted_text = ? WHERE tweet_id = ?');
  const backfillRtTx = db.transaction(() => {
    for (const rt of emptyRetweets) {
      const author = rt.retweeted_author || rt.author_username;
      const target = db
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
