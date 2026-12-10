import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  XClient,
  parseUserTarget,
  parseListTarget,
  resolveUserTimelineUrl,
  detectUserProfileStatusText,
  detectSearchEmptyDomText,
  shouldContinueUserScroll,
} from '../src/main/client/index.js';
import { Config } from '../src/main/config.js';
import type { Tweet } from '../src/main/types.js';
import {
  ensureCliWindowCloseGuard,
  resetCliWindowCloseGuardForTest,
  type CrawlSession,
  type InterceptedResponse,
} from '../src/main/client/hidden-browser.js';

function makeTweet(id: string, opts: Partial<Tweet> = {}): Tweet {
  return {
    tweet_id: id,
    author_name: 'MoonInAI',
    author_username: 'MoonInAI',
    text: '# Test Article\n\nBody content',
    created_at: '2026-10-06T03:37:53.000Z',
    like_count: 100,
    retweet_count: 10,
    is_article: true,
    is_note_tweet: true,
    ...opts,
  };
}

describe('parseUserTarget & parseListTarget (后端输入守卫 AC11.1 / AC11.2)', () => {
  it('parseUserTarget should extract pure handle from @handle and profile URLs', () => {
    expect(parseUserTarget('@MoonInAI')).toBe('MoonInAI');
    expect(parseUserTarget('3three_AI')).toBe('3three_AI');
    expect(parseUserTarget('https://x.com/MoonInAI')).toBe('MoonInAI');
    expect(parseUserTarget('https://x.com/3three_AI/articles')).toBe('3three_AI');
    expect(parseUserTarget('https://twitter.com/sama?s=20')).toBe('sama');
  });

  it('parseUserTarget should throw clear --view hint when passed a tweet status URL', () => {
    expect(() =>
      parseUserTarget('https://x.com/MoonInAI/status/2107314374067290367')
    ).toThrow(/--view/);
    expect(() =>
      parseUserTarget('https://x.com/i/statuses/2107314374067290367')
    ).toThrow(/--view/);
  });

  it('parseUserTarget should throw clear --x-list hint when passed a list URL', () => {
    expect(() =>
      parseUserTarget('https://x.com/i/lists/1838848123456789012')
    ).toThrow(/--x-list/);
  });

  it('parseListTarget should extract numeric list ID from list URL or bare digits', () => {
    expect(parseListTarget('https://x.com/i/lists/1838848123456789012')).toBe('1838848123456789012');
    expect(parseListTarget('2100985900734062922')).toBe('2100985900734062922');
  });

  it('parseListTarget should reject tweet status URLs with --view hint', () => {
    expect(() =>
      parseListTarget('https://x.com/3three_AI/status/2084641443008905561')
    ).toThrow(/--view/);
  });

  it('parseListTarget should reject non-list URLs and invalid inputs', () => {
    expect(() => parseListTarget('https://x.com/MoonInAI')).toThrow(/列表/);
    expect(() => parseListTarget('invalid-list')).toThrow(/列表/);
  });
});

describe('resolveUserTimelineUrl (内容类型路由 AC12.1)', () => {
  it('routes to /{handle}/articles when only article content type is requested', () => {
    expect(resolveUserTimelineUrl('MoonInAI', ['article'])).toBe('https://x.com/MoonInAI/articles');
  });

  it('routes to /{handle} when note or short content types are included', () => {
    expect(resolveUserTimelineUrl('MoonInAI', ['article', 'note', 'short'])).toBe(
      'https://x.com/MoonInAI'
    );
    expect(resolveUserTimelineUrl('MoonInAI', ['note'])).toBe('https://x.com/MoonInAI');
    expect(resolveUserTimelineUrl('MoonInAI', ['short'])).toBe('https://x.com/MoonInAI');
  });
});

describe('detectUserProfileStatusText & shouldContinueUserScroll (早停判据 AC12.3)', () => {
  it('detects non-existent account text', () => {
    expect(detectUserProfileStatusText("This account doesn't exist. Try searching for another.")).toBe(
      'not_found'
    );
    expect(detectUserProfileStatusText('This account doesn’t exist')).toBe('not_found');
    expect(detectUserProfileStatusText('该账号不存在')).toBe('not_found');
  });

  it('detects suspended account text', () => {
    expect(detectUserProfileStatusText('Account suspended. X suspends accounts which violate rules.')).toBe(
      'suspended'
    );
    expect(detectUserProfileStatusText('账号已被冻结')).toBe('suspended');
  });

  it('detects empty articles tab state', () => {
    expect(detectUserProfileStatusText("hasn't written any Articles yet")).toBe('empty_articles');
    expect(detectUserProfileStatusText('还没有发布任何文章')).toBe('empty_articles');
  });

  it('returns null for normal profile body text', () => {
    expect(detectUserProfileStatusText('Posts Replies Articles Likes')).toBeNull();
  });

  it('shouldContinueUserScroll stops when limit reached, stagnant >= 2, or maxRounds exceeded', () => {
    expect(
      shouldContinueUserScroll({ capturedCount: 12, limit: 20, stagnantRounds: 0, round: 1, maxRounds: 5 })
    ).toBe(true);
    expect(
      shouldContinueUserScroll({ capturedCount: 20, limit: 20, stagnantRounds: 0, round: 1, maxRounds: 5 })
    ).toBe(false);
    expect(
      shouldContinueUserScroll({ capturedCount: 12, limit: 20, stagnantRounds: 2, round: 2, maxRounds: 5 })
    ).toBe(false);
    expect(
      shouldContinueUserScroll({ capturedCount: 12, limit: 20, stagnantRounds: 0, round: 6, maxRounds: 5 })
    ).toBe(false);
  });
});

