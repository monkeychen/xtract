import {
  ALL_TWEET_CONTENT_TYPES,
  DEFAULT_TWEET_CONTENT_TYPES,
  type Tweet,
  type TweetContentType,
  type XListInfo,
} from '../types.js';
import { formatArticleContent } from './parser-article.js';

/**
 * Extracts and parses tweets from GraphQL TweetResultsByRestIds response.
 */
export function parseTweetResultsByRestIds(data: any): Tweet[] {
  if (!data) return [];
  const tweetResultList = data.data?.tweetResult || data.tweetResult;
  if (!Array.isArray(tweetResultList)) return [];

  const parsedTweets: Tweet[] = [];
  for (const item of tweetResultList) {
    const rawResult = item?.result;
    if (rawResult) {
      const tweet = parseTweetResult(rawResult);
      if (tweet && tweet.tweet_id) {
        parsedTweets.push(tweet);
      }
    }
  }
  return parsedTweets;
}

/**
 * URL entity structure from Twitter GraphQL.
 */
export interface UrlEntity {
  url?: string;
  expanded_url?: string;
  display_url?: string;
}

const MEDIA_TCO_URL_PATTERN = /^https?:\/\/t\.co\/[A-Za-z0-9]+$/i;
const VIDEO_THUMB_URL_PATTERN = /(?:amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb)/i;

function isPlayableVideoUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return lower.includes('.mp4') || lower.includes('.m3u8') || lower.includes('video.twimg.com');
}

/**
 * Extracts standard Twitter media objects (videos / photos / GIFs) embedded inside
 * X Unified Cards (`card.legacy.binding_values` -> `unified_card` JSON -> `media_entities`).
 * Preserves component ordering (including carousel `media_list`) and safely returns [] on malformed payloads.
 */
export function extractUnifiedCardMediaEntities(card: any): Array<{
  url?: string;
  indices?: number[];
  media_url_https?: string;
  type?: string;
  video_info?: any;
}> {
  if (!card || typeof card !== 'object') return [];

  const bindingValues = card.legacy?.binding_values ?? card.binding_values;
  let rawUnifiedCard: string | undefined;

  if (Array.isArray(bindingValues)) {
    const entry = bindingValues.find((bv: any) => bv?.key === 'unified_card');
    if (typeof entry?.value?.string_value === 'string') {
      rawUnifiedCard = entry.value.string_value;
    }
  } else if (bindingValues && typeof bindingValues === 'object') {
    if (typeof bindingValues.unified_card?.string_value === 'string') {
      rawUnifiedCard = bindingValues.unified_card.string_value;
    }
  }

  if (!rawUnifiedCard || !rawUnifiedCard.trim()) return [];

  let parsed: any;
  try {
    parsed = JSON.parse(rawUnifiedCard);
  } catch {
    return [];
  }

  const mediaEntitiesMap = parsed?.media_entities;
  if (!mediaEntitiesMap || typeof mediaEntitiesMap !== 'object' || Array.isArray(mediaEntitiesMap)) {
    return [];
  }

  const ordered: any[] = [];
  const seenKeys = new Set<string>();

  const pushIfValid = (entity: any, fallbackKey?: string) => {
    if (!entity || typeof entity !== 'object') return;
    const dedupKey = String(entity.media_key || entity.id_str || entity.id || entity.media_url_https || fallbackKey || '');
    if (dedupKey && seenKeys.has(dedupKey)) return;
    if (dedupKey) seenKeys.add(dedupKey);
    ordered.push(entity);
  };

  // 1. Respect card component order (single media & swipeable carousel media_list)
  const components = Array.isArray(parsed.components) ? parsed.components : [];
  const componentObjects = parsed.component_objects && typeof parsed.component_objects === 'object'
    ? parsed.component_objects
    : {};
  for (const compId of components) {
    const comp = componentObjects[compId];
    const data = comp?.data;
    if (!data || typeof data !== 'object') continue;
    if (typeof data.id === 'string' && mediaEntitiesMap[data.id]) {
      pushIfValid(mediaEntitiesMap[data.id], data.id);
    }
    if (Array.isArray(data.media_list)) {
      for (const item of data.media_list) {
        const mid = typeof item?.id === 'string' ? item.id : '';
        if (mid && mediaEntitiesMap[mid]) {
          pushIfValid(mediaEntitiesMap[mid], mid);
        }
      }
    }
  }

  // 2. Append any remaining media_entities not explicitly referenced in components
  for (const [key, entity] of Object.entries(mediaEntitiesMap)) {
    pushIfValid(entity, key);
  }

  return ordered;
}

