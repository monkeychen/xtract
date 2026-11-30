import type {
  BatchExportRequest,
  BatchExportSummary,
  BookmarkUpdateResult,
  StreamEvent,
  AppConfigView,
  XListInfo,
  LocalVideoStatus,
  VideoDownloadResult,
} from '../types';
import type { Tweet, TrendTopic, DeleteFilter, DeleteResult, TweetQueryOptions } from '../types';
import { MOCK_REPORTS, MOCK_TRENDS, MOCK_TWEETS } from '../types';
import { classifyTweet } from '../views/studio/logic';

class ApiService {
  private demoBookmarks = new Map<string, string>();

  private hasNativeApi(): boolean {
    return typeof window !== 'undefined' && Boolean(window.xtractAPI);
  }

  /**
   * 是否处于「浏览器降级演示模式」。
   *
   * 仅当页面在裸浏览器中打开（如 `pnpm dev:web`，未经过 Electron 注入
   * window.xtractAPI）时为 true。此时所有数据来自 types.ts 中的示例数据集，
   * UI 必须显式提示用户当前非真实运行，避免把演示数据误认为真实情报。
   */
  get isFallbackMode(): boolean {
    return !this.hasNativeApi();
  }

  async checkAuth() {
    if (this.hasNativeApi()) {
      return window.xtractAPI.checkAuth();
    }
    return {
      isValid: false,
      info: undefined,
      screenName: undefined,
      proxy: undefined,
    };
  }

  /** 从用户日常浏览器读取既有 X 登录态（macOS 专用）。浏览器降级模式下不可用。 */
  async importFromBrowser() {
    if (this.hasNativeApi()) {
      return window.xtractAPI.importFromBrowser();
    }
    return {
      success: false,
      message: '浏览器降级演示模式下不可用，请使用桌面端。',
    };
  }

  /** 在 ~/bin 创建 xtract 命令入口（仅安装版可用）。浏览器降级模式下不可用。 */
  async createCliShortcut() {
    if (this.hasNativeApi()) {
      return window.xtractAPI.createCliShortcut();
    }
    return {
      ok: false,
      pathFixed: false,
      message: '浏览器降级演示模式下不可用，请使用桌面端。',
    };
  }

  async getConfig(): Promise<AppConfigView> {
    if (this.hasNativeApi()) {
      return window.xtractAPI.getConfig();
    }
    return {
      appVersion: '0.1.6',
      httpProxy: 'http://127.0.0.1:8118',
      llmProvider: 'gemini',
      llmAuthMode: 'api_key',
      llmModel: 'gemini-3.8-flash',
      reasoningEnabled: true,
      reasoningEffort: 'high',
      hasXCredentials: true,
      xAuthTokenMasked: '2a8f••••••••78b9',
      xCt0Masked: 'c901••••••••55aa',
      fetchContentTypes: ['article'],
      onlyLongTweets: true,
      fetchAuthorReplies: false,
      autoDownloadVideos: false,
      storageRoot: '~/Documents/Xtract',
      dataDir: '~/Documents/Xtract/data',
      articlesDir: '~/Documents/Xtract/articles',
      reportsDir: '~/Documents/Xtract/reports',
      configEnvPath: '~/Documents/Xtract/config.env',
    };
  }

