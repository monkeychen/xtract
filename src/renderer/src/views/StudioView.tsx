import React, { useCallback, useEffect, useState } from 'react';
import { useStudioData } from './studio/useStudioData.js';
import { StudioDataSourceBar } from './studio/StudioDataSourceBar.js';
import { TweetListPane } from './studio/TweetListPane.js';
import { TweetDetailPane } from './studio/TweetDetailPane.js';
import { BatchActionBar, BatchDeleteDialog, BatchExportDialog, DeleteDialog } from './studio/BatchActions.js';
import { ImageLightbox } from './studio/ImageLightbox.js';
import {
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_STORAGE_KEY,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  clampSidebarWidth,
} from './studio/logic.js';

interface StudioViewProps {
  initialSearchQuery?: string;
  jumpAction?: import('../types.js').StudioJumpAction | null;
  isBookmarksView?: boolean;
  onExitBookmarksView?: () => void;
  onBookmarkedCountChange?: (count: number) => void;
}

/**
 * XTRACT 情报工作台（Master-Detail 双栏视窗）。
 *
 * 本组件只负责布局：所有状态与业务编排由 useStudioData 提供，
 * 展示逻辑拆分为 views/studio/ 下的独立模块。
 */
export const StudioView: React.FC<StudioViewProps> = ({
  initialSearchQuery,
  jumpAction,
  isBookmarksView = false,
  onExitBookmarksView,
  onBookmarkedCountChange,
}) => {
  const {
    dataSource, crawlLimit, crawlProgress, customListId, isLoading, isSyncingLists,
    minLikes, sortBy, contentTypeFilter, openMenu, searchQuery, selectedList, streamFilter, totalDbCount, userHandle, userLists,
    tweets, filteredTweets, selectedTweet, exportPath, isDetailLoading, checkedIds, allChecked, bookmarkedSelectedCount,
    deleteConfirmOpen, batchDeleteConfirmOpen, batchExportDialogOpen, exportMode, exportTargetDir,
    autoDownloadVideos, isExporting, exportProgress, previewImage, setPreviewImage, toastMessage,
    showToast, handleSyncOnlineLists, loadLocalTweets, handleSwitchDataSource, handleCrawl,
    handleSearchChange, handleUserChange, handleStreamFilterChange, handleSelectTweet,
    handleLoadMore, toggleCheck, handleToggleSelectAll, handleDeleteSingle, handleBatchDelete,
    handleToggleBookmark, handleBatchBookmark,
    handleOpenBatchExportDialog, handleExportModeChange, handleSelectExportDir, handleConfirmBatchExport,
    handleRevealInFinder, handleOpenInX, handleForceRefreshTweet,
    setCrawlLimit, setMinLikes, handleSortByChange, handleContentTypeFilterChange, setOpenMenu, setSelectedList, setCustomListId,
    setDeleteConfirmOpen, setBatchDeleteConfirmOpen, setBatchExportDialogOpen, setCheckedIds,
  } = useStudioData({
    initialSearchQuery,
    jumpAction,
    isBookmarksView,
    onExitBookmarksView,
    onBookmarkedCountChange,
  });

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (saved) {
        return clampSidebarWidth(Number(saved));
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SIDEBAR_WIDTH;
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  const effectiveSidebarWidth = clampSidebarWidth(sidebarWidth, viewportWidth);

  const persistSidebarWidth = useCallback((width: number) => {
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(width));
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === '\\') {
        e.preventDefault();
        toggleSidebarCollapsed();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleSidebarCollapsed]);

  const handleStartResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = effectiveSidebarWidth;
      let latestWidth = startWidth;

      setIsResizingSidebar(true);
      document.body.classList.add('resizing-sidebar');

      const onMove = (ev: PointerEvent) => {
        latestWidth = clampSidebarWidth(startWidth + (ev.clientX - startX), window.innerWidth);
        setSidebarWidth(latestWidth);
      };

      const onEnd = () => {
        setIsResizingSidebar(false);
        document.body.classList.remove('resizing-sidebar');
        persistSidebarWidth(latestWidth);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    },
    [effectiveSidebarWidth, persistSidebarWidth]
  );

  const handleResetSidebarWidth = useCallback(() => {
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    persistSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
  }, [persistSidebarWidth]);

  const handleResizerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      let next: number | null = null;
      if (e.key === 'ArrowLeft') next = clampSidebarWidth(effectiveSidebarWidth - 16, viewportWidth);
      else if (e.key === 'ArrowRight') next = clampSidebarWidth(effectiveSidebarWidth + 16, viewportWidth);
      else if (e.key === 'Home') next = MIN_SIDEBAR_WIDTH;
      else if (e.key === 'End') next = clampSidebarWidth(MAX_SIDEBAR_WIDTH, viewportWidth);
      else if (e.key === 'Enter') next = DEFAULT_SIDEBAR_WIDTH;

      if (next !== null) {
        e.preventDefault();
        setSidebarWidth(next);
        persistSidebarWidth(next);
      }
    },
    [effectiveSidebarWidth, viewportWidth, persistSidebarWidth]
  );

  return (
    <main id="view-studio" className="view-container active">
      {/* Toast Notification：置顶于 Masthead 中央留白区，不遮挡下方工具栏与操作按钮 */}
      {toastMessage && (
        <div
          id="toast-message"
          role="status"
          style={{
            position: 'fixed',
            top: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            maxWidth: 'min(640px, calc(100vw - 440px))',
            background: 'var(--ink)',
            color: 'var(--paper)',
            padding: '9px 16px',
            borderRadius: '6px',
            fontSize: '12.5px',
            lineHeight: 1.45,
            zIndex: 1000,
            boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
            whiteSpace: 'pre-line',
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        >
          {toastMessage}
        </div>
      )}

      {/* 顶栏：单行一体化智能工具条 (54px) */}
      <StudioDataSourceBar
        dataSource={dataSource}
        crawlLimit={crawlLimit}
        crawlProgress={crawlProgress}
        customListId={customListId}
        isLoading={isLoading}
        isSyncingLists={isSyncingLists}
        minLikes={minLikes}
        openMenu={openMenu}
        searchQuery={searchQuery}
        selectedList={selectedList}
        streamFilter={streamFilter}
        userHandle={userHandle}
        userLists={userLists}
        onSwitchSource={handleSwitchDataSource}
        onCrawl={handleCrawl}
        onSyncOnlineLists={handleSyncOnlineLists}
        onSearchChange={handleSearchChange}
        onUserChange={handleUserChange}
        onStreamFilterChange={handleStreamFilterChange}
        onCrawlLimitChange={setCrawlLimit}
        onMinLikesChange={setMinLikes}
        onOpenMenuChange={setOpenMenu}
        onSelectedListChange={(val) => { setSelectedList(val); if (val !== 'custom') loadLocalTweets(50, 'lists', false, undefined, undefined, val); }}
        onCustomListIdChange={(val) => { setCustomListId(val); const m = val.match(/(\d{5,})/); if (m) loadLocalTweets(50, 'lists', false, undefined, undefined, m[1]); }}
        onReloadSearch={(q) => loadLocalTweets(50, 'search', false, q)}
        onReloadUser={(h) => loadLocalTweets(50, 'user', false, undefined, h)}
        onReloadList={(cleanId) => loadLocalTweets(50, 'lists', false, undefined, undefined, cleanId)}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebarCollapsed}
      />

      {/* Master-Detail 双栏工作台（支持拖拽调宽与一键隐藏进入沉浸阅读） */}
      <div
        className={`studio-layout ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}
        style={
          sidebarCollapsed
            ? undefined
            : ({ '--sidebar-width': `${effectiveSidebarWidth}px` } as React.CSSProperties)
        }
      >
        {!sidebarCollapsed && (
          <>
            <TweetListPane
              tweets={tweets}
              filteredTweets={filteredTweets}
              totalDbCount={totalDbCount}
              selectedTweet={selectedTweet}
              checkedIds={checkedIds}
              allChecked={allChecked}
              dataSource={dataSource}
              streamFilter={streamFilter}
              searchQuery={searchQuery}
              userHandle={userHandle}
              sortBy={sortBy}
              contentTypeFilter={contentTypeFilter}
              isLoading={isLoading}
              crawlProgress={crawlProgress}
              onSortByChange={handleSortByChange}
              onContentTypeFilterChange={handleContentTypeFilterChange}
              onSelectTweet={handleSelectTweet}
              onToggleBookmark={handleToggleBookmark}
              onToggleCheck={toggleCheck}
              onToggleSelectAll={handleToggleSelectAll}
              onLoadMore={handleLoadMore}
              onCrawl={handleCrawl}
            />
            <div
              id="sidebar-resizer"
              className={`studio-sidebar-resizer ${isResizingSidebar ? 'dragging' : ''}`}
              role="separator"
              aria-orientation="vertical"
              aria-label="调整左侧文章列表宽度"
              aria-valuemin={MIN_SIDEBAR_WIDTH}
              aria-valuemax={clampSidebarWidth(MAX_SIDEBAR_WIDTH, viewportWidth)}
              aria-valuenow={effectiveSidebarWidth}
              tabIndex={0}
              title="拖拽调整侧栏宽度，双击复位默认宽度"
              onPointerDown={handleStartResize}
              onDoubleClick={handleResetSidebarWidth}
              onKeyDown={handleResizerKeyDown}
            />
          </>
        )}

        {/* 右栏：自包含研读卡片 (Detail §2.2 & §2.4) */}
        <TweetDetailPane
          selectedTweet={selectedTweet}
          isDetailLoading={isDetailLoading}
          exportPath={exportPath || ''}
          immersive={sidebarCollapsed}
          onOpenInX={handleOpenInX}
          onRevealInFinder={handleRevealInFinder}
          onForceRefresh={handleForceRefreshTweet}
          onToggleBookmark={handleToggleBookmark}
          onRequestDelete={() => setDeleteConfirmOpen(true)}
          onPreviewImage={setPreviewImage}
          onToast={showToast}
        />
      </div>

      {/* 底部浮动批量条 (§7.7) */}
      {checkedIds.size > 0 && (
        <BatchActionBar
          selectedCount={checkedIds.size}
          isBookmarksView={dataSource === 'bookmarks'}
          onBatchBookmark={() => handleBatchBookmark(true)}
          onBatchUnbookmark={() => handleBatchBookmark(false)}
          onExport={handleOpenBatchExportDialog}
          onRequestDelete={() => setBatchDeleteConfirmOpen(true)}
          onClearSelection={() => setCheckedIds(new Set())}
        />
      )}

      {/* 批量导出 Markdown 配置弹窗 (v0.1.5) */}
      {batchExportDialogOpen && (
        <BatchExportDialog
          selectedCount={checkedIds.size}
          mode={exportMode}
          targetDir={exportTargetDir}
          autoDownloadVideos={autoDownloadVideos}
          isExporting={isExporting}
          progress={exportProgress}
          onModeChange={handleExportModeChange}
          onSelectDir={handleSelectExportDir}
          onCancel={() => setBatchExportDialogOpen(false)}
          onConfirm={handleConfirmBatchExport}
        />
      )}

      {/* 批量删除确认对话框 */}
      {batchDeleteConfirmOpen && (
        <BatchDeleteDialog
          selectedCount={checkedIds.size}
          bookmarkedSelectedCount={bookmarkedSelectedCount}
          onCancel={() => setBatchDeleteConfirmOpen(false)}
          onConfirm={handleBatchDelete}
        />
      )}

      {/* 删除确认对话框 */}
      {deleteConfirmOpen && (
        <DeleteDialog
          isBookmarked={Boolean(selectedTweet?.is_bookmarked)}
          onCancel={() => setDeleteConfirmOpen(false)}
          onConfirm={handleDeleteSingle}
        />
      )}

      {/* 图片放大预览灯箱 (Lightbox Modal) */}
      {previewImage && <ImageLightbox imageUrl={previewImage} onClose={() => setPreviewImage(null)} onToast={showToast} />}
    </main>
  );
};