/**
 * 将推文文本中的 t.co 短链转换为 Markdown 超链接 [display_url](expanded_url)，
 * 并安全剔除正文末尾仅作为配图/视频附件展示的无意义媒体短链。
 */
export function formatTweetTextWithMarkdownUrls(
  text: string,
  urlEntities: UrlEntity[] = [],
  mediaEntities: Array<{ url?: string; indices?: number[] }> = []
): string {
  if (!text) return '';
  let res = text;

  // 0. 基于原始文本提取媒体附件短链（在换行符规范化前执行，确保与 Twitter Unicode 码点 indices 严格对齐）
  const mediaShortUrls = new Set<string>();
  const rawCodePoints = Array.from(text);
  for (const m of mediaEntities) {
    if (m?.url) {
      mediaShortUrls.add(m.url);
    } else if (Array.isArray(m?.indices) && m.indices.length >= 2) {
      const start = Number(m.indices[0]);
      const end = Number(m.indices[1]);
      if (
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        end > start &&
        end <= rawCodePoints.length
      ) {
        const sliced = rawCodePoints.slice(start, end).join('').trim();
        if (MEDIA_TCO_URL_PATTERN.test(sliced)) {
          mediaShortUrls.add(sliced);
        }
      }
    }
  }

  // 1. 规范化换行符：清洗转义字符字面量 "\n" / "\r\n" 为物理真实换行符，并统一格式
  res = res.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');

  // 2. 移除多媒体附件短链 (推特官方在正文末尾自动追加的配图/视频短链，如 " https://t.co/SqrFuDR2et")
  for (const shortUrl of mediaShortUrls) {
    res = res.replaceAll(` ${shortUrl}`, '');
    res = res.replaceAll(shortUrl, '');
  }
  res = res.trimEnd();

  // 3. 将外链 t.co 替换为 Markdown 格式 [display_url](expanded_url)
  for (const u of urlEntities) {
    if (u?.url && u?.expanded_url) {
      const label = u.display_url || u.expanded_url;
      res = res.replaceAll(u.url, `[${label}](${u.expanded_url})`);
    }
  }

  return res;
}

/**
 * Extracts a clean Tweet object from an X GraphQL tweet_results node.
 */
