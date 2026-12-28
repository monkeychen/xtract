import type { Command } from 'commander';
import { parsePositiveInt } from '../argv.js';
import { emitJsonOk, type CliDependencies } from '../context.js';

export function registerAuthCommand(program: Command, deps: CliDependencies): void {
  program
    .command('auth')
    .description('验证 X 登录会话与本地代理连通性')
    .option('--timeout <seconds>', '网络校验超时时间（秒）')
    .option('--json', '以统一 JSON 信封输出至 stdout')
    .action(async (opts) => {
      const timeout = opts.timeout !== undefined
        ? parsePositiveInt(opts.timeout, '--timeout', 60)
        : undefined;
      const isJson = Boolean(opts.json);
      const { client } = deps.createRuntime(timeout);
      const auth = await client.verifyAuth(timeout);

      if (isJson) {
        emitJsonOk(deps, {
          authenticated: true,
          id: auth.id,
          name: auth.name,
          screen_name: auth.screen_name,
        });
      } else {
        deps.writeStdout(`🎉 认证成功！会话有效：${auth.name} (@${auth.screen_name})\n`);
      }
    });
}
