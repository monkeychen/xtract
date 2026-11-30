import React from 'react';
import type { ActiveTab } from '../types.js';

interface MastheadProps {
  activeTab?: ActiveTab;
  onSelectTab?: (tab: ActiveTab) => void;
  onOpenSettings: () => void;
  isBookmarksView?: boolean;
  bookmarkedCount?: number;
  onToggleBookmarks?: () => void;
  xAuthStatus?: { isValid: boolean; info?: string; screenName?: string };
  proxyStatus?: string;
}

export const Masthead: React.FC<MastheadProps> = ({
  onOpenSettings,
  isBookmarksView = false,
  bookmarkedCount = 0,
  onToggleBookmarks,
}) => {
  return (
    <header className="masthead">
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
          <span className="serif-title" style={{ fontSize: '22px', letterSpacing: '0.04em' }}>
            XTRACT
          </span>
          <span style={{ fontSize: '13px', color: 'var(--ink-soft)', fontWeight: 600 }}>
            情报工作台
          </span>
        </div>
      </div>

      {/* 右侧全局入口：设置 + 收藏（收藏紧邻设置右侧） */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <button id="btn-masthead-settings" className="secondary-button" onClick={onOpenSettings}>
          <span>⚙️ 设置</span>
        </button>
        {onToggleBookmarks && (
          <button
            id="btn-masthead-bookmarks"
            type="button"
            className={`secondary-button btn-bookmarks ${isBookmarksView ? 'active' : ''}`}
            aria-pressed={isBookmarksView}
            onClick={onToggleBookmarks}
            title={isBookmarksView ? '点击返回常规情报视图' : '查看所有已收藏文章'}
          >
            <span className="btn-bookmarks-star">
              {isBookmarksView || bookmarkedCount > 0 ? '★' : '☆'}
            </span>
            <span>收藏</span>
            {bookmarkedCount > 0 && (
              <span id="masthead-bookmark-count" className="bookmark-count-badge">
                {bookmarkedCount}
              </span>
            )}
          </button>
        )}
      </div>
    </header>
  );
};