export function parseTweetResult(
  tweetResult: any,
  embeddedTweets?: Map<string, Partial<Tweet>> | Record<string, Partial<Tweet>>
): Tweet | null {
  if (!tweetResult) return null;

  // Handle TweetWithVisibilityResults wrapper
  if (tweetResult.__typename === 'TweetWithVisibilityResults') {
    tweetResult = tweetResult.tweet || {};
  }

  const legacy = tweetResult.legacy || {};
  const details = tweetResult.details || {};
  const counts = tweetResult.counts || {};
  const hasCorePayload = Boolean(
    tweetResult.legacy ||
      tweetResult.details ||
      tweetResult.article?.article_results?.result ||
      tweetResult.note_tweet?.note_tweet_results?.result
  );
  if (!hasCorePayload) return null;

  // Author info (supports user_results.result.core and legacy schema)
  const userResults = tweetResult.core?.user_results?.result || {};
  const userCore = userResults.core || {};
  const userLegacy = userResults.legacy || {};
  const authorId = userResults.rest_id || '';
  const authorName = userCore.name || userLegacy.name || '';
  const authorUsername = userCore.screen_name || userLegacy.screen_name || '';

  // Media & URLs
  const mediaUrls: string[] = [];

  // Check for X Articles or long-form note tweet
  let fullText = '';
  const articleResult = tweetResult.article?.article_results?.result;
  if (articleResult) {
    const art = formatArticleContent(articleResult, embeddedTweets);
    if (art.text) {
      fullText = art.text;
      for (const u of art.mediaUrls) {
        if (!mediaUrls.includes(u)) mediaUrls.push(u);
      }
    }
  }

  if (!fullText) {
    const noteTweet = tweetResult.note_tweet?.note_tweet_results?.result || {};
    fullText = noteTweet.text || legacy.full_text || details.full_text || '';
  }

  // Collect primary URL entities & Media entities for rich markdown conversion
  const primaryUrlEntities: UrlEntity[] = [
    ...(legacy.entities?.urls || []),
    ...(tweetResult.url_entities || []),
    ...(tweetResult.note_tweet?.note_tweet_results?.result?.entity_set?.urls || []),
  ];
  const primaryMediaEntities: Array<{
    url?: string;
    indices?: number[];
    media_url_https?: string;
    type?: string;
    video_info?: any;
  }> = [
    ...(legacy.extended_entities?.media || []),
    ...(legacy.entities?.media || []),
    ...(Array.isArray(tweetResult.media_entities2) ? tweetResult.media_entities2 : []),
    ...extractUnifiedCardMediaEntities(tweetResult.card),
  ];

  // Retweet info (supports legacy.retweeted_status_result, x-web retweeted_status_results, and RT @handle: prefix)
  const rawRtWrapper =
    legacy.retweeted_status_result ||
    tweetResult.retweeted_status_result ||
    tweetResult.retweeted_status_results;
  const rawTextForRtCheck = String(legacy.full_text || details.full_text || '').trim();
  const rtPrefixMatch = rawTextForRtCheck.match(/^RT @([A-Za-z0-9_]+):\s/);
  const isRetweet = Boolean(rawRtWrapper || rtPrefixMatch);
  let retweetedAuthor = rtPrefixMatch?.[1] || '';
  let retweetedText = '';
  const rtUrlEntities: UrlEntity[] = [];
  const rtMediaEntities: Array<{ url?: string; indices?: number[] }> = [];

  if (rawRtWrapper) {
    let rtResult = rawRtWrapper?.result || {};
    if (rtResult.__typename === 'TweetWithVisibilityResults') {
      rtResult = rtResult.tweet || {};
    }
    const rtLegacy = rtResult.legacy || {};
    const rtDetails = rtResult.details || {};
    const rtUser = rtResult.core?.user_results?.result || {};
    retweetedAuthor = rtUser.core?.screen_name || rtUser.legacy?.screen_name || '';
    if (rtLegacy.entities?.urls) rtUrlEntities.push(...rtLegacy.entities.urls);
    if (Array.isArray(rtResult.url_entities)) rtUrlEntities.push(...rtResult.url_entities);
    if (rtLegacy.extended_entities?.media) rtMediaEntities.push(...rtLegacy.extended_entities.media);
    else if (rtLegacy.entities?.media) rtMediaEntities.push(...rtLegacy.entities.media);
    if (Array.isArray(rtResult.media_entities2)) rtMediaEntities.push(...rtResult.media_entities2);
    rtMediaEntities.push(...extractUnifiedCardMediaEntities(rtResult.card));

    // 智能提取被转推内容的专栏长文 (X Article) 或 Note Tweet
    if (rtResult.article?.article_results?.result) {
      const art = formatArticleContent(rtResult.article.article_results.result, embeddedTweets);
      if (art.text) {
        retweetedText = art.text;
        for (const u of art.mediaUrls) {
          if (!mediaUrls.includes(u)) mediaUrls.push(u);
        }
      }
    } else if (rtResult.note_tweet?.note_tweet_results?.result?.text) {
      retweetedText = rtResult.note_tweet.note_tweet_results.result.text;
    } else if (rtLegacy.full_text || rtDetails.full_text) {
      retweetedText = rtLegacy.full_text || rtDetails.full_text;
    }
  }

  // Quote info (supports quoted_status_result and x-web quoted_status_results)
  const rawQtWrapper = tweetResult.quoted_status_result || tweetResult.quoted_status_results;
  const isQuote = Boolean(legacy.is_quote_status || rawQtWrapper);
  let quotedAuthor = '';
  let quotedText = '';
  const qtUrlEntities: UrlEntity[] = [];
  const qtMediaEntities: Array<{ url?: string; indices?: number[] }> = [];

  if (isQuote && rawQtWrapper) {
    let qResult = rawQtWrapper?.result || {};
    if (qResult.__typename === 'TweetWithVisibilityResults') {
      qResult = qResult.tweet || {};
    }
    const qLegacy = qResult.legacy || {};
    const qDetails = qResult.details || {};
    const qUser = qResult.core?.user_results?.result || {};
    quotedAuthor = qUser.core?.screen_name || qUser.legacy?.screen_name || '';
    quotedText = qLegacy.full_text || qDetails.full_text || '';

    if (qLegacy.entities?.urls) qtUrlEntities.push(...qLegacy.entities.urls);
    if (Array.isArray(qResult.url_entities)) qtUrlEntities.push(...qResult.url_entities);
    if (qLegacy.extended_entities?.media) qtMediaEntities.push(...qLegacy.extended_entities.media);
    else if (qLegacy.entities?.media) qtMediaEntities.push(...qLegacy.entities.media);
    if (Array.isArray(qResult.media_entities2)) qtMediaEntities.push(...qResult.media_entities2);
    qtMediaEntities.push(...extractUnifiedCardMediaEntities(qResult.card));

    // 智能提取被引用内容的专栏长文 (X Article) 或 Note Tweet
    if (qResult.article?.article_results?.result) {
      const art = formatArticleContent(qResult.article.article_results.result, embeddedTweets);
      if (art.text) {
        quotedText = art.text;
        for (const u of art.mediaUrls) {
          if (!mediaUrls.includes(u)) mediaUrls.push(u);
        }
      }
    } else if (qResult.note_tweet?.note_tweet_results?.result?.text) {
      quotedText = qResult.note_tweet.note_tweet_results.result.text;
    }
  }

  // Format texts with Markdown links and clean media attachments
  fullText = formatTweetTextWithMarkdownUrls(fullText, primaryUrlEntities, primaryMediaEntities);
  if (retweetedText) {
    retweetedText = formatTweetTextWithMarkdownUrls(retweetedText, rtUrlEntities, rtMediaEntities);
  }
  if (quotedText) {
    quotedText = formatTweetTextWithMarkdownUrls(quotedText, qtUrlEntities, qtMediaEntities);
  }

  // Media items extraction (including videos and GIFs)
  let videoUrl: string | undefined = undefined;
  let videoPoster: string | undefined = undefined;

  const allMediaContainers = [primaryMediaEntities, rtMediaEntities, qtMediaEntities];

  for (const container of allMediaContainers) {
    if (!Array.isArray(container)) continue;
    for (const m of container as any[]) {
      if (m.media_url_https && !mediaUrls.includes(m.media_url_https)) {
        mediaUrls.push(m.media_url_https);
      }
      if (m.type === 'video' || m.type === 'animated_gif') {
        if (!videoPoster && m.media_url_https) {
          videoPoster = m.media_url_https;
        }
        const variants = m.video_info?.variants || [];
        const mp4s = variants.filter((v: any) => v.content_type === 'video/mp4');
        if (mp4s.length > 0) {
          mp4s.sort(
            (a: any, b: any) =>
              Number(b.bit_rate ?? b.bitrate ?? 0) - Number(a.bit_rate ?? a.bitrate ?? 0)
          );
          const bestUrl = mp4s[0].url;
          if (bestUrl) {
            if (!videoUrl) videoUrl = bestUrl;
            if (!mediaUrls.includes(bestUrl)) {
              mediaUrls.push(bestUrl);
            }
          }
        }
      }
    }
  }

  const urls: string[] = [];
  for (const u of primaryUrlEntities) {
    if (u.expanded_url && !urls.includes(u.expanded_url)) {
      urls.push(u.expanded_url);
    }
  }

  // 纯转发壳（RT @xxx: ...）即使正文带有原文章 /i/article/ 链接，也不是专栏原帖
  const hasOwnArticlePayload = Boolean(tweetResult.article?.article_results?.result);
  const isArticle = hasOwnArticlePayload
    ? true
    : isRetweet
      ? false
      : Boolean(
          primaryUrlEntities.some((u) =>
            /(?:x\.com|twitter\.com)\/i\/article\/\d+/i.test(u.expanded_url || u.url || '')
          ) ||
            (fullText && /(?:x\.com|twitter\.com)\/i\/article\/\d+/i.test(fullText)) ||
            fullText.startsWith('# ')
        );
  const isNoteTweet = Boolean(
    tweetResult.note_tweet?.note_tweet_results?.result ||
      fullText.length > 280 ||
      /…\s*https:\/\/t\.co\/\S+$/i.test(fullText) ||
      /\.\.\.\s*https:\/\/t\.co\/\S+$/i.test(fullText)
  );

  const rawCreatedAt =
    legacy.created_at ||
    (details.created_at_ms !== undefined && details.created_at_ms !== null
      ? new Date(Number(details.created_at_ms)).toISOString()
      : undefined);

  return {
    tweet_id: String(tweetResult.rest_id || legacy.id_str || ''),
    author_id: String(authorId),
    author_name: authorName,
    author_username: authorUsername,
    text: fullText,
    created_at: normalizeTweetDate(rawCreatedAt),
    is_retweet: isRetweet,
    retweeted_author: retweetedAuthor,
    retweeted_text: retweetedText,
    is_quote: isQuote,
    quoted_author: quotedAuthor,
    quoted_text: quotedText,
    like_count: Number(legacy.favorite_count ?? counts.favorite_count ?? 0),
    retweet_count: Number(legacy.retweet_count ?? counts.retweet_count ?? 0),
    reply_count: Number(legacy.reply_count ?? counts.reply_count ?? 0),
    view_count: Number(tweetResult.views?.count || 0),
    urls,
    media_urls: mediaUrls,
    video_url: videoUrl,
    video_poster: videoPoster,
    is_note_tweet: isNoteTweet,
    is_article: isArticle,
  };
}