  async updateConfig(updates: Record<string, string>) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.updateConfig(updates);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    const current = await this.getConfig();
    const newStorageRoot = updates.XTRACT_STORAGE_ROOT || current.storageRoot;
    const nextContentTypes = updates.FETCH_CONTENT_TYPES
      ? (updates.FETCH_CONTENT_TYPES.split(',')
          .map((s) => s.trim())
          .filter((s) => s === 'article' || s === 'note' || s === 'short') as AppConfigView['fetchContentTypes'])
      : current.fetchContentTypes;
    const effectiveContentTypes = nextContentTypes.length > 0 ? nextContentTypes : (['article'] as AppConfigView['fetchContentTypes']);
    return {
      success: true,
      config: {
        ...current,
        reasoningEnabled: updates.LLM_REASONING_ENABLED !== undefined ? updates.LLM_REASONING_ENABLED !== 'false' : current.reasoningEnabled,
        reasoningEffort: (updates.LLM_REASONING_EFFORT as any) || current.reasoningEffort,
        llmProvider: updates.LLM_PROVIDER || current.llmProvider,
        llmAuthMode: updates.LLM_AUTH_MODE || current.llmAuthMode,
        llmModel: updates.LLM_MODEL || current.llmModel,
        httpProxy: updates.HTTP_PROXY || current.httpProxy,
        fetchContentTypes: effectiveContentTypes,
        onlyLongTweets: !effectiveContentTypes.includes('short'),
        fetchAuthorReplies: updates.FETCH_AUTHOR_REPLIES !== undefined ? updates.FETCH_AUTHOR_REPLIES === 'true' : current.fetchAuthorReplies,
        autoDownloadVideos: updates.AUTO_DOWNLOAD_VIDEOS !== undefined ? updates.AUTO_DOWNLOAD_VIDEOS === 'true' : current.autoDownloadVideos,
        storageRoot: newStorageRoot,
        dataDir: `${newStorageRoot}/data`,
        articlesDir: `${newStorageRoot}/articles`,
        reportsDir: `${newStorageRoot}/reports`,
        configEnvPath: `${newStorageRoot}/config.env`,
      },
    };
  }

  async fetchFollowing(options: { pages?: number; limit?: number } = {}) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.fetchFollowing(options);
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    const target = options.limit || 20;
    return { fetched: target, inserted: Math.min(5, target), skipped: Math.max(0, target - 5) };
  }

  async fetchRecommended(options: { pages?: number; limit?: number } = {}) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.fetchRecommended(options);
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    const target = options.limit || 20;
    return { fetched: target, inserted: Math.min(5, target), skipped: Math.max(0, target - 5) };
  }

  async fetchUser(username: string, options: { limit?: number } = {}) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.fetchUser(username, options);
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    return { fetched: options.limit || 20, inserted: 3, skipped: 17 };
  }

  async fetchList(listId: string, options: { limit?: number } = {}) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.fetchList(listId, options);
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    return { fetched: options.limit || 20, inserted: 4, skipped: 16 };
  }

  async getUserLists(): Promise<XListInfo[]> {
    if (this.hasNativeApi()) {
      return window.xtractAPI.getUserLists();
    }
    return [
      { id: '2100985900734062922', name: 'AI与自媒体', member_count: 6 },
      { id: '1903106960452620743', name: '独立开发者', member_count: 9 },
      { id: '2099841674906333692', name: '素材库', member_count: 51 },
      { id: '1603383227531800576', name: '文学', member_count: 1 },
    ];
  }

  async saveUserList(list: XListInfo) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.saveUserList(list);
    }
    return { success: true, lists: [list] };
  }

  async fetchOnlineLists(): Promise<XListInfo[]> {
    if (this.hasNativeApi()) {
      return window.xtractAPI.fetchOnlineLists();
    }
    return this.getUserLists();
  }

  async getTrends(
    category: string = 'tech',
    options: { top?: number; refresh?: boolean } | number = 10
  ): Promise<TrendTopic[] & { updatedAt?: string; fromCache?: boolean }> {
    const top = typeof options === 'number' ? options : options?.top || 10;
    const refresh = typeof options === 'object' ? Boolean(options.refresh) : false;

    if (this.hasNativeApi()) {
      return (await window.xtractAPI.getTrends(category, top, refresh)) as any;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    const list: any =
      category === 'all'
        ? [...MOCK_TRENDS]
        : MOCK_TRENDS.filter((t) => t.category === category || category === 'tech');
    list.updatedAt = new Date().toISOString();
    list.fromCache = !refresh;
    return list;
  }

  async listTweets(options: TweetQueryOptions = {}): Promise<Tweet[]> {
    if (this.hasNativeApi()) {
      return window.xtractAPI.listTweets(options);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    let result = MOCK_TWEETS.map((t) => ({
      ...t,
      is_bookmarked: this.demoBookmarks.has(t.tweet_id),
      bookmarked_at: this.demoBookmarks.get(t.tweet_id),
    }));
    if (options.bookmarkedOnly) {
      result = result.filter((t) => t.is_bookmarked);
    }
    if (options.user) {
      result = result.filter(
        (t) => t.author_username.toLowerCase() === options.user?.toLowerCase()
      );
    } else if (options.sourceType && options.sourceType !== 'all') {
      if (options.sourceType === 'list') {
        if (options.listId) {
          result = result.filter((t) => (t as any).list_id === options.listId || (t.source_type === 'list' && !(t as any).list_id));
        } else {
          result = result.filter((t) => t.source_type === 'list');
        }
      } else if (options.sourceType !== 'search' || !options.query) {
        result = result.filter((t) => (t.source_type || 'following') === options.sourceType);
      }
    }
    if (options.minLikes) {
      result = result.filter((t) => t.like_count >= (options.minLikes || 0));
    }
    if (options.contentType && options.contentType !== 'all') {
      result = result.filter((t) => {
        const { isArticle, isLong } = classifyTweet(t);
        if (options.contentType === 'article') return isArticle;
        if (options.contentType === 'note') return !isArticle && isLong;
        return !isArticle && !isLong;
      });
    }
    if (options.query) {
      const q = options.query.toLowerCase().trim();
      result = result.filter(
        (t) =>
          t.text.toLowerCase().includes(q) ||
          t.author_username.toLowerCase().includes(q) ||
          t.author_name.toLowerCase().includes(q)
      );
    }
    result.sort((a, b) => {
      if (options.sortBy === 'bookmarked_at') {
        return new Date(b.bookmarked_at || 0).getTime() - new Date(a.bookmarked_at || 0).getTime();
      }
      if (options.sortBy === 'likes') {
        return (b.like_count || 0) - (a.like_count || 0);
      }
      if (options.sortBy === 'views') {
        return (b.view_count || 0) - (a.view_count || 0);
      }
      if (options.sortBy === 'fetched_at') {
        return new Date(b.fetched_at || b.created_at).getTime() - new Date(a.fetched_at || a.created_at).getTime();
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    const offset = options.offset || 0;
    const limit = options.limit || 50;
    return result.slice(offset, offset + limit);
  }

  async countTweets(options: TweetQueryOptions = {}): Promise<number> {
    if (this.hasNativeApi()) {
      return window.xtractAPI.countTweets(options);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    let result = MOCK_TWEETS.map((t) => ({
      ...t,
      is_bookmarked: this.demoBookmarks.has(t.tweet_id),
    }));
    if (options.bookmarkedOnly) {
      result = result.filter((t) => t.is_bookmarked);
    }
    if (options.user) {
      result = result.filter(
        (t) => t.author_username.toLowerCase() === options.user?.toLowerCase()
      );
    } else if (options.sourceType && options.sourceType !== 'all') {
      if (options.sourceType === 'list') {
        if (options.listId) {
          result = result.filter((t) => (t as any).list_id === options.listId || (t.source_type === 'list' && !(t as any).list_id));
        } else {
          result = result.filter((t) => t.source_type === 'list');
        }
      } else if (options.sourceType !== 'search' || !options.query) {
        result = result.filter((t) => (t.source_type || 'following') === options.sourceType);
      }
    }
    if (options.minLikes) {
      result = result.filter((t) => t.like_count >= (options.minLikes || 0));
    }
    if (options.contentType && options.contentType !== 'all') {
      result = result.filter((t) => {
        const { isArticle, isLong } = classifyTweet(t);
        if (options.contentType === 'article') return isArticle;
        if (options.contentType === 'note') return !isArticle && isLong;
        return !isArticle && !isLong;
      });
    }
    if (options.query) {
      const q = options.query.toLowerCase().trim();
      result = result.filter(
        (t) =>
          t.text.toLowerCase().includes(q) ||
          t.author_username.toLowerCase().includes(q) ||
          t.author_name.toLowerCase().includes(q)
      );
    }
    return result.length;
  }

  async viewTweet(
    tweetIdOrUrl: string,
    options?: { exportMd?: boolean; outputPath?: string; forceRefresh?: boolean }
  ): Promise<{ tweet: Tweet; exportPath?: string }> {
    if (this.hasNativeApi()) {
      return window.xtractAPI.viewTweet(tweetIdOrUrl, options);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    const cleanId =
      tweetIdOrUrl.match(/\/status(?:es)?\/(\d{5,})/i)?.[1] ||
      tweetIdOrUrl.match(/\d{5,}/)?.[0] ||
      tweetIdOrUrl;
    const tweet = MOCK_TWEETS.find((t) => t.tweet_id === cleanId) || MOCK_TWEETS[0];
    return {
      tweet,
      exportPath: `articles/${tweet.author_username}/${tweet.tweet_id}/index.md`,
    };
  }

  async openExternal(url: string) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.openExternal(url);
    }
    window.open(url, '_blank');
    return { success: true };
  }

  async showItemInFolder(itemPath: string) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.showItemInFolder(itemPath);
    }
    return { success: true, path: itemPath };
  }

  async openPath(dirPath: string) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.openPath(dirPath);
    }
    return { success: true, path: dirPath };
  }

  async selectDirectory(defaultPath?: string): Promise<string | null> {
    if (this.hasNativeApi() && window.xtractAPI.selectDirectory) {
      return window.xtractAPI.selectDirectory(defaultPath);
    }
    return null;
  }

  async downloadVideo(params: {
    tweetId: string;
    authorUsername: string;
    videoUrl: string;
  }): Promise<VideoDownloadResult> {
    if (this.hasNativeApi() && window.xtractAPI.downloadVideo) {
      return window.xtractAPI.downloadVideo(params);
    }
    return {
      success: false,
      videoUrl: params.videoUrl,
      error: '浏览器降级演示模式下不支持本地下载，请使用桌面端。',
    };
  }

  async cancelVideoDownload(videoUrl: string): Promise<{ canceled: boolean }> {
    if (this.hasNativeApi() && window.xtractAPI.cancelVideoDownload) {
      return window.xtractAPI.cancelVideoDownload(videoUrl);
    }
    return { canceled: false };
  }

  async getVideoStatus(params: {
    tweetId: string;
    authorUsername: string;
    videoUrls: string[];
  }): Promise<Record<string, LocalVideoStatus>> {
    if (this.hasNativeApi() && window.xtractAPI.getVideoStatus) {
      return window.xtractAPI.getVideoStatus(params);
    }
    const res: Record<string, LocalVideoStatus> = {};
    for (const url of params.videoUrls) {
      res[url] = { downloaded: false };
    }
    return res;
  }

  async searchTweets(query: string, options: { searchType?: 'live' | 'top'; limit?: number; minLikes?: number } = {}) {
    if (this.hasNativeApi()) {
      return window.xtractAPI.searchTweets(query, options);
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
    const matched = MOCK_TWEETS.filter(
      (t) =>
        t.text.toLowerCase().includes(query.toLowerCase()) ||
        t.author_username.toLowerCase().includes(query.toLowerCase())
    );
    return { count: matched.length, tweets: matched };
  }

  async deleteTweets(filter: DeleteFilter): Promise<DeleteResult> {
    if (this.hasNativeApi()) {
      return window.xtractAPI.deleteTweets(filter);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    return {
      matchedCount: 1,
      deletedCount: filter.dryRun ? 0 : 1,
      deletedDirs: ['articles/karpathy/18888001'],
      deletedFiles: ['articles/karpathy/18888001/index.md'],
      dryRun: Boolean(filter.dryRun),
    };
  }

  async batchExportTweets(request: BatchExportRequest): Promise<BatchExportSummary> {
    if (this.hasNativeApi() && window.xtractAPI.batchExportTweets) {
      return window.xtractAPI.batchExportTweets(request);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    return {
      mode: request.mode,
      outputPath:
        request.mode === 'merged'
          ? `${request.targetDir}/xtract_export_demo`
          : request.targetDir,
      exportedCount: request.tweetIds.length,
      failed: [],
      downloadedImagesCount: request.tweetIds.length,
      downloadedVideosCount: 0,
    };
  }

  async setTweetsBookmark(tweetIds: string[], bookmarked: boolean): Promise<BookmarkUpdateResult> {
    if (this.hasNativeApi() && window.xtractAPI.setTweetsBookmark) {
      return window.xtractAPI.setTweetsBookmark(tweetIds, bookmarked);
    }
    let updatedCount = 0;
    const now = new Date().toISOString();
    for (const id of tweetIds) {
      if (bookmarked) {
        this.demoBookmarks.set(id, now);
      } else {
        this.demoBookmarks.delete(id);
      }
      updatedCount++;
    }
    return {
      updatedCount,
      bookmarkedCount: this.demoBookmarks.size,
    };
  }

  async generateDailyDigest(options: any, onProgress?: (event: StreamEvent) => void) {
    if (this.hasNativeApi()) {
      const unsubscribe = this.onStreamEvent((event) => {
        onProgress?.(event);
      });
      try {
        const res = await window.xtractAPI.generateDailyDigest(options);
        return res;
      } finally {
        unsubscribe();
      }
    }

    // Standalone mock stream generator for smooth UX preview
    const taskId = 'task-' + Date.now();
    onProgress?.({ taskId, stage: 'init', type: 'status', text: '正在过滤本地 24h 高信噪比推文...', progress: 10 });
    await new Promise((r) => setTimeout(r, 600));

    onProgress?.({ taskId, stage: 'reasoning', type: 'reasoning', text: '正在进行深度长推理与信噪比研判...\n- 识别到核心议题：端侧推理架构与长思维链落地\n- 剔除低质灌水推文 24 篇\n- 提炼代表性博主论点 (@karpathy, @swyx)' });
    await new Promise((r) => setTimeout(r, 1200));

    onProgress?.({ taskId, stage: 'synthesis', type: 'content', text: '# 🗞️ X 每日情报晨报\n\n## 核心热点聚焦\n今日全网核心聚焦于混合推理在开发运维工具中的落地...', progress: 90 });
    await new Promise((r) => setTimeout(r, 800));

    onProgress?.({ taskId, stage: 'done', type: 'status', text: '研报生成完毕！已落盘至 reports/', progress: 100 });
    return { success: true, reportPath: 'reports/2026-09-27.md', content: MOCK_REPORTS[0].markdownContent };
  }

  async generateTrendsDigest(options: any, onProgress?: (event: StreamEvent) => void) {
    if (this.hasNativeApi()) {
      const unsubscribe = this.onStreamEvent((event) => {
        onProgress?.(event);
      });
      try {
        const res = await window.xtractAPI.generateTrendsDigest(options);
        return res;
      } finally {
        unsubscribe();
      }
    }

    const taskId = 'task-trend-' + Date.now();
    onProgress?.({ taskId, stage: 'init', type: 'status', text: '正在抓取全网实时热门趋势榜单...', progress: 15 });
    await new Promise((r) => setTimeout(r, 600));

    onProgress?.({ taskId, stage: 'refine_query', type: 'status', text: '大模型实体提炼：提炼核心检索实体 "Claude 3.7", "DeepSeek V4"...', progress: 35 });
    await new Promise((r) => setTimeout(r, 800));

    onProgress?.({ taskId, stage: 'reasoning', type: 'reasoning', text: '模型 High 思考链启动：\n- 话题 1 (Claude 3.7): 互动量 185.4K，情绪指数偏正面，关键议题集中在测试时计算（Test-time compute）\n- 话题 2 (DeepSeek V4): 开源权重社区适配热烈\n- 正在聚类主要技术分歧点...' });
    await new Promise((r) => setTimeout(r, 1500));

    onProgress?.({ taskId, stage: 'done', type: 'status', text: '趋势深度研报已归档！', progress: 100 });
    return { success: true, reportPath: 'reports/trends_2026-09-27.md', content: MOCK_REPORTS[0].markdownContent };
  }

  onStreamEvent(callback: (event: StreamEvent) => void): () => void {
    if (this.hasNativeApi()) {
      return window.xtractAPI.onStreamEvent(callback);
    }
    return () => {};
  }
}

export const api = new ApiService();
