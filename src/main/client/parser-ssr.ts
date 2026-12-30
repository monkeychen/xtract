import type { Tweet } from '../types.js';
import { extractTimelineInstructions, parseTimelineInstructions } from './parser-tweet.js';

/**
 * 合并同一推文的多段 SSR / GraphQL 局部载荷（例如 x-web TanStack Router SSR 会将
 * 元数据 counts/details 与完整文章 content_state 拆在两个 Result.Ok 块中下发）。
 */
export function mergeRawTweetPayload(existing: any, incoming: any, fallbackRestId?: string): any {
  const unwrap = (raw: any) =>
    raw?.__typename === 'TweetWithVisibilityResults' ? raw.tweet || {} : raw || {};
  const a = unwrap(existing);
  const b = unwrap(incoming);

  const mergedRestId = String(b.rest_id || a.rest_id || fallbackRestId || '');

  const aArt = a.article?.article_results?.result;
  const bArt = b.article?.article_results?.result;
  let mergedArticle = b.article || a.article;
  if (aArt || bArt) {
    const aBlocks = Array.isArray(aArt?.content_state?.blocks) ? aArt.content_state.blocks.length : 0;
    const bBlocks = Array.isArray(bArt?.content_state?.blocks) ? bArt.content_state.blocks.length : 0;
    const primaryArt = bBlocks >= aBlocks ? bArt : aArt;
    const secondaryArt = bBlocks >= aBlocks ? aArt : bArt;
    mergedArticle = {
      ...(secondaryArt ? a.article || b.article : {}),
      ...(bBlocks >= aBlocks ? b.article : a.article),
      article_results: {
        ...(bBlocks >= aBlocks ? b.article?.article_results : a.article?.article_results),
        result: {
          ...(secondaryArt || {}),
          ...(primaryArt || {}),
          cover_media: primaryArt?.cover_media || secondaryArt?.cover_media,
          cover_media_results: primaryArt?.cover_media_results || secondaryArt?.cover_media_results,
          media_entities:
            Array.isArray(primaryArt?.media_entities) && primaryArt.media_entities.length > 0
              ? primaryArt.media_entities
              : secondaryArt?.media_entities,
          media_entities_results:
            Array.isArray(primaryArt?.media_entities_results) &&
            primaryArt.media_entities_results.length > 0
              ? primaryArt.media_entities_results
              : secondaryArt?.media_entities_results,
        },
      },
    };
  }

  const aUser = a.core?.user_results?.result;
  const bUser = b.core?.user_results?.result;
  const mergedCore =
    aUser || bUser
      ? {
          ...(a.core || {}),
          ...(b.core || {}),
          user_results: {
            ...(a.core?.user_results || {}),
            ...(b.core?.user_results || {}),
            result: {
              ...(aUser || {}),
              ...(bUser || {}),
              core: { ...(aUser?.core || {}), ...(bUser?.core || {}) },
              legacy: { ...(aUser?.legacy || {}), ...(bUser?.legacy || {}) },
            },
          },
        }
      : b.core || a.core;

  return {
    ...a,
    ...b,
    rest_id: mergedRestId || undefined,
    core: mergedCore,
    counts: a.counts || b.counts ? { ...(a.counts || {}), ...(b.counts || {}) } : undefined,
    details: a.details || b.details ? { ...(a.details || {}), ...(b.details || {}) } : undefined,
    legacy:
      a.legacy || b.legacy
        ? {
            ...(a.legacy || {}),
            ...(b.legacy || {}),
            entities: { ...(a.legacy?.entities || {}), ...(b.legacy?.entities || {}) },
            extended_entities: b.legacy?.extended_entities || a.legacy?.extended_entities,
          }
        : undefined,
    views: b.views?.count ? b.views : a.views || b.views,
    media_entities2:
      Array.isArray(b.media_entities2) && b.media_entities2.length > 0
        ? b.media_entities2
        : a.media_entities2 || b.media_entities2,
    url_entities:
      Array.isArray(b.url_entities) && b.url_entities.length > 0
        ? b.url_entities
        : a.url_entities || b.url_entities,
    note_tweet: b.note_tweet || a.note_tweet,
    quoted_status_result: b.quoted_status_result || a.quoted_status_result,
    article: mergedArticle,
  };
}

/**
 * 从 X 新版前端 `x-web`（TanStack Router SSR）HTML 中解码全部 `Result.Ok` JSON 载荷。
 */