/**
 * Extracts tweets from timeline instructions, filtering ads and cursors.
 * Supports both legacy schema (type / entryId / itemContent / moduleItems)
 * and x-web schema (__typename / entry_id / content / module_items / TimelinePinEntry).
 */
export function parseTimelineInstructions(instructions: any[]): Tweet[] {
  const parsedTweets: Tweet[] = [];
  if (!Array.isArray(instructions)) return parsedTweets;

  for (const instruction of instructions) {
    const type = instruction?.type || instruction?.__typename;
    let entries: any[] = [];
    if (type === 'TimelineAddEntries') {
      entries = instruction.entries || [];
    } else if (type === 'TimelineAddToModule') {
      entries = instruction.moduleItems || instruction.module_items || [];
    } else if (type === 'TimelinePinEntry' && instruction.entry) {
      entries = [instruction.entry];
    }

    for (const entry of entries) {
      const entryId = String(entry?.entryId || entry?.entry_id || '').toLowerCase();
      // Skip promoted ads and cursors
      if (entryId.includes('promoted') || entryId.startsWith('cursor-')) {
        continue;
      }

      const content = entry?.content || {};
      const itemContent = content.itemContent || content.content || {};
      const tweetResults = itemContent.tweet_results?.result;
      if (tweetResults) {
        const t = parseTweetResult(tweetResults);
        if (t && t.tweet_id) {
          parsedTweets.push(t);
        }
      }

      // Handle items nested inside modules
      const items = content.items || [];
      for (const subItem of items) {
        const subIc = subItem?.item?.itemContent || subItem?.item?.content || {};
        const subTr = subIc.tweet_results?.result;
        if (subTr) {
          const subTweet = parseTweetResult(subTr);
          if (subTweet && subTweet.tweet_id) {
            parsedTweets.push(subTweet);
          }
        }
      }
    }
  }

  return parsedTweets;
}

