import { describe, it, expect } from 'vitest';
import {
  parseTweetResult,
  parseTimelineInstructions,
  extractTimelineInstructions,
  parseTrendsFromGraphQL,
  isTweetContentIncomplete,
  formatTweetTextWithMarkdownUrls,
  isArticleTweet,
  isNoteTweet,
  isLongContentTweet,
} from '../src/main/client/parser.js';

describe('Client Parser Module', () => {
  it('test_parse_tweet_result_standard', () => {
    const rawTweet = {
      rest_id: '1234567890',
      core: {
        user_results: {
          result: {
            rest_id: '999',
            core: {
              name: 'Alice Dev',
              screen_name: 'alicedev',
            },
          },
        },
      },
      legacy: {
        full_text: 'Hello world from Xtract!',
        created_at: 'Fri Mar 27 10:00:00 +0000 2026',
        favorite_count: 42,
        retweet_count: 7,
        reply_count: 3,
        entities: {
          urls: [{ expanded_url: 'https://github.com/monkeychen/xtract' }],
          media: [{ media_url_https: 'https://pbs.twimg.com/media/pic1.jpg' }],
        },
      },
      views: {
        count: '1500',
      },
    };

    const tweet = parseTweetResult(rawTweet);
    expect(tweet).not.toBeNull();
    expect(tweet?.tweet_id).toBe('1234567890');
    expect(tweet?.author_name).toBe('Alice Dev');
    expect(tweet?.author_username).toBe('alicedev');
    expect(tweet?.text).toBe('Hello world from Xtract!');
    expect(tweet?.like_count).toBe(42);
    expect(tweet?.retweet_count).toBe(7);
    expect(tweet?.view_count).toBe(1500);
    expect(tweet?.urls).toEqual(['https://github.com/monkeychen/xtract']);
    expect(tweet?.media_urls).toEqual(['https://pbs.twimg.com/media/pic1.jpg']);
  });

  it('test_parse_tweet_result_long_tweet_and_video', () => {
    const longTweetPayload = {
      rest_id: '9999999999',
      core: {
        user_results: {
          result: {
            core: {
              name: 'Engineering Lead',
              screen_name: 'eng_lead',
            },
          },
        },
      },
      legacy: {
        full_text: 'Short truncated preview... https://t.co/xyz',
        created_at: 'Thu Sep 10 08:00:00 +0000 2026',
        extended_entities: {
          media: [
            {
              type: 'video',
              media_url_https: 'https://pbs.twimg.com/video_thumb/123.jpg',
              video_info: {
                variants: [
                  { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/stream.m3u8' },
                  { bitrate: 832000, content_type: 'video/mp4', url: 'https://video.twimg.com/vid_low.mp4' },
                  { bitrate: 2176000, content_type: 'video/mp4', url: 'https://video.twimg.com/vid_high.mp4' },
                ],
              },
            },
          ],
        },
      },
      note_tweet: {
        note_tweet_results: {
          result: {
            text: 'This is a very long post with thousands of words explaining the entire engineering architecture...',
          },
        },
      },
    };

    const parsed = parseTweetResult(longTweetPayload);
    expect(parsed).not.toBeNull();
    // 1. Full text is extracted from note_tweet, not the truncated legacy text
    expect(parsed?.text).toBe(
      'This is a very long post with thousands of words explaining the entire engineering architecture...'
    );
    // 2. Both video thumbnail and highest-bitrate MP4 direct link are extracted
    expect(parsed?.media_urls).toContain('https://pbs.twimg.com/video_thumb/123.jpg');
    expect(parsed?.media_urls).toContain('https://video.twimg.com/vid_high.mp4');
    expect(parsed?.media_urls).not.toContain('https://video.twimg.com/vid_low.mp4');
    expect(parsed?.video_url).toBe('https://video.twimg.com/vid_high.mp4');
    expect(parsed?.video_poster).toBe('https://pbs.twimg.com/video_thumb/123.jpg');
  });

  it('test_parse_timeline_instructions', () => {
    const instructions = [
      {
        type: 'TimelineAddEntries',
        entries: [
          {
            content: {
              itemContent: {
                tweet_results: {
                  result: {
                    rest_id: '88888',
                    core: {
                      user_results: {
                        result: {
                          legacy: { name: 'Test', screen_name: 'test' },
                        },
                      },
                    },
                    legacy: {
                      full_text: 'Sample tweet in timeline',
                      created_at: 'Thu Sep 10 08:30:00 +0000 2026',
                    },
                  },
                },
              },
            },
          },
        ],
      },
    ];

    const tweets = parseTimelineInstructions(instructions);
    expect(tweets.length).toBe(1);
    expect(tweets[0].tweet_id).toBe('88888');
    expect(tweets[0].text).toBe('Sample tweet in timeline');
  });

  it('test_extract_timeline_instructions', () => {
    // List structure
    const listPayload = {
      data: {
        list: {
          tweets_timeline: {
            timeline: {
              instructions: [{ type: 'TimelineAddEntries', entries: [] }],
            },
          },
        },
      },
    };
    const extractedList = extractTimelineInstructions(listPayload);
    expect(extractedList.length).toBe(1);
    expect(extractedList[0].type).toBe('TimelineAddEntries');

    // Search structure
    const searchPayload = {
      data: {
        search_by_raw_query: {
          search_timeline: {
            timeline: {
              instructions: [{ type: 'TimelineAddEntries', entries: [] }],
            },
          },
        },
      },
    };
    const extractedSearch = extractTimelineInstructions(searchPayload);
    expect(extractedSearch.length).toBe(1);
    expect(extractedSearch[0].type).toBe('TimelineAddEntries');

    // Fallback arbitrary nested structure
    const fallbackPayload = {
      random_key: {
        nested: {
          instructions: [{ type: 'TimelinePinEntry' }],
        },
      },
    };
    const extractedFallback = extractTimelineInstructions(fallbackPayload);
    expect(extractedFallback.length).toBe(1);
    expect(extractedFallback[0].type).toBe('TimelinePinEntry');
  });

  it('test_parse_trends_from_graphql', () => {
    const payload = {
      data: {
        timeline: {
          instructions: [
            {
              type: 'TimelineAddEntries',
              entries: [
                {
                  content: {
                    itemContent: {
                      __typename: 'TimelineTrend',
                      name: 'Claude 3.7',
                      rank: '1',
                      trend_metadata: {
                        domain_context: 'Technology · Trending',
                        meta_description: '120K posts',
                        url: {
                          url: 'twitter://search?query=%22Claude+3.7%22',
                        },
                      },
                    },
                  },
                },
                {
                  content: {
                    itemContent: {
                      __typename: 'TimelineTrend',
                      name: 'Sponsored Brand Ad',
                      promoted_metadata: { advertiser_name: 'AdCorp' },
                      trend_metadata: {
                        domain_context: 'Promoted by AdCorp',
                        meta_description: 'Promoted by AdCorp',
                      },
                    },
                  },
                },
                {
                  content: {
                    itemContent: {
                      __typename: 'TimelineTrend',
                      name: 'DeepSeek V3',
                      rank: '2',
                      trend_metadata: {
                        domain_context: 'Artificial Intelligence',
                        meta_description: '85K posts',
                        url: {
                          url: 'twitter://search?query=DeepSeek+V3',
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
    };

    const trends = parseTrendsFromGraphQL(payload);
    expect(trends.length).toBe(2);
    expect(trends[0].name).toBe('Claude 3.7');
    expect(trends[0].query).toBe('Claude 3.7');
    expect(trends[0].domain).toBe('Technology · Trending');
    expect(trends[0].tweet_count).toBe('120K posts');
    expect(trends[0].rank).toBe(1);

    expect(trends[1].name).toBe('DeepSeek V3');
    expect(trends[1].query).toBe('DeepSeek V3');
    expect(trends[1].rank).toBe(2);
  });

  it('test_extract_lists_from_graphql', async () => {
    const { extractListsFromGraphQL } = await import('../src/main/client/parser.js');
    const mockListPayload = {
      data: {
        viewer: {
          list_memberships: {
            timeline: {
              instructions: [
                {
                  type: 'TimelineAddEntries',
                  entries: [
                    {
                      entryId: 'list-1682802314011197441',
                      content: {
                        itemContent: {
                          list: {
                            id_str: '1682802314011197441',
                            name: 'AI & Tech Creators',
                            description: 'Verified Creators',
                            member_count: 710,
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

    const lists = extractListsFromGraphQL(mockListPayload);
    expect(lists.length).toBe(1);
    expect(lists[0].id).toBe('1682802314011197441');
    expect(lists[0].name).toBe('AI & Tech Creators');
    expect(lists[0].member_count).toBe(710);
  });

  it('test_clean_user_lists_filters_out_legacy_mock_ids', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { Config } = await import('../src/main/config.js');

    const prevRoot = process.env.XTRACT_STORAGE_ROOT;
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract_lists_test_'));
    try {
      process.env.XTRACT_STORAGE_ROOT = tmpRoot;

      // 1. Fresh isolated storage falls back to default authentic lists without legacy mock IDs
      const defaultLists = Config.getUserLists();
      expect(defaultLists.length).toBeGreaterThan(0);
      expect(defaultLists.some((l) => l.id === '1827364512938')).toBe(false);
      expect(defaultLists.some((l) => l.id === '1827364512939')).toBe(false);
      expect(defaultLists.some((l) => l.id === '2100985900734062922')).toBe(true);

      // 2. Persisted file containing legacy mock IDs must filter them out while keeping real lists
      fs.mkdirSync(path.dirname(Config.USER_LISTS_PATH), { recursive: true });
      fs.writeFileSync(
        Config.USER_LISTS_PATH,
        JSON.stringify([
          { id: '1827364512938', name: 'Legacy Mock 1' },
          { id: '1827364512939', name: 'Legacy Mock 2' },
          { id: '2100985900734062922', name: 'AI与自媒体', member_count: 6 },
        ]),
        'utf-8'
      );
      const cleanedLists = Config.getUserLists();
      expect(cleanedLists.some((l) => l.id === '1827364512938')).toBe(false);
      expect(cleanedLists.some((l) => l.id === '1827364512939')).toBe(false);
      expect(cleanedLists.some((l) => l.id === '2100985900734062922')).toBe(true);
    } finally {
      if (prevRoot === undefined) {
        delete process.env.XTRACT_STORAGE_ROOT;
      } else {
        process.env.XTRACT_STORAGE_ROOT = prevRoot;
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('test_is_tweet_content_incomplete_short_media_tweet_is_complete', () => {
    // 1. Short media tweet with t.co media link must NOT be falsely marked as incomplete
    const completeMediaTweet = {
      tweet_id: '2104576109161660508',
      text: '其实刘翔前些日那些事，\n\n张国伟能连发两篇爆文提醒已经算很好了 https://t.co/1LdVnJ3Lps',
      media_urls: ['https://pbs.twimg.com/media/HTItzSHawAA59pK.png'],
    };
    expect(isTweetContentIncomplete(completeMediaTweet)).toBe(false);

    // 2. Normal short text tweet is complete
    const normalTweet = {
      tweet_id: '12345',
      text: 'Just finished the release notes for v1.0.0!',
    };
    expect(isTweetContentIncomplete(normalTweet)).toBe(false);

    // 3. Truncated Note Tweet ending with ellipsis + t.co link must be marked incomplete
    const truncatedNoteTweet = {
      tweet_id: '67890',
      text: 'Here is our detailed analysis of the breakthrough… https://t.co/abcdef',
    };
    expect(isTweetContentIncomplete(truncatedNoteTweet)).toBe(true);

    const truncatedNoteTweet3Dots = {
      tweet_id: '67891',
      text: 'Here is our detailed analysis of the breakthrough... https://t.co/abcdef',
    };
    expect(isTweetContentIncomplete(truncatedNoteTweet3Dots)).toBe(true);

    // 4. Incomplete X Article (under 400 chars) must be marked incomplete
    const incompleteArticle = {
      tweet_id: '54321',
      text: 'Comprehensive Architecture Analysis https://x.com/i/article/1892837462',
      urls: ['https://x.com/i/article/1892837462'],
    };
    expect(isTweetContentIncomplete(incompleteArticle)).toBe(true);
  });

  it('test_format_tweet_text_with_markdown_urls_and_clean_media', () => {
    // Exact scenario from user: https://x.com/qihang_zeng6688/status/2105106509797769398
    const rawText =
      '笑不活了😂\n\nOpenAI发布Dots这款产品\n\n然后马哥反手就买了https://t.co/2ARAbcGLHV这个域名\n点https://t.co/2ARAbcGLHV网站直接跳到了Grok Bot😂 https://t.co/SqrFuDR2et';
    const urlEntities = [
      {
        url: 'https://t.co/2ARAbcGLHV',
        expanded_url: 'https://Dot.com',
        display_url: 'Dot.com',
      },
    ];
    const mediaEntities = [
      {
        url: 'https://t.co/SqrFuDR2et',
        media_url_https: 'https://pbs.twimg.com/media/HTbWwcobQAAwBKf.jpg',
      },
    ];

    const formatted = formatTweetTextWithMarkdownUrls(rawText, urlEntities, mediaEntities);

    // 1. URLs are converted into [display_url](expanded_url)
    expect(formatted).toContain('[Dot.com](https://Dot.com)');
    expect(formatted).not.toContain('https://t.co/2ARAbcGLHV');

    // 2. Photo attachment t.co link at the end is completely trimmed away
    expect(formatted).not.toContain('https://t.co/SqrFuDR2et');
    expect(formatted.endsWith('Grok Bot😂')).toBe(true);
  });

  it('test_parse_tweet_result_converts_tco_to_markdown_link', () => {
    const rawTweet = {
      rest_id: '2105106509797769398',
      core: {
        user_results: {
          result: {
            rest_id: '8888',
            core: {
              name: 'Qihang',
              screen_name: 'qihang_zeng6688',
            },
          },
        },
      },
      legacy: {
        full_text:
          '笑不活了😂\n\nOpenAI发布Dots这款产品\n\n然后马哥反手就买了https://t.co/2ARAbcGLHV这个域名\n点https://t.co/2ARAbcGLHV网站直接跳到了Grok Bot😂 https://t.co/SqrFuDR2et',
        created_at: 'Wed Sep 30 01:00:00 +0000 2026',
        favorite_count: 520,
        retweet_count: 88,
        reply_count: 24,
        entities: {
          urls: [
            {
              url: 'https://t.co/2ARAbcGLHV',
              expanded_url: 'https://Dot.com',
              display_url: 'Dot.com',
            },
          ],
          media: [
            {
              url: 'https://t.co/SqrFuDR2et',
              media_url_https: 'https://pbs.twimg.com/media/HTbWwcobQAAwBKf.jpg',
            },
          ],
        },
      },
    };

    const parsed = parseTweetResult(rawTweet);
    expect(parsed).not.toBeNull();
    // 1. Text is rich markdown with [label](link)
    expect(parsed?.text).toBe(
      '笑不活了😂\n\nOpenAI发布Dots这款产品\n\n然后马哥反手就买了[Dot.com](https://Dot.com)这个域名\n点[Dot.com](https://Dot.com)网站直接跳到了Grok Bot😂'
    );
    // 2. URLs array has expanded url
    expect(parsed?.urls).toEqual(['https://Dot.com']);
    // 3. Media urls array has image
    expect(parsed?.media_urls).toEqual(['https://pbs.twimg.com/media/HTbWwcobQAAwBKf.jpg']);
  });

  it('test_format_tweet_text_cleans_literal_escaped_newlines', () => {
    // Literal '\n\n' and '\r\n' should be cleanly transformed to physical newlines
    const textWithLiteralEscapes = '段落一\\n\\n段落二\\r\\n段落三';
    const cleaned = formatTweetTextWithMarkdownUrls(textWithLiteralEscapes);
    expect(cleaned).toBe('段落一\n\n段落二\n段落三');
    expect(cleaned).not.toContain('\\n');
    expect(cleaned).not.toContain('\\r');
  });

  it('test_is_article_and_is_note_tweet_detection', () => {
    // 1. Article detection via x.com/i/article URL
    const articleByUrl = {
      tweet_id: 'art_1',
      text: 'Check out my long article https://x.com/i/article/123456789',
      urls: ['https://x.com/i/article/123456789'],
    };
    expect(isArticleTweet(articleByUrl)).toBe(true);
    expect(isNoteTweet(articleByUrl)).toBe(false);
    expect(isLongContentTweet(articleByUrl)).toBe(true);

    // 2. Article detection via Markdown H1 header
    const articleByHeader = {
      tweet_id: 'art_2',
      text: '# Comprehensive Architecture Analysis\n\nDetailed breakdown of components...',
      urls: [],
    };
    expect(isArticleTweet(articleByHeader)).toBe(true);
    expect(isLongContentTweet(articleByHeader)).toBe(true);

    // 3. Note tweet via length > 280
    const longNoteTweet = {
      tweet_id: 'note_1',
      text: 'A'.repeat(281),
      urls: [],
    };
    expect(isNoteTweet(longNoteTweet)).toBe(true);
    expect(isLongContentTweet(longNoteTweet)).toBe(true);

    // 4. Note tweet via truncation ellipsis
    const truncatedTweet = {
      tweet_id: 'note_2',
      text: 'This is a truncated preview of a deep thought… https://t.co/abcXYZ',
      urls: ['https://t.co/abcXYZ'],
    };
    expect(isNoteTweet(truncatedTweet)).toBe(true);
    expect(isLongContentTweet(truncatedTweet)).toBe(true);

    // 5. Normal short tweet (NOT article, NOT note)
    const shortTweet = {
      tweet_id: 'short_1',
      text: 'Just had lunch! Good day everyone.',
      urls: [],
    };
    expect(isArticleTweet(shortTweet)).toBe(false);
    expect(isNoteTweet(shortTweet)).toBe(false);
    expect(isLongContentTweet(shortTweet)).toBe(false);
  });
});