export function extractSsrPayloadsFromHtml(html: string): any[] {
  const payloads: any[] = [];
  if (!html) return payloads;

  // 新版主通道（2026-12-29）：x-web 将 SSR GraphQL 结果迁移至纯 JSON <script data-graphql-request-stream> 标签
  if (html.includes('data-graphql-request-stream')) {
    const streamRegex = /<script[^>]*\bdata-graphql-request-stream\b[^>]*>([\s\S]*?)<\/script>/gi;
    let streamMatch: RegExpExecArray | null;
    while ((streamMatch = streamRegex.exec(html)) !== null) {
      const rawJson = streamMatch[1].trim();
      if (!rawJson) continue;
      let items: unknown;
      try {
        items = JSON.parse(rawJson);
      } catch {
        continue;
      }
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const res = (item as any)?.result;
        if (!res || (res.kind !== 0 && res.kind !== 'Result.Ok')) continue;
        let payload: any = res.value;
        if (typeof payload === 'string') {
          try {
            payload = JSON.parse(payload);
          } catch {
            continue;
          }
        }
        if (payload && typeof payload === 'object' && payload.data && typeof payload.data === 'object') {
          payloads.push(payload);
        }
      }
    }
    if (payloads.length > 0) return payloads;
  }

  if (!html.includes('value:')) return payloads;

  const parseLiteral = (rawLiteral: string): any | null => {
    try {
      // JS 字符串字面量转合法 JSON 字符串：\xHH -> \u00HH，\' -> '
      const normalizedLiteral = rawLiteral
        .replace(/\\x([0-9a-fA-F]{2})/g, '\\u00$1')
        .replace(/\\'/g, "'");
      const decodedJsonText = JSON.parse(`"${normalizedLiteral}"`);
      const payload = JSON.parse(decodedJsonText);
      return payload && typeof payload === 'object' ? payload : null;
    } catch {
      return null;
    }
  };

  // 主通道：同时兼容旧版字符串枚举 kind:"Result.Ok" 与 2026-12 新版数字枚举 kind:0
  const primaryRegex = /kind\s*:\s*(?:"Result\.Ok"|0)\s*,\s*value\s*:\s*"((?:[^"\\]|\\.)*)"/g;
  let match: RegExpExecArray | null;
  while ((match = primaryRegex.exec(html)) !== null) {
    const payload = parseLiteral(match[1]);
    if (payload) payloads.push(payload);
  }

  // 抗脆弱兜底：若未来 X 再度调整 kind 枚举名/值，直接扫描 GraphQL {"data":...} 载荷字符串
  if (payloads.length === 0 && html.includes('{\\"data\\":')) {
    const fallbackRegex = /value\s*:\s*"(\{\\"data\\":(?:[^"\\]|\\.)*)"/g;
    while ((match = fallbackRegex.exec(html)) !== null) {
      const payload = parseLiteral(match[1]);
      if (payload && payload.data && typeof payload.data === 'object') {
        payloads.push(payload);
      }
    }
  }

  return payloads;
}

/**
 * 从 X 新版前端 `x-web`（TanStack Router SSR）HTML 中提取所有内联 `Result.Ok` 推文/专栏原始载荷，
 * 并按 rest_id 合并分片结果（如元数据分片 + 完整文章 content_state 分片 + 内嵌推文分片）。
 */
export function extractSsrTweetPayloadsFromHtml(html: string): Map<string, any> {
  const mergedById = new Map<string, any>();
  for (const payload of extractSsrPayloadsFromHtml(html)) {
    const data = payload?.data;
    if (!data || typeof data !== 'object') continue;

    const candidates = [data.tweet_result_by_rest_id, data.tweetResult];
    for (const wrapper of candidates) {
      if (!wrapper) continue;
      const list = Array.isArray(wrapper) ? wrapper : [wrapper];
      for (const item of list) {
        const rawResult = item?.result;
        if (!rawResult || typeof rawResult !== 'object') continue;
        const inner =
          rawResult.__typename === 'TweetWithVisibilityResults' ? rawResult.tweet : rawResult;
        const restId = String(inner?.rest_id || item?.rest_id || '').trim();
        if (!restId) continue;

        const existing = mergedById.get(restId);
        mergedById.set(
          restId,
          existing
            ? mergeRawTweetPayload(existing, rawResult, restId)
            : mergeRawTweetPayload(null, rawResult, restId)
        );
      }
    }
  }

  return mergedById;
}

/**
 * 从 X 新版前端 `x-web` SSR HTML 中提取时间线推文（适用于 X 列表 / 博主主页 / 搜索结果首屏）。
 */
export function extractSsrTimelineTweetsFromHtml(html: string): Tweet[] {
  const seen = new Set<string>();
  const tweets: Tweet[] = [];
  for (const payload of extractSsrPayloadsFromHtml(html)) {
    const inst = extractTimelineInstructions(payload);
    if (inst.length === 0) continue;
    for (const t of parseTimelineInstructions(inst)) {
      if (t.tweet_id && !seen.has(t.tweet_id)) {
        seen.add(t.tweet_id);
        tweets.push(t);
      }
    }
  }
  return tweets;
}

/**
 * 从 SSR 载荷数组中提取当前已认证登录用户（viewer）信息，用于避免过期缓存或硬编码用户名。
 */
export function extractViewerFromSsrPayloads(
  payloads: any[]
): { id: string; name: string; screen_name: string } | null {
  for (const payload of payloads || []) {
    const userRes = payload?.data?.viewer?.user_results;
    const result = userRes?.result;
    if (!result || typeof result !== 'object') continue;
    const screenName = String(
      result?.core?.screen_name || result?.legacy?.screen_name || ''
    ).trim();
    if (!screenName) continue;
    const id = String(result?.rest_id || userRes?.rest_id || '').trim() || screenName;
    const name = String(result?.core?.name || result?.legacy?.name || screenName).trim();
    return { id, name, screen_name: screenName };
  }
  return null;
}
