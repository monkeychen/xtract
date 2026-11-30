/**
 * IPC channel names shared between Electron Main process and Preload/Renderer.
 */
export const IPC_CHANNELS = {
  // Auth & Session
  AUTH_CHECK: 'auth:check',

  // Configuration
  CONFIG_GET: 'config:get',
  CONFIG_UPDATE: 'config:update',

  // Trends & Digest
  TRENDS_FETCH: 'trends:fetch',
  TRENDS_DIGEST: 'trends:digest',
  DIGEST_DAILY: 'digest:daily',

  // Tweets & Timeline
  TWEETS_FETCH_FOLLOWING: 'tweets:fetch-following',
  TWEETS_FETCH_RECOMMENDED: 'tweets:fetch-recommended',
  TWEETS_FETCH_USER: 'tweets:fetch-user',
  TWEETS_FETCH_LIST: 'tweets:fetch-list',
  TWEETS_SEARCH: 'tweets:search',
  TWEETS_LIST: 'tweets:list',
  TWEETS_COUNT: 'tweets:count',
  TWEETS_VIEW: 'tweets:view',
  TWEETS_DELETE: 'tweets:delete',
  TWEETS_EXPORT: 'tweets:export',
  TWEETS_BATCH_EXPORT: 'tweets:batch-export',
  TWEETS_SET_BOOKMARK: 'tweets:set-bookmark',

  AUTH_IMPORT_FROM_BROWSER: 'auth:import-from-browser',

  // CLI Shortcut
  CLI_CREATE_SHORTCUT: 'cli:create-shortcut',

  // Lists Management
  LISTS_GET_USER_LISTS: 'lists:get-user-lists',
  LISTS_SAVE_USER_LIST: 'lists:save-user-list',
  LISTS_FETCH_ONLINE: 'lists:fetch-online',

  // Window Controls
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',

  // Shell & Native OS Integration
  SHELL_OPEN_EXTERNAL: 'shell:open-external',
  SHELL_SHOW_ITEM_IN_FOLDER: 'shell:show-item-in-folder',
  SHELL_OPEN_PATH: 'shell:open-path',
  DIALOG_SELECT_DIRECTORY: 'dialog:select-directory',

  // Video Download & Local Media Status
  VIDEO_DOWNLOAD: 'video:download',
  VIDEO_DOWNLOAD_CANCEL: 'video:download-cancel',
  VIDEO_STATUS: 'video:status',

  // Real-time Event Streaming (Main -> Renderer)
  STREAM_EVENT: 'stream:event',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
