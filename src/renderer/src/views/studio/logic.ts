import type { Tweet, TweetQueryOptions, TweetVideoItem } from '../../types.js';
import type { StreamEvent } from '../../../../preload/index.js';

/**
 * 工作台核心业务逻辑（纯函数层）
 *
 * 全部契约见 openspec/changes/2026-09-30-test-regression-net/design.md，
 * 单元测试见 tests/studio-logic.test.ts 与 tests/studio-crawl.test.ts。
 * 本文件不得引入任何 React 依赖或浏览器 API。
 */

export type DataSource = 'following' | 'recommended' | 'search' | 'user' | 'lists' | 'bookmarks';

export interface BuildQueryParams {
  streamFilter: string;
  searchQuery: string;
  userHandle: string;
  /** 可能是 'custom' 哨兵值 */
  selectedList: string;
  customListId: string;
  /** 显式覆盖，undefined 表示不覆盖 */
  queryParam?: string;
  userParam?: string;
  listIdParam?: string;
}

/**
 * 依据当前数据源构造本地查询过滤条件。
 * 注意：search 源的 sourceType 为 'all'（检索本地全库），并非 'search'。
 */
export function buildQueryOptions(
  source: DataSource,
  params: BuildQueryParams
): {
  sourceType: TweetQueryOptions['sourceType'];
  query?: string;
  user?: string;
  listId?: string;
  bookmarkedOnly?: boolean;
} {
  let sourceType: TweetQueryOptions['sourceType'];
  let q: string | undefined = undefined;
  let u: string | undefined = undefined;
  let lId: string | undefined = undefined;
  let bookmarkedOnly: boolean | undefined = undefined;

  if (source === 'bookmarks') {
    sourceType = 'all';
    bookmarkedOnly = true;
    q = (params.queryParam !== undefined ? params.queryParam : params.streamFilter).trim() || undefined;
  } else if (source === 'user') {
    u = (params.userParam !== undefined ? params.userParam : params.userHandle).trim().replace(/^@/, '') || undefined;
    sourceType = u ? 'user' : 'all';
  } else if (source === 'search') {
    // 全网搜索工作台：检索本地推文库，为空时不添加任何关键词过滤（查全库），有词时全库模糊搜索
    sourceType = 'all';
    q = (params.queryParam !== undefined ? params.queryParam : params.searchQuery).trim() || undefined;
  } else if (source === 'lists') {
    sourceType = 'list';
    lId = (
      params.listIdParam !== undefined
        ? params.listIdParam
        : params.selectedList === 'custom'
        ? params.customListId
        : params.selectedList
    ).trim() || undefined;
  } else if (source === 'recommended') {
    sourceType = 'recommended';
    q = (params.queryParam !== undefined ? params.queryParam : params.streamFilter).trim() || undefined;
  } else {
    sourceType = 'following';
    q = (params.queryParam !== undefined ? params.queryParam : params.streamFilter).trim() || undefined;
  }

  return bookmarkedOnly
    ? { sourceType, bookmarkedOnly, query: q, user: u, listId: lId }
    : { sourceType, query: q, user: u, listId: lId };
}

export function isVideoUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return lower.includes('.mp4') || lower.includes('.m3u8') || lower.includes('video.twimg.com');
}

export function isTweetVideo(tweet: Partial<Tweet>): boolean {
  if (tweet.video_url) return true;
  return Boolean(tweet.media_urls && tweet.media_urls.some((m) => isVideoUrl(m)));
}

// ============================================================================
// 推文分类与媒体提取
// ============================================================================

/** X 专栏文章链接特征（urls 或正文中） */
const ARTICLE_URL_PATTERN = /(?:x\.com|twitter\.com)\/i\/article\/\d+/i;
/** 官方长推截断体特征：正文以省略号 + t.co 结尾 */
const TRUNCATED_BODY_PATTERN = /…\s*https:\/\/t\.co\/\S+$/i;
/** 纯转发壳前缀特征 */
const RETWEET_PREFIX_PATTERN = /^RT @[A-Za-z0-9_]+:\s/;

export interface TweetClassification {
  /** 是否为 X 专栏文章 (Article) */
  isArticle: boolean;
  /** 是否为长推文 (Note Tweet) */
  isLong: boolean;
}

/**
 * 判定推文的专栏/长推文属性。
 * 两个布尔值独立计算，UI 上的互斥优先级由调用方负责。
 */
