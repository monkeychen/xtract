import React from 'react';
import { useStudioData } from './studio/useStudioData.js';
import { StudioDataSourceBar } from './studio/StudioDataSourceBar.js';
import { TweetListPane } from './studio/TweetListPane.js';
import { TweetDetailPane } from './studio/TweetDetailPane.js';
import { BatchActionBar, BatchDeleteDialog, BatchExportDialog, DeleteDialog } from './studio/BatchActions.js';
import { ImageLightbox } from './studio/ImageLightbox.js';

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
      />

      {/* Master-Detail 双栏工作台 */}
      <div className="studio-layout">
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

        {/* 右栏：自包含研读卡片 (Detail §2.2 & §2.4) */}
        <TweetDetailPane
          selectedTweet={selectedTweet}
          isDetailLoading={isDetailLoading}
          exportPath={exportPath || ''}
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
