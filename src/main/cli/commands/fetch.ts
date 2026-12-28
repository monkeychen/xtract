import type { Command } from 'commander';
import {
  parseNonNegativeInt,
  parsePositiveInt,
  parseSearchSort,
  resolveCliContentTypes,
} from '../argv.js';
import { formatTweetTable } from '../format.js';
import { emitJsonOk, type CliDependencies } from '../context.js';
import type { Tweet } from '../../types.js';

type FetchSourceKind = 'following' | 'recommended' | 'user' | 'list' | 'search';

export function registerFetchCommand(program: Command, deps: CliDependencies): void {
  program
    .command('fetch')
    .description('从 X 五维数据源采集推文入 SQLite 库（仅入库，不落盘 Markdown）')
    .option('--following', '采集关注流（Following）')
    .option('--recommended', '采集推荐流（For You）')
    .option('--user <handleOrUrl>', '采集指定博主（支持 @handle 或主页 URL）')
    .option('--list <listIdOrUrl>', '采集指定 X 列表（支持 List ID 或列表 URL）')
    .option('--search <query>', '按关键词或 X 高级语法全网搜索采集')
    .option('--sort <type>', '搜索排序方式：live（最新）或 top（热门），仅适用于 --search')
    .option('-n, --limit <n>', '目标抓取推文条数（默认 20）')
    .option('--pages <n>', '抓取页数（适用于 --following / --recommended）')
    .option('--types <types>', '内容类型过滤（逗号分隔：article,note,short；未传按配置，缺省仅 article）')
    .option('--all-tweets', '采集全量内容类型（等价于 --types article,note,short）')
    .option('--min-likes <n>', '最低点赞门槛过滤（默认 0）')
    .option('--min-retweets <n>', '最低转发门槛过滤（默认 0）')
    .option('--timeout <seconds>', '网络抓取超时时间（秒）')
    .option('--json', '以统一 JSON 信封输出至 stdout')
    .action(async (opts) => {
      const selected: FetchSourceKind[] = [];
      if (opts.following) selected.push('following');
      if (opts.recommended) selected.push('recommended');
      if (opts.user !== undefined) selected.push('user');
      if (opts.list !== undefined) selected.push('list');
      if (opts.search !== undefined) selected.push('search');

      if (selected.length === 0) {
        throw new Error(
          '请指定一个采集来源：--following | --recommended | --user <handle> | --list <id|url> | --search <query>'
        );
      }
      if (selected.length > 1) {
        throw new Error(
          `采集来源互斥，每次仅能指定一个来源（当前同时指定了：${selected.map((s) => `--${s}`).join(', ')}）。`
        );
      }

      const source = selected[0];
      if (opts.sort !== undefined && source !== 'search') {
        throw new Error('参数 --sort 仅适用于 --search 采集来源。');
      }

      const limit = parsePositiveInt(opts.limit, '--limit', 20);
      const hasExplicitLimit = opts.limit !== undefined;
      const pages = opts.pages !== undefined
        ? parsePositiveInt(opts.pages, '--pages', 1)
        : undefined;
      const minLikes = parseNonNegativeInt(opts.minLikes, '--min-likes', 0);
      const minRetweets = parseNonNegativeInt(opts.minRetweets, '--min-retweets', 0);
      const timeout = opts.timeout !== undefined
        ? parsePositiveInt(opts.timeout, '--timeout', 60)
        : undefined;
      const searchSort = parseSearchSort(opts.sort);
      const cliContentTypes = resolveCliContentTypes({
        contentTypes: opts.types,
        allTweets: Boolean(opts.allTweets),
      });
      const isJson = Boolean(opts.json);

      const prevContentTypesEnv = process.env.FETCH_CONTENT_TYPES;
      if (cliContentTypes) {
        process.env.FETCH_CONTENT_TYPES = cliContentTypes.join(',');
      }

      try {
        const { storage, pipeline } = deps.createRuntime(timeout);

        const attachLocalPaths = (items: Tweet[]) =>
          items.map((t) => ({
            ...t,
            local_markdown_path: storage.resolveLocalMarkdownPath(t),
          }));

        if (source === 'following') {
          const [fetched, inserted, skipped] = await pipeline.fetchAndStore({
            maxPages: pages,
            limit: hasExplicitLimit ? limit : undefined,
            timeout,
          });
          if (isJson) {
            emitJsonOk(deps, { source: 'following', fetched, inserted, skipped });
          } else {
            deps.writeStdout(
              `✓ 关注流采集完成：获取 ${fetched} 条，新增入库 ${inserted} 条，去重跳过 ${skipped} 条\n`
            );
          }
          return;
        }

        if (source === 'recommended') {
          const [fetched, inserted, skipped] = await pipeline.fetchRecommendedAndStore({
            maxPages: pages,
            limit: hasExplicitLimit ? limit : undefined,
            timeout,
          });
          if (isJson) {
            emitJsonOk(deps, { source: 'recommended', fetched, inserted, skipped });
          } else {
            deps.writeStdout(
              `✓ 推荐流采集完成：获取 ${fetched} 条，新增入库 ${inserted} 条，去重跳过 ${skipped} 条\n`
            );
          }
          return;
        }

        if (source === 'user') {
          const res = await pipeline.fetchUserAndStore(opts.user, limit, timeout);
          const filtered = res.tweets.filter(
            (t) => (t.like_count || 0) >= minLikes && (t.retweet_count || 0) >= minRetweets
          );
          if (isJson) {
            emitJsonOk(deps, {
              source: 'user',
              fetched: res.fetched,
              inserted: res.inserted,
              skipped: res.skipped,
              tweets: attachLocalPaths(filtered),
            });
          } else {
            deps.writeStdout(formatTweetTable(filtered, `博主 @${String(opts.user).replace(/^@/, '')} 采集结果`, deps.cmdHint));
          }
          return;
        }

        if (source === 'list') {
          const res = await pipeline.fetchListAndStore(opts.list, limit, timeout);
          const filtered = res.tweets.filter(
            (t) => (t.like_count || 0) >= minLikes && (t.retweet_count || 0) >= minRetweets
          );
          if (isJson) {
            emitJsonOk(deps, {
              source: 'list',
              fetched: res.fetched,
              inserted: res.inserted,
              skipped: res.skipped,
              tweets: attachLocalPaths(filtered),
            });
          } else {
            deps.writeStdout(formatTweetTable(filtered, 'X 列表采集结果', deps.cmdHint));
          }
          return;
        }

        const res = await pipeline.fetchSearchAndStore(opts.search, {
          searchType: searchSort,
          limit,
          minLikes,
          minRetweets,
          timeout,
          contentTypes: cliContentTypes,
        });
        if (isJson) {
          emitJsonOk(deps, {
            source: 'search',
            fetched: res.fetched,
            inserted: res.inserted,
            skipped: res.skipped,
            tweets: attachLocalPaths(res.tweets),
          });
        } else {
          deps.writeStdout(formatTweetTable(res.tweets, `搜索 '${opts.search}' 采集结果`, deps.cmdHint));
        }
      } finally {
        if (cliContentTypes) {
          if (prevContentTypesEnv === undefined) {
            delete process.env.FETCH_CONTENT_TYPES;
          } else {
            process.env.FETCH_CONTENT_TYPES = prevContentTypesEnv;
          }
        }
      }
    });
}
