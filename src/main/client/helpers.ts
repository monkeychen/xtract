import { Config } from '../config.js';
import { ALL_TWEET_CONTENT_TYPES, type TweetContentType } from '../types.js';
import { parseContentTypes } from './parser.js';

/**
 * 协议级严格判定：仅放行「正在关注 (Following)」的 GraphQL 操作（HomeLatestTimeline / HomeLatestTimelineQuery）。
 * 严禁放行 HomeTimeline / HomeTimelineV2（「为你推荐」），彻底杜绝未关注推荐账号混入关注流。
 */
export function isFollowingTimelineUrl(url: string): boolean {
  return url.includes('/graphql/') && url.includes('HomeLatestTimeline');
}

/**
 * 协议级严格判定：仅放行「为你推荐 (For You)」的 GraphQL 操作（HomeTimeline / HomeTimelineV2 / HomeTimelineQuery）。
 * 严格排除 HomeLatestTimeline（「正在关注」），确保推荐流与关注流互不串台。
 */
export function isRecommendedTimelineUrl(url: string): boolean {
  return (
    url.includes('/graphql/') &&
    url.includes('HomeTimeline') &&
    !url.includes('HomeLatestTimeline')
  );
}

export function resolveContentTypes(options?: {
  contentTypes?: readonly TweetContentType[];
  onlyLongTweets?: boolean;
}): TweetContentType[] {
  if (options?.contentTypes && options.contentTypes.length > 0) {
    return parseContentTypes(options.contentTypes);
  }
  if (options?.onlyLongTweets !== undefined) {
    return options.onlyLongTweets ? ['article', 'note'] : [...ALL_TWEET_CONTENT_TYPES];
  }
  return Config.FETCH_CONTENT_TYPES;
}

export function formatContentTypesLabel(types: readonly TweetContentType[]): string {
  const labels: Record<TweetContentType, string> = {
    article: '专栏文章 (X Article)',
    note: '长推文 (Note Tweet)',
    short: '普通短推文',
  };
  return types.map((t) => labels[t]).join('、');
}

/**
 * X 列表滚动加载的停止判据（纯函数，便于单测）。
 *
 * 三重停止条件：
 *   1. 捕获批次数 ≥ 目标页数（limit 已吃满）
 *   2. 连续 3 轮无新增批次（列表已到底，提前收手）
 *   3. 轮数硬上限（防死循环护栏）
 */
export function shouldScrollListTimeline(params: {
  capturedBatches: number;
  targetBatches: number;
  stagnantRounds: number;
  round: number;
  maxRounds: number;
}): boolean {
  if (params.capturedBatches >= params.targetBatches) return false;
  if (params.stagnantRounds >= 3) return false;
  if (params.round > params.maxRounds) return false;
  return true;
}

const RESERVED_X_PROFILE_PATHS = new Set([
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

/**
 * 后端博主目标校验与归一化：拦截单推 URL / 列表 URL，提取主页 URL 中的纯 handle。
 */
export function parseUserTarget(input: string): string {
  const s = (input || '').trim();
  if (!s || s === '@') {
    throw new Error('请提供有效的博主用户名（如 @username）或博主主页链接。');
  }
  if (/\/status(?:es)?\/\d{5,}/i.test(s)) {
    throw new Error(
      `检测到单篇推文链接 '${s}'，博主追踪仅用于拉取博主主页；抓取单篇推文请改用 --view "${s}" 或切至「全网搜索」入口。`
    );
  }
  if (/\/i\/lists\/\d{5,}/i.test(s)) {
    throw new Error(
      `检测到 X 列表链接 '${s}'，请改用 --x-list "${s}" 或切至「X 列表」入口。`
    );
  }
  if (/^https?:\/\//i.test(s)) {
    const m = s.match(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,30})(?:[/?#].*)?$/i);
    if (!m || RESERVED_X_PROFILE_PATHS.has(m[1].toLowerCase())) {
      throw new Error(`无效的博主用户名或主页链接：'${s}'。`);
    }
    return m[1];
  }
  return s.replace(/^@/, '').trim();
}

/**
 * 后端 X 列表目标校验与 ID 解析：拦截单推 URL 并给出 --view 指引。
 */
export function parseListTarget(listIdOrUrl: string): string {
  const s = (listIdOrUrl || '').trim();
  if (!s) {
    throw new Error('请提供有效的 X 列表 ID 或列表链接（如 https://x.com/i/lists/123456）。');
  }
  if (/\/status(?:es)?\/\d{5,}/i.test(s)) {
    throw new Error(
      `检测到单篇推文链接 '${s}'，X 列表入口无法抓取单篇推文；请改用 --view "${s}" 或切至「全网搜索」入口。`
    );
  }
  const m = s.match(/\/lists\/(\d{5,})/i) || s.match(/^(\d{5,})$/);
  if (!m) {
    throw new Error(`无效的列表 ID 或 URL：'${s}'，请输入 https://x.com/i/lists/... 或纯数字 List ID。`);
  }
  return m[1];
}

/**
 * 按生效内容类型决定博主追踪目标页：
 * 仅抓专栏文章（article）时直连 /{handle}/articles，避免在大量普通短推中捞针；
 * 含 note / short 时访问 /{handle} 主页。
 */
export function resolveUserTimelineUrl(
  cleanUser: string,
  contentTypes: readonly TweetContentType[]
): string {
  if (contentTypes.length === 1 && contentTypes[0] === 'article') {
    return `https://x.com/${cleanUser}/articles`;
  }
  return `https://x.com/${cleanUser}`;
}

/**
 * 识别博主主页 / 专栏页 DOM 中的账号异常或空态提示，用于 5 秒内早停。
 */
export function detectUserProfileStatusText(
  bodyText: string
): 'not_found' | 'suspended' | 'empty_articles' | null {
  const text = (bodyText || '').trim();
  if (!text) return null;
  if (
    /this account doesn[’']t exist|account doesn[’']t exist|hmm\.\.\.this page doesn[’']t exist|该账号不存在|此账号不存在/i.test(
      text
    )
  ) {
    return 'not_found';
  }
  if (/account suspended|账号已被冻结|此账号已被冻结/i.test(text)) {
    return 'suspended';
  }
  if (/hasn[’']t written any articles|no articles yet|还没有发布任何文章|暂无文章/i.test(text)) {
    return 'empty_articles';
  }
  return null;
}

/**
 * 识别 X 搜索页 DOM 中的「无结果」提示文案，用于 3~6 秒内早停。
 */
export function detectSearchEmptyDomText(bodyText: string): boolean {
  const text = (bodyText || '').trim();
  if (!text) return false;
  return /no results for|try searching for something else|没有找到|找不到与|换个关键词试试/i.test(
    text
  );
}

/**
 * 博主主页 / 专栏页滚动翻页的停止判据：
 *   1. 已捕获符合条件的去重条数 ≥ limit
 *   2. 连续 2 轮滚动无新增条数（已触底）
 *   3. 达到最大轮数硬上限
 */
export function shouldContinueUserScroll(params: {
  capturedCount: number;
  limit: number;
  stagnantRounds: number;
  round: number;
  maxRounds: number;
}): boolean {
  if (params.capturedCount >= params.limit) return false;
  if (params.stagnantRounds >= 2) return false;
  if (params.round > params.maxRounds) return false;
  return true;
}
