import { describe, it, expect } from 'vitest';
import { extractTweetTitle, toTweetBrief } from '../src/main/cli/format.js';
import type { Tweet } from '../src/main/types.js';

describe('extractTweetTitle', () => {
  it('strips leading markdown heading markers from the first non-empty line', () => {
    expect(extractTweetTitle('\n\n# 公众号 100W 收益实操全公开\n正文第一段')).toBe(
      '公众号 100W 收益实操全公开'
    );
    expect(extractTweetTitle('### Deep Dive into Agents\nMore text')).toBe(
      'Deep Dive into Agents'
    );
  });

  it('uses first non-empty line for plain multi-line tweets', () => {
    expect(extractTweetTitle('第一行概要\n第二行详细内容')).toBe('第一行概要');
  });

  it('truncates overly long first lines at 80 characters with ellipsis', () => {
    const longLine = 'A'.repeat(100);
    const title = extractTweetTitle(longLine);
    expect(title).toBe('A'.repeat(80) + '...');
  });

  it('returns empty string for empty or whitespace-only text', () => {
    expect(extractTweetTitle('')).toBe('');
    expect(extractTweetTitle('   \n\t  ')).toBe('');
  });
});

describe('toTweetBrief', () => {
  it('returns exact 6-field schema with title, url, bookmarked_at, and local_markdown_path', () => {
    const tweet: Tweet = {
      tweet_id: '2136794692255703393',
      author_name: 'Rena',
      author_username: 'renagonzaga',
      text: '# Article Title\n\nVery long body content that should be omitted...',
      created_at: '2026-12-26T10:00:00.000Z',
      like_count: 120,
      retweet_count: 30,
      is_bookmarked: true,
      bookmarked_at: '2026-12-27T08:00:00.000Z',
    };

    const brief = toTweetBrief(
      tweet,
      '/Users/demo/Documents/Xtract/articles/renagonzaga/2136794692255703393/index.md'
    );

    expect(brief).toEqual({
      tweet_id: '2136794692255703393',
      title: 'Article Title',
      author_username: 'renagonzaga',
      url: 'https://x.com/renagonzaga/status/2136794692255703393',
      bookmarked_at: '2026-12-27T08:00:00.000Z',
      local_markdown_path:
        '/Users/demo/Documents/Xtract/articles/renagonzaga/2136794692255703393/index.md',
    });
    expect(Object.keys(brief)).toEqual([
      'tweet_id',
      'title',
      'author_username',
      'url',
      'bookmarked_at',
      'local_markdown_path',
    ]);
  });

  it('falls back to unknown author and null nullable fields cleanly', () => {
    const tweet: Tweet = {
      tweet_id: '999',
      author_name: 'Anon',
      author_username: '',
      text: 'Short post',
      created_at: '2026-12-26T10:00:00.000Z',
      like_count: 1,
      retweet_count: 0,
    };

    expect(toTweetBrief(tweet, null)).toEqual({
      tweet_id: '999',
      title: 'Short post',
      author_username: 'unknown',
      url: 'https://x.com/unknown/status/999',
      bookmarked_at: null,
      local_markdown_path: null,
    });
  });
});
