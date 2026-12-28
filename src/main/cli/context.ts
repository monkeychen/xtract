import type { Command } from 'commander';
import type { Storage } from '../storage/index.js';
import type { XClient } from '../client/index.js';
import type { Pipeline } from '../pipeline/index.js';
import { formatJsonOk, formatJsonError } from './output.js';

export interface CliRuntime {
  storage: Storage;
  client: XClient;
  pipeline: Pipeline;
}

export interface CliDependencies {
  version: string;
  cmdHint: string;
  defaultArticlesDir: string;
  defaultDownloadVideos: boolean;
  defaultFetchAuthorReplies: boolean;
  createRuntime: (timeout?: number) => CliRuntime;
  writeStdout: (text: string) => void;
  writeStderr: (text: string) => void;
  confirmPrompt: (question: string) => Promise<boolean>;
}

/** 用于业务层显式指定退出码（且已自行输出完整信息，不重复打印错误） */
export class CliHandledExitError extends Error {
  readonly exitCode: number;
  constructor(exitCode: number) {
    super(`CLI exited with code ${exitCode}`);
    this.exitCode = exitCode;
  }
}

/**
 * 精准解析 Commander 的成对正向/负向布尔开关（如 `--videos` / `--no-videos`）：
 * 仅当用户从 CLI 显式传入时采用其布尔值，否则回退 fallback，
 * 避免 Commander 在注册 `--no-xxx` 时把未传参数的默认值悄悄设为 true。
 */
export function resolveCliBooleanOption(
  cmd: Command,
  optionName: string,
  fallback: boolean
): boolean {
  const source = cmd.getOptionValueSource(optionName);
  if (source === 'cli') {
    return Boolean(cmd.opts()[optionName]);
  }
  return fallback;
}

export function emitJsonOk<T>(deps: CliDependencies, data: T): void {
  deps.writeStdout(formatJsonOk(data));
}

export function emitJsonError<T = unknown>(
  deps: CliDependencies,
  error: string,
  data?: T
): void {
  deps.writeStdout(formatJsonError(error, data));
}
