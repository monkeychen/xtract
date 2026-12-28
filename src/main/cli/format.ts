import type { Tweet, TweetBrief, TrendTopic } from '../types.js';

const BRIEF_TITLE_MAX_LEN = 80;

/**
 * 从推文正文中提取用于 CLI 精简输出的纯文本标题：
 * - 取首个非空行；
 * - 剥离 Markdown 标题前缀（如 `# 标题`）；
 * - 超过 80 字符时截断并追加省略号。
 */
export function extractTweetTitle(rawText = ''): string {
  const firstLine = (rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return '';
  const cleaned = firstLine.replace(/^#+\s*/, '').trim();
  if (cleaned.length <= BRIEF_TITLE_MAX_LEN) return cleaned;
  return `${cleaned.slice(0, BRIEF_TITLE_MAX_LEN)}...`;
}

/**
 * 将推文记录投影为 `--brief --json` 精简元信息结构（省略正文 text）。
 */
export function toTweetBrief(
  tweet: Pick<Tweet, 'tweet_id' | 'author_username' | 'text' | 'bookmarked_at'>,
  localMarkdownPath: string | null
): TweetBrief {
  const authorUsername = (tweet.author_username || '').trim() || 'unknown';
  return {
    tweet_id: String(tweet.tweet_id),
    title: extractTweetTitle(tweet.text),
    author_username: authorUsername,
    url: `https://x.com/${authorUsername}/status/${tweet.tweet_id}`,
    bookmarked_at: tweet.bookmarked_at ?? null,
    local_markdown_path: localMarkdownPath,
  };
}

/**
 * 命令前缀：打包用户没有 pnpm，提示必须是可直接复制执行的真实命令。
 * 打包态传入 process.execPath（形如 "/Applications/Xtract.app/Contents/MacOS/Xtract"）。
 */
export function formatTweetTable(tweets: Tweet[], title: string, cmd = 'pnpm dev:cli --'): string {
  const lines: string[] = [];
  lines.push(`\n=== ${title} ===`);
  lines.push('─'.repeat(80));

  tweets.forEach((t, idx) => {
    const author = `${t.author_name} (@${t.author_username})`;
    const text = (t.text || '').replace(/\s+/g, ' ').slice(0, 72);
    const metrics = `❤️ ${t.like_count || 0}  🔁 ${t.retweet_count || 0}`;
    lines.push(
      `${String(idx + 1).padStart(2)}. [${t.tweet_id}] ${author} | ${metrics}\n    ${text}`
    );
  });

  lines.push('─'.repeat(80));
  lines.push('💡 提示：');
  lines.push(`• 查看并保存单篇推文全文：${cmd} view <推文ID或URL>`);
  lines.push(`• 批量导出已收藏推文：${cmd} export --bookmarked -o <目标目录>\n`);

  return lines.join('\n');
}

export function formatTrendsTable(trends: TrendTopic[], title: string, cmd = 'pnpm dev:cli --'): string {
  const lines: string[] = [];
  lines.push(`\n=== ${title} ===`);
  lines.push('─'.repeat(80));
  lines.push(
    `${'#'.padEnd(4)} ${'趋势话题 / 热点'.padEnd(30)} ${'所属分类'.padEnd(16)} ${'热度指标'.padEnd(16)} 推荐检索 Query`
  );
  lines.push('─'.repeat(80));

  trends.forEach((t, idx) => {
    const rank = String(t.rank || idx + 1).padEnd(4);
    const name = (t.name || '').padEnd(30).slice(0, 30);
    const domain = (t.domain || 'General').padEnd(16).slice(0, 16);
    const volume = String(t.tweet_count || '高讨论量').padEnd(16).slice(0, 16);
    const query = t.query || t.name;
    lines.push(`${rank} ${name} ${domain} ${volume} ${query}`);
  });

  lines.push('─'.repeat(80));
  lines.push(`💡 提示：可使用 \`${cmd} --trends-digest\` 全自动对上述热点生成深度研报。\n`);

  return lines.join('\n');
}

export function formatTweetDetail(t: Tweet): string {
  const author = `${t.author_name} (@${t.author_username})`;
  const url = `https://x.com/${t.author_username}/status/${t.tweet_id}`;
  const metrics = `❤️ 赞: ${t.like_count || 0} | 🔁 转发: ${t.retweet_count || 0} | 💬 回复: ${t.reply_count || 0} | 👁️ 浏览: ${t.view_count || 0}`;

  const lines: string[] = [];
  lines.push('\n' + '─'.repeat(60));
  lines.push(`推文详情: ${t.tweet_id}`);
  lines.push('─'.repeat(60));
  lines.push(`作者: ${author}`);
  lines.push(`发布时间: ${t.created_at || '未知'}`);
  lines.push(`原文链接: ${url}`);
  lines.push(`互动数据: ${metrics}`);
  lines.push('─'.repeat(60));
  lines.push(`\n正文:\n${t.text || ''}\n`);

  if (t.is_retweet) {
    lines.push(`🔁 转推自 @${t.retweeted_author}:\n${t.retweeted_text || ''}\n`);
  } else if (t.is_quote) {
    lines.push(`💬 引用推文 @${t.quoted_author}:\n${t.quoted_text || ''}\n`);
  }

  if (t.urls && t.urls.length > 0) {
    lines.push('🔗 附带链接:');
    t.urls.forEach((u) => lines.push(`  - ${u}`));
    lines.push('');
  }

  if (t.media_urls && t.media_urls.length > 0) {
    lines.push('🖼️ 媒体附件:');
    t.media_urls.forEach((m) => lines.push(`  - ${m}`));
    lines.push('');
  }

  lines.push('─'.repeat(60) + '\n');
  return lines.join('\n');
}
