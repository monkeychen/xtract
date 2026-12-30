import { useState, useEffect, useRef } from 'react';
import type { BatchExportMode, Tweet, TweetContentTypeFilter, TweetSortBy, XListInfo, StudioJumpAction } from '../../types.js';
import { api } from '../../services/api.js';
import {
  buildQueryOptions,
  computePages,
  extractTweetIdFromQuery,
  filterTweetsByKeyword,
  isAllSelected,
  normalizeUserHandleInput,
  reduceStreamEvent,
  resetStudioOverlays,
  validateCrawlTarget,
  validateListTarget,
  type CrawlProgress,
  type DataSource,
} from './logic.js';

export interface UseStudioDataOptions {
  initialSearchQuery?: string;
  jumpAction?: StudioJumpAction | null;
  isBookmarksView?: boolean;
  onExitBookmarksView?: () => void;
  onBookmarkedCountChange?: (count: number) => void;
}

/**
 * 工作台的全部状态与业务编排。
 *
 * 把状态、副作用与全部 handler 收敛到单一 hook 中，
 * 使 StudioView 只承担布局职责。抽出的纯函数见 logic.ts。
 */
export function useStudioData({
  initialSearchQuery = '',
  jumpAction,
  isBookmarksView = false,
  onExitBookmarksView,
  onBookmarkedCountChange,
}: UseStudioDataOptions) {
  const initialSource: DataSource = (jumpAction?.query || initialSearchQuery)
    ? (jumpAction?.query || initialSearchQuery).startsWith('@')
      ? 'user'
      : 'search'
    : 'following';
  const [dataSource, setDataSource] = useState<DataSource>(isBookmarksView ? 'bookmarks' : initialSource);
  const [crawlLimit, setCrawlLimit] = useState<number>(20);
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  // Source-specific inputs (默认均为空，不添加任何关键词/博主过滤)
  const [searchQuery, setSearchQuery] = useState(
    initialSearchQuery && !initialSearchQuery.startsWith('@') ? initialSearchQuery : ''
  );
  const [userHandle, setUserHandle] = useState(() => {
    if (initialSearchQuery && initialSearchQuery.startsWith('@')) {
      return initialSearchQuery.replace(/^@/, '');
    }
    return '';
  });
  const [userLists, setUserLists] = useState<XListInfo[]>([]);
  const [selectedList, setSelectedList] = useState('2100985900734062922');
  const [customListId, setCustomListId] = useState('');
  const [isSyncingLists, setIsSyncingLists] = useState(false);
  const [streamFilter, setStreamFilter] = useState('');

  // Filtering, Sorting & Pagination
  const [minLikes, setMinLikes] = useState<number>(0);
  const [sortBy, setSortBy] = useState<TweetSortBy>(() => {
    try {
      const saved = window.localStorage.getItem('xtract:studio:sortBy');
      if (saved === 'created_at' || saved === 'fetched_at' || saved === 'likes' || saved === 'views') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'created_at';
  });
  const [contentTypeFilter, setContentTypeFilter] = useState<TweetContentTypeFilter>(() => {
    try {
      const saved = window.localStorage.getItem('xtract:studio:contentType');
      if (saved === 'all' || saved === 'article' || saved === 'note' || saved === 'short') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'all';
  });
  const [totalDbCount, setTotalDbCount] = useState<number>(0);

  // Tweet States
  const [tweets, setTweets] = useState<Tweet[]>([]);
  const [selectedTweet, setSelectedTweet] = useState<Tweet | null>(null);
  const [exportPath, setExportPath] = useState<string | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [batchDeleteConfirmOpen, setBatchDeleteConfirmOpen] = useState(false);
  const [batchExportDialogOpen, setBatchExportDialogOpen] = useState(false);
  const [exportMode, setExportMode] = useState<BatchExportMode>(() => {
    try {
      const saved = window.localStorage.getItem('xtract:studio:exportMode');
      if (saved === 'merged' || saved === 'separate') return saved;
    } catch {}
    return 'merged';
  });
  const [exportTargetDir, setExportTargetDir] = useState<string>(() => {
    try {
      return window.localStorage.getItem('xtract:studio:lastExportDir') || '';
    } catch {
      return '';
    }
  });
  const [autoDownloadVideos, setAutoDownloadVideos] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ text: string; percent: number } | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Active Tweet Ref to guard against asynchronous detail race conditions (§3)
  const activeTweetIdRef = useRef<string | null>(null);
  // Bookmarks view transition & regular sort memory (v0.1.6)
  const lastNormalSourceRef = useRef<DataSource>(initialSource);
  const regularSortByRef = useRef<TweetSortBy>(sortBy === 'bookmarked_at' ? 'created_at' : sortBy);
  const prevBookmarksViewRef = useRef<boolean>(isBookmarksView);

  // Live Crawl Progress State
  const [crawlProgress, setCrawlProgress] = useState<CrawlProgress | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string, durationMs = 3000) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const refreshBookmarkedCount = async () => {
    try {
      const count = await api.countTweets({ bookmarkedOnly: true });
      onBookmarkedCountChange?.(count);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refreshBookmarkedCount();
  }, []);

  // Load user lists from local/online
  const loadUserLists = async () => {
    try {
      const lists = await api.getUserLists();
      setUserLists(lists);
      if (lists.length > 0 && (!selectedList || !lists.some((l) => l.id === selectedList))) {
        setSelectedList(lists[0].id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadUserLists();
  }, []);

  const handleSyncOnlineLists = async () => {
    setIsSyncingLists(true);
    showToast('正在从 X 线上同步账号列表...');
    try {
      const lists = await api.fetchOnlineLists();
      setUserLists(lists);
      if (lists.length > 0) {
        setSelectedList(lists[0].id);
        showToast(`已从 X 同步 ${lists.length} 个列表`);
      } else {
        showToast('X 账号暂无自建列表，可直接输入公开列表链接添加');
      }
    } catch (err: any) {
      showToast(`同步列表失败: ${err?.message || String(err)}`);
    } finally {
      setIsSyncingLists(false);
    }
  };

  // Close menus on outside click and handle Escape key for modals
  useEffect(() => {
    const handleDocClick = () => setOpenMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setPreviewImage(null);
        setDeleteConfirmOpen(false);
        setBatchDeleteConfirmOpen(false);
        setBatchExportDialogOpen(false);
      }
    };
    document.addEventListener('click', handleDocClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleDocClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Listen to real IPC streaming progress (§2.3)
  useEffect(() => {
    const unsubscribe = api.onStreamEvent((event) => {
      if (!event) return;
      if (event.stage === 'batch_export') {
        setExportProgress({
          text: event.text || '正在导出...',
          percent: event.progress ?? 50,
        });
        return;
      }
      setCrawlProgress((prev) => reduceStreamEvent(prev, event, dataSource));
      if (event.stage === 'error' || event.stage === 'done') {
        setIsLoading(false);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [dataSource]);

  // Sync initial query on mount (if no explicit jumpAction)
  useEffect(() => {
    if (jumpAction) return;
    if (initialSearchQuery) {
      if (initialSearchQuery.startsWith('@')) {
        const handle = initialSearchQuery.replace(/^@/, '');
        setDataSource('user');
        setUserHandle(handle);
        loadLocalTweets(50, 'user', false, undefined, handle);
      } else {
        setDataSource('search');
        setSearchQuery(initialSearchQuery);
        loadLocalTweets(50, 'search', false, initialSearchQuery);
      }
    } else {
      loadLocalTweets(50, dataSource, false);
    }
  }, [initialSearchQuery]);

  // Load tweets from local DB filtered by active data source
  const loadLocalTweets = async (
    customLimit = 50,
    source = dataSource,
    isAppend = false,
    queryParam?: string,
    userParam?: string,
    listIdParam?: string,
    sortByParam?: TweetSortBy,
    contentTypeParam?: TweetContentTypeFilter
  ) => {
    setIsLoading(true);
    try {
      const { sourceType, bookmarkedOnly, query: q, user: u, listId: lId } = buildQueryOptions(source, {
        streamFilter,
        searchQuery,
        userHandle,
        selectedList,
        customListId,
        queryParam,
        userParam,
        listIdParam,
      });

      const effectiveSortBy = sortByParam ?? sortBy;
      const effectiveContentType = contentTypeParam ?? contentTypeFilter;
      const offset = isAppend ? tweets.length : 0;
      const [data, totalCount] = await Promise.all([
        api.listTweets({
          limit: customLimit,
          offset,
          minLikes,
          sourceType,
          bookmarkedOnly,
          contentType: effectiveContentType,
          query: q,
          user: u,
          listId: lId,
          sortBy: effectiveSortBy,
        }),
        api.countTweets({
          minLikes,
          sourceType,
          bookmarkedOnly,
          contentType: effectiveContentType,
          query: q,
          user: u,
          listId: lId,
        }),
      ]);

      setTotalDbCount(totalCount);

      if (isAppend) {
        setTweets((prev) => [...prev, ...data]);
      } else {
        setTweets(data);
        if (data.length > 0) {
          if (!selectedTweet || !data.some((t) => t.tweet_id === selectedTweet.tweet_id)) {
            handleSelectTweet(data[0]);
          }
        } else {
          setSelectedTweet(null);
          setExportPath(null);
        }
      }
      return data;
    } catch (err: any) {
      console.error('Failed to load local tweets:', err);
      return [];
    } finally {
      setIsLoading(false);
    }
  };

  // 响应 Masthead「★ 收藏」开关：进入/退出独立收藏视图（自动切换与恢复排序方式）
  useEffect(() => {
    if (prevBookmarksViewRef.current === isBookmarksView) return;
    prevBookmarksViewRef.current = isBookmarksView;

    if (isBookmarksView) {
      if (dataSource !== 'bookmarks') {
        lastNormalSourceRef.current = dataSource;
      }
      if (sortBy !== 'bookmarked_at') {
        regularSortByRef.current = sortBy;
      }
      setDataSource('bookmarks');
      setSortBy('bookmarked_at');
      setStreamFilter('');
      setCheckedIds(new Set());
      setDeleteConfirmOpen(false);
      setBatchDeleteConfirmOpen(false);
      setBatchExportDialogOpen(false);
      setPreviewImage(null);
      loadLocalTweets(50, 'bookmarks', false, '', undefined, undefined, 'bookmarked_at');
    } else if (dataSource === 'bookmarks') {
      const targetSource = lastNormalSourceRef.current || 'following';
      const restoredSort = regularSortByRef.current || 'created_at';
      setDataSource(targetSource);
      setSortBy(restoredSort);
      setStreamFilter('');
      setCheckedIds(new Set());
      setDeleteConfirmOpen(false);
      setBatchDeleteConfirmOpen(false);
      setBatchExportDialogOpen(false);
      setPreviewImage(null);
      if (targetSource === 'user') {
        loadLocalTweets(50, 'user', false, undefined, userHandle, undefined, restoredSort);
      } else if (targetSource === 'search') {
        loadLocalTweets(50, 'search', false, searchQuery, undefined, undefined, restoredSort);
      } else if (targetSource === 'lists') {
        const currentListId = selectedList === 'custom' ? customListId : selectedList;
        loadLocalTweets(50, 'lists', false, undefined, undefined, currentListId, restoredSort);
      } else {
        loadLocalTweets(50, targetSource, false, '', undefined, undefined, restoredSort);
      }
    }
  }, [isBookmarksView]);

  // 即时切换数据源并加载对应数据 (§2.1)
  const handleSwitchDataSource = (newSource: DataSource) => {
    const leavingBookmarks = dataSource === 'bookmarks' && newSource !== 'bookmarks';
    const effectiveSort = leavingBookmarks ? (regularSortByRef.current || 'created_at') : sortBy;
    if (newSource !== 'bookmarks') {
      lastNormalSourceRef.current = newSource;
    }
    if (leavingBookmarks) {
      setSortBy(effectiveSort);
      onExitBookmarksView?.();
    }
    setDataSource(newSource);
    setStreamFilter('');
    setCheckedIds(new Set());
    // 切源会换掉 selectedTweet，必须一并关掉悬空浮层：
    // 否则删除确认弹窗仍开着，它确认时作用于的已是新数据源的推文。
    resetStudioOverlays({
      setDeleteConfirmOpen,
      setBatchDeleteConfirmOpen,
      setBatchExportDialogOpen,
      setPreviewImage,
    });
    if (newSource === 'user') {
      loadLocalTweets(50, 'user', false, undefined, userHandle, undefined, effectiveSort);
    } else if (newSource === 'search') {
      loadLocalTweets(50, 'search', false, searchQuery, undefined, undefined, effectiveSort);
    } else if (newSource === 'following') {
      loadLocalTweets(50, 'following', false, '', undefined, undefined, effectiveSort);
    } else if (newSource === 'recommended') {
      loadLocalTweets(50, 'recommended', false, '', undefined, undefined, effectiveSort);
    } else if (newSource === 'bookmarks') {
      loadLocalTweets(50, 'bookmarks', false, '', undefined, undefined, 'bookmarked_at');
    } else {
      const currentListId = selectedList === 'custom' ? customListId : selectedList;
      loadLocalTweets(50, 'lists', false, undefined, undefined, currentListId, effectiveSort);
    }
  };

  // 搜索框防抖联动本地全库查询
  const searchDebounceRef = useRef<any>(null);
  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      loadLocalTweets(50, 'search', false, val);
    }, 250);
  };

  // 博主输入框防抖联动本地全量博主推文查询
  const userDebounceRef = useRef<any>(null);
  const handleUserChange = (val: string) => {
    setUserHandle(val);
    const clean = val.trim().replace(/^@/, '');
    if (userDebounceRef.current) clearTimeout(userDebounceRef.current);
    userDebounceRef.current = setTimeout(() => {
      loadLocalTweets(50, 'user', false, undefined, clean);
    }, 250);
  };

  // 关注流 / 推荐流 / 收藏视图实时过滤输入框联动后端 SQLite 全量查询
  const streamFilterDebounceRef = useRef<any>(null);
  const handleStreamFilterChange = (val: string) => {
    setStreamFilter(val);
    const activeStreamSource: DataSource =
      dataSource === 'bookmarks'
        ? 'bookmarks'
        : dataSource === 'recommended'
        ? 'recommended'
        : 'following';
    if (streamFilterDebounceRef.current) clearTimeout(streamFilterDebounceRef.current);
    streamFilterDebounceRef.current = setTimeout(() => {
      loadLocalTweets(50, activeStreamSource, false, val);
    }, 250);
  };

  const handleSortByChange = (nextSort: TweetSortBy) => {
    setSortBy(nextSort);
    if (nextSort !== 'bookmarked_at') {
      regularSortByRef.current = nextSort;
      try {
        window.localStorage.setItem('xtract:studio:sortBy', nextSort);
      } catch {
        // ignore
      }
    }
    loadLocalTweets(50, dataSource, false, undefined, undefined, undefined, nextSort);
  };

  const handleContentTypeFilterChange = (nextType: TweetContentTypeFilter) => {
    setContentTypeFilter(nextType);
    try {
      window.localStorage.setItem('xtract:studio:contentType', nextType);
    } catch {
      // ignore
    }
    loadLocalTweets(50, dataSource, false, undefined, undefined, undefined, undefined, nextType);
  };

  useEffect(() => {
    loadLocalTweets(50, dataSource, false);
  }, [minLikes]);

  // Select tweet and asynchronously fetch enriched details / Page Bundle
  const handleSelectTweet = async (tweet: Tweet) => {
    activeTweetIdRef.current = tweet.tweet_id;
    setSelectedTweet(tweet);
    const defaultExportPath = `articles/${tweet.author_username || 'tweet'}/${tweet.tweet_id}/index.md`;
    setExportPath(defaultExportPath);
    setIsDetailLoading(true);

    try {
      const res = await api.viewTweet(tweet.tweet_id);
      // 防范异步竞态 (Race Condition)：只有当前聚焦依然是这篇推文时，才更新详情面板
      if (activeTweetIdRef.current === tweet.tweet_id) {
        if (res?.tweet) {
          setSelectedTweet(res.tweet);
        }
        if (res?.exportPath) {
          setExportPath(res.exportPath);
        }
      }
      // 列表缓存始终可用最新数据更新
      if (res?.tweet) {
        setTweets((prev) =>
          prev.map((t) => (t.tweet_id === res.tweet.tweet_id ? res.tweet : t))
        );
      }
    } catch {
      // offline/mock fallback
    } finally {
      // 仅当依然是当前选中的推文时，才关闭详情加载动画
      if (activeTweetIdRef.current === tweet.tweet_id) {
        setIsDetailLoading(false);
      }
    }
  };

  // Crawl Action Handlers with Real-time Progress Tracking (§2.3)
  const handleCrawl = async (source: DataSource, overrideTarget?: string) => {
    setIsLoading(true);

    let title = '正在从 X 官方流实时抓取关注流';
    const effectiveQuery = (overrideTarget !== undefined ? overrideTarget : searchQuery).trim();
    const effectiveUser = (overrideTarget !== undefined ? overrideTarget : userHandle).trim();
    const userGuard = validateCrawlTarget('user', effectiveUser);
    let validatedListId = '';

    if (source === 'search') {
      const guard = validateCrawlTarget('search', effectiveQuery);
      if (!guard.ok) {
        showToast(guard.message, 5000);
        setIsLoading(false);
        return;
      }
      const singleId = extractTweetIdFromQuery(effectiveQuery);
      title = singleId
        ? `正在精准同步推文【${singleId}】`
        : `正在全网实时搜索关键词「${effectiveQuery}」`;
    } else if (source === 'user') {
      if (!userGuard.ok) {
        showToast(userGuard.message, 5000);
        setIsLoading(false);
        return;
      }
      const normalizedHandle = normalizeUserHandleInput(effectiveUser);
      title = `正在抓取博主 @${normalizedHandle} 的推文包`;
    } else if (source === 'recommended') {
      title = '正在从 X 官方流实时抓取推荐流';
    } else if (source === 'lists') {
      const rawListInput = selectedList === 'custom' ? customListId.trim() : selectedList;
      const listGuard = validateListTarget(rawListInput);
      if (!listGuard.ok) {
        showToast(listGuard.message, 5000);
        setIsLoading(false);
        return;
      }
      validatedListId = listGuard.listId;
      title = '正在从 X 列表实时抓取推文';
    }

    setCrawlProgress({
      active: true,
      source,
      title,
      stage: '正在启动真实浏览器嗅探网络流...',
      detail: '安全节流规避风控 · 拦截官方 GraphQL 数据包',
      percent: 25,
    });

    const progressTimer = setTimeout(() => {
      setCrawlProgress((prev) =>
        prev
          ? {
              ...prev,
              stage: '正在解析推文数据包与媒体流...',
              detail: '提取高信噪比互动指标 (赞/转/评) 与正文长链接...',
              percent: 65,
            }
          : null
      );
    }, 600);

    try {
      let fetchedCount = 0;
      let insertedCount = 0;
      let skippedCount = 0;

      if (source === 'following') {
        const pages = computePages(crawlLimit);
        const res = await api.fetchFollowing({ pages, limit: crawlLimit });
        fetchedCount = res.fetched;
        insertedCount = res.inserted;
        skippedCount = res.skipped;
      } else if (source === 'recommended') {
        const pages = computePages(crawlLimit);
        const res = await api.fetchRecommended({ pages, limit: crawlLimit });
        fetchedCount = res.fetched;
        insertedCount = res.inserted;
        skippedCount = res.skipped;
      } else if (source === 'search') {
        const tweetId = extractTweetIdFromQuery(effectiveQuery);
        if (tweetId) {
          showToast(`正在精准同步推文【${tweetId}】完整全文...`);
          const res = await api.viewTweet(effectiveQuery, { forceRefresh: true, exportMd: true });
          fetchedCount = 1;
          insertedCount = 1;
          if (res?.tweet) {
            handleSelectTweet(res.tweet);
          }
        } else {
          const res = await api.searchTweets(effectiveQuery, { limit: crawlLimit, minLikes });
          fetchedCount = res.count;
          insertedCount = res.count;
        }
      } else if (source === 'user') {
        const handle = normalizeUserHandleInput(effectiveUser);
        const res = await api.fetchUser(handle, { limit: crawlLimit });
        fetchedCount = res.fetched;
        insertedCount = res.inserted;
        skippedCount = res.skipped;
      } else if (source === 'lists') {
        const cleanId = validatedListId;

        const res = await api.fetchList(cleanId, { limit: crawlLimit });
        fetchedCount = res.fetched;
        insertedCount = res.inserted;
        skippedCount = res.skipped;

        // Auto-save and sync list info
        await loadUserLists();
        const updatedLists = await api.getUserLists();
        if (!updatedLists.some((l) => l.id === cleanId)) {
          const newList: XListInfo = {
            id: cleanId,
            name: `X 列表 #${cleanId.slice(-4)}`,
          };
          await api.saveUserList(newList);
          await loadUserLists();
        }
        setSelectedList(cleanId);
      }

      clearTimeout(progressTimer);
      setCrawlProgress({
        active: true,
        source,
        title,
        stage: '增量抓取与落库去重完成！',
        detail: `获取 ${fetchedCount} 条推文，新增入库 ${insertedCount} 条，跳过历史去重 ${skippedCount} 条`,
        percent: 100,
        completed: true,
      });

      showToast(
        `抓取完成：新增入库 ${insertedCount} 条推文 (跳过去重 ${skippedCount} 条)`
      );

      // Reload local tweets for current data source and automatically select the first tweet
      let refreshedTweets: Tweet[] = [];
      if (source === 'lists') {
        refreshedTweets = await loadLocalTweets(50, 'lists', false, undefined, undefined, validatedListId);
      } else if (source === 'user') {
        const h = normalizeUserHandleInput(overrideTarget !== undefined ? overrideTarget : userHandle);
        refreshedTweets = await loadLocalTweets(50, 'user', false, undefined, h);
      } else if (source === 'search') {
        refreshedTweets = await loadLocalTweets(50, 'search', false, effectiveQuery);
      } else if (source === 'recommended') {
        refreshedTweets = await loadLocalTweets(50, 'recommended', false);
      } else {
        refreshedTweets = await loadLocalTweets(50, 'following', false);
      }

      if (refreshedTweets && refreshedTweets.length > 0) {
        handleSelectTweet(refreshedTweets[0]);
      }

      setTimeout(() => {
        setCrawlProgress(null);
      }, 3500);
    } catch (err: any) {
      clearTimeout(progressTimer);
      setCrawlProgress({
        active: true,
        source,
        title,
        stage: '抓取失败',
        detail: err?.message || String(err),
        percent: 100,
        error: err?.message || String(err),
      });
      showToast(`抓取失败: ${err?.message || String(err)}`, 5000);
      setTimeout(() => {
        setCrawlProgress(null);
      }, 5000);
    } finally {
      setIsLoading(false);
    }
  };

  // 响应来自全网趋势雷达或其他外部页面的推文跳转下钻动作
  useEffect(() => {
    if (!jumpAction || !jumpAction.query) return;

    const targetQuery = jumpAction.query.trim();
    if (!targetQuery) return;

    if (targetQuery.startsWith('@')) {
      const handle = targetQuery.replace(/^@/, '');
      setDataSource('user');
      setUserHandle(handle);
      (async () => {
        const local = await loadLocalTweets(50, 'user', false, undefined, handle);
        if (jumpAction.autoFetch || local.length === 0) {
          await handleCrawl('user', handle);
        }
      })();
    } else {
      setDataSource('search');
      setSearchQuery(targetQuery);
      (async () => {
        const local = await loadLocalTweets(50, 'search', false, targetQuery);
        if (jumpAction.autoFetch || local.length === 0) {
          await handleCrawl('search', targetQuery);
        }
      })();
    }
  }, [jumpAction?.timestamp]);

  const handleLoadMore = async () => {
    if (isLoading || (totalDbCount > 0 && tweets.length >= totalDbCount)) return;
    const newData = await loadLocalTweets(50, dataSource, true);
    if (newData && newData.length > 0) {
      showToast(`已加载更早的 ${newData.length} 条历史推文`);
    } else {
      showToast('已加载全部推文');
    }
  };

  // Selection & Delete
  const toggleCheck = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = new Set(checkedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCheckedIds(next);
  };

  const handleToggleSelectAll = (checked: boolean) => {
    if (checked) {
      setCheckedIds(new Set(filteredTweets.map((t) => t.tweet_id)));
    } else {
      setCheckedIds(new Set());
    }
  };

  const handleDeleteSingle = async () => {
    if (!selectedTweet) return;
    try {
      await api.deleteTweets({ tweetId: selectedTweet.tweet_id });
      showToast(`✓ 已彻底删除推文 ${selectedTweet.tweet_id}`);
      const nextList = tweets.filter((t) => t.tweet_id !== selectedTweet.tweet_id);
      setTweets(nextList);
      setTotalDbCount((prev) => Math.max(0, prev - 1));
      if (nextList.length > 0) {
        handleSelectTweet(nextList[0]);
      } else {
        setSelectedTweet(null);
        setExportPath(null);
      }
      setDeleteConfirmOpen(false);
      refreshBookmarkedCount();
    } catch (err: any) {
      showToast(`删除失败: ${err?.message || String(err)}`);
    }
  };

  const handleBatchDelete = async () => {
    const ids = Array.from(checkedIds);
    if (ids.length === 0) return;
    try {
      await api.deleteTweets({ tweetIds: ids });
      showToast(`✓ 已彻底级联删除所选 ${ids.length} 篇推文及磁盘文件`);
      const nextList = tweets.filter((t) => !checkedIds.has(t.tweet_id));
      setTweets(nextList);
      setTotalDbCount((prev) => Math.max(0, prev - ids.length));
      setCheckedIds(new Set());
      setBatchDeleteConfirmOpen(false);
      if (nextList.length > 0) {
        handleSelectTweet(nextList[0]);
      } else {
        setSelectedTweet(null);
        setExportPath(null);
      }
      refreshBookmarkedCount();
    } catch (err: any) {
      showToast(`批量删除失败: ${err?.message || String(err)}`);
    }
  };

  const handleToggleBookmark = async (tweet: Tweet) => {
    const nextBookmarked = !tweet.is_bookmarked;
    try {
      const res = await api.setTweetsBookmark([tweet.tweet_id], nextBookmarked);
      onBookmarkedCountChange?.(res.bookmarkedCount);
      const nowIso = nextBookmarked ? new Date().toISOString() : undefined;

      if (dataSource === 'bookmarks' && !nextBookmarked) {
        const nextList = tweets.filter((t) => t.tweet_id !== tweet.tweet_id);
        setTweets(nextList);
        setTotalDbCount((prev) => Math.max(0, prev - 1));
        setCheckedIds((prev) => {
          if (!prev.has(tweet.tweet_id)) return prev;
          const next = new Set(prev);
          next.delete(tweet.tweet_id);
          return next;
        });
        if (selectedTweet?.tweet_id === tweet.tweet_id) {
          if (nextList.length > 0) {
            handleSelectTweet(nextList[0]);
          } else {
            setSelectedTweet(null);
            setExportPath(null);
          }
        }
      } else {
        setTweets((prev) =>
          prev.map((t) =>
            t.tweet_id === tweet.tweet_id
              ? { ...t, is_bookmarked: nextBookmarked, bookmarked_at: nowIso }
              : t
          )
        );
        if (selectedTweet?.tweet_id === tweet.tweet_id) {
          setSelectedTweet((prev) =>
            prev ? { ...prev, is_bookmarked: nextBookmarked, bookmarked_at: nowIso } : prev
          );
        }
      }
      showToast(nextBookmarked ? '★ 已加入收藏' : '已取消收藏');
    } catch (err: any) {
      showToast(`更新收藏失败: ${err?.message || String(err)}`);
    }
  };

  const handleBatchBookmark = async (bookmarked: boolean) => {
    const ids = Array.from(checkedIds);
    if (ids.length === 0) return;
    try {
      const res = await api.setTweetsBookmark(ids, bookmarked);
      onBookmarkedCountChange?.(res.bookmarkedCount);
      const nowIso = bookmarked ? new Date().toISOString() : undefined;

      if (dataSource === 'bookmarks' && !bookmarked) {
        const nextList = tweets.filter((t) => !checkedIds.has(t.tweet_id));
        setTweets(nextList);
        setTotalDbCount((prev) => Math.max(0, prev - ids.length));
        setCheckedIds(new Set());
        if (selectedTweet && checkedIds.has(selectedTweet.tweet_id)) {
          if (nextList.length > 0) {
            handleSelectTweet(nextList[0]);
          } else {
            setSelectedTweet(null);
            setExportPath(null);
          }
        }
      } else {
        setTweets((prev) =>
          prev.map((t) =>
            checkedIds.has(t.tweet_id)
              ? { ...t, is_bookmarked: bookmarked, bookmarked_at: nowIso }
              : t
          )
        );
        if (selectedTweet && checkedIds.has(selectedTweet.tweet_id)) {
          setSelectedTweet((prev) =>
            prev ? { ...prev, is_bookmarked: bookmarked, bookmarked_at: nowIso } : prev
          );
        }
        setCheckedIds(new Set());
      }
      showToast(bookmarked ? `★ 已批量收藏 ${res.updatedCount} 篇文章` : `已取消收藏 ${res.updatedCount} 篇文章`);
    } catch (err: any) {
      showToast(`批量更新收藏失败: ${err?.message || String(err)}`);
    }
  };

  const handleExportModeChange = (nextMode: BatchExportMode) => {
    setExportMode(nextMode);
    try {
      window.localStorage.setItem('xtract:studio:exportMode', nextMode);
    } catch {}
  };

  const handleOpenBatchExportDialog = async () => {
    if (checkedIds.size === 0) return;
    setExportProgress(null);
    setBatchExportDialogOpen(true);
    try {
      const cfg = await api.getConfig();
      setAutoDownloadVideos(Boolean(cfg?.autoDownloadVideos));
    } catch {
      // keep previous state
    }
  };

  const handleSelectExportDir = async (): Promise<string | null> => {
    const picked = await api.selectDirectory(exportTargetDir || undefined);
    if (picked) {
      setExportTargetDir(picked);
      try {
        window.localStorage.setItem('xtract:studio:lastExportDir', picked);
      } catch {}
    }
    return picked;
  };

  // 批量导出至指定位置（v0.1.5）：支持合并为单一目录或按篇独立目录，缺全文自动静默补齐，视频开关随设置
  const handleConfirmBatchExport = async () => {
    const ids = Array.from(checkedIds);
    if (ids.length === 0) return;

    let targetDir = exportTargetDir.trim();
    if (!targetDir) {
      const picked = await handleSelectExportDir();
      if (!picked) return;
      targetDir = picked;
    }

    setIsExporting(true);
    setExportProgress({ text: `正在准备导出 ${ids.length} 篇文章...`, percent: 10 });
    try {
      const res = await api.batchExportTweets({
        tweetIds: ids,
        targetDir,
        mode: exportMode,
      });

      if (res.outputPath) {
        try {
          await api.showItemInFolder(res.outputPath);
        } catch {
          // 定位失败不影响导出结果本身
        }
      }

      const mediaParts: string[] = [];
      if (res.downloadedImagesCount > 0) mediaParts.push(`${res.downloadedImagesCount} 张图`);
      if (res.downloadedVideosCount > 0) mediaParts.push(`${res.downloadedVideosCount} 个视频`);
      const mediaSuffix = mediaParts.length > 0 ? `（含 ${mediaParts.join('、')}）` : '';

      showToast(
        res.failed.length === 0
          ? `已导出 ${res.exportedCount} 篇${exportMode === 'merged' ? '至合并目录' : '至指定目录'}${mediaSuffix}`
          : `已导出 ${res.exportedCount} 篇，${res.failed.length} 篇失败${mediaSuffix}`
      );
      setBatchExportDialogOpen(false);
      if (res.failed.length === 0) {
        setCheckedIds(new Set());
      }
      // 刷新当前列表以同步刚刚静默补齐全文的文章状态
      await loadLocalTweets(50, dataSource, false);
    } catch (err: any) {
      showToast(`批量导出失败: ${err?.message || String(err)}`);
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  const handleRevealInFinder = async () => {
    if (!selectedTweet) return;
    showToast('正在导出并定位本地推文包...');
    try {
      // 1. Ensure page bundle is exported and refreshed
      const res = await api.viewTweet(selectedTweet.tweet_id, { exportMd: true });
      const targetPath =
        res?.exportPath ||
        exportPath ||
        `articles/${selectedTweet.author_username || 'tweet'}/${selectedTweet.tweet_id}/index.md`;
      if (res?.exportPath) {
        setExportPath(res.exportPath);
      }
      // 2. Reveal in OS file manager
      const revealRes = await api.showItemInFolder(targetPath);
      if (revealRes?.success) {
        showToast(`已在系统文件管理器中定位: ${targetPath}`);
      } else {
        showToast(`定位失败: ${revealRes?.error || '本地文件不存在'}`);
      }
    } catch (err: any) {
      showToast(`定位失败: ${err?.message || String(err)}`);
    }
  };

  const handleOpenInX = async () => {
    if (!selectedTweet) return;
    const url = `https://x.com/${selectedTweet.author_username || 'i'}/status/${selectedTweet.tweet_id}`;
    await api.openExternal(url);
  };

  const handleForceRefreshTweet = async () => {
    if (!selectedTweet) return;
    const currentId = selectedTweet.tweet_id;
    activeTweetIdRef.current = currentId;
    setIsDetailLoading(true);
    showToast('正在从 X 官方实时同步该推文完整全文与高清多媒体...');
    try {
      const res = await api.viewTweet(currentId, { forceRefresh: true, exportMd: true });
      if (activeTweetIdRef.current === currentId) {
        if (res?.tweet) {
          setSelectedTweet(res.tweet);
          showToast('✓ 已成功同步 X 线上完整全文与多媒体！');
        }
        if (res?.exportPath) {
          setExportPath(res.exportPath);
        }
      }
      if (res?.tweet) {
        setTweets((prev) =>
          prev.map((t) => (t.tweet_id === res.tweet.tweet_id ? res.tweet : t))
        );
      }
    } catch (err: any) {
      if (activeTweetIdRef.current === currentId) {
        showToast(`同步失败: ${err?.message || String(err)}`);
      }
    } finally {
      if (activeTweetIdRef.current === currentId) {
        setIsDetailLoading(false);
      }
    }
  };

  // Instant In-Memory Filter
  const filteredTweets = filterTweetsByKeyword(tweets, streamFilter);

  const allChecked = isAllSelected(
    filteredTweets.map((t) => t.tweet_id),
    checkedIds
  );

  const bookmarkedSelectedCount = tweets.filter(
    (t) => checkedIds.has(t.tweet_id) && Boolean(t.is_bookmarked)
  ).length;

  // 详情栏的专栏/长推文判定（未选中推文时为 null，JSX 内以可选链消费）
  return {
    dataSource, crawlLimit, openMenu, searchQuery, userHandle, userLists, selectedList,
    customListId, isSyncingLists, streamFilter, minLikes, sortBy, contentTypeFilter, totalDbCount, tweets, selectedTweet,
    exportPath, isDetailLoading, checkedIds, isLoading, deleteConfirmOpen, batchDeleteConfirmOpen,
    batchExportDialogOpen, exportMode, exportTargetDir, autoDownloadVideos, isExporting, exportProgress,
    previewImage, setPreviewImage, toastMessage, crawlProgress, bookmarkedSelectedCount,
    setCrawlLimit, setMinLikes, handleSortByChange, handleContentTypeFilterChange, setOpenMenu, setSelectedList, setCustomListId,
    setDeleteConfirmOpen, setBatchDeleteConfirmOpen, setBatchExportDialogOpen, setCheckedIds,
    filteredTweets, allChecked,
    showToast, loadUserLists, handleSyncOnlineLists, loadLocalTweets, handleSwitchDataSource,
    handleSearchChange, handleUserChange, handleStreamFilterChange, handleSelectTweet,
    handleCrawl, handleLoadMore, toggleCheck, handleToggleSelectAll, handleDeleteSingle,
    handleBatchDelete, handleToggleBookmark, handleBatchBookmark, handleOpenBatchExportDialog,
    handleExportModeChange, handleSelectExportDir, handleConfirmBatchExport, handleRevealInFinder,
    handleOpenInX, handleForceRefreshTweet,
  };
}
