import path from 'node:path';
import {
  ALL_TWEET_CONTENT_TYPES,
  type BatchExportMode,
  type TweetContentType,
  type TweetSortBy,
} from '../types.js';
import { parseContentTypes } from '../client/parser.js';

/**
 * CLI / GUI 模式判定的纯函数
 *
 * 存在的原因：Electron 打包前后 argv 结构不同，用「数组长度」判断在开发态
 * 恰好正确、打包后必然失效——dmg 用户根本进不了 CLI。
 */

export interface ArgvContext {
  /** 是否运行在 Electron 运行时内（GUI 与打包后的 CLI 都满足） */
  isElectron: boolean;
  /** Electron 开发态为 true；打包后为 undefined。可据此判断 argv 是否含脚本路径 */
  isDefaultApp: boolean;
}

/** macOS 从 Finder / Dock 启动时会注入的进程序列号参数，必须忽略 */
function isNoiseArg(arg: string): boolean {
  return arg === '--' || arg.startsWith('-psn_');
}

/**
 * Electron/Chromium 运行时调试开关：属于浏览器内核而非用户命令。
 * 若不忽略，CDP 调试（--remote-debugging-port）与 Playwright Electron 驱动
 * （--remote-debugging-pipe / --inspect*）会把应用拽进 CLI 模式，
 * 随即以 unknown option 报错退出，GUI 完全无法启动。
 */
function isChromiumSwitch(arg: string): boolean {
  return (
    arg.startsWith('--remote-debugging') ||
    arg.startsWith('--remote-allow-origins') ||
    arg.startsWith('--inspect') ||
    arg === '--no-sandbox' ||
    arg === '--disable-gpu' ||
    arg === '--disable-dev-shm-usage' ||
    arg.startsWith('--user-data-dir') ||
    arg.startsWith('--enable-logging') ||
    arg.startsWith('--force-color-profile')
  );
}

/**
 * 从 process.argv 中提取用户实际传入的参数。
 *
 * 三种运行形态的 argv 布局：
 *   纯 Node  (tsx src/main/index.ts --list)  : [node, script, --list]      → 偏移 2
 *   Electron 开发态 (electron index.js --list): [electron, index.js, --list] → 偏移 2
 *   Electron 打包态 (Xtract --list)           : [Xtract, --list]            → 偏移 1
 *
 * Electron 官方约定：打包后 `process.defaultApp` 为 undefined，
 * 开发态（以 `electron <script>` 启动）为 true，可据此可靠区分。
 */
export function resolveUserArgs(argv: string[], ctx: ArgvContext): string[] {
  const hasScriptSlot = !ctx.isElectron || ctx.isDefaultApp;
  const userArgs = hasScriptSlot ? argv.slice(2) : argv.slice(1);
  return userArgs.filter((a) => !isNoiseArg(a) && !isChromiumSwitch(a));
}

/**
 * 由解析出的用户参数判断应进入 CLI 还是 GUI。
 * 规则：除噪声参数外只要有任何一个实参，就是 CLI 模式。
 */
export function isCliMode(argv: string[], ctx: ArgvContext): boolean {
  return resolveUserArgs(argv, ctx).length > 0;
}

/**
 * 清洗批量 ID/URL 入参（--delete / --export-ids 的多值形式）：
 * 支持逗号分隔、完整推文 URL 与混合输入；优先提取 `/status/<id>` 后的推文 ID，
 * 避免用户名中含 5 位以上数字（如 `bobolv235824`）被误匹配；
 * 去重并保持首次出现顺序，丢弃无 ID 的噪声参数。
 */
