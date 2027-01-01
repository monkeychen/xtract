import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import http from 'node:http';
import {
  classifyTweetContentType,
  extractTweetId,
  extractTimelineInstructions,
  extractListsFromGraphQL,
  extractSsrPayloadsFromHtml,
  extractSsrTweetPayloadsFromHtml,
  extractSsrTimelineTweetsFromHtml,
  extractViewerFromSsrPayloads,
  formatTweetTextWithMarkdownUrls,
  isArticleTweet,
  isTweetContentIncomplete,
  mergeRawTweetPayload,
  parseMemberCountFromContext,
  parseTimelineInstructions,
  parseTweetResult,
} from '../src/main/client/parser.js';
import {
  XClient,
  fetchTweetThreadViaHttpSsr,
  isFollowingTimelineUrl,
  isRecommendedTimelineUrl,
} from '../src/main/client/index.js';
import { Config } from '../src/main/config.js';

describe('x-web SSR & Timeline Schema Compatibility (v0.1.4)', () => {
  it('1. parseTimelineInstructions parses x-web __typename, entry_id, content.content and module item.content', () => {
    const instructions = [
      {
        __typename: 'TimelineClearCache',
      },
      {
        __typename: 'TimelinePinEntry',
        entry: {
          entry_id: 'tweet-100001',
          content: {
            __typename: 'TimelineTimelineItem',
            content: {
              __typename: 'TimelineTweet',
              tweet_results: {
                rest_id: '100001',
                result: {
                  __typename: 'Tweet',
                  rest_id: '100001',
                  core: { user_results: { result: { rest_id: 'u1', core: { name: 'Pinned', screen_name: 'pinned_u' } } } },
                  counts: { favorite_count: 50, retweet_count: 5, reply_count: 2 },
                  details: { created_at_ms: 1795500000000, full_text: 'Pinned tweet text' },
                  legacy: { conversation_id_str: '100001' },
                },
              },
            },
          },
        },
      },
      {
        __typename: 'TimelineAddEntries',
        entries: [
          {
            entry_id: 'promoted-tweet-999',
            content: {
              content: {
                tweet_results: {
                  result: {
                    rest_id: '999',
                    details: { full_text: 'Ad should be skipped' },
                    legacy: {},
                  },
                },
              },
            },
          },
          {
            entry_id: 'cursor-bottom-123',
            content: { __typename: 'TimelineTimelineCursor', value: 'abc' },
          },
          {
            entry_id: 'tweet-200002',
            content: {
              __typename: 'TimelineTimelineItem',
              content: {
                __typename: 'TimelineTweet',
                tweet_results: {
                  rest_id: '200002',
                  result: {
                    __typename: 'Tweet',
                    rest_id: '200002',
                    core: { user_results: { result: { rest_id: 'u2', core: { name: 'Alice', screen_name: 'alice' } } } },
                    counts: { favorite_count: 120, retweet_count: 15, reply_count: 8 },
                    details: { created_at_ms: 1795501000000, full_text: 'Regular x-web timeline tweet' },
                    legacy: { conversation_id_str: '200002' },
                  },
                },
              },
            },
          },
          {
            entry_id: 'list-conversation-300003',
            content: {
              __typename: 'TimelineTimelineModule',
              items: [
                {
                  entry_id: 'list-conversation-300003-tweet-300003',
                  item: {
                    __typename: 'TimelineTimelineItem',
                    content: {
                      __typename: 'TimelineTweet',
                      tweet_results: {
                        rest_id: '300003',
                        result: {
                          __typename: 'Tweet',
                          rest_id: '300003',
                          core: { user_results: { result: { rest_id: 'u3', core: { name: 'Bob', screen_name: 'bob' } } } },
                          counts: { favorite_count: 33, retweet_count: 3, reply_count: 1 },
                          details: { created_at_ms: 1795502000000, full_text: 'Module conversation tweet' },
                          legacy: { conversation_id_str: '300003' },
                        },
                      },
                    },
                  },
                },
              ],
            },
          },
        ],
      },
    ];

    const tweets = parseTimelineInstructions(instructions);
    expect(tweets.map((t) => t.tweet_id)).toEqual(['100001', '200002', '300003']);
    expect(tweets[0].author_username).toBe('pinned_u');
    expect(tweets[1].like_count).toBe(120);
    expect(tweets[2].text).toBe('Module conversation tweet');
  });

  it('2. extractTimelineInstructions & extractSsrTimelineTweetsFromHtml support x-web list_by_rest_id_v2 SSR HTML', () => {
    const payload = {
      data: {
        list_by_rest_id_v2: {
          tweets_timeline: {
            timeline: {
              instructions: [
                {
                  __typename: 'TimelineAddEntries',
                  entries: [
                    {
                      entry_id: 'tweet-555001',
                      content: {
                        content: {
                          tweet_results: {
                            result: {
                              rest_id: '555001',
                              core: { user_results: { result: { rest_id: 'u5', core: { name: 'ListAuthor', screen_name: 'list_author' } } } },
                              counts: { favorite_count: 88, retweet_count: 9, reply_count: 1 },
                              details: { created_at_ms: 1795503000000, full_text: 'SSR list tweet' },
                              legacy: {},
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
    };

    const inst = extractTimelineInstructions(payload);
    expect(inst.length).toBe(1);

    const esc = JSON.stringify(JSON.stringify(payload)).slice(1, -1);
    const html = `<script>$_TSR.router={result:{kind:"Result.Ok",value:"${esc}"}};</script>`;
    const ssrTweets = extractSsrTimelineTweetsFromHtml(html);
    expect(ssrTweets.length).toBe(1);
    expect(ssrTweets[0].tweet_id).toBe('555001');
    expect(ssrTweets[0].author_username).toBe('list_author');
  });

  describe('3. fetchTweetThreadViaHttpSsr fetches X Article + embedded video tweet over pure HTTP without browser', () => {
    let server: http.Server;
    let baseUrl: string;

    beforeAll(async () => {
      const mainPayload = JSON.stringify({
        data: {
          tweet_result_by_rest_id: {
            rest_id: '2124087160907403401',
            result: {
              __typename: 'Tweet',
              rest_id: '2124087160907403401',
              core: { user_results: { result: { rest_id: 'u9', core: { name: '大师', screen_name: 'dashiAIxz' } } } },
              counts: { favorite_count: 1456, retweet_count: 209, reply_count: 54 },
              details: { created_at_ms: 1795256817000, full_text: 'https://t.co/abc' },
              article: {
                article_results: {
                  result: {
                    title: '纯 HTTP 零弹窗专栏测试',
                    content_state: {
                      blocks: [
                        { type: 'unstyled', text: '正文第一段', entity_ranges: [] },
                        { type: 'atomic', text: ' ', entity_ranges: [{ key: 0, length: 1, offset: 0 }] },
                      ],
                      entity_map: [
                        { key: '0', value: { type: 'TWEET', data: { tweet_id: '2122492466490433678' } } },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      });
      const embPayload = JSON.stringify({
        data: {
          tweet_result_by_rest_id: {
            rest_id: '2122492466490433678',
            result: {
              __typename: 'Tweet',
              rest_id: '2122492466490433678',
              core: { user_results: { result: { rest_id: 'u9', core: { name: '大师', screen_name: 'dashiAIxz' } } } },
              counts: { favorite_count: 1193, retweet_count: 138, reply_count: 69 },
              details: { created_at_ms: 1794876612000, full_text: '内嵌视频推文' },
              media_entities2: [
                {
                  type: 'video',
                  media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/2122489058601660416/img/thumb.jpg',
                  video_info: {
                    variants: [
                      { bitrate: 2176000, content_type: 'video/mp4', url: 'https://video.twimg.com/amplify_video/2122489058601660416/vid/hd.mp4' },
                    ],
                  },
                },
              ],
            },
          },
        },
      });
      const esc = (s: string) => JSON.stringify(s).slice(1, -1);
      const html = `<html><script>a={kind:"Result.Ok",value:"${esc(mainPayload)}"};b={kind:"Result.Ok",value:"${esc(embPayload)}"};</script></html>`;

      server = http.createServer((req, res) => {
        expect(req.headers.cookie).toContain('auth_token=test_tok');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      });
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address() as { port: number };
          baseUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('returns enriched main X Article + embedded tweet in a single HTTP request', async () => {
      const tweets = await fetchTweetThreadViaHttpSsr(
        `${baseUrl}/dashiAIxz/status/2124087160907403401`,
        '2124087160907403401',
        { cookieHeader: 'auth_token=test_tok; ct0=test_ct0', timeoutMs: 5000 }
      );
      expect(tweets.length).toBe(2);
      expect(tweets[0].tweet_id).toBe('2124087160907403401');
      expect(tweets[0].is_article).toBe(true);
      expect(tweets[0].text).toContain('# 纯 HTTP 零弹窗专栏测试');
      expect(tweets[0].text).toContain('🎬 [视频](https://video.twimg.com/amplify_video/2122489058601660416/vid/hd.mp4');
      expect(tweets[1].tweet_id).toBe('2122492466490433678');
    });
  });

  it('4. pure Retweet (RT @...) carrying an /i/article/ URL must be classified as retweet/short, NOT X Article', () => {
    // 复现真实推文 https://x.com/Jackywine/status/2125466327645356515
    const rawRt = {
      rest_id: '2125466327645356515',
      core: {
        user_results: {
          result: { rest_id: 'u10', core: { name: 'Jacky', screen_name: 'Jackywine' } },
        },
      },
      counts: { favorite_count: 0, retweet_count: 50, reply_count: 0 },
      details: {
        created_at_ms: 1795585636000,
        full_text: 'RT @AdrianPunk115: 小豆杀死了比赛，腾讯你拿什么比？ https://t.co/D8KlJsXss5',
      },
      legacy: {
        entities: { urls: [{ expanded_url: 'https://x.com/i/article/2125453411449733120' }] },
      },
      url_entities: [
        {
          url: 'https://t.co/D8KlJsXss5',
          expanded_url: 'https://x.com/i/article/2125453411449733120',
          display_url: 'x.com/i/article/2125…',
        },
      ],
    };

    const parsed = parseTweetResult(rawRt);
    expect(parsed).not.toBeNull();
    expect(parsed?.is_retweet).toBe(true);
    expect(parsed?.retweeted_author).toBe('AdrianPunk115');
    expect(parsed?.is_article).toBe(false);
    expect(isArticleTweet(parsed!)).toBe(false);
    expect(classifyTweetContentType(parsed!)).toBe('short');

    // 即使旧库中已有历史脏数据 is_article: true，isArticleTweet 也应识别其为转发壳不误判为专栏
    expect(
      isArticleTweet({
        ...parsed!,
        is_article: true,
      })
    ).toBe(false);
  });

  it('5. isFollowingTimelineUrl & isRecommendedTimelineUrl strictly isolate Following vs For You GraphQL operations', () => {
    const followingUrls = [
      'https://x.com/i/api/graphql/abc123/HomeLatestTimeline?variables=%7B%7D',
      'https://x.com/i/api/graphql/xyz789/HomeLatestTimelineQuery?variables=%7B%7D',
    ];
    const recommendedUrls = [
      'https://x.com/i/api/graphql/def456/HomeTimeline?variables=%7B%7D',
      'https://x.com/i/api/graphql/ghi789/HomeTimelineV2?variables=%7B%7D',
      'https://x.com/i/api/graphql/jkl012/HomeTimelineQuery?variables=%7B%7D',
    ];
    const unrelatedUrls = [
      'https://x.com/i/api/graphql/mno345/TimelineResponse?variables=%7B%7D',
      'https://x.com/i/api/graphql/pqr678/SearchTimeline?variables=%7B%7D',
      'https://x.com/home',
    ];

    for (const url of followingUrls) {
      expect(isFollowingTimelineUrl(url)).toBe(true);
      expect(isRecommendedTimelineUrl(url)).toBe(false);
    }
    for (const url of recommendedUrls) {
      expect(isFollowingTimelineUrl(url)).toBe(false);
      expect(isRecommendedTimelineUrl(url)).toBe(true);
    }
    for (const url of unrelatedUrls) {
      expect(isFollowingTimelineUrl(url)).toBe(false);
      expect(isRecommendedTimelineUrl(url)).toBe(false);
    }
  });

  it('6. extractTweetId prioritizes /status/<id> over digits in author username (e.g. bobolv235824)', () => {
    // 复现真实链接 https://x.com/bobolv235824/status/2125213113838711213
    expect(extractTweetId('https://x.com/bobolv235824/status/2125213113838711213')).toBe(
      '2125213113838711213'
    );
    expect(extractTweetId('https://twitter.com/user999999/statuses/18888001?s=20')).toBe('18888001');
    expect(extractTweetId('https://x.com/i/status/2125213113838711213')).toBe('2125213113838711213');
    expect(extractTweetId('2125213113838711213')).toBe('2125213113838711213');
    expect(extractTweetId('1234')).toBeNull();
    expect(extractTweetId('')).toBeNull();
  });

  it('7. extractSsrPayloadsFromHtml & extractSsrTweetPayloadsFromHtml support numeric enum {kind:0,value:...} (x-web 2026-12)', () => {
    const payloadJson = JSON.stringify({
      data: {
        tweet_result_by_rest_id: {
          rest_id: '2130681191816892575',
          result: {
            __typename: 'Tweet',
            rest_id: '2130681191816892575',
            core: {
              user_results: {
                result: {
                  rest_id: 'u99',
                  core: { name: 'Gelen', screen_name: 'gelen5_young' },
                },
              },
            },
            counts: { favorite_count: 88, retweet_count: 12, reply_count: 3 },
            details: { created_at_ms: 1796800000000, full_text: 'https://t.co/demo' },
            article: {
              article_results: {
                result: {
                  title: '从0到1打造自己的赚钱飞轮',
                  content_state: {
                    blocks: [{ key: 'b1', type: 'unstyled', text: '这是一篇万字长文正文。' }],
                    entity_map: [],
                  },
                },
              },
            },
          },
        },
      },
    });
    const html = `<script>$_TSR.p(()=>({result:$R[55]={kind:0,value:${JSON.stringify(payloadJson)}}}));</script>`;

    const payloads = extractSsrPayloadsFromHtml(html);
    expect(payloads).toHaveLength(1);

    const tweetMap = extractSsrTweetPayloadsFromHtml(html);
    expect(tweetMap.has('2130681191816892575')).toBe(true);
    const parsed = parseTweetResult(tweetMap.get('2130681191816892575'));
    expect(parsed?.tweet_id).toBe('2130681191816892575');
    expect(parsed?.is_article).toBe(true);
    expect(parsed?.text).toContain('从0到1打造自己的赚钱飞轮');
    expect(parsed?.text).toContain('这是一篇万字长文正文');
  });

  it('8. extractSsrPayloadsFromHtml falls back to {"data":...} value scan when kind enum changes, while skipping Result.Err', () => {
    const okPayload = JSON.stringify({ data: { tweet_result_by_rest_id: { rest_id: '777777', result: { __typename: 'Tweet', rest_id: '777777' } } } });
    const errPayload = JSON.stringify({ error: 'rate limited' });
    const html = `<script>a={kind:"Result.Err",value:${JSON.stringify(errPayload)}};b={kind:99,value:${JSON.stringify(okPayload)}};</script>`;

    const payloads = extractSsrPayloadsFromHtml(html);
    expect(payloads).toHaveLength(1);
    expect(payloads[0].data.tweet_result_by_rest_id.rest_id).toBe('777777');
  });

  it('9. parseMemberCountFromContext & extractListsFromGraphQL parse x-web members_context and pinning', () => {
    expect(parseMemberCountFromContext('9 位成员')).toBe(9);
    expect(parseMemberCountFromContext('96 位成员')).toBe(96);
    expect(parseMemberCountFromContext('1.2万 位成员')).toBe(12000);
    expect(parseMemberCountFromContext('27 Members')).toBe(27);
    expect(parseMemberCountFromContext('1,234 members')).toBe(1234);
    expect(parseMemberCountFromContext('1.5K members')).toBe(1500);
    expect(parseMemberCountFromContext('')).toBeUndefined();

    const xwebListsPayload = {
      data: {
        user_result_by_screen_name: {
          result: {
            lists: {
              timeline: {
                instructions: [
                  {
                    __typename: 'TimelineAddEntries',
                    entries: [
                      {
                        entry_id: 'list-2124841719699300570',
                        content: {
                          __typename: 'TimelineTimelineItem',
                          content: {
                            __typename: 'TimelineTwitterList',
                            list: {
                              __typename: 'List',
                              rest_id: '2124841719699300570',
                              name: '关键新闻',
                              members_context: '4 位成员',
                              pinning: true,
                            },
                          },
                        },
                      },
                      {
                        entry_id: 'list-2099841674906333692',
                        content: {
                          __typename: 'TimelineTimelineItem',
                          content: {
                            __typename: 'TimelineTwitterList',
                            list: {
                              __typename: 'List',
                              rest_id: '2099841674906333692',
                              name: '素材库',
                              members_context: '96 位成员',
                              pinning: false,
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
    };

    const lists = extractListsFromGraphQL(xwebListsPayload);
    expect(lists).toHaveLength(2);
    expect(lists[0]).toMatchObject({
      id: '2124841719699300570',
      name: '关键新闻',
      member_count: 4,
      is_pinned: true,
    });
    expect(lists[1]).toMatchObject({
      id: '2099841674906333692',
      name: '素材库',
      member_count: 96,
      is_pinned: false,
    });
  });

  it('10. extractViewerFromSsrPayloads extracts authenticated viewer screen_name from /i/lists SSR', () => {
    const viewerPayloads = [
      { data: { can_access_payments: false } },
      {
        data: {
          viewer: {
            user_results: {
              rest_id: '987654321',
              result: {
                rest_id: '987654321',
                core: { name: 'simiam', screen_name: 'cza55007' },
              },
            },
          },
        },
      },
    ];
    expect(extractViewerFromSsrPayloads(viewerPayloads)).toEqual({
      id: '987654321',
      name: 'simiam',
      screen_name: 'cza55007',
    });
    expect(extractViewerFromSsrPayloads([{ data: {} }])).toBeNull();
  });

  describe('11. XClient.fetchUserLists resolves active cookie viewer via SSR and syncs fresh lists without browser', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('ignores stale cached user, discovers real viewer from /i/lists SSR, parses member_count, and sorts pinned first', async () => {
      vi.spyOn(Config, 'hasXCredentials').mockReturnValue(true);
      vi.spyOn(Config, 'getCachedUser').mockReturnValue({
        id: 'old-id',
        name: 'OldUser',
        screen_name: 'old_account',
      });
      const saveCachedUserSpy = vi.spyOn(Config, 'setCachedUser').mockImplementation(() => {});
      const saveUserListsSpy = vi.spyOn(Config, 'saveUserLists').mockImplementation(() => {});

      const client = new XClient(15) as any;
      const openSessionSpy = vi.spyOn(client, 'openCrawlSession');

      vi.spyOn(client, 'fetchSsrPayloadsViaHttp').mockImplementation(async (rawUrl: unknown) => {
        const url = String(rawUrl);
        if (url === 'https://x.com/i/lists') {
          return [
            {
              data: {
                viewer: {
                  user_results: {
                    result: {
                      rest_id: '55007',
                      core: { name: 'simiam', screen_name: 'cza55007' },
                    },
                  },
                },
              },
            },
          ];
        }
        if (url === 'https://x.com/cza55007/lists') {
          return [
            {
              data: {
                user_result_by_screen_name: {
                  result: {
                    items: [
                      {
                        __typename: 'List',
                        rest_id: '1903106960452620743',
                        name: '独立开发者',
                        members_context: '9 位成员',
                        pinning: false,
                      },
                      {
                        __typename: 'List',
                        rest_id: '2124841719699300570',
                        name: '关键新闻',
                        members_context: '4 位成员',
                        pinning: true,
                      },
                    ],
                  },
                },
              },
            },
          ];
        }
        return [];
      });

      const lists = await client.fetchUserLists();

      expect(openSessionSpy).not.toHaveBeenCalled();
      expect(saveCachedUserSpy).toHaveBeenCalledWith({
        id: '55007',
        name: 'simiam',
        screen_name: 'cza55007',
      });
      expect(lists).toHaveLength(2);
      // Pinned list sorted first
      expect(lists[0]).toMatchObject({ id: '2124841719699300570', name: '关键新闻', member_count: 4, is_pinned: true });
      expect(lists[1]).toMatchObject({ id: '1903106960452620743', name: '独立开发者', member_count: 9, is_pinned: false });
      expect(saveUserListsSpy).toHaveBeenCalledWith(lists);
    });
  });

  it('12. extractSsrPayloadsFromHtml & extractSsrTweetPayloadsFromHtml support x-web data-graphql-request-stream JSON scripts (2026-12-29)', () => {
    const stream1 = JSON.stringify([
      { kind: 0, requestId: 2, key: 'meta', name: 'TweetResultByRestId' },
      {
        kind: 1,
        requestId: 2,
        result: {
          kind: 0,
          value: {
            data: {
              tweet_result_by_rest_id: {
                rest_id: '2137751711074943433',
                result: {
                  __typename: 'Tweet',
                  rest_id: '2137751711074943433',
                  core: {
                    user_results: {
                      result: {
                        rest_id: '1356090858454413314',
                        core: { name: '蛋黄堡', screen_name: 'Hamburgerai' },
                      },
                    },
                  },
                  counts: { favorite_count: 82, retweet_count: 6, reply_count: 12 },
                  details: { created_at_ms: 1798514700000, full_text: 'https://t.co/demo' },
                  article: {
                    article_results: {
                      result: {
                        title: '[译] 劫持注意力的爆款钩子大师课',
                        cover_media_results: {
                          result: {
                            media_info: {
                              original_img_url: 'https://pbs.twimg.com/media/HarPlznaMAEVHWJ.jpg',
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      {
        kind: 1,
        requestId: 9,
        result: {
          kind: 'Result.Err',
          value: { error: 'should be skipped' },
        },
      },
      {
        kind: 1,
        requestId: 4,
        result: {
          kind: 0,
          value: {
            data: {
              tweet_result_by_rest_id: {
                rest_id: '2137751711074943433',
                result: {
                  __typename: 'Tweet',
                  article: {
                    article_results: {
                      result: {
                        title: '[译] 劫持注意力的爆款钩子大师课',
                        content_state: {
                          blocks: [
                            { key: 'b1', type: 'header-two', text: '一、底层心理学' },
                            { key: 'b2', type: 'unstyled', text: '这是完整正文内容。' },
                          ],
                          entity_map: [],
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    ]);

    const html = `<!DOCTYPE html><html><body>
      <script type="application/json" data-graphql-request-stream="">${stream1}</script>
      <script type="application/json" data-graphql-request-stream>{invalid json</script>
    </body></html>`;

    const payloads = extractSsrPayloadsFromHtml(html);
    expect(payloads).toHaveLength(2);

    const tweetMap = extractSsrTweetPayloadsFromHtml(html);
    expect(tweetMap.has('2137751711074943433')).toBe(true);
    const parsed = parseTweetResult(tweetMap.get('2137751711074943433'));
    expect(parsed?.author_username).toBe('Hamburgerai');
    expect(parsed?.is_article).toBe(true);
    expect(parsed?.like_count).toBe(82);
    expect(parsed?.text).toContain('一、底层心理学');
    expect(parsed?.text).toContain('这是完整正文内容。');
    expect(parsed?.media_urls).toContain('https://pbs.twimg.com/media/HarPlznaMAEVHWJ.jpg');
  });

  it('13. extractSsrTimelineTweetsFromHtml supports x-web data-graphql-request-stream timeline payloads', () => {
    const stream = JSON.stringify([
      {
        kind: 1,
        requestId: 1,
        result: {
          kind: 0,
          value: {
            data: {
              user_result_by_screen_name: {
                result: {
                  profile_user_originals_timeline: {
                    timeline: {
                      instructions: [
                        {
                          __typename: 'TimelineAddEntries',
                          entries: [
                            {
                              entry_id: 'tweet-2137751711074943433',
                              content: {
                                content: {
                                  tweet_results: {
                                    result: {
                                      __typename: 'Tweet',
                                      rest_id: '2137751711074943433',
                                      core: {
                                        user_results: {
                                          result: {
                                            core: { name: '蛋黄堡', screen_name: 'Hamburgerai' },
                                          },
                                        },
                                      },
                                      details: {
                                        created_at_ms: 1798514700000,
                                        full_text: 'SSR stream timeline tweet',
                                      },
                                      counts: { favorite_count: 10 },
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
          },
        },
      },
    ]);

    const html = `<script type="application/json" data-graphql-request-stream>${stream}</script>`;
    const tweets = extractSsrTimelineTweetsFromHtml(html);
    expect(tweets).toHaveLength(1);
    expect(tweets[0].tweet_id).toBe('2137751711074943433');
    expect(tweets[0].text).toContain('SSR stream timeline tweet');
  });

  it('14. mergeRawTweetPayload preserves full media_entities2 video_info when a slim SSR chunk arrives afterwards (v0.2.5)', () => {
    const fullVideoUrl =
      'https://video.twimg.com/amplify_video/2138200323902881792/vid/avc1/720x1280/GYnCmv-nOWt5izrW.mp4?tag=29';
    const thumbUrl =
      'https://pbs.twimg.com/amplify_video_thumb/2138200323902881792/img/nWdAfAZrA-_cKp1o.jpg';

    const stream = JSON.stringify([
      {
        kind: 1,
        requestId: 2,
        result: {
          kind: 0,
          value: {
            data: {
              tweet_result_by_rest_id: {
                rest_id: '2138279187903291685',
                result: {
                  __typename: 'Tweet',
                  rest_id: '2138279187903291685',
                  core: {
                    user_results: {
                      result: {
                        rest_id: '2025547057646493696',
                        core: { name: '观默', screen_name: 'guanmo_ai' },
                      },
                    },
                  },
                  counts: { favorite_count: 1298, retweet_count: 160, reply_count: 60 },
                  details: { created_at_ms: 1798640460000, full_text: '好创意 https://t.co/LVfdBmk4uu' },
                  media_entities2: [
                    {
                      __typename: 'ApiMediaEntity',
                      id_str: '2138200323902881792',
                      indices: [4, 27],
                      media_url_https: thumbUrl,
                      expanded_url: 'https://x.com/Quote4Change1/status/2138200355955724476/video/1',
                      original_info: { height: 1280, width: 720 },
                      type: 'video',
                      video_info: {
                        duration_millis: 19521,
                        variants: [
                          {
                            content_type: 'application/x-mpegURL',
                            url: 'https://video.twimg.com/amplify_video/2138200323902881792/pl/test.m3u8',
                          },
                          {
                            bitrate: 632000,
                            content_type: 'video/mp4',
                            url: 'https://video.twimg.com/amplify_video/2138200323902881792/vid/avc1/320x568/low.mp4',
                          },
                          {
                            bitrate: 2176000,
                            content_type: 'video/mp4',
                            url: fullVideoUrl,
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      },
      {
        kind: 1,
        requestId: 3,
        result: {
          kind: 0,
          value: {
            data: {
              tweet_result_by_rest_id: {
                rest_id: '2138279187903291685',
                result: {
                  __typename: 'Tweet',
                  rest_id: '2138279187903291685',
                  media_entities2: [
                    {
                      indices: [4, 27],
                      media_url_https: thumbUrl,
                      original_info: { height: 1280, width: 720 },
                      type: 'video',
                    },
                  ],
                },
              },
            },
          },
        },
      },
    ]);

    const html = `<script type="application/json" data-graphql-request-stream="">${stream}</script>`;
    const tweetMap = extractSsrTweetPayloadsFromHtml(html);
    const parsed = parseTweetResult(tweetMap.get('2138279187903291685'));

    expect(parsed).not.toBeNull();
    expect(parsed?.text).toBe('好创意');
    expect(parsed?.video_url).toBe(fullVideoUrl);
    expect(parsed?.video_poster).toBe(thumbUrl);
    expect(parsed?.media_urls).toContain(fullVideoUrl);
    expect(parsed?.media_urls).toContain(thumbUrl);
  });

  it('15. mergeRawTweetPayload merges media_entities2, legacy.extended_entities, and url_entities regardless of chunk order (v0.2.5)', () => {
    const mp4Url = 'https://video.twimg.com/amplify_video/2137629984457998337/vid/avc1/1920x1080/hd.mp4';
    const thumbUrl = 'https://pbs.twimg.com/amplify_video_thumb/2137629984457998337/img/thumb.jpg';

    const slimChunk = {
      rest_id: '2138669509494141080',
      media_entities2: [
        {
          indices: [10, 33],
          media_url_https: thumbUrl,
          original_info: { height: 1080, width: 1920 },
          type: 'video',
        },
      ],
      legacy: {
        extended_entities: {
          media: [{ media_url_https: thumbUrl, type: 'video' }],
        },
      },
      url_entities: [{ url: 'https://t.co/abc' }],
    };

    const richChunk = {
      rest_id: '2138669509494141080',
      media_entities2: [
        {
          id_str: '2137629984457998337',
          media_url_https: thumbUrl,
          expanded_url: 'https://x.com/profstonge/status/2138613647777706400/video/1',
          type: 'video',
          video_info: {
            duration_millis: 282433,
            variants: [{ bitrate: 10368000, content_type: 'video/mp4', url: mp4Url }],
          },
        },
      ],
      legacy: {
        extended_entities: {
          media: [
            {
              id_str: '2137629984457998337',
              media_url_https: thumbUrl,
              type: 'video',
              video_info: {
                variants: [{ bitrate: 10368000, content_type: 'video/mp4', url: mp4Url }],
              },
            },
          ],
        },
      },
      url_entities: [
        {
          url: 'https://t.co/abc',
          expanded_url: 'https://example.com/article',
          display_url: 'example.com/article',
        },
      ],
    };

    // Order A: rich first, slim second
    const mergedRichThenSlim = mergeRawTweetPayload(richChunk, slimChunk);
    expect(mergedRichThenSlim.media_entities2[0].video_info?.variants?.[0]?.url).toBe(mp4Url);
    expect(mergedRichThenSlim.media_entities2[0].indices).toEqual([10, 33]);
    expect(mergedRichThenSlim.media_entities2[0].id_str).toBe('2137629984457998337');
    expect(mergedRichThenSlim.legacy.extended_entities.media[0].video_info?.variants?.[0]?.url).toBe(mp4Url);
    expect(mergedRichThenSlim.url_entities[0].expanded_url).toBe('https://example.com/article');

    // Order B: slim first, rich second
    const mergedSlimThenRich = mergeRawTweetPayload(slimChunk, richChunk);
    expect(mergedSlimThenRich.media_entities2[0].video_info?.variants?.[0]?.url).toBe(mp4Url);
    expect(mergedSlimThenRich.media_entities2[0].indices).toEqual([10, 33]);
    expect(mergedSlimThenRich.legacy.extended_entities.media[0].video_info?.variants?.[0]?.url).toBe(mp4Url);
    expect(mergedSlimThenRich.url_entities[0].expanded_url).toBe('https://example.com/article');
  });

  it('16. formatTweetTextWithMarkdownUrls strips media t.co shortlink via indices (including emoji codepoints) without harming external links (v0.2.5)', () => {
    // 1. x-web media_entities2 without m.url, only indices
    expect(
      formatTweetTextWithMarkdownUrls('好创意 https://t.co/LVfdBmk4uu', [], [{ indices: [4, 27] }])
    ).toBe('好创意');

    // 2. Emoji surrogate pair before media shortlink (Twitter counts Unicode codepoints)
    const emojiText = '🔥好创意 https://t.co/LVfdBmk4uu';
    expect(
      formatTweetTextWithMarkdownUrls(emojiText, [], [{ indices: [5, 28] }])
    ).toBe('🔥好创意');

    // 3. Keeps real external url_entities while removing trailing media shortlink
    const mixed = '看这篇 https://t.co/extLink123 https://t.co/mediaLink9';
    expect(
      formatTweetTextWithMarkdownUrls(
        mixed,
        [
          {
            url: 'https://t.co/extLink123',
            expanded_url: 'https://example.com/doc',
            display_url: 'example.com/doc',
          },
        ],
        [{ indices: [28, 51] }]
      )
    ).toBe('看这篇 [example.com/doc](https://example.com/doc)');

    // 4. Invalid indices pointing to non-t.co text must never corrupt body text
    expect(
      formatTweetTextWithMarkdownUrls('这是一段普通正文', [], [{ indices: [0, 4] }])
    ).toBe('这是一段普通正文');
  });

  it('17. isTweetContentIncomplete flags tweets with video poster/thumb but missing video URL, without false positives (v0.2.5)', () => {
    const brokenWithPoster = {
      tweet_id: '2138279187903291685',
      text: '好创意',
      video_poster: 'https://pbs.twimg.com/amplify_video_thumb/2138200323902881792/img/thumb.jpg',
      media_urls: ['https://pbs.twimg.com/amplify_video_thumb/2138200323902881792/img/thumb.jpg'],
      video_url: undefined,
    };
    expect(isTweetContentIncomplete(brokenWithPoster)).toBe(true);

    const brokenThumbOnly = {
      tweet_id: '2138279187903291686',
      text: '短视频',
      media_urls: ['https://pbs.twimg.com/ext_tw_video_thumb/123456/pu/img/abc.jpg'],
    };
    expect(isTweetContentIncomplete(brokenThumbOnly)).toBe(true);

    const completeVideo = {
      tweet_id: '2138279187903291685',
      text: '好创意',
      video_poster: 'https://pbs.twimg.com/amplify_video_thumb/2138200323902881792/img/thumb.jpg',
      video_url: 'https://video.twimg.com/amplify_video/2138200323902881792/vid/avc1/720x1280/ok.mp4',
      media_urls: [
        'https://pbs.twimg.com/amplify_video_thumb/2138200323902881792/img/thumb.jpg',
        'https://video.twimg.com/amplify_video/2138200323902881792/vid/avc1/720x1280/ok.mp4',
      ],
    };
    expect(isTweetContentIncomplete(completeVideo)).toBe(false);

    const pureImageTweet = {
      tweet_id: '2138279187903291687',
      text: '纯图文推文',
      media_urls: ['https://pbs.twimg.com/media/AbCdEfG.jpg'],
    };
    expect(isTweetContentIncomplete(pureImageTweet)).toBe(false);
  });

  it('18. parseTweetResult extracts highest-bitrate MP4 video and poster from X Unified Card video_website (v0.2.6)', () => {
    const hdVideoUrl =
      'https://video.twimg.com/amplify_video/2127826349029306368/vid/avc1/1280x720/JyvOXAr-gEhKeM2-.mp4?tag=14';
    const thumbUrl =
      'https://pbs.twimg.com/amplify_video_thumb/2127826349029306368/img/ndxFGSRF9VM6Z0hY.jpg';

    const unifiedCardJson = JSON.stringify({
      type: 'video_website',
      components: ['media_1', 'details_1'],
      component_objects: {
        media_1: { type: 'media', data: { id: '13_2127826349029306368' } },
        details_1: { type: 'details', data: { title: { content: 'Grok Build works where you work' } } },
      },
      media_entities: {
        '13_2127826349029306368': {
          id_str: '2127826349029306368',
          media_url_https: thumbUrl,
          type: 'video',
          video_info: {
            duration_millis: 34492,
            variants: [
              {
                bitrate: 288000,
                content_type: 'video/mp4',
                url: 'https://video.twimg.com/amplify_video/2127826349029306368/vid/avc1/480x270/low.mp4?tag=14',
              },
              {
                bitrate: 2176000,
                content_type: 'video/mp4',
                url: hdVideoUrl,
              },
              {
                content_type: 'application/x-mpegURL',
                url: 'https://video.twimg.com/amplify_video/2127826349029306368/pl/test.m3u8?tag=14',
              },
            ],
          },
        },
      },
    });

    const rawGrokTweet = {
      __typename: 'Tweet',
      rest_id: '2127845762830881151',
      core: {
        user_results: {
          result: { rest_id: '1720665183188922368', core: { name: 'Grok', screen_name: 'grok' } },
        },
      },
      counts: { favorite_count: 4063, retweet_count: 325, reply_count: 221 },
      details: {
        created_at_ms: 1796152937000,
        full_text: 'Build your AI software factory.',
      },
      legacy: { conversation_id_str: '2127845762830881151', entities: {} },
      media_entities2: [],
      url_entities: [],
      card: {
        __typename: 'Card',
        id: 'Q2FyZDpjYXJkOi8vMjEyNzg0NTc1OTU4ODc0MTEyMA==',
        legacy: {
          name: 'unified_card',
          binding_values: [
            {
              key: 'unified_card',
              value: { string_value: unifiedCardJson, type: 'STRING' },
            },
          ],
        },
      },
    };

    const parsed = parseTweetResult(rawGrokTweet);
    expect(parsed).not.toBeNull();
    expect(parsed?.video_url).toBe(hdVideoUrl);
    expect(parsed?.video_poster).toBe(thumbUrl);
    expect(parsed?.media_urls).toContain(thumbUrl);
    expect(parsed?.media_urls).toContain(hdVideoUrl);
  });

  it('19. parseTweetResult extracts Unified Card media for image_website, multi-video carousel, retweets, quotes, and tolerates malformed JSON (v0.2.6)', () => {
    const imgCardUrl = 'https://pbs.twimg.com/media/UnifiedCardBanner.jpg';
    const carouselVid1 = 'https://video.twimg.com/amplify_video/111/vid/720x720/v1.mp4';
    const carouselVid2 = 'https://video.twimg.com/amplify_video/222/vid/720x720/v2.mp4';

    // 1. Multi-video carousel + image card on main tweet
    const carouselCard = {
      legacy: {
        binding_values: [
          {
            key: 'unified_card',
            value: {
              string_value: JSON.stringify({
                type: 'video_carousel_website',
                components: ['swipeable_media_1'],
                component_objects: {
                  swipeable_media_1: {
                    type: 'swipeable_media',
                    data: {
                      media_list: [{ id: '13_111' }, { id: '13_222' }, { id: '3_333' }],
                    },
                  },
                },
                media_entities: {
                  '13_222': {
                    id_str: '222',
                    type: 'video',
                    media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/222/img/p2.jpg',
                    video_info: { variants: [{ bitrate: 1000000, content_type: 'video/mp4', url: carouselVid2 }] },
                  },
                  '13_111': {
                    id_str: '111',
                    type: 'video',
                    media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/111/img/p1.jpg',
                    video_info: { variants: [{ bitrate: 1000000, content_type: 'video/mp4', url: carouselVid1 }] },
                  },
                  '3_333': {
                    id_str: '333',
                    type: 'photo',
                    media_url_https: imgCardUrl,
                  },
                },
              }),
            },
          },
        ],
      },
    };

    const parsedCarousel = parseTweetResult({
      rest_id: '900001',
      core: { user_results: { result: { rest_id: 'u1', core: { name: 'Brand', screen_name: 'brand' } } } },
      details: { created_at_ms: 1796152937000, full_text: 'Launch thread' },
      card: carouselCard,
    });
    expect(parsedCarousel?.video_url).toBe(carouselVid1);
    expect(parsedCarousel?.media_urls).toContain(carouselVid1);
    expect(parsedCarousel?.media_urls).toContain(carouselVid2);
    expect(parsedCarousel?.media_urls).toContain(imgCardUrl);

    // 2. Quoted tweet containing a Unified Card video
    const quotedVid = 'https://video.twimg.com/amplify_video/444/vid/1280x720/quoted.mp4';
    const parsedQuote = parseTweetResult({
      rest_id: '900002',
      core: { user_results: { result: { rest_id: 'u2', core: { name: 'User', screen_name: 'user2' } } } },
      details: { created_at_ms: 1796152937000, full_text: 'Check out this demo' },
      quoted_status_result: {
        result: {
          rest_id: '900003',
          core: { user_results: { result: { rest_id: 'u3', core: { name: 'Grok', screen_name: 'grok' } } } },
          details: { created_at_ms: 1796152900000, full_text: 'Demo' },
          card: {
            legacy: {
              binding_values: [
                {
                  key: 'unified_card',
                  value: {
                    string_value: JSON.stringify({
                      media_entities: {
                        '13_444': {
                          id_str: '444',
                          type: 'video',
                          media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/444/img/q.jpg',
                          video_info: { variants: [{ bitrate: 2000000, content_type: 'video/mp4', url: quotedVid }] },
                        },
                      },
                    }),
                  },
                },
              ],
            },
          },
        },
      },
    });
    expect(parsedQuote?.video_url).toBe(quotedVid);
    expect(parsedQuote?.media_urls).toContain(quotedVid);

    // 3. Malformed JSON in unified_card must not throw
    const parsedMalformed = parseTweetResult({
      rest_id: '900004',
      core: { user_results: { result: { rest_id: 'u4', core: { name: 'Safe', screen_name: 'safe' } } } },
      details: { created_at_ms: 1796152937000, full_text: 'Broken card still parses text' },
      card: {
        legacy: {
          binding_values: [{ key: 'unified_card', value: { string_value: '{not valid json' } }],
        },
      },
    });
    expect(parsedMalformed?.text).toBe('Broken card still parses text');
    expect(parsedMalformed?.video_url).toBeUndefined();
  });

  it('20. mergeRawTweetPayload preserves complete card.legacy.binding_values when a slim card chunk arrives (v0.2.6)', () => {
    const richCard = {
      __typename: 'Card',
      id: 'card-1',
      legacy: {
        name: 'unified_card',
        binding_values: [{ key: 'unified_card', value: { string_value: '{"type":"video_website"}' } }],
      },
    };
    const slimCard = { __typename: 'Card', id: 'card-1' };

    const mergedRichThenSlim = mergeRawTweetPayload(
      { rest_id: '2127845762830881151', card: richCard },
      { rest_id: '2127845762830881151', card: slimCard }
    );
    expect(mergedRichThenSlim.card?.legacy?.binding_values).toHaveLength(1);

    const mergedSlimThenRich = mergeRawTweetPayload(
      { rest_id: '2127845762830881151', card: slimCard },
      { rest_id: '2127845762830881151', card: richCard }
    );
    expect(mergedSlimThenRich.card?.legacy?.binding_values).toHaveLength(1);
  });
});