export function classifyTweet(tweet: Partial<Tweet>): TweetClassification {
  const trimmedText = (tweet.text || '').trim();
  const isRtShell = Boolean(
    (tweet.is_retweet || RETWEET_PREFIX_PATTERN.test(trimmedText)) && !trimmedText.startsWith('# ')
  );
  const isArticle = isRtShell
    ? false
    : Boolean(
        tweet.is_article ||
        tweet.urls?.some((u) => ARTICLE_URL_PATTERN.test(u)) ||
        (tweet.text && ARTICLE_URL_PATTERN.test(tweet.text)) ||
        tweet.text?.startsWith('# ')
      );
  const isLong = Boolean(
    tweet.is_note_tweet ||
    (tweet.text && tweet.text.length > 280) ||
    (tweet.text && TRUNCATED_BODY_PATTERN.test(tweet.text.trim()))
  );
  return { isArticle, isLong };
}

export interface TweetMedia {
  isVideo: boolean;
  videoUrl?: string;
  /** 非视频推文恒为 undefined，严禁把首张真实配图排挤掉 */
  posterUrl?: string;
  /** 全部视频列表（含按媒体 ID 配对的封面图） */
  videos: TweetVideoItem[];
  /** 已剔除视频 URL；视频推文额外剔除用作视频封面的缩略图 */
  displayImages: string[];
}

function extractTwitterMediaId(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/(?:amplify_video|ext_tw_video|tweet_video)(?:_thumb)?\/(\d+)/);
  return match ? match[1] : null;
}

/** 提取推文的展示媒体：全部视频直链与配对封面、兼容首视频字段与图集。 */
export function extractMedia(tweet: Partial<Tweet>): TweetMedia {
  const isVideo = isTweetVideo(tweet);
  if (!isVideo) {
    // 非视频推文 posterUrl 必须为 undefined，严禁把首张配图排挤掉
    const displayImages = (tweet.media_urls || []).filter((m) => !isVideoUrl(m));
    return { isVideo: false, videoUrl: undefined, posterUrl: undefined, videos: [], displayImages };
  }

  const videoUrls: string[] = [];
  if (tweet.video_url && isVideoUrl(tweet.video_url)) {
    videoUrls.push(tweet.video_url);
  }
  for (const m of tweet.media_urls || []) {
    if (isVideoUrl(m) && !videoUrls.includes(m)) {
      videoUrls.push(m);
    }
  }

  const nonVideoImages = (tweet.media_urls || []).filter((m) => !isVideoUrl(m));
  const usedPosters = new Set<string>();

  const videos: TweetVideoItem[] = videoUrls.map((vUrl, idx) => {
    const mediaId = extractTwitterMediaId(vUrl);
    let pUrl: string | undefined;

    if (idx === 0 && tweet.video_poster && !usedPosters.has(tweet.video_poster)) {
      pUrl = tweet.video_poster;
    }
    if (!pUrl && mediaId) {
      pUrl = nonVideoImages.find((img) => !usedPosters.has(img) && extractTwitterMediaId(img) === mediaId);
    }
    if (!pUrl && idx === 0) {
      pUrl =
        nonVideoImages.find(
          (img) => !usedPosters.has(img) && (img.includes('ext_tw_video_thumb') || img.includes('video_thumb'))
        ) ||
        nonVideoImages.find((img) => !usedPosters.has(img)) ||
        undefined;
    }

    if (pUrl) usedPosters.add(pUrl);
    return { url: vUrl, posterUrl: pUrl };
  });

  const videoUrl = videos[0]?.url;
  const posterUrl = videos[0]?.posterUrl;
  const displayImages = nonVideoImages.filter((img) => !usedPosters.has(img));

  return { isVideo: true, videoUrl, posterUrl, videos, displayImages };
}

/**
 * 提取推文/专栏正文中已通过 `🎬 [视频](url "poster=...")` 内联渲染的视频 URL 与封面集合，
 * 供详情页底部媒体区去重，避免同一视频在正文与底部重复渲染。
 */
