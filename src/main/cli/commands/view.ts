import type { Command } from 'commander';
import { parsePositiveInt } from '../argv.js';
import { formatTweetDetail } from '../format.js';
import { createCliVideoProgressReporter } from '../video-progress.js';
import { extractTweetId, isTweetContentIncomplete } from '../../client/parser.js';
import {
  emitJsonOk,
  resolveCliBooleanOption,
  type CliDependencies,
} from '../context.js';

export function registerViewCommand(program: Command, deps: CliDependencies): void {
  const cmd = program
    .command('view <idOrUrl>')
    .description('查看单篇推文全文，并默认下载保存为本地 Markdown Page Bundle')
    .option('-o, --output <path>', '自定义保存位置（.md 结尾为文件路径，否则视为保存目录）')
    .option('--no-save', '仅查看推文详情，不保存到本地磁盘')
    .option('--videos', '同步流式下载视频至 videos/ 目录（默认不下载）')
    .option('--no-videos', '强制跳过视频下载（覆盖配置）')
    .option('--replies', '一并抓取并合并作者追加回复串（默认不抓取）')
    .option('--no-replies', '强制不抓取作者追评（覆盖配置）')
    .option('--timeout <seconds>', '在线补抓超时时间（秒）')
    .option('--json', '以统一 JSON 信封输出至 stdout');

  cmd.action(async (idOrUrl: string, opts) => {
    const rawTarget = String(idOrUrl || '').trim();
    const tweetId = extractTweetId(rawTarget) || rawTarget;
    if (!tweetId) {
      throw new Error('请提供有效的推文 ID 或 URL。');
    }

    const timeout = opts.timeout !== undefined
      ? parsePositiveInt(opts.timeout, '--timeout', 60)
      : undefined;
    const downloadVideos = resolveCliBooleanOption(cmd, 'videos', deps.defaultDownloadVideos);
    const fetchAuthorReplies = resolveCliBooleanOption(cmd, 'replies', deps.defaultFetchAuthorReplies);
    const shouldSave = opts.save !== false;
    const isJson = Boolean(opts.json);

    const { storage, pipeline } = deps.createRuntime(timeout);

    let tweet = storage.getTweetById(tweetId);
    const isIncomplete = tweet ? isTweetContentIncomplete(tweet) : true;
    const threadTweets = tweet ? storage.getThreadTweets(tweetId) : [];
    const missingReplies = fetchAuthorReplies && threadTweets.length <= 1;
    let stale = false;
    let syncError: string | null = null;

    if (!tweet || isIncomplete || missingReplies) {
      const msg = !tweet
        ? `本地数据库未检索到推文 ${tweetId}`
        : isIncomplete
          ? `本地推文 ${tweetId} 包含未展开长文或万字 Article`
          : '已指定 --replies，正在拉取作者完整追加回复推文串';
      deps.writeStderr(`🔍 ${msg}，正在从 X 实时抓取完整内容...\n`);
      try {
        const fetchTarget = rawTarget.includes('/status/')
          ? rawTarget
          : tweet?.author_username
            ? `https://x.com/${tweet.author_username}/status/${tweetId}`
            : tweetId;
        await pipeline.fetchTweetAndStore(fetchTarget, {
          timeout,
          fetchAuthorReplies,
        });
        tweet = storage.getTweetById(tweetId);
      } catch (err: any) {
        const errMsg = err?.message || String(err);
        deps.writeStderr(`❌ 抓取推文失败: ${errMsg}\n`);
        if (!tweet) throw err;
        stale = true;
        syncError = errMsg;
      }
    }

    if (!tweet) {
      throw new Error(`未能获取到 ID 为 '${tweetId}' 的推文。`);
    }

    let savedPath: string | null = null;
    let downloadedImages = 0;
    let downloadedVideos: string[] = [];

    if (shouldSave) {
      const exportRes = await storage.exportSingleTweetMarkdown(tweetId, {
        outputPath: opts.output,
        downloadImages: true,
        downloadVideos,
        fetchAuthorReplies,
        onVideoProgress: downloadVideos
          ? createCliVideoProgressReporter({
              write: (chunk) => deps.writeStderr(chunk),
              isTTY: Boolean(process.stderr.isTTY),
              prefix: '正在',
            })
          : undefined,
      });
      savedPath = exportRes.filePath;
      downloadedImages = exportRes.downloadedImagesCount;
      downloadedVideos = exportRes.downloadedVideos;
    }

    if (isJson) {
      emitJsonOk(deps, {
        tweet: {
          ...tweet,
          local_markdown_path: savedPath ?? storage.resolveLocalMarkdownPath(tweet),
        },
        saved_path: savedPath,
        downloaded_images: downloadedImages,
        downloaded_videos: downloadedVideos,
        stale,
        sync_error: syncError,
      });
      return;
    }

    if (stale && syncError) {
      deps.writeStderr(`⚠️ 当前展示的是本地缓存内容（在线补抓失败：${syncError}）\n`);
    }
    deps.writeStdout(formatTweetDetail(tweet));
    if (savedPath) {
      deps.writeStdout(`🎉 推文已保存至本地: ${savedPath}\n`);
    }
    if (downloadedVideos.length > 0) {
      deps.writeStdout(`🎬 已下载 ${downloadedVideos.length} 个本地视频:\n`);
      for (const v of downloadedVideos) {
        deps.writeStdout(`  - ${v}\n`);
      }
    }
    if (!fetchAuthorReplies) {
      deps.writeStderr('ℹ️ 默认不拉取作者追评，如需完整回复串可加 --replies\n');
    }
  });
}