/**
 * Recursively locates 'instructions' array in arbitrary X GraphQL response payloads.
 */
export function extractTimelineInstructions(data: any): any[] {
  if (!data || typeof data !== 'object') return [];

  const d = data.data || {};
  if (d.list?.tweets_timeline?.timeline?.instructions) {
    return d.list.tweets_timeline.timeline.instructions;
  }
  if (d.list_by_rest_id_v2?.tweets_timeline?.timeline?.instructions) {
    return d.list_by_rest_id_v2.tweets_timeline.timeline.instructions;
  }
  if (d.user?.result?.timeline?.timeline?.instructions) {
    return d.user.result.timeline.timeline.instructions;
  }
  if (d.user?.result?.timeline_v2?.timeline?.instructions) {
    return d.user.result.timeline_v2.timeline.instructions;
  }
  if (d.user_result_by_screen_name?.result?.profile_user_originals_timeline?.timeline?.instructions) {
    return d.user_result_by_screen_name.result.profile_user_originals_timeline.timeline.instructions;
  }
  if (d.home?.home_timeline_urt?.instructions) {
    return d.home.home_timeline_urt.instructions;
  }
  if (d.home_timeline?.timeline?.instructions) {
    return d.home_timeline.timeline.instructions;
  }
  if (d.search_by_raw_query?.search_timeline?.timeline?.instructions) {
    return d.search_by_raw_query.search_timeline.timeline.instructions;
  }

  // Recursive fallback search
  const stack: any[] = [data];
  while (stack.length > 0) {
    const curr = stack.pop();
    if (curr && typeof curr === 'object') {
      if (Array.isArray(curr.instructions)) {
        return curr.instructions;
      }
      if (Array.isArray(curr)) {
        for (const item of curr) stack.push(item);
      } else {
        for (const val of Object.values(curr)) stack.push(val);
      }
    }
  }
  return [];
}