export function extractInlineVideoUrls(text?: string): {
  videoUrls: Set<string>;
  posterUrls: Set<string>;
} {
  const videoUrls = new Set<string>();
  const posterUrls = new Set<string>();
  if (!text) return { videoUrls, posterUrls };

  const regex = /🎬\s*\[(?:视频|本地视频)\]\((https?:\/\/[^\s)"]+)(?:\s+"poster=(https?:\/\/[^\s"]+)")?\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match[1]) videoUrls.add(match[1]);
    if (match[2]) posterUrls.add(match[2]);
  }
  return { videoUrls, posterUrls };
}

/** 对本地已加载推文做关键词内存过滤：匹配正文、作者昵称、作者用户名，大小写不敏感。 */
export function filterTweetsByKeyword(tweets: Tweet[], keyword: string): Tweet[] {
  if (!keyword.trim()) return tweets;
  const q = keyword.toLowerCase().trim();
  return tweets.filter(
    (t) =>
      (t.text && t.text.toLowerCase().includes(q)) ||
      (t.author_name && t.author_name.toLowerCase().includes(q)) ||
      (t.author_username && t.author_username.toLowerCase().includes(q))
  );
}

// ============================================================================
// 抓取进度归约与日期格式化
// ============================================================================

export interface CrawlProgress {
  active: boolean;
  source: DataSource;
  title: string;
  stage: string;
  detail: string;
  percent: number;
  completed?: boolean;
  error?: string;
}

/**
 * 归约主进程推送的抓取流式事件（普通进度 / 完成 / 失败三态）。
 * fallbackSource 显式传入，避免归约逻辑对闭包 dataSource 产生隐式依赖。
 */
export function reduceStreamEvent(
  prev: CrawlProgress | null,
  event: StreamEvent,
  fallbackSource: DataSource
): CrawlProgress | null {
  if (!event || event.stage === 'video_download' || event.stage === 'batch_export') return prev;
  if (event.stage === 'error') {
    return prev
      ? {
          ...prev,
          stage: '抓取失败',
          detail: event.text || '发生未知错误',
          percent: 100,
          error: event.text,
        }
      : null;
  }
  if (event.stage === 'done') {
    return prev
      ? {
          ...prev,
          stage: '抓取完成',
          detail: event.text || '已完成落库去重',
          percent: 100,
          completed: true,
        }
      : null;
  }
  return {
    active: true,
    source: prev?.source || fallbackSource,
    title: prev?.title || '正在抓取推文数据',
    stage: event.text || '正在处理...',
    detail: `进度: ${event.progress || 50}%`,
    percent: event.progress || 50,
  };
}

/** 格式化推文绝对时间；日期不可解析时回退返回原始字符串。 */
export function formatTweetDate(iso: string): string {
  try {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
  } catch {
    return iso;
  }
}

// ============================================================================
// 抓取前置守卫与入参计算
// ============================================================================

/** 抓取条数换算为分页数（每页 20 条，至少一页）。 */
export function computePages(limit: number): number {
  return Math.max(1, Math.ceil(limit / 20));
}

const RESERVED_X_PATHS = new Set([
  'i',
  'home',
  'explore',
  'search',
  'notifications',
  'messages',
  'settings',
  'compose',
  'intent',
]);

const TWEET_STATUS_URL_RE = /\/status(?:es)?\/(\d{5,})/i;
const TWEET_URL_AUTHOR_RE =
  /https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,30})\/status(?:es)?\/(\d{5,})/i;
