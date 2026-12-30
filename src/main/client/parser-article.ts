import type { Tweet, TweetVideoItem } from '../types.js';

/**
 * Formats rich X Article content (Draft.js blocks & entities) into Markdown text with images.
 */
export interface ParsedArticleEntity {
  type: string;
  imageUrl?: string;
  videoUrl?: string;
  posterUrl?: string;
  tweetId?: string;
  tweetUrl?: string;
  markdown?: string;
}

function isVideoMediaUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return lower.includes('.mp4') || lower.includes('.m3u8') || lower.includes('video.twimg.com');
}

function extractTwitterMediaId(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/(?:amplify_video|ext_tw_video|tweet_video)(?:_thumb)?\/(\d+)/);
  return match ? match[1] : null;
}

export function extractTweetVideos(tweet: Partial<Tweet>): TweetVideoItem[] {
  const videoUrls: string[] = [];
  if (tweet.video_url && isVideoMediaUrl(tweet.video_url)) {
    videoUrls.push(tweet.video_url);
  }
  for (const m of tweet.media_urls || []) {
    if (isVideoMediaUrl(m) && !videoUrls.includes(m)) {
      videoUrls.push(m);
    }
  }
  if (videoUrls.length === 0) return [];

  const nonVideoImages = (tweet.media_urls || []).filter((m) => !isVideoMediaUrl(m));
  const usedPosters = new Set<string>();

  return videoUrls.map((vUrl, idx) => {
    const mediaId = extractTwitterMediaId(vUrl);
    let posterUrl: string | undefined;

    if (mediaId) {
      posterUrl = nonVideoImages.find(
        (img) => !usedPosters.has(img) && extractTwitterMediaId(img) === mediaId
      );
    }
    if (!posterUrl && idx === 0 && tweet.video_poster && !usedPosters.has(tweet.video_poster)) {
      posterUrl = tweet.video_poster;
    }
    if (!posterUrl && idx === 0) {
      posterUrl = nonVideoImages.find(
        (img) =>
          !usedPosters.has(img) &&
          (img.includes('video_thumb') || img.includes('ext_tw_video_thumb'))
      );
    }
    if (posterUrl) usedPosters.add(posterUrl);
    return { url: vUrl, posterUrl };
  });
}

export function formatVideoMarkdownLine(videoUrl: string, posterUrl?: string): string {
  if (posterUrl) {
    return `🎬 [视频](${videoUrl} "poster=${posterUrl}")`;
  }
  return `🎬 [视频](${videoUrl})`;
}

/**
 * Formats rich X Article content (Draft.js blocks & entities) into Markdown text with images, videos, and embedded tweet cards.
 */
