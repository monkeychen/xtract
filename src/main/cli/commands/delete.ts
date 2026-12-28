import type { Command } from 'commander';
import { normalizeTweetIdInputs } from '../argv.js';
import { emitJsonOk, type CliDependencies } from '../context.js';

export function registerDeleteCommand(program: Command, deps: CliDependencies): void {
  program
    .command('delete [ids...]')
    .description('级联删除本地 SQLite 记录与磁盘归档目录（条件批量删除默认保护已收藏推文）')
    .option('--user <handle>', '按博主用户名筛选待删除推文')
    .option('--since <date>', '起始日期过滤 (YYYY-MM-DD)')
    .option('--until <date>', '截止日期过滤 (YYYY-MM-DD)')
    .option('--older-than <duration>', '早于指定时长的推文（例如 30d、48h、7d）')
    .option('--only-short', '仅删除普通短推文（保留长推文 Note Tweet 与专栏文章 X Article）')
    .option('--dry-run', '演练预览模式，仅展示待删除列表，不执行真实删除')
    .option('-y, --yes', '跳过交互确认直接执行删除')
    .option('--json', '以统一 JSON 信封输出至 stdout')
    .action(async (rawIds: string[] = [], opts) => {
      const ids = normalizeTweetIdInputs(rawIds);
      const username = opts.user ? String(opts.user).replace(/^@/, '').trim() : undefined;
      const since = opts.since ? String(opts.since).trim() : undefined;
      const until = opts.until ? String(opts.until).trim() : undefined;
      const olderThan = opts.olderThan ? String(opts.olderThan).trim() : undefined;
      const onlyShortTweets = Boolean(opts.onlyShort);
      const dryRun = Boolean(opts.dryRun);
      const isJson = Boolean(opts.json);

      if (ids.length === 0 && !username && !since && !until && !olderThan && !onlyShortTweets) {
        throw new Error(
          '删除操作必须指定至少一个筛选条件（推文 ID/URL、--user、--since、--until、--older-than 或 --only-short），以防误删全库。'
        );
      }

      const { storage } = deps.createRuntime();
      const deleteFilter = {
        tweetIds: ids.length > 0 ? ids : undefined,
        username,
        since,
        until,
        olderThan,
        onlyShortTweets,
      };

      const preview = await storage.deleteTweets({
        ...deleteFilter,
        dryRun: true,
      });

      const formatResult = (r: typeof preview) => ({
        matched_count: r.matchedCount,
        deleted_count: r.deletedCount,
        deleted_dirs: r.deletedDirs,
        deleted_files: r.deletedFiles,
        dry_run: r.dryRun,
      });

      if (preview.matchedCount === 0) {
        if (isJson) {
          emitJsonOk(deps, formatResult(preview));
        } else {
          deps.writeStdout('🔍 未检索到符合条件的推文，无需删除。\n');
        }
        return;
      }

      if (dryRun) {
        if (isJson) {
          emitJsonOk(deps, formatResult(preview));
        } else {
          deps.writeStdout(`🔎 [演练模式] 命中 ${preview.matchedCount} 篇推文：\n`);
          if (preview.deletedDirs.length) {
            deps.writeStdout(`📁 拟清理目录 (${preview.deletedDirs.length} 个):\n`);
            for (const d of preview.deletedDirs) {
              deps.writeStdout(`  - ${d}\n`);
            }
          }
          if (preview.deletedFiles.length) {
            deps.writeStdout(`📄 拟清理文件 (${preview.deletedFiles.length} 个):\n`);
            for (const f of preview.deletedFiles) {
              deps.writeStdout(`  - ${f}\n`);
            }
          }
          deps.writeStdout('ℹ️ 演练模式未执行实际删除。添加 -y 可直接执行删除。\n');
        }
        return;
      }

      if (!opts.yes && !isJson) {
        const confirmed = await deps.confirmPrompt(
          `⚠️ 即将从 SQLite 数据库和本地磁盘永久删除 ${preview.matchedCount} 篇推文及 ${preview.deletedDirs.length} 个相关目录，是否确认？(y/N): `
        );
        if (!confirmed) {
          deps.writeStdout('🚫 操作已取消。\n');
          return;
        }
      }

      const result = await storage.deleteTweets({
        ...deleteFilter,
        dryRun: false,
      });

      if (isJson) {
        emitJsonOk(deps, formatResult(result));
      } else {
        deps.writeStdout(
          `✅ 成功删除 ${result.deletedCount} 篇推文记录，清理了 ${result.deletedDirs.length} 个本地目录与 ${result.deletedFiles.length} 个文件。\n`
        );
      }
    });
}