/**
 * 从 X 新版 x-web 列表对象的本地化文案（如 "9 位成员"、"1.2万 位成员"、"27 Members"、"1,234 members"、"1.5K members"）
 * 中解析成员人数。无法解析时返回 undefined。
 */
export function parseMemberCountFromContext(ctx: unknown): number | undefined {
  if (typeof ctx !== 'string') return undefined;
  const s = ctx.trim();
  if (!s) return undefined;
  const m = s.match(/([\d,]+(?:\.\d+)?)(?:\s*(万)|([km])(?![a-zA-Z]))?/i);
  if (!m) return undefined;
  const base = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(base)) return undefined;
  const unit = (m[2] || m[3] || '').toLowerCase();
  if (unit === '万') return Math.round(base * 10000);
  if (unit === 'k') return Math.round(base * 1000);
  if (unit === 'm') return Math.round(base * 1000000);
  return Math.round(base);
}

/**
 * Extracts X Lists from GraphQL responses (ListsManagementPageTimeline, Lists, etc.)
 */
export function extractListsFromGraphQL(payload: any): XListInfo[] {
  const lists: XListInfo[] = [];
  const seenIds = new Set<string>();

  function processListObject(obj: any): void {
    if (!obj || typeof obj !== 'object') return;
    const id = obj.id_str || obj.rest_id || (typeof obj.id === 'string' ? obj.id : '');
    const name = obj.name;
    if (id && name && !seenIds.has(id)) {
      seenIds.add(id);
      const parsedCount =
        typeof obj.member_count === 'number'
          ? obj.member_count
          : parseMemberCountFromContext(obj.members_context);
      lists.push({
        id,
        name: typeof name === 'string' ? name : String(name),
        description: typeof obj.description === 'string' ? obj.description : undefined,
        member_count: parsedCount,
        is_pinned: Boolean(obj.is_pinned || obj.pinning),
      });
    }
  }

  function walk(d: any, parentKey?: string): void {
    if (!d || typeof d !== 'object') return;

    // 过滤推特官方推荐发现的第三方列表 (Discover / Suggested Lists)
    if (parentKey && /(?:suggested|discover|recommend|recommendation)/i.test(parentKey)) {
      return;
    }
    if (typeof d.entryId === 'string' && /(?:suggested|discover|recommend)/i.test(d.entryId)) {
      return;
    }

    if (d.__typename === 'TimelineList' || d.__typename === 'List') {
      processListObject(d);
    }
    if (d.list && typeof d.list === 'object') {
      processListObject(d.list);
    }
    if (d.timelineList && typeof d.timelineList === 'object') {
      processListObject(d.timelineList);
    }

    for (const [k, v] of Object.entries(d)) {
      walk(v, k);
    }
  }

  walk(payload);
  return lists;
}