export function formatArticleContent(
  articleResult: any,
  embeddedTweets?: Map<string, Partial<Tweet>> | Record<string, Partial<Tweet>>
): { text: string; mediaUrls: string[] } {
  if (!articleResult) return { text: '', mediaUrls: [] };

  const lines: string[] = [];
  const mediaUrls: string[] = [];

  if (articleResult.title) {
    lines.push(`# ${articleResult.title}\n`);
  }

  if (articleResult.summary_text) {
    lines.push(`> **核心摘要 / 提要**:\n> ${articleResult.summary_text.replace(/\n/g, '\n> ')}\n`);
  }

  // Cover image (supports both legacy cover_media and x-web cover_media_results)
  const coverUrl =
    articleResult.cover_media?.media_info?.original_img_url ||
    articleResult.cover_media_results?.result?.media_info?.original_img_url;
  if (coverUrl) {
    if (!mediaUrls.includes(coverUrl)) mediaUrls.push(coverUrl);
    lines.push(`![封面图](${coverUrl})\n`);
  }

  // Media map for atomic image & native video blocks (supports media_entities & media_entities_results)
  const mediaMap: Record<
    string,
    { type: 'IMAGE' | 'VIDEO'; imageUrl?: string; videoUrl?: string; posterUrl?: string }
  > = {};
  const rawMediaEntities = Array.isArray(articleResult.media_entities)
    ? articleResult.media_entities
    : Array.isArray(articleResult.media_entities_results)
      ? articleResult.media_entities_results
      : [];
  for (const rawItem of rawMediaEntities) {
    const m = rawItem?.result || rawItem;
    if (!m) continue;
    const mediaId = m.media_id ? String(m.media_id) : '';
    const info = m.media_info || {};
    const variants = info.variants || info.video_info?.variants || [];
    const mp4s = Array.isArray(variants)
      ? variants.filter((v: any) => v?.content_type === 'video/mp4' && v?.url)
      : [];
    if (mediaId && mp4s.length > 0) {
      mp4s.sort(
        (a: any, b: any) =>
          Number(b.bit_rate ?? b.bitrate ?? 0) - Number(a.bit_rate ?? a.bitrate ?? 0)
      );
      const bestVideoUrl = mp4s[0].url;
      const posterUrl = info.preview_image?.original_img_url || info.original_img_url || undefined;
      mediaMap[mediaId] = { type: 'VIDEO', videoUrl: bestVideoUrl, posterUrl };
      if (posterUrl && !mediaUrls.includes(posterUrl)) mediaUrls.push(posterUrl);
      if (!mediaUrls.includes(bestVideoUrl)) mediaUrls.push(bestVideoUrl);
      continue;
    }

    const url = info.original_img_url;
    if (mediaId && url) {
      mediaMap[mediaId] = { type: 'IMAGE', imageUrl: url };
      if (!mediaUrls.includes(url)) mediaUrls.push(url);
    }
  }

  // Parse all Draft.js entities: IMAGE, VIDEO, DIVIDER, MARKDOWN, TWEET, etc.
  // Supports both camelCase (entityMap / mediaItems / mediaId / tweetId) and x-web SSR snake_case (entity_map / media_items / media_id / tweet_id)
  const entityMap: Record<string, ParsedArticleEntity> = {};
  const rawEntityMap =
    articleResult.content_state?.entityMap ?? articleResult.content_state?.entity_map;
  const entityEntries: Array<{ key: string; value: any }> = Array.isArray(rawEntityMap)
    ? rawEntityMap.map((item: any) => ({ key: String(item.key), value: item.value }))
    : rawEntityMap && typeof rawEntityMap === 'object'
      ? Object.entries(rawEntityMap).map(([key, value]) => ({ key: String(key), value }))
      : [];

  for (const item of entityEntries) {
    const entType = item.value?.type;
    const data = item.value?.data || {};

    if (entType === 'DIVIDER') {
      entityMap[item.key] = { type: 'DIVIDER' };
    } else if (entType === 'MARKDOWN' && typeof data.markdown === 'string' && data.markdown.trim()) {
      entityMap[item.key] = { type: 'MARKDOWN', markdown: data.markdown };
    } else if (entType === 'TWEET') {
      const rawTweetId = data.tweetId ?? data.tweet_id;
      const tweetId = rawTweetId ? String(rawTweetId) : '';
      const tweetUrl = data.url || (tweetId ? `https://x.com/i/status/${tweetId}` : '');
      entityMap[item.key] = { type: 'TWEET', tweetId, tweetUrl };
    } else {
      const mediaItems = data.mediaItems || data.media_items;
      const rawMediaId = mediaItems?.[0]?.mediaId ?? mediaItems?.[0]?.media_id;
      const mediaId = rawMediaId ? String(rawMediaId) : '';
      const mapped = mediaId ? mediaMap[mediaId] : undefined;
      if (mapped?.type === 'VIDEO' && mapped.videoUrl) {
        entityMap[item.key] = {
          type: 'VIDEO',
          videoUrl: mapped.videoUrl,
          posterUrl: mapped.posterUrl,
        };
      } else if (mapped?.type === 'IMAGE' && mapped.imageUrl) {
        entityMap[item.key] = { type: 'IMAGE', imageUrl: mapped.imageUrl };
      } else if (entType) {
        entityMap[item.key] = { type: entType };
      }
    }
  }

  // Helper to resolve embedded tweet details
  const getEmbeddedTweet = (tweetId: string): Partial<Tweet> | undefined => {
    if (!tweetId || !embeddedTweets) return undefined;
    if (embeddedTweets instanceof Map) {
      return embeddedTweets.get(tweetId);
    }
    return (embeddedTweets as Record<string, Partial<Tweet>>)[tweetId];
  };

  if (Array.isArray(articleResult.content_state?.blocks)) {
    for (const b of articleResult.content_state.blocks) {
      const t = b.type;
      const text = b.text || '';
      if (t === 'header-one') {
        lines.push(`# ${text}\n`);
      } else if (t === 'header-two') {
        lines.push(`## ${text}\n`);
      } else if (t === 'header-three') {
        lines.push(`### ${text}\n`);
      } else if (t === 'blockquote') {
        lines.push(`> ${text}\n`);
      } else if (t === 'code-block') {
        lines.push(`\`\`\`\n${text}\n\`\`\`\n`);
      } else if (t === 'unordered-list-item') {
        lines.push(`- ${text}`);
      } else if (t === 'ordered-list-item') {
        lines.push(`1. ${text}`);
      } else if (t === 'atomic') {
        for (const er of b.entityRanges || b.entity_ranges || []) {
          const ent = entityMap[String(er.key)];
          if (!ent) continue;

          if (ent.type === 'DIVIDER') {
            lines.push('\n---\n');
          } else if (ent.type === 'MARKDOWN' && ent.markdown) {
            lines.push(`${ent.markdown.trimEnd()}\n`);
          } else if (ent.type === 'VIDEO' && ent.videoUrl) {
            lines.push(`${formatVideoMarkdownLine(ent.videoUrl, ent.posterUrl)}\n`);
          } else if (ent.imageUrl) {
            lines.push(`![](${ent.imageUrl})\n`);
          } else if (ent.type === 'TWEET') {
            const tweetId = ent.tweetId || '';
            const tweetInfo = tweetId ? getEmbeddedTweet(tweetId) : undefined;
            const resolvedTweetUrl =
              ent.tweetUrl && !ent.tweetUrl.includes('/i/status/')
                ? ent.tweetUrl
                : tweetInfo?.author_username && tweetId
                  ? `https://x.com/${tweetInfo.author_username}/status/${tweetId}`
                  : ent.tweetUrl || (tweetId ? `https://x.com/i/status/${tweetId}` : '');

            if (tweetInfo) {
              const headerParts: string[] = [];
              if (tweetInfo.author_name) headerParts.push(`**${tweetInfo.author_name}**`);
              if (tweetInfo.author_username) headerParts.push(`(@${tweetInfo.author_username})`);
              const header = headerParts.join(' ');

              const cardLines: string[] = [];
              cardLines.push(`> 💬 ${header || '推文'}`);
              cardLines.push('>');
              if (tweetInfo.text) {
                const bodyLines = tweetInfo.text
                  .replace(/\\r\\n/g, '\n')
                  .replace(/\\n/g, '\n')
                  .split('\n');
                for (const bl of bodyLines) {
                  cardLines.push(`> ${bl}`);
                }
              }
              const embeddedVideos = extractTweetVideos(tweetInfo);
              if (embeddedVideos.length > 0) {
                cardLines.push('>');
                for (const v of embeddedVideos) {
                  cardLines.push(`> ${formatVideoMarkdownLine(v.url, v.posterUrl)}`);
                  if (v.posterUrl && !mediaUrls.includes(v.posterUrl)) {
                    mediaUrls.push(v.posterUrl);
                  }
                  if (!mediaUrls.includes(v.url)) {
                    mediaUrls.push(v.url);
                  }
                }
              }
              if (resolvedTweetUrl) {
                cardLines.push('>');
                cardLines.push(`> 🔗 [原文链接](${resolvedTweetUrl})`);
              }
              lines.push(cardLines.join('\n') + '\n');
            } else if (resolvedTweetUrl) {
              lines.push(`> 🔗 **引用推文**: [${resolvedTweetUrl}](${resolvedTweetUrl})\n`);
            }
          }
        }
      } else {
        if (text.trim()) {
          lines.push(`${text}\n`);
        }
      }
    }
  }

  return {
    text: lines.join('\n').trim(),
    mediaUrls,
  };
}
