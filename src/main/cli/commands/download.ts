import type { Command } from 'commander';
import { normalizeTweetIdInputs, parsePositiveInt } from '../argv.js';
import {
  CliHandledExitError,
  emitJsonError,
  emitJsonOk,
  resolveCliBooleanOption,
  type CliDependencies,
} from '../context.js';

export function registerDownloadCommand(program: Command, deps: CliDependencies): void {
  const cmd = program
    .command('download <ids...>')
    .description('按 ID 或 URL 单篇/批量下载推文至本地 Page Bundle（不打印正文）')
    .option('-o, --output <dir>', '自定义保存目录（单篇时亦可传 .md 文件路径）')
    .option('--videos', '同步流式下载视频至 videos/ 目录（默认不下载）')
    .option('--no-videos', '强制跳过视频下载（覆盖配置）')
    .option('--replies', '一并抓取并合并作者追加回复串（默认不抓取）')
    .option('--no-replies', '强制不抓取作者追评（覆盖配置）')
    .option('--timeout <seconds>', '在线补抓超时时间（秒）')
    .option('--json', '以统一 JSON 信封输出至 stdout');

  cmd.action(async (rawIds: string[], opts) => {
    const ids = normalizeTweetIdInputs(rawIds);
    if (ids.length === 0) {
      throw new Error('请至少提供一个有效的推文 ID 或 URL。');
    }
    if (opts.output && ids.length > 1 && /\.md$/i.test(String(opts.output).trim())) {
      throw new Error(
        `批量下载 ${ids.length} 篇推文时，-o 必须为目录路径而非单个 .md 文件；如需合并为单文件请使用 \`${deps.cmdHint} export --mode merged\`。`
      );
    }

    const timeout = opts.timeout !== undefined
      ? parsePositiveInt(opts.timeout, '--timeout', 60)
      : undefined;
    const downloadVideos = resolveCliBooleanOption(cmd, 'videos', deps.defaultDownloadVideos);
    const fetchAuthorReplies = resolveCliBooleanOption(cmd, 'replies', deps.defaultFetchAuthorReplies);
    const isJson = Boolean(opts.json);

    const { pipeline } = deps.createRuntime(timeout);
    const result = await pipeline.exportTweetsByIds(ids, {
      outputDir: opts.output,
      timeout,
      fetchAuthorReplies,
      downloadVideos,
    });

    const downloaded = result.exported.map((item) => ({
      tweet_id: item.tweetId,
      path: item.filePath,
      downloaded_images: item.downloadedImagesCount ?? 0,
      downloaded_videos: item.downloadedVideos ?? [],
    }));
    const failed = result.failed.map((f) => ({
      tweet_id: f.tweetId,
      error: f.error,
    }));

    const allFailed = downloaded.length === 0 && failed.length > 0;
    if (isJson) {
      if (allFailed) {
        emitJsonError(deps, `全部 ${failed.length} 篇推文下载失败`, { downloaded, failed });
        throw new CliHandledExitError(1);
      }
      emitJsonOk(deps, { downloaded, failed });
      return;
    }

    for (const item of downloaded) {
      const vidHint = item.downloaded_videos.length
        ? `（含 ${item.downloaded_videos.length} 个视频）`
        : '';
      deps.writeStdout(`✅ [${item.tweet_id}] → ${item.path}${vidHint}\n`);
    }
    for (const f of failed) {
      deps.writeStderr(`❌ [${f.tweet_id}] 下载失败: ${f.error}\n`);
    }
    if (allFailed) {
      deps.writeStderr(`❌ 下载失败：共 ${failed.length} 篇全部失败。\n`);
      throw new CliHandledExitError(1);
    }
    if (failed.length > 0) {
      deps.writeStdout(`⚠️ 下载完成：成功 ${downloaded.length} 篇，失败 ${failed.length} 篇。\n`);
    } else {
      deps.writeStdout(`🎉 下载完成：共 ${downloaded.length} 篇推文已保存至本地。\n`);
    }
  });
}
