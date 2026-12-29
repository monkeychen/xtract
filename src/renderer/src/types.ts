import type {
  BatchExportMode,
  BatchExportRequest,
  BatchExportSummary,
  BookmarkUpdateResult,
  Tweet,
  TweetContentType,
  TweetContentTypeFilter,
  TweetVideoItem,
  LocalVideoStatus,
  VideoDownloadResult,
  DeleteFilter,
  DeleteResult,
  XListInfo,
  TweetQueryOptions,
  TweetSortBy,
} from '../../main/types';
import type { StreamEvent, AppConfigView, XtractAPI } from '../../preload/index';

export type {
  BatchExportMode,
  BatchExportRequest,
  BatchExportSummary,
  BookmarkUpdateResult,
  Tweet,
  TweetContentType,
  TweetContentTypeFilter,
  TweetVideoItem,
  LocalVideoStatus,
  VideoDownloadResult,
  DeleteFilter,
  DeleteResult,
  StreamEvent,
  AppConfigView,
  XtractAPI,
  XListInfo,
  TweetQueryOptions,
  TweetSortBy,
};

export interface StudioJumpAction {
  query: string;
  autoFetch?: boolean;
  timestamp: number;
}

// ============================================================================
// ⚠️ 浏览器降级演示数据 (Fallback Demo Datasets)
//
// 下列数据集仅供 `pnpm dev:web`（裸浏览器、未注入 window.xtractAPI）预览界面
// 布局时使用；桌面端真实运行时永远不会读取它们。
//
// 依据工程宪法红线第 3 条「严禁硬编码不存在的假用户或假数据」：
//   - 严禁把它们并入桌面端代码路径；
//   - 严禁在演示模式下静默呈现 —— App.tsx 会在顶部显示醒目的降级提示条；
//   - 新增示例数据时必须保证其显式可辨识为示例，不得伪装成真实情报。
// ============================================================================

export const MOCK_TWEETS: Tweet[] = [
  {
    tweet_id: '18888001',
    author_username: 'karpathy',
    author_name: 'Andrej Karpathy',
    text: 'The transition from pre-training heavy AI models to test-time reasoning compute is fundamentally changing developer ergonomics. We are entering an era of software that self-corrects through recursive loops.',
    created_at: '2026-09-27T08:15:00Z',
    like_count: 14200,
    retweet_count: 3820,
    reply_count: 940,
    view_count: 420000,
    urls: ['https://github.com/karpathy/micrograd', 'https://arxiv.org/abs/2401.00001'],
    media_urls: ['https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&auto=format&fit=crop'],
    is_quote: true,
    quoted_author: 'ylecun',
    quoted_text: 'Test-time compute scaling is a vital complement to architecture search and self-supervised learning.',
  },
  {
    tweet_id: '18888002',
    author_username: 'sama',
    author_name: 'Sam Altman',
    text: 'excited for what comes next. the compute curves look extraordinary, but what matters is how helpful the AI systems become for individual humans doing creative and scientific work.',
    created_at: '2026-09-27T07:42:00Z',
    like_count: 9800,
    retweet_count: 1540,
    reply_count: 1200,
    view_count: 280000,
    urls: ['https://openai.com/index/o3-preview'],
  },
  {
    tweet_id: '18888003',
    author_username: 'swyx',
    author_name: 'swyx',
    text: 'Building personal AI intelligence digests is the #1 way to defeat algorithmic brain rot. High signal-to-noise ratio filters + local Markdown archives will outlive any closed platform.',
    created_at: '2026-09-27T06:10:00Z',
    like_count: 3410,
    retweet_count: 820,
    reply_count: 150,
    view_count: 95000,
    is_retweet: true,
    retweeted_author: 'hwchase17',
    retweeted_text: 'Agents need clean, structured local knowledge bases rather than fragile web sessions.',
    urls: ['https://latent.space'],
    media_urls: ['https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=800&auto=format&fit=crop'],
  },
  {
    tweet_id: '18888004',
    author_username: 'gaborcselle',
    author_name: 'Gabor Cselle',
    text: 'A clean desktop tool with zero API keys required (account session mode) combined with SQLite deduplication is the gold standard for power users. No cloud sync latency.',
    created_at: '2026-09-27T05:30:00Z',
    like_count: 1240,
    retweet_count: 290,
    reply_count: 65,
    view_count: 42000,
    urls: ['https://x.com/gaborcselle/status/18888004'],
  },
];