/**
 * Normalizes any date string (especially X/Twitter legacy RFC2822 "Wed Aug 26 07:02:04 +0000 2026")
 * into a standard ISO-8601 string ("2026-08-26T07:02:04.000Z") so SQLite string sorting
 * (ORDER BY created_at DESC) strictly matches true chronological order.
 */
export function normalizeTweetDate(rawDate?: string): string {
  if (!rawDate) return new Date().toISOString();
  const d = new Date(rawDate);
  if (isNaN(d.getTime())) {
    return rawDate;
  }
  return d.toISOString();
}

const RETWEET_PREFIX_PATTERN = /^RT @[A-Za-z0-9_]+:\s/;

/**
 * 从推文 URL 或纯数字 ID 中提取真实推文 ID：
 * 优先匹配 `/status/<digits>`（或 `/statuses/<digits>`），避免用户名中含 5 位以上数字
 * （如 `https://x.com/bobolv235824/status/2125213113838711213` 中的 `235824`）被误匹配为推文 ID。
 * 仅当输入不含 `/status/` 路径时，回退匹配首段 ≥5 位数字。
 */
export function extractTweetId(input: string | undefined | null): string | null {
  if (!input) return null;
  const trimmed = String(input).trim();
  if (!trimmed) return null;
  const statusMatch = trimmed.match(/\/status(?:es)?\/(\d{5,})/i);
  if (statusMatch) return statusMatch[1];
  const bareMatch = trimmed.match(/(\d{5,})/);
  return bareMatch ? bareMatch[1] : null;
}

/**
 * Determines whether a tweet contains or represents an X Article (Twitter Article / Long-form).
 * Pure retweet shells (`RT @handle: ...`) carrying someone else's `/i/article/` link are NOT X Articles.
 */
export function isArticleTweet(tweet: Partial<Tweet>): boolean {
  if (!tweet) return false;
  const trimmedText = (tweet.text || '').trim();
  const isRtShell = Boolean(
    (tweet.is_retweet || RETWEET_PREFIX_PATTERN.test(trimmedText)) && !trimmedText.startsWith('# ')
  );
  if (isRtShell) return false;
  if (tweet.is_article) return true;
  const hasArticleUrl = Boolean(
    tweet.urls?.some((u) => /(?:x\.com|twitter\.com)\/i\/article\/\d+/i.test(u))
  );
  const hasArticleInText = Boolean(
    tweet.text && /(?:x\.com|twitter\.com)\/i\/article\/\d+/i.test(tweet.text)
  );
  const hasArticleTitleHeader = Boolean(tweet.text && tweet.text.startsWith('# '));
  return hasArticleUrl || hasArticleInText || hasArticleTitleHeader;
}

/**
 * Determines whether a tweet is a Note Tweet (long-form post > 280 chars or note_tweet payload).
 */
export function isNoteTweet(tweet: Partial<Tweet>): boolean {
  if (!tweet) return false;
  if (tweet.is_note_tweet) return true;
  if (tweet.text && tweet.text.length > 280) return true;
  if (tweet.text) {
    const trimmed = tweet.text.trim();
    if (
      trimmed.length <= 400 &&
      (/…\s*https:\/\/t\.co\/\S+$/i.test(trimmed) || /\.\.\.\s*https:\/\/t\.co\/\S+$/i.test(trimmed))
    ) {
      return true;
    }
  }
  if (tweet.urls?.some((u) => /(?:x\.com|twitter\.com)\/i\/notes\/\d+/i.test(u))) {
    return true;
  }
  return false;
}

/**
 * Determines whether a tweet is a long content tweet (either Note Tweet or X Article).
 */
export function isLongContentTweet(tweet: Partial<Tweet>): boolean {
  return isArticleTweet(tweet) || isNoteTweet(tweet);
}

/**
 * Classifies a tweet into one mutually exclusive content type with priority: article > note > short.
 */