export function normalizeTweetIdInputs(inputs: string[] | undefined): string[] {
  const ids: string[] = [];
  for (const raw of inputs ?? []) {
    for (const piece of raw.split(',')) {
      const trimmed = piece.trim();
      const id =
        trimmed.match(/\/status(?:es)?\/(\d{5,})/i)?.[1] ?? trimmed.match(/\d{5,}/)?.[0];
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

/** 从当前运行时读取版本号，优先级：Electron 应用版本 → package.json */
export function resolveVersion(readAppVersion: () => string | null, readPkgVersion: () => string | null): string {
  try {
    const v = readAppVersion();
    if (v && v.trim()) return v.trim();
  } catch {
    /* 非 Electron 运行时，继续回退 */
  }
  try {
    const v = readPkgVersion();
    if (v && v.trim()) return v.trim();
  } catch {
    /* 读取失败 */
  }
  return '0.0.0';
}

/**
 * 解析 CLI 内容类型覆盖参数，优先级：--content-types > --all-tweets > undefined（沿用配置）。
 * 若 --content-types 包含非法枚举或为空，直接抛错。
 */
export function resolveCliContentTypes(options: {
  contentTypes?: string;
  allTweets?: boolean;
}): TweetContentType[] | undefined {
  if (options.contentTypes !== undefined) {
    return parseContentTypes(options.contentTypes, { strict: true });
  }
  if (options.allTweets) {
    return [...ALL_TWEET_CONTENT_TYPES];
  }
  return undefined;
}

/**
 * 解析 CLI 视频下载开关，优先级：--download-videos / --no-download-videos > AUTO_DOWNLOAD_VIDEOS 配置 > false。
 */
export function resolveCliDownloadVideos(options: {
  downloadVideos?: boolean;
  configDefault: boolean;
}): boolean {
  if (options.downloadVideos !== undefined) {
    return Boolean(options.downloadVideos);
  }
  return Boolean(options.configDefault);
}

/** 校验并解析正整数 CLI 参数（必须为 >= 1 的纯整数） */
export function parsePositiveInt(
  raw: string | undefined,
  flagName: string,
  fallback: number
): number {
  if (raw === undefined) return fallback;
  const trimmed = String(raw).trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`参数 ${flagName} 必须为正整数（收到: "${raw}"）。`);
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`参数 ${flagName} 必须为正整数（收到: "${raw}"）。`);
  }
  return value;
}

/** 校验并解析非负整数 CLI 参数（必须为 >= 0 的纯整数） */
export function parseNonNegativeInt(
  raw: string | undefined,
  flagName: string,
  fallback: number
): number {
  if (raw === undefined) return fallback;
  const trimmed = String(raw).trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`参数 ${flagName} 必须为非负整数（收到: "${raw}"）。`);
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`参数 ${flagName} 必须为非负整数（收到: "${raw}"）。`);
  }
  return value;
}

/** 校验导出模式枚举：separate | merged */
export function parseExportMode(raw: string | undefined): BatchExportMode {
  if (raw === undefined) return 'separate';
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'separate' || normalized === 'merged') {
    return normalized;
  }
  throw new Error(`参数 --mode 仅支持 separate 或 merged（收到: "${raw}"）。`);
}

/** 校验搜索排序枚举：live | top */
export function parseSearchSort(raw: string | undefined): 'live' | 'top' {
  if (raw === undefined) return 'live';
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'live' || normalized === 'top') {
    return normalized;
  }
  throw new Error(`参数 --sort 仅支持 live 或 top（收到: "${raw}"）。`);
}

const VALID_LIST_SORTS: readonly TweetSortBy[] = [
  'created_at',
  'fetched_at',
  'likes',
  'views',
  'bookmarked_at',
];

/** 校验本地列表排序枚举 */
export function parseListSort(raw: string | undefined, bookmarkedOnly: boolean): TweetSortBy {
  if (raw === undefined) {
    return bookmarkedOnly ? 'bookmarked_at' : 'created_at';
  }
  const normalized = String(raw).trim().toLowerCase() as TweetSortBy;
  if (VALID_LIST_SORTS.includes(normalized)) {
    return normalized;
  }
  throw new Error(
    `参数 --sort 仅支持 ${VALID_LIST_SORTS.join(' | ')}（收到: "${raw}"）。`
  );
}

/**
 * 解析单篇推文导出的目标目录与 Markdown 文件路径：
 * - 未传 outputPath：默认 `{baseOutputDir}/{authorUser}/{tweetId}/index.md`；
 * - outputPath 以 `.md` 结尾（不区分大小写）：视为显式 Markdown 文件路径，媒体落在同级 `images/`、`videos/`；
 * - 其余（无论目录当前是否已存在）：一律视为目录，自动拼接 `{outputPath}/{authorUser}/{tweetId}/index.md`。
 */
export function resolveSingleOutputTarget(
  outputPath: string | undefined,
  baseOutputDir: string,
  authorUser: string,
  tweetId: string
): { bundleDir: string; mdFile: string } {
  if (!outputPath || !outputPath.trim()) {
    const bundleDir = path.resolve(baseOutputDir, authorUser, tweetId);
    return { bundleDir, mdFile: path.join(bundleDir, 'index.md') };
  }
  const trimmed = outputPath.trim();
  const resolved = path.resolve(trimmed);
  if (/\.md$/i.test(trimmed)) {
    return { bundleDir: path.dirname(resolved), mdFile: resolved };
  }
  const bundleDir = path.join(resolved, authorUser, tweetId);
  return { bundleDir, mdFile: path.join(bundleDir, 'index.md') };
}
