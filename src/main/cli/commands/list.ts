import type { Command } from 'commander';
import {
  parseListSort,
  parseNonNegativeInt,
  parsePositiveInt,
  resolveCliContentTypes,
} from '../argv.js';
import { formatTweetTable, toTweetBrief } from '../format.js';
import { matchesContentTypes } from '../../client/parser.js';
import { emitJsonOk, type CliDependencies } from '../context.js';

export function registerListCommand(program: Command, deps: CliDependencies): void {
  program
    .command('list')
    .description('离线检索本地 SQLite 推文库（支持收藏、精简目录与多维筛选）')
    .option('-n, --limit <n>', '展示条数上限（默认 20）')
    .option('--bookmarked', '仅列出已收藏推文（默认按最近收藏时间倒序）')
    .option('--brief', '搭配 --json 省略正文 text，仅输出 6 字段精简目录')
    .option('--user <handle>', '按博主用户名筛选')
    .option('--query <keyword>', '按关键词模糊搜索标题/正文/作者')
    .option('--types <types>', '按内容类型筛选（逗号分隔：article,note,short）')
    .option('--min-likes <n>', '最低点赞门槛过滤（默认 0）')
    .option('--min-retweets <n>', '最低转发门槛过滤（默认 0）')
    .option('--sort <field>', '排序字段：created_at | fetched_at | likes | views | bookmarked_at')
    .option('--json', '以统一 JSON 信封输出至 stdout')
    .action(async (opts) => {
      const limit = parsePositiveInt(opts.limit, '--limit', 20);
      const minLikes = parseNonNegativeInt(opts.minLikes, '--min-likes', 0);
      const minRetweets = parseNonNegativeInt(opts.minRetweets, '--min-retweets', 0);
      const bookmarkedOnly = Boolean(opts.bookmarked);
      const sortBy = parseListSort(opts.sort, bookmarkedOnly);
      const contentTypes = resolveCliContentTypes({ contentTypes: opts.types });
      const isBrief = Boolean(opts.brief);
      const isJson = Boolean(opts.json);
      const cleanUser = opts.user ? String(opts.user).replace(/^@/, '').trim() : undefined;

      const { storage } = deps.createRuntime();
      const singleType = contentTypes && contentTypes.length === 1 ? contentTypes[0] : 'all';
      const queryLimit = contentTypes && contentTypes.length === 2 ? Math.max(limit * 3, 100) : limit;

      let tweets = storage.queryTweets({
        limit: queryLimit,
        minLikes,
        minRetweets,
        user: cleanUser || undefined,
        query: opts.query ? String(opts.query).trim() : undefined,
        contentType: singleType,
        bookmarkedOnly: bookmarkedOnly || undefined,
        sortBy,
      });

      if (contentTypes && contentTypes.length === 2) {
        tweets = tweets.filter((t) => matchesContentTypes(t, contentTypes)).slice(0, limit);
      }

      if (isJson) {
        const items = tweets.map((t) => {
          const localPath = storage.resolveLocalMarkdownPath(t);
          if (isBrief) {
            return toTweetBrief(t, localPath);
          }
          return {
            ...t,
            local_markdown_path: localPath,
          };
        });
        emitJsonOk(deps, items);
        return;
      }

      if (tweets.length === 0) {
        deps.writeStdout(
          bookmarkedOnly ? '⚠️ 数据库中暂无已收藏的推文。\n' : '⚠️ 数据库中暂无符合条件的推文。\n'
        );
        return;
      }

      const title = bookmarkedOnly
        ? cleanUser
          ? `已收藏 · 博主 @${cleanUser} 推文`
          : '已收藏推文列表'
        : cleanUser
          ? `博主 @${cleanUser} 推文`
          : '本地推文列表';
      deps.writeStdout(formatTweetTable(tweets, title, deps.cmdHint) + '\n');
    });
}