export function classifyTweetContentType(tweet: Partial<Tweet>): TweetContentType {
  if (isArticleTweet(tweet)) return 'article';
  if (isNoteTweet(tweet)) return 'note';
  return 'short';
}

/**
 * Checks whether a tweet matches any of the allowed content types.
 */
export function matchesContentTypes(
  tweet: Partial<Tweet>,
  allowedTypes: readonly TweetContentType[]
): boolean {
  if (!allowedTypes || allowedTypes.length === 0) return false;
  if (
    allowedTypes.includes('article') &&
    allowedTypes.includes('note') &&
    allowedTypes.includes('short')
  ) {
    return true;
  }
  return allowedTypes.includes(classifyTweetContentType(tweet));
}

/**
 * Parses and normalizes content type configuration from a comma-separated string or string array.
 * - Lenient mode (default): drops invalid entries, deduplicates in canonical order (article, note, short),
 *   and falls back to ['article'] if nothing valid remains.
 * - Strict mode (CLI): throws an explicit error on empty input or unknown content type tokens.
 */
export function parseContentTypes(
  raw: string | readonly string[] | undefined,
  options?: { strict?: boolean }
): TweetContentType[] {
  const strict = Boolean(options?.strict);
  const tokens = (
    Array.isArray(raw)
      ? raw.flatMap((item) => String(item).split(','))
      : typeof raw === 'string'
        ? raw.split(',')
        : []
  )
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) {
    if (strict) {
      throw new Error(
        `内容类型不能为空，请从以下合法类型中选择（逗号分隔）：${ALL_TWEET_CONTENT_TYPES.join(', ')}`
      );
    }
    return [...DEFAULT_TWEET_CONTENT_TYPES];
  }

  const validSet = new Set<TweetContentType>();
  const invalidTokens: string[] = [];

  for (const token of tokens) {
    if ((ALL_TWEET_CONTENT_TYPES as readonly string[]).includes(token)) {
      validSet.add(token as TweetContentType);
    } else {
      invalidTokens.push(token);
    }
  }

  if (strict && invalidTokens.length > 0) {
    throw new Error(
      `无效的内容类型 '${invalidTokens.join(', ')}'。合法类型仅支持：${ALL_TWEET_CONTENT_TYPES.join(', ')}`
    );
  }

  if (validSet.size === 0) {
    return [...DEFAULT_TWEET_CONTENT_TYPES];
  }

  return ALL_TWEET_CONTENT_TYPES.filter((t) => validSet.has(t));
}

/**
 * Checks whether a tweet's content is truncated or incomplete and requires on-demand full sync.
 * Covers:
 * 1. Note Tweets truncated with ellipsis and t.co link
 * 2. X Articles where timeline only provided title/cover image instead of full multi-thousand-word body
 */
export function isTweetContentIncomplete(tweet: Partial<Tweet>): boolean {
  if (!tweet || !tweet.text) return true;

  const trimmedText = tweet.text.trim();

  if (trimmedText.length <= 400) {
    const isTruncatedNote = Boolean(
      /…\s*https:\/\/t\.co\/\S+$/i.test(trimmedText) ||
        /\.\.\.\s*https:\/\/t\.co\/\S+$/i.test(trimmedText)
    );
    if (isTruncatedNote) return true;
  }

  if (isArticleTweet(tweet)) {
    const textWithoutMedia = tweet.text.replace(/!\[.*?\]\(.*?\)/g, '').trim();
    if (textWithoutMedia.length < 400) {
      return true;
    }
  }

  // 3. 残缺视频记录检测：存在视频封面图或视频缩略图，但缺失可播放/可下载视频直链
  const mediaList = Array.isArray(tweet.media_urls) ? tweet.media_urls : [];
  const hasVideoIndicator =
    Boolean(tweet.video_poster && tweet.video_poster.trim()) ||
    mediaList.some((u) => typeof u === 'string' && VIDEO_THUMB_URL_PATTERN.test(u));
  if (hasVideoIndicator) {
    const hasPlayableVideo =
      isPlayableVideoUrl(tweet.video_url) || mediaList.some((u) => isPlayableVideoUrl(u));
    if (!hasPlayableVideo) {
      return true;
    }
  }

  return false;
}
