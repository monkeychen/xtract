import fs from 'node:fs';
import path from 'node:path';
import { Config } from '../config.js';
import { resolveSingleOutputTarget } from '../cli/argv.js';
import {
  downloadVideoStream,
  getLocalVideoIfExists,
  resolveVideoDestPath,
  type VideoDownloadProgress,
} from './video-downloader.js';
import type { Tweet } from '../types.js';

export type ExportVideoProgressHandler = (
  info: { videoUrl: string; index: number; total: number } & VideoDownloadProgress
) => void;

const INLINE_VIDEO_RE = /🎬\s*\[视频\]\((https?:\/\/[^\s)"]+)(?:\s+"poster=[^\s"]+")?\)/g;

export function isVideoUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return lower.includes('.mp4') || lower.includes('.m3u8') || lower.includes('video.twimg.com');
}

export async function downloadImage(
  url: string,
  destPath: string,
  timeoutMs = 15000
): Promise<boolean> {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
    return true;
  }

  const dir = path.dirname(destPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fetchOptions: any = {
      headers: {
        // 不设 User-Agent：图片 CDN 不校验 UA（实测有无 UA 均返回 200），
        // 而任何硬编码的版本号都可能与实际客户端不符。
        Referer: 'https://x.com/',
      },
      signal: controller.signal,
    };
    let fetchFn: typeof fetch = fetch;
    if (Config.HTTP_PROXY && !(process as any).versions?.electron) {
      try {
        // 必须与 ProxyAgent 同源导入 undici.fetch，避免 Node 内置 undici 与项目依赖 undici 版本不一致导致
        // `TypeError: invalid onRequestStart method`
        const { fetch: undiciFetch, ProxyAgent } = await import('undici');
        fetchOptions.dispatcher = new ProxyAgent(Config.HTTP_PROXY);
        fetchFn = undiciFetch as unknown as typeof fetch;
      } catch {
        // ignore
      }
    }

    const res = await fetchFn(url, fetchOptions);

    if (res.ok) {
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length > 0) {
        fs.writeFileSync(destPath, buffer);
        return true;
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 规范化待导出推文正文：
 * 1. 还原转义换行符（\\r\\n / \\n）为真实换行；
 * 2. 若含配图，剔除末尾残留的媒体 t.co 短链（不删显式列入 urls 的外链）；
 * 3. 若正文仍有未展开的 t.co 短链且 urls 有真实外链，自动替换为 `[hostname](url)`。
 */
export function normalizeExportTweetBody(
  tweet: Pick<Tweet, 'text' | 'media_urls' | 'urls'>
): string {
  let body = (tweet.text || '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');

  if (tweet.media_urls && tweet.media_urls.length > 0) {
    body = body.replace(/\s*https:\/\/t\.co\/[a-zA-Z0-9]+$/g, (match) => {
      const raw = match.trim();
      if (tweet.urls && tweet.urls.includes(raw)) return match;
      return '';
    });
  }

  if (tweet.urls && tweet.urls.length > 0 && body.includes('https://t.co/')) {
    const validUrls = tweet.urls.filter((u) => !u.includes('https://t.co/'));
    for (const u of validUrls) {
      try {
        const uObj = new URL(u);
        const label = uObj.hostname.replace(/^www\./, '');
        body = body.replace(/https:\/\/t\.co\/[a-zA-Z0-9]+/g, `[${label}](${u})`);
      } catch {
        // ignore invalid url
      }
    }
  }

  return body;
}

/**
 * 去重保序收集本篇推文涉及的全部视频 URL（video_url + media_urls + 正文内联视频标记）。
 */
export function collectTweetVideoUrls(
  tweet: Pick<Tweet, 'video_url' | 'media_urls'>,
  tweetBody: string
): string[] {
  const urls: string[] = [];
  const add = (u?: string) => {
    if (u && isVideoUrl(u) && !urls.includes(u)) {
      urls.push(u);
    }
  };
  add(tweet.video_url);
  for (const m of tweet.media_urls || []) add(m);

  const re = new RegExp(INLINE_VIDEO_RE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(tweetBody)) !== null) {
    add(match[1]);
  }
  return urls;
}

/**
 * 从图片 URL 派生安全的本地扩展名与 stem（兼容 `?format=png` 查询参数与非法 URL 兜底）。
 */
export function deriveImageFilenameParts(
  mediaUrl: string,
  mIdx: number
): { ext: string; cleanStem: string } {
  let ext = '.jpg';
  let rawStem = `img_${mIdx + 1}`;
  try {
    const urlObj = new URL(mediaUrl);
    const origName = path.basename(urlObj.pathname);
    const detectedExt = path.extname(origName).toLowerCase();
    if (detectedExt && ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(detectedExt)) {
      ext = detectedExt;
    } else {
      const format = urlObj.searchParams.get('format');
      ext = format ? `.${format.toLowerCase()}` : '.jpg';
    }
    const stem = path.basename(origName, path.extname(origName));
    if (stem) rawStem = stem;
  } catch {
    // fallback to default
  }
  const cleanStem = rawStem.replace(/[^\w\-_.]/g, '_').slice(0, 30) || `img_${mIdx + 1}`;
  return { ext, cleanStem };
}

/**
 * 解析推文对应的本地已导出 Markdown 绝对路径。
 * 优先命中标准 Page Bundle `{baseOutputDir}/{author}/{tweet_id}/index.md`，
 * 其次兼容旧版平铺归档 `{baseOutputDir}/tweet_{tweet_id}_{author}.md`；
 * 磁盘尚未落盘或路径非法时返回 null。
 */
export function resolveLocalTweetMarkdownPath(
  baseOutputDir: string,
  tweet: Pick<Tweet, 'tweet_id' | 'author_username'>
): string | null {
  const primaryId = String(tweet.tweet_id || '').trim();
  if (!primaryId) return null;
  const authorUser = (tweet.author_username || '').trim() || 'unknown';

  const rootAbs = path.resolve(baseOutputDir);
  const isWithinRoot = (candidate: string): boolean => {
    const resolved = path.resolve(candidate);
    const rel = path.relative(rootAbs, resolved);
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
  };

  const canonicalMd = path.resolve(rootAbs, authorUser, primaryId, 'index.md');
  if (isWithinRoot(canonicalMd) && fs.existsSync(canonicalMd) && fs.statSync(canonicalMd).isFile()) {
    return canonicalMd;
  }

  const legacyMd = path.resolve(rootAbs, `tweet_${primaryId}_${authorUser}.md`);
  if (isWithinRoot(legacyMd) && fs.existsSync(legacyMd) && fs.statSync(legacyMd).isFile()) {
    return legacyMd;
  }

  return null;
}

interface RenderChapterParams {
  tweet: Tweet;
  chapterIndex: number;
  isMultiChapter: boolean;
  mode: 'single' | 'merged';
  bundleDir: string;
  canonicalBundleDir: string;
  imagesDir: string;
  shouldDownloadImages: boolean;
  shouldDownloadVideos: boolean;
  downloadedVideos: string[];
  onVideoProgress?: ExportVideoProgressHandler;
}

/**
 * 单篇导出与合并导出共享的章节渲染与媒体本地化核心：
 * 统一完成正文清洗、转推/引用头、视频缓存复用与流式下载、图片缓存复用与并发下载、附件区拼装。
 */
async function renderTweetChapterBlock(params: RenderChapterParams): Promise<{
  lines: string[];
  downloadedImagesCount: number;
}> {
  const {
    tweet: t,
    chapterIndex: idx,
    isMultiChapter,
    mode,
    bundleDir,
    canonicalBundleDir,
    imagesDir,
    shouldDownloadImages,
    shouldDownloadVideos,
    downloadedVideos,
    onVideoProgress,
  } = params;

  const lines: string[] = [];
  if (isMultiChapter) {
    lines.push(`### 篇章 ${idx + 1} (ID: \`${t.tweet_id}\`)`);
  }
  if (mode === 'single') {
    lines.push(
      `- **发布时间**: \`${t.created_at}\` | **互动**: ❤️ \`${t.like_count}\`  🔁 \`${t.retweet_count}\`  👁️ \`${t.view_count || 0}\``
    );
  }

  let tweetBody = normalizeExportTweetBody(t);
  if (t.is_retweet) {
    lines.push(`> 🔁 **转推自 @${t.retweeted_author}**:\n> ${t.retweeted_text}\n`);
  } else if (t.is_quote) {
    lines.push(`> 💬 **引用推文 @${t.quoted_author}**:\n> ${t.quoted_text}\n`);
  }

  const extraMediaLines: string[] = [];
  const tweetVideoUrls = collectTweetVideoUrls(t, tweetBody);
  const localVideoRelMap = new Map<string, string>();

  // 按需流式下载视频至 Page Bundle videos/（优先复用默认归档目录中已缓存视频）
  if (shouldDownloadVideos && tweetVideoUrls.length > 0) {
    for (let vIdx = 0; vIdx < tweetVideoUrls.length; vIdx++) {
      const vUrl = tweetVideoUrls[vIdx];
      const destPath = resolveVideoDestPath(bundleDir, vUrl);
      if (bundleDir !== canonicalBundleDir && !fs.existsSync(destPath)) {
        const cachedVid = getLocalVideoIfExists(canonicalBundleDir, vUrl);
        if (cachedVid && fs.existsSync(cachedVid.localPath)) {
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.copyFileSync(cachedVid.localPath, destPath);
        }
      }
      const dlRes = await downloadVideoStream({
        url: vUrl,
        destPath,
        onProgress: (p) =>
          onVideoProgress?.({
            videoUrl: vUrl,
            index: vIdx,
            total: tweetVideoUrls.length,
            ...p,
          }),
      });
      if (dlRes.success && dlRes.localPath) {
        if (!downloadedVideos.includes(dlRes.localPath)) {
          downloadedVideos.push(dlRes.localPath);
        }
        if (mode === 'merged') {
          localVideoRelMap.set(vUrl, `videos/${path.basename(dlRes.localPath)}`);
        }
      }
    }
  }

  // 单篇模式下：无论本次是否触发新下载，均自动关联 bundleDir 中已落盘的本地视频
  if (mode === 'single') {
    for (const vUrl of tweetVideoUrls) {
      const existing = getLocalVideoIfExists(bundleDir, vUrl);
      if (existing) {
        localVideoRelMap.set(vUrl, `videos/${path.basename(existing.localPath)}`);
      }
    }
  }

  if (localVideoRelMap.size > 0) {
    const inlineRe = new RegExp(INLINE_VIDEO_RE.source, 'g');
    tweetBody = tweetBody.replace(inlineRe, (fullMatch, matchedUrl: string) => {
      const rel = localVideoRelMap.get(matchedUrl);
      if (!rel) return fullMatch;
      return `🎬 [本地视频](${rel})（[原视频链接](${matchedUrl})）`;
    });
  }

  let dlImagesCount = 0;
  if (t.media_urls && t.media_urls.length > 0) {
    const mediaEntries = t.media_urls.map((mediaUrl, mIdx) => {
      const { ext, cleanStem } = deriveImageFilenameParts(mediaUrl, mIdx);
      const canonicalFilename =
        idx === 0
          ? `${mIdx + 1}_${cleanStem}${ext}`
          : `${t.tweet_id}_${mIdx + 1}_${cleanStem}${ext}`;
      const targetFilename =
        mode === 'merged' ? `${t.tweet_id}_${mIdx + 1}_${cleanStem}${ext}` : canonicalFilename;
      const localDest = path.join(imagesDir, targetFilename);
      const localRel = `images/${targetFilename}`;
      return { mediaUrl, mIdx, canonicalFilename, localDest, localRel };
    });

    const downloadResults = await Promise.all(
      mediaEntries.map(async (entry) => {
        if (isVideoUrl(entry.mediaUrl) || !shouldDownloadImages) return false;
        const canReuseCache =
          mode === 'merged' || (bundleDir !== canonicalBundleDir && !fs.existsSync(entry.localDest));
        if (canReuseCache) {
          const cachedImg = path.join(canonicalBundleDir, 'images', entry.canonicalFilename);
          if (fs.existsSync(cachedImg) && fs.statSync(cachedImg).size > 0) {
            fs.mkdirSync(path.dirname(entry.localDest), { recursive: true });
            fs.copyFileSync(cachedImg, entry.localDest);
            return true;
          }
        }
        return await downloadImage(entry.mediaUrl, entry.localDest);
      })
    );

    for (let mIdx = 0; mIdx < mediaEntries.length; mIdx++) {
      const entry = mediaEntries[mIdx];
      const ok = downloadResults[mIdx];
      if (isVideoUrl(entry.mediaUrl)) {
        const localRel = localVideoRelMap.get(entry.mediaUrl);
        if (!tweetBody.includes(entry.mediaUrl)) {
          if (localRel) {
            extraMediaLines.push(`- 🎥 [本地视频](${localRel})（[原视频链接](${entry.mediaUrl})）`);
          } else {
            extraMediaLines.push(`- 🎥 [视频/音频流](${entry.mediaUrl})`);
          }
        }
      } else if (shouldDownloadImages && ok) {
        dlImagesCount++;
        if (tweetBody.includes(entry.mediaUrl)) {
          tweetBody = tweetBody.replaceAll(entry.mediaUrl, entry.localRel);
        } else {
          extraMediaLines.push(`![图片 ${mIdx + 1}](${entry.localRel})`);
        }
      } else if (!tweetBody.includes(entry.mediaUrl)) {
        extraMediaLines.push(`![图片 ${mIdx + 1}](${entry.mediaUrl})`);
      }
    }
  }

  // 若推文仅存在 video_url 而 media_urls 为空，也补录到附件区
  if (t.video_url && isVideoUrl(t.video_url) && !(t.media_urls || []).includes(t.video_url)) {
    if (!tweetBody.includes(t.video_url)) {
      const localRel = localVideoRelMap.get(t.video_url);
      if (localRel) {
        extraMediaLines.push(`- 🎥 [本地视频](${localRel})（[原视频链接](${t.video_url})）`);
      } else {
        extraMediaLines.push(`- 🎥 [视频/音频流](${t.video_url})`);
      }
    }
  }

  lines.push(`\n${tweetBody}\n`);
  if (extraMediaLines.length > 0) {
    lines.push(`\n#### 媒体附件:`);
    lines.push(...extraMediaLines);
  }
  if (mode === 'single') {
    lines.push('\n---\n');
  }

  return { lines, downloadedImagesCount: dlImagesCount };
}

export interface ExportDataProvider {
  readonly baseOutputDir: string;
  getTotalCount(): number;
  getRecentTweets(options: { limit?: number; minLikes?: number; minRetweets?: number }): Tweet[];
  getTweetById(tweetId: string): Tweet | null;
  getThreadTweets(tweetId: string): Tweet[];
}

export function exportSummaryMarkdown(
  provider: ExportDataProvider,
  options: {
    outputFile?: string;
    limit?: number;
    minLikes?: number;
    minRetweets?: number;
  } = {}
): string {
  const limit = options.limit ?? 200;
  const minLikes = options.minLikes ?? 0;
  const minRetweets = options.minRetweets ?? 0;

  const tweets = provider.getRecentTweets({ limit, minLikes, minRetweets });
  const today = new Date().toISOString().slice(0, 10);
  const defaultFile = path.join(provider.baseOutputDir, `tweets_${today}.md`);
  let filePath = options.outputFile || defaultFile;

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, `tweets_${today}.md`);
  }

  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const filterDesc: string[] = [];
  if (minLikes > 0) filterDesc.push(`赞数 ≥ ${minLikes}`);
  if (minRetweets > 0) filterDesc.push(`转发 ≥ ${minRetweets}`);
  const filterStr = filterDesc.length ? `（筛选: ${filterDesc.join(', ')}）` : '';

  const lines: string[] = [
    `# 📚 X 推文存档 (${today})`,
    `\n> 本地数据库共计 **${provider.getTotalCount()}** 条推文，本文件展示符合条件的最近 **${tweets.length}** 条推文${filterStr}。\n`,
    '---\n',
  ];

  tweets.forEach((t, idx) => {
    const urlTwitter = `https://x.com/${t.author_username}/status/${t.tweet_id}`;
    lines.push(`### ${idx + 1}. [${t.author_name} (@${t.author_username})](${urlTwitter})`);
    lines.push(
      `- **发布时间**: \`${t.created_at}\` | **互动**: ❤️ \`${t.like_count}\`  🔁 \`${t.retweet_count}\`  👁️ \`${t.view_count || 0}\` | **ID**: \`${t.tweet_id}\``
    );
    lines.push(`\n${t.text}\n`);

    if (t.is_retweet) {
      lines.push(`> 🔁 **转推自 @${t.retweeted_author}**:\n> ${t.retweeted_text}\n`);
    } else if (t.is_quote) {
      lines.push(`> 💬 **引用推文 @${t.quoted_author}**:\n> ${t.quoted_text}\n`);
    }

    if (t.urls && t.urls.length > 0) {
      lines.push(`- 🔗 包含链接: ${t.urls.map((u) => `[${u}](${u})`).join(', ')}`);
    }
    if (t.media_urls && t.media_urls.length > 0) {
      lines.push(
        `- 🖼️ 媒体附件: ${t.media_urls.map((m, i) => `[附件 ${i + 1}](${m})`).join(', ')}`
      );
    }
    lines.push('\n---\n');
  });

  fs.writeFileSync(filePath, lines.join('\n'), 'utf-8');
  return filePath;
}