describe('XClient.fetchUserTimeline (SSR 快车道 + /articles 翻页 + 早停 AC12.1–AC12.3)', () => {
  beforeEach(() => {
    vi.spyOn(Config, 'hasXCredentials').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns immediately from HTTP SSR fast path without opening crawl session when count >= limit', async () => {
    const client = new XClient(15) as any;
    const ssrArticles = Array.from({ length: 12 }, (_, idx) => makeTweet(`21000000000000000${idx}`));
    const ssrSpy = vi.spyOn(client, 'fetchTimelineViaHttpSsr').mockResolvedValue(ssrArticles);
    const sessionSpy = vi.spyOn(client, 'openCrawlSession');
    const searchSpy = vi.spyOn(client, 'fetchSearchTimeline');

    const result = await client.fetchUserTimeline('MoonInAI', {
      limit: 10,
      contentTypes: ['article'],
    });

    expect(ssrSpy).toHaveBeenCalledWith('https://x.com/MoonInAI/articles', expect.any(Number));
    expect(sessionSpy).not.toHaveBeenCalled();
    expect(searchSpy).not.toHaveBeenCalled();
    expect(result).toHaveLength(10);
    expect(result[0].tweet_id).toBe('210000000000000000');
  });

  it('merges SSR results and navigates hidden session to /{handle}/articles (never from: search) when SSR < limit', async () => {
    const client = new XClient(15) as any;
    const ssrArticles = [makeTweet('210000000000000001'), makeTweet('210000000000000002')];
    vi.spyOn(client, 'fetchTimelineViaHttpSsr').mockResolvedValue(ssrArticles);
    const searchSpy = vi.spyOn(client, 'fetchSearchTimeline');

    let responseHandler: ((res: InterceptedResponse) => void | Promise<void>) | undefined;
    let navigatedUrl = '';
    const closedSpy = vi.fn().mockResolvedValue(undefined);
    const fakeSession: CrawlSession = {
      page: {
        on: (_ev, listener) => {
          responseHandler = listener;
        },
        goto: async (url) => {
          navigatedUrl = url;
          // Emit a UserArticles GraphQL batch with 1 overlapping + 1 new article
          await responseHandler?.({
            url: () => 'https://x.com/i/api/graphql/abc/UserArticles?variables=...',
            status: () => 200,
            headers: () => ({ 'content-type': 'application/json' }),
            text: async () => '',
            json: async () => ({
              data: {
                user: {
                  result: {
                    timeline: {
                      timeline: {
                        instructions: [
                          {
                            type: 'TimelineAddEntries',
                            entries: [
                              {
                                content: {
                                  itemContent: {
                                    tweet_results: {
                                      result: {
                                        rest_id: '210000000000000003',
                                        core: {
                                          user_results: {
                                            result: {
                                              rest_id: '100',
                                              legacy: { name: 'MoonInAI', screen_name: 'MoonInAI' },
                                            },
                                          },
                                        },
                                        article: {
                                          article_results: {
                                            result: {
                                              title: 'Article 3',
                                              plain_text: 'Full article body 3',
                                            },
                                          },
                                        },
                                        legacy: {
                                          full_text: 'https://t.co/xyz',
                                          created_at: '2026-10-01T00:00:00.000Z',
                                          favorite_count: 250,
                                          retweet_count: 20,
                                        },
                                      },
                                    },
                                  },
                                },
                              },
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
              },
            }),
          });
        },
        url: () => navigatedUrl,
        title: async () => 'MoonInAI / X',
        evaluate: (async () => ({ status: null, hasTweets: true })) as any,
        waitForSelector: async () => {},
      },
      getCookies: async () => [],
      close: closedSpy,
    };

    vi.spyOn(client, 'openCrawlSession').mockResolvedValue(fakeSession);

    const result = await client.fetchUserTimeline('https://x.com/MoonInAI', {
      limit: 3,
      pageDelay: 0.01,
      contentTypes: ['article'],
    });

    expect(searchSpy).not.toHaveBeenCalled();
    expect(navigatedUrl).toBe('https://x.com/MoonInAI/articles');
    expect(closedSpy).toHaveBeenCalledTimes(1);
    expect(result.map((t: Tweet) => t.tweet_id)).toEqual([
      '210000000000000001',
      '210000000000000002',
      '210000000000000003',
    ]);
  });

  it('throws quickly when hidden session detects non-existent account DOM', async () => {
    const client = new XClient(15) as any;
    vi.spyOn(client, 'fetchTimelineViaHttpSsr').mockResolvedValue([]);
    const closedSpy = vi.fn().mockResolvedValue(undefined);
    const fakeSession: CrawlSession = {
      page: {
        on: () => {},
        goto: async () => {},
        url: () => 'https://x.com/nonexistent_user_xyz/articles',
        title: async () => 'X',
        evaluate: (async () => ({
          bodyText: "This account doesn't exist. Try searching for another.",
          hasTweets: false,
        })) as any,
        waitForSelector: async () => {},
      },
      getCookies: async () => [],
      close: closedSpy,
    };
    vi.spyOn(client, 'openCrawlSession').mockResolvedValue(fakeSession);

    const started = Date.now();
    await expect(
      client.fetchUserTimeline('nonexistent_user_xyz', { limit: 5, pageDelay: 0.01, contentTypes: ['article'] })
    ).rejects.toThrow(/不存在/);
    expect(Date.now() - started).toBeLessThan(8000);
    expect(closedSpy).toHaveBeenCalledTimes(1);
  });
});

describe('fetchSearchTimeline 空结果早停 (AC13.1)', () => {
  beforeEach(() => {
    vi.spyOn(Config, 'hasXCredentials').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detectSearchEmptyDomText recognizes English and Chinese empty-search prompts', () => {
    expect(detectSearchEmptyDomText('No results for "xyzzy_nonexistent_999"')).toBe(true);
    expect(detectSearchEmptyDomText('Try searching for something else')).toBe(true);
    expect(detectSearchEmptyDomText('没有找到“测试词”的结果')).toBe(true);
    expect(detectSearchEmptyDomText('找不到与该关键词匹配的内容')).toBe(true);
    expect(detectSearchEmptyDomText('Top Latest People Media')).toBe(false);
  });

  it('returns [] quickly instead of waiting 30-60s when DOM reports no results', async () => {
    const client = new XClient(30) as any;
    const closedSpy = vi.fn().mockResolvedValue(undefined);
    const fakeSession: CrawlSession = {
      page: {
        on: () => {},
        goto: async () => {},
        url: () => 'https://x.com/search?q=xyzzy_nonexistent_999&f=live',
        title: async () => 'Search / X',
        evaluate: (async () => ({
          bodyText: 'No results for "xyzzy_nonexistent_999". Try searching for something else.',
          hasTweets: false,
        })) as any,
        waitForSelector: async () => {},
      },
      getCookies: async () => [],
      close: closedSpy,
    };
    vi.spyOn(client, 'openCrawlSession').mockResolvedValue(fakeSession);

    const started = Date.now();
    const tweets = await client.fetchSearchTimeline('xyzzy_nonexistent_999', {
      limit: 20,
      timeout: 30,
      pageDelay: 0.01,
    });

    expect(tweets).toEqual([]);
    expect(Date.now() - started).toBeLessThan(8000);
    expect(closedSpy).toHaveBeenCalledTimes(1);
  });
});

describe('ensureCliWindowCloseGuard (Electron CLI 多窗口生命周期 AC14.1)', () => {
  beforeEach(() => {
    resetCliWindowCloseGuardForTest();
  });

  it('registers window-all-closed preventDefault guard once in CLI mode', () => {
    const listeners: Record<string, Array<(...args: any[]) => void>> = {};
    const fakeApp = {
      on: vi.fn((event: string, fn: (...args: any[]) => void) => {
        listeners[event] = listeners[event] || [];
        listeners[event].push(fn);
      }),
    };

    expect(ensureCliWindowCloseGuard(fakeApp, true)).toBe(true);
    expect(ensureCliWindowCloseGuard(fakeApp, true)).toBe(false); // idempotent
    expect(fakeApp.on).toHaveBeenCalledTimes(1);
    expect(fakeApp.on).toHaveBeenCalledWith('window-all-closed', expect.any(Function));

    const preventDefault = vi.fn();
    listeners['window-all-closed'][0]({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('does not register guard in GUI mode', () => {
    const fakeApp = { on: vi.fn() };
    expect(ensureCliWindowCloseGuard(fakeApp, false)).toBe(false);
    expect(fakeApp.on).not.toHaveBeenCalled();
  });
});
