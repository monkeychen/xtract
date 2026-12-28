import type { Command } from 'commander';
import { normalizeTweetIdInputs } from '../argv.js';
import { emitJsonOk, type CliDependencies } from '../context.js';

export function registerBookmarkCommand(program: Command, deps: CliDependencies): void {
  program
    .command('bookmark <ids...>')
    .description('给本地推文加/取消收藏星标（查看或导出已收藏请用 list --bookmarked / export --bookmarked）')
    .option('--remove', '取消收藏指定推文')
    .option('--json', '以统一 JSON 信封输出至 stdout')
    .action(async (rawIds: string[], opts) => {
      const ids = normalizeTweetIdInputs(rawIds);
      if (ids.length === 0) {
        throw new Error('请至少提供一个有效的推文 ID 或 URL。');
      }

      const remove = Boolean(opts.remove);
      const isJson = Boolean(opts.json);
      const { storage } = deps.createRuntime();
      const res = storage.setTweetsBookmarked(ids, !remove);

      if (isJson) {
        emitJsonOk(deps, {
          action: remove ? 'remove' : 'add',
          updated_count: res.updatedCount,
          bookmarked_count: res.bookmarkedCount,
        });
        return;
      }

      if (remove) {
        deps.writeStdout(
          `✅ 已取消收藏 ${res.updatedCount} 篇推文（当前累计收藏 ${res.bookmarkedCount} 篇）。\n`
        );
      } else {
        deps.writeStdout(
          `★ 已收藏 ${res.updatedCount} 篇推文（当前累计收藏 ${res.bookmarkedCount} 篇）。\n`
        );
      }
    });
}
