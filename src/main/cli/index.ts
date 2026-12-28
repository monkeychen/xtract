import { Command, CommanderError } from 'commander';
import { Config } from '../config.js';
import { Storage } from '../storage/index.js';
import { XClient } from '../client/index.js';
import { Pipeline } from '../pipeline/index.js';
import {
  CliHandledExitError,
  emitJsonError,
  type CliDependencies,
} from './context.js';
import { registerAuthCommand } from './commands/auth.js';
import { registerFetchCommand } from './commands/fetch.js';
import { registerViewCommand } from './commands/view.js';
import { registerDownloadCommand } from './commands/download.js';
import { registerExportCommand } from './commands/export.js';
import { registerListCommand } from './commands/list.js';
import { registerBookmarkCommand } from './commands/bookmark.js';
import { registerDeleteCommand } from './commands/delete.js';

export type { CliDependencies, CliRuntime } from './context.js';

function createDefaultDependencies(version: string, cmdHint: string): CliDependencies {
  return {
    version,
    cmdHint,
    defaultArticlesDir: Config.ARTICLES_DIR,
    defaultDownloadVideos: Config.AUTO_DOWNLOAD_VIDEOS,
    defaultFetchAuthorReplies: Config.FETCH_AUTHOR_REPLIES,
    createRuntime: (timeout?: number) => {
      Config.ensureDirs();
      const storage = new Storage();
      const client = new XClient(timeout);
      const pipeline = new Pipeline(storage, client);
      return { storage, client, pipeline };
    },
    writeStdout: (text: string) => {
      process.stdout.write(text);
    },
    writeStderr: (text: string) => {
      process.stderr.write(text);
    },
    confirmPrompt: async (question: string) => {
      if (!process.stdin.isTTY) return true;
      const readline = await import('node:readline/promises');
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      try {
        const answer = await rl.question(question);
        return answer.trim().toLowerCase() === 'y';
      } finally {
        rl.close();
      }
    },
  };
}

export function createCliProgram(deps: CliDependencies, suppressErrorOutput = false): Command {
  const program = new Command();

  program
    .name('xtract')
    .description('X (Twitter) high-SNR intelligence radar & local archive CLI.')
    .version(deps.version, '-v, --version')
    .showHelpAfterError(false)
    .exitOverride()
    .configureOutput({
      writeOut: (str) => deps.writeStdout(str),
      writeErr: (str) => {
        if (!suppressErrorOutput) deps.writeStderr(str);
      },
      outputError: (str, write) => {
        if (!suppressErrorOutput) write(str);
      },
    });

  registerAuthCommand(program, deps);
  registerFetchCommand(program, deps);
  registerViewCommand(program, deps);
  registerDownloadCommand(program, deps);
  registerExportCommand(program, deps);
  registerListCommand(program, deps);
  registerBookmarkCommand(program, deps);
  registerDeleteCommand(program, deps);

  // 对子命令同步应用 exitOverride，确保所有子命令的 --help 或参数错误均回到统一 catch
  for (const sub of program.commands) {
    sub.exitOverride();
  }

  return program;
}

/**
 * 执行一次 CLI 调用并返回退出码（0 成功 / 1 失败）。
 * 支持通过 customDeps 注入依赖实现零进程开销单元测试。
 */
export async function executeCli(
  userArgs: string[],
  customDeps?: CliDependencies,
  meta?: { version: string; cmdHint: string }
): Promise<number> {
  const deps =
    customDeps ??
    createDefaultDependencies(meta?.version || '0.0.0', meta?.cmdHint || 'xtract');
  const wantsJson = userArgs.includes('--json');
  const isHelpOrVersion = userArgs.some((a) => a === '-h' || a === '--help' || a === '-v' || a === '--version');
  const suppressCommanderErr = wantsJson && !isHelpOrVersion;

  const program = createCliProgram(deps, suppressCommanderErr);

  try {
    await program.parseAsync(userArgs, { from: 'user' });
    return 0;
  } catch (err: any) {
    if (err instanceof CliHandledExitError) {
      return err.exitCode;
    }
    if (err instanceof CommanderError) {
      if (err.exitCode === 0) {
        return 0;
      }
      if (wantsJson) {
        const cleanMsg = String(err.message || '').replace(/^error:\s*/i, '').trim();
        emitJsonError(deps, cleanMsg || '命令或参数无效');
      }
      return err.exitCode || 1;
    }

    const message = err?.message || String(err);
    if (wantsJson) {
      emitJsonError(deps, message);
    } else {
      deps.writeStderr(`❌ 执行出错: ${message}\n`);
    }
    return 1;
  }
}