const X_LIST_URL_RE = /\/i\/lists\/(\d{5,})/i;
const X_PROFILE_URL_RE =
  /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,30})(?:[/?#].*)?$/i;

/** 从搜索词或 URL 中提取推文 ID；无匹配返回 undefined。 */
export function extractTweetIdFromQuery(query: string): string | undefined {
  const s = query.trim();
  const m = s.match(TWEET_STATUS_URL_RE) || s.match(/^(\d{5,})$/);
  return m ? m[1] : undefined;
}

/** 将博主用户名或主页 URL 归一化为纯 handle（去除 @ 与子路径）。 */
export function normalizeUserHandleInput(raw: string): string {
  const s = raw.trim();
  const m = s.match(X_PROFILE_URL_RE);
  if (m && !RESERVED_X_PATHS.has(m[1].toLowerCase())) {
    return m[1];
  }
  return s.replace(/^@/, '').trim();
}

/** 从列表 ID 或列表 URL 中解析出纯数字列表 ID。 */
export function resolveListId(raw: string): string {
  const m = raw.match(/(\d{5,})/);
  return m ? m[1] : raw;
}

/** 校验并提取 X 列表目标：拦截单推链接与非法输入，返回合法 List ID。 */
export function validateListTarget(
  raw: string
): { ok: true; listId: string } | { ok: false; message: string } {
  const s = raw.trim();
  if (!s) {
    return { ok: false, message: '请选择或输入有效的 X 列表 ID 或链接' };
  }
  if (TWEET_STATUS_URL_RE.test(s)) {
    return {
      ok: false,
      message:
        '检测到单篇推文链接，请切至「全网搜索」抓取；此处需填写 X 列表链接（x.com/i/lists/...）或纯数字 List ID',
    };
  }
  const m = s.match(/\/lists\/(\d{5,})/i) || s.match(/^(\d{5,})$/);
  if (!m) {
    return {
      ok: false,
      message: '请输入有效的 X 列表链接（如 https://x.com/i/lists/123456）或纯数字 List ID',
    };
  }
  return { ok: true, listId: m[1] };
}

/**
 * 抓取目标合法性校验。
 * 仅对 search / user 两个需要用户输入的源做校验；
 * following 恒有效，lists 的 ID 校验由 validateListTarget 在 handleCrawl 内单独处理。
 */
export function validateCrawlTarget(
  source: DataSource,
  target: string
): { ok: true } | { ok: false; message: string } {
  const trimmed = target.trim();
  if (source === 'search') {
    if (!trimmed) return { ok: false, message: '请输入要搜索的关键词' };
  } else if (source === 'user') {
    if (!trimmed.replace(/^@/, '')) {
      return { ok: false, message: '请输入要追踪的博主用户名（如 @username）' };
    }
    if (TWEET_STATUS_URL_RE.test(trimmed)) {
      const authorMatch = trimmed.match(TWEET_URL_AUTHOR_RE);
      const author =
        authorMatch && authorMatch[1].toLowerCase() !== 'i' ? authorMatch[1] : null;
      return {
        ok: false,
        message: author
          ? `检测到单篇推文链接，请切至「全网搜索」抓取；若要追踪该博主，请输入 @${author}`
          : '检测到单篇推文链接，请切至「全网搜索」抓取；若要追踪博主，请输入博主用户名（如 @username）',
      };
    }
    if (X_LIST_URL_RE.test(trimmed)) {
      return { ok: false, message: '检测到 X 列表链接，请切至「X 列表」入口抓取' };
    }
    if (/^https?:\/\//i.test(trimmed)) {
      const profileMatch = trimmed.match(X_PROFILE_URL_RE);
      if (!profileMatch || RESERVED_X_PATHS.has(profileMatch[1].toLowerCase())) {
        return { ok: false, message: '请输入有效的博主用户名（如 @username）或博主主页链接' };
      }
    }
  }
  return { ok: true };
}

// ============================================================================
// 列表选择状态
// ============================================================================

/**
 * 判断当前可见的推文是否已被全部勾选。
 *
 * 必须按「每一项是否都在勾选集合中」判断，不能比较两个集合的大小：
 * 当关键词过滤让可见项变少时，勾选集合中仍可能残留被过滤掉的 id，
 * 大小相等会因此误判为「未全选」。
 */
export function isAllSelected(visibleIds: string[], checkedIds: Set<string>): boolean {
  if (visibleIds.length === 0) return false;
  return visibleIds.every((id) => checkedIds.has(id));
}

export interface StudioOverlaySetters {
  setDeleteConfirmOpen: (open: boolean) => void;
  setBatchDeleteConfirmOpen: (open: boolean) => void;
  setBatchExportDialogOpen: (open: boolean) => void;
  setPreviewImage: (url: string | null) => void;
}

/**
 * 切换数据源时统一关闭所有悬空浮层（单删/批删/批量导出弹窗与图片灯箱），
 * 防止旧确认弹窗跨越数据源作用于新列表中的推文。
 */
export function resetStudioOverlays(setters: StudioOverlaySetters): void {
  setters.setDeleteConfirmOpen(false);
  setters.setBatchDeleteConfirmOpen(false);
  setters.setBatchExportDialogOpen(false);
  setters.setPreviewImage(null);
}

// ============================================================================
// 侧边栏宽度与折叠持久化约束 (v0.2.4)
// ============================================================================

export const DEFAULT_SIDEBAR_WIDTH = 380;
export const MIN_SIDEBAR_WIDTH = 280;
export const MAX_SIDEBAR_WIDTH = 560;
export const SIDEBAR_WIDTH_STORAGE_KEY = 'xtract:studio:sidebarWidth';
export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'xtract:studio:sidebarCollapsed';

/**
 * 将目标侧栏宽度钳制在安全范围内：
 * 下限 280px（确保筛选工具条不挤爆），上限 min(560px, floor(containerWidth * 0.5))。
 */
export function clampSidebarWidth(rawWidth: number, containerWidth?: number): number {
  if (!Number.isFinite(rawWidth)) return DEFAULT_SIDEBAR_WIDTH;
  const dynamicMax =
    containerWidth && Number.isFinite(containerWidth) && containerWidth > 0
      ? Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.floor(containerWidth * 0.5)))
      : MAX_SIDEBAR_WIDTH;
  return Math.round(Math.min(dynamicMax, Math.max(MIN_SIDEBAR_WIDTH, rawWidth)));
}
