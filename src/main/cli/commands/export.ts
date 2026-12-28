import type { Command } from 'commander';
import {
  normalizeTweetIdInputs,
  parseExportMode,
  parseNonNegativeInt,
  parsePositiveInt,
  resolveCliContentTypes,
} from '../argv.js';
import { matchesContentTypes } from '../../client/parser.js';
import {
  CliHandledExitError,
  emitJsonError,
  emitJsonOk,
  resolveCliBooleanOption,
  type CliDependencies,
} from '../context.js';

export function registerExportCommand(program: Command, deps: CliDependencies): void {
  const cmd = program
    .command('export [ids...]')
    .description('批量导出推文为独立目录或合并单文件 Markdown（支持按 ID 或本地筛选条件）')
    .option('--mode <mode>', '导出形态：separate（按篇独立目录，默认）或 merged（合并单目录）', 'separate')
    .option('-o, --output <dir>', '自定义导出目标目录（默认使用数据目录下的 articles/）')
    .option('--bookmarked', '筛选本地已收藏的推文')
    .option('--user <handle>', '按博主用户名筛选本地推文')
    .option('--query <keyword>', '按关键词筛选本地推文')
    .option('--types <types>', '按内容类型筛选（逗号分隔：article,note,short）')
    .option('--min-likes <n>', '最低点赞门槛筛选')
    .option('--min-retweets <n>', '最低转发门槛筛选')
    .option('-n, --limit <n>', '最多导出篇数（按筛选条件导出时默认 200）')
    .option('--videos', '同步下载视频至导出目录的 videos/（默认不下载）')
    .option('--no-videos', '强制跳过视频下载（覆盖配置）')
    .option('--replies', '导出时包含作者追加回复串（默认不包含）')
    .option('--no-replies', '强制不包含作者追评（覆盖配置）')
    .option('--timeout <seconds>', '缺全文自动补抓超时时间（秒）')
    .option('--json', '以统一 JSON 信封输出至 stdout');

  cmd.action(async (rawIds: string[] = [], opts) => {
    const hasRawIds = Array.isArray(rawIds) && rawIds.length > 0;
    const ids = normalizeTweetIdInputs(rawIds);
    if (hasRawIds && ids.length === 0) {
      throw new Error('未识别到有效的推文 ID 或 URL，请检查参数格式。');
    }

    const hasFilters = Boolean(
      opts.bookmarked ||
        opts.user !== undefined ||
        opts.query !== undefined ||
        opts.types !== undefined ||
        opts.minLikes !== undefined ||
        opts.minRetweets !== undefined ||
        opts.limit !== undefined
    );

    if (ids.length > 0 && hasFilters) {
      throw new Error(
        '按指定 ID 导出与按筛选条件导出不可同时混用，请二选一（例如 `xtract export <id...>` 或 `xtract export --bookmarked`）。'
      );
    }
    if (ids.length === 0 && !hasFilters) {
      throw new Error(
        `请指定要导出的推文 ID/URL，或至少提供一个筛选条件（如 \`${deps.cmdHint} export --bookmarked\` 或 \`${deps.cmdHint} export -n 50\`）。`
      );
    }

    const mode = parseExportMode(opts.mode);
    const limit = parsePositiveInt(opts.limit, '--limit', 200);
    const minLikes = parseNonNegativeInt(opts.minLikes, '--min-likes', 0);
    const minRetweets = parseNonNegativeInt(opts.minRetweets, '--min-retweets', 0);
    const timeout = opts.timeout !== undefined
      ? parsePositiveInt(opts.timeout, '--timeout', 60)
      : undefined;
    const contentTypes = resolveCliContentTypes({ contentTypes: opts.types });
    const downloadVideos = resolveCliBooleanOption(cmd, 'videos', deps.defaultDownloadVideos);
    const fetchAuthorReplies = resolveCliBooleanOption(cmd, 'replies', deps.defaultFetchAuthorReplies);
    const isJson = Boolean(opts.json);
    const targetDir = opts.output ? String(opts.output).trim() : deps.defaultArticlesDir;

    const { storage, pipeline } = deps.createRuntime(timeout);

    let targetIds = ids;
    if (targetIds.length === 0) {
      const bookmarkedOnly = Boolean(opts.bookmarked);
      const singleType = contentTypes && contentTypes.length === 1 ? contentTypes[0] : 'all';
      const queryLimit = contentTypes && contentTypes.length === 2 ? Math.max(limit * 3, 200) : limit;
      let candidates = storage.queryTweets({
        limit: queryLimit,
        minLikes,
        minRetweets,
        user: opts.user ? String(opts.user).replace(/^@/, '').trim() : undefined,
        query: opts.query ? String(opts.query).trim() : undefined,
        contentType: singleType,
        bookmarkedOnly: bookmarkedOnly || undefined,
        sortBy: bookmarkedOnly ? 'bookmarked_at' : 'created_at',
      });
      if (contentTypes && contentTypes.length === 2) {
        candidates = candidates.filter((t) => matchesContentTypes(t, contentTypes)).slice(0, limit);
      }
      targetIds = candidates.map((t) => t.tweet_id);
    }

    if (targetIds.length === 0) {
      const emptyPayload = {
        mode,
        output_path: targetDir,
        exported_count: 0,
        downloaded_images: 0,
        downloaded_videos: 0,
        failed: [],
      };
      if (isJson) {
        emitJsonOk(deps, emptyPayload);
      } else {
        deps.writeStdout('⚠️ 本地库中未检索到符合条件的推文，无需导出。\n');
      }
      return;
    }

    const summary = await pipeline.exportSelectedTweets({
      tweetIds: targetIds,
      targetDir,
      mode,
      downloadVideos,
      fetchAuthorReplies,
      timeout,
    });

    const payload = {
      mode: summary.mode,
      output_path: summary.outputPath,
      exported_count: summary.exportedCount,
      downloaded_images: summary.downloadedImagesCount,
      downloaded_videos: summary.downloadedVideosCount,
      failed: summary.failed.map((f) => ({ tweet_id: f.tweetId, error: f.error })),
    };

    const allFailed = payload.exported_count === 0 && payload.failed.length > 0;
    if (isJson) {
      if (allFailed) {
        emitJsonError(deps, `全部 ${payload.failed.length} 篇推文导出失败`, payload);
        throw new CliHandledExitError(1);
      }
      emitJsonOk(deps, payload);
      return;
    }

    if (allFailed) {
      deps.writeStderr(`❌ 导出失败：共 ${payload.failed.length} 篇全部失败。\n`);
      for (const f of payload.failed) {
        deps.writeStderr(`  - [${f.tweet_id}] ${f.error}\n`);
      }
      throw new CliHandledExitError(1);
    }

    const modeLabel = payload.mode === 'merged' ? '合并单目录' : '独立目录';
    deps.writeStdout(
      `🎉 导出完成（${modeLabel}）：成功 ${payload.exported_count} 篇 → ${payload.output_path}\n`
    );
    if (payload.failed.length > 0) {
      deps.writeStderr(`⚠️ 以下 ${payload.failed.length} 篇导出失败:\n`);
      for (const f of payload.failed) {
        deps.writeStderr(`  - [${f.tweet_id}] ${f.error}\n`);
      }
    }
  });
}