export async function exportSingleTweetBundle(
  provider: ExportDataProvider,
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
  const primaryTweet = provider.getTweetById(tweetId);
  if (!primaryTweet) {
    throw new Error(`推文 ID \`${tweetId}\` 不存在于本地数据库中。`);
  }

  const shouldIncludeReplies = options.fetchAuthorReplies ?? Config.FETCH_AUTHOR_REPLIES;
  const thread = shouldIncludeReplies ? provider.getThreadTweets(tweetId) : [];
  const allTweets = thread.length ? thread : [primaryTweet];

  const authorUser = primaryTweet.author_username || 'unknown';
  const primaryId = String(primaryTweet.tweet_id);
  const canonicalBundleDir = path.join(provider.baseOutputDir, authorUser, primaryId);

  const { bundleDir, mdFile } = resolveSingleOutputTarget(
    options.outputPath,
    provider.baseOutputDir,
    authorUser,
    primaryId
  );

  if (!fs.existsSync(bundleDir)) fs.mkdirSync(bundleDir, { recursive: true });

  const tweetImagesDir = path.join(bundleDir, 'images');
  const shouldDownloadImages = options.downloadImages ?? true;
  const shouldDownloadVideos = options.downloadVideos ?? Config.AUTO_DOWNLOAD_VIDEOS;

  if (shouldDownloadImages && !fs.existsSync(tweetImagesDir)) {
    fs.mkdirSync(tweetImagesDir, { recursive: true });
  }

  let dlCount = 0;
  const downloadedVideos: string[] = [];
  const lines: string[] = [
    `# 📝 推文归档: @${authorUser} (${primaryTweet.tweet_id})`,
    `\n> 来源博主: **${primaryTweet.author_name}** (@${authorUser}) | 原文链接: https://x.com/${authorUser}/status/${primaryId}\n`,
    '---\n',
  ];

  const isMultiChapter = allTweets.length > 1;
  for (let idx = 0; idx < allTweets.length; idx++) {
    const chapter = await renderTweetChapterBlock({
      tweet: allTweets[idx],
      chapterIndex: idx,
      isMultiChapter,
      mode: 'single',
      bundleDir,
      canonicalBundleDir,
      imagesDir: tweetImagesDir,
      shouldDownloadImages,
      shouldDownloadVideos,
      downloadedVideos,
      onVideoProgress: options.onVideoProgress,
    });
    lines.push(...chapter.lines);
    dlCount += chapter.downloadedImagesCount;
  }

  fs.writeFileSync(mdFile, lines.join('\n'), 'utf-8');
  return {
    filePath: mdFile,
    downloadedImagesCount: dlCount,
    downloadedVideosCount: downloadedVideos.length,
    downloadedVideos,
  };
}

export async function exportMergedTweetsBundle(
  provider: ExportDataProvider,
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
  const resolvedTarget = path.resolve(targetDir);
  if (!fs.existsSync(resolvedTarget)) {
    fs.mkdirSync(resolvedTarget, { recursive: true });
  }

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const bundleName = options.bundleName?.trim() || `xtract_export_${stamp}`;
  const bundleDir = path.join(resolvedTarget, bundleName);
  if (!fs.existsSync(bundleDir)) {
    fs.mkdirSync(bundleDir, { recursive: true });
  }

  const mdFile = path.join(bundleDir, 'index.md');
  const imagesDir = path.join(bundleDir, 'images');
  const shouldDownloadImages = options.downloadImages ?? true;
  const shouldDownloadVideos = options.downloadVideos ?? Config.AUTO_DOWNLOAD_VIDEOS;
  const shouldIncludeReplies = options.fetchAuthorReplies ?? Config.FETCH_AUTHOR_REPLIES;

  let dlImagesCount = 0;
  const downloadedVideos: string[] = [];

  const validPrimaryTweets: Tweet[] = [];
  for (const id of tweetIds) {
    const t = provider.getTweetById(id);
    if (t) validPrimaryTweets.push(t);
  }

  const tocLines: string[] = [];
  const sectionBlocks: string[] = [];

  for (let artIdx = 0; artIdx < validPrimaryTweets.length; artIdx++) {
    const primaryTweet = validPrimaryTweets[artIdx];
    const authorUser = primaryTweet.author_username || 'unknown';
    const primaryId = String(primaryTweet.tweet_id);
    const canonicalBundleDir = path.join(provider.baseOutputDir, authorUser, primaryId);
    const thread = shouldIncludeReplies ? provider.getThreadTweets(primaryId) : [];
    const allTweets = thread.length ? thread : [primaryTweet];

    const rawFirstLine =
      (primaryTweet.text || '')
        .split('\n')
        .map((l) => l.replace(/^#+\s*/, '').trim())
        .find((l) => l.length > 0 && !l.startsWith('![')) || `推文 ${primaryId}`;
    const displayTitle = rawFirstLine.slice(0, 80);

    tocLines.push(
      `${artIdx + 1}. **@${authorUser}** — ${displayTitle}（[原文](https://x.com/${authorUser}/status/${primaryId})）`
    );

    const lines: string[] = [
      `## ${artIdx + 1}. ${displayTitle}`,
      `\n> 作者: **${primaryTweet.author_name}** (@${authorUser}) | 发布时间: \`${primaryTweet.created_at}\` | 互动: ❤️ \`${primaryTweet.like_count}\` 🔁 \`${primaryTweet.retweet_count}\` 👁️ \`${primaryTweet.view_count || 0}\` | [原文链接](https://x.com/${authorUser}/status/${primaryId})\n`,
    ];

    const isMultiChapter = allTweets.length > 1;
    for (let idx = 0; idx < allTweets.length; idx++) {
      const chapter = await renderTweetChapterBlock({
        tweet: allTweets[idx],
        chapterIndex: idx,
        isMultiChapter,
        mode: 'merged',
        bundleDir,
        canonicalBundleDir,
        imagesDir,
        shouldDownloadImages,
        shouldDownloadVideos,
        downloadedVideos,
        onVideoProgress: options.onVideoProgress,
      });
      lines.push(...chapter.lines);
      dlImagesCount += chapter.downloadedImagesCount;
    }

    lines.push('\n---\n');
    sectionBlocks.push(lines.join('\n'));
  }

  const header = [
    `# 📦 Xtract 批量精选归档（共 ${validPrimaryTweets.length} 篇）`,
    `\n> 导出时间: ${now.toLocaleString('zh-CN', { hour12: false })} | 包含图片: ${dlImagesCount} 张 | 本地视频: ${downloadedVideos.length} 个\n`,
    '## 目录\n',
    ...tocLines,
    '\n---\n',
  ].join('\n');

  fs.writeFileSync(mdFile, `${header}\n${sectionBlocks.join('\n')}`, 'utf-8');
  return {
    bundleDir,
    filePath: mdFile,
    exportedCount: validPrimaryTweets.length,
    downloadedImagesCount: dlImagesCount,
    downloadedVideosCount: downloadedVideos.length,
    downloadedVideos,
  };
}
