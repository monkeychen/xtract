import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { Storage } from '../src/main/storage/index.js';

function runCli(
  args: string[],
  extraEnv?: Record<string, string>
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve) => {
    const entry = path.resolve('src/main/index.ts');
    // Windows 上 pnpm 是 .cmd 脚本，execFile 直接调用会被拒（Node 禁止无 shell 执行 .cmd），
    // 必须经 cmd /c 中转；POSIX 平台保持原样
    const isWin = process.platform === 'win32';
    execFile(
      isWin ? 'cmd' : 'pnpm',
      isWin ? ['/c', 'pnpm', 'exec', 'tsx', entry, '--', ...args] : ['exec', 'tsx', entry, '--', ...args],
      {
        cwd: process.cwd(),
        env: { ...process.env, NODE_ENV: 'test', ...(extraEnv || {}) },
      },
      (error, stdout, stderr) => {
        resolve({
          stdout: stdout.toString(),
          stderr: stderr.toString(),
          exitCode: error?.code ? Number(error.code) : 0,
        });
      }
    );
  });
}

function withIsolatedStorage(fn: (tmpRoot: string, storage: Storage) => Promise<void>) {
  return async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract_e2e_v020_'));
    const articlesDir = path.join(tmpRoot, 'articles');
    const storage = new Storage(path.join(tmpRoot, 'data', 'tweets.db'), articlesDir);
    try {
      await fn(tmpRoot, storage);
    } finally {
      try {
        storage.close();
      } catch {
        /* already closed */
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  };
}

describe('End-to-End (E2E) v0.2.0 CLI & Pipeline Integration', () => {
  it('E2E: --version and -v both print the app version (exit 0)', async () => {
    const { version } = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
    for (const flag of ['--version', '-v']) {
      const res = await runCli([flag]);
      expect(res.exitCode).toBe(0);
      expect(res.stdout).toContain(version);
    }
  }, 15000);

  it('E2E: --help prints 8 single-layer verb commands without legacy flat flags', async () => {
    const { stdout, exitCode } = await runCli(['--help']);
    expect(exitCode).toBe(0);
    for (const cmd of ['auth', 'fetch', 'view', 'download', 'export', 'list', 'bookmark', 'delete']) {
      expect(stdout).toContain(cmd);
    }
    expect(stdout).not.toContain('--fetch-only');
    expect(stdout).not.toContain('--trends');
    expect(stdout).not.toContain('--report-only');
  }, 15000);

  it('E2E: rejects legacy flat flags and unknown commands with JSON error envelope', async () => {
    const legacy = await runCli(['--list', '--json']);
    expect(legacy.exitCode).toBe(1);
    const parsedLegacy = JSON.parse(legacy.stdout.trim());
    expect(parsedLegacy.ok).toBe(false);
    expect(typeof parsedLegacy.error).toBe('string');

    const unknown = await runCli(['trends', '--json']);
    expect(unknown.exitCode).toBe(1);
    expect(JSON.parse(unknown.stdout.trim()).ok).toBe(false);
  }, 15000);

  it(
    'E2E: list --json / --bookmarked --brief --json / --query return unified envelope with local_markdown_path',
    withIsolatedStorage(async (tmpRoot, storage) => {
      storage.saveTweets([
        {
          tweet_id: '2100170356271255650',
          text: '# Building Agentic CLIs\n\n' + '详细正文内容。'.repeat(80),
          author_id: 'u1',
          author_name: 'Alice',
          author_username: 'alice_dev',
          created_at: '2026-12-20T10:00:00.000Z',
          like_count: 500,
          retweet_count: 100,
          is_article: true,
        },
        {
          tweet_id: '2100170356271255651',
          text: 'Quick note without export yet',
          author_id: 'u2',
          author_name: 'Bob',
          author_username: 'bob_dev',
          created_at: '2026-12-21T10:00:00.000Z',
          like_count: 50,
          retweet_count: 5,
        },
      ]);
      storage.setTweetBookmarked('2100170356271255651', true);
      storage.setTweetBookmarked('2100170356271255650', true);
      (storage as any).db
        .prepare('UPDATE tweets SET bookmarked_at = ? WHERE tweet_id = ?')
        .run('2026-12-27T01:00:00.000Z', '2100170356271255651');
      (storage as any).db
        .prepare('UPDATE tweets SET bookmarked_at = ? WHERE tweet_id = ?')
        .run('2026-12-27T02:00:00.000Z', '2100170356271255650');

      const exported = await storage.exportSingleTweetMarkdown('2100170356271255650', {
        downloadImages: false,
        downloadVideos: false,
      });
      storage.close();

      // 1. list --bookmarked --brief --json
      const briefRes = await runCli(['list', '-n', '50', '--bookmarked', '--brief', '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(briefRes.exitCode).toBe(0);
      expect(JSON.parse(briefRes.stdout.trim())).toEqual({
        ok: true,
        data: [
          {
            tweet_id: '2100170356271255650',
            title: 'Building Agentic CLIs',
            author_username: 'alice_dev',
            url: 'https://x.com/alice_dev/status/2100170356271255650',
            bookmarked_at: '2026-12-27T02:00:00.000Z',
            local_markdown_path: path.resolve(exported.filePath),
          },
          {
            tweet_id: '2100170356271255651',
            title: 'Quick note without export yet',
            author_username: 'bob_dev',
            url: 'https://x.com/bob_dev/status/2100170356271255651',
            bookmarked_at: '2026-12-27T01:00:00.000Z',
            local_markdown_path: null,
          },
        ],
      });

      // 2. list --query --types article --json
      const queryRes = await runCli(['list', '--query', 'Agentic', '--types', 'article', '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(queryRes.exitCode).toBe(0);
      const parsedQuery = JSON.parse(queryRes.stdout.trim());
      expect(parsedQuery.ok).toBe(true);
      expect(parsedQuery.data).toHaveLength(1);
      expect(parsedQuery.data[0].tweet_id).toBe('2100170356271255650');
      expect(parsedQuery.data[0].local_markdown_path).toBe(path.resolve(exported.filePath));
    }),
    20000
  );

  it(
    'E2E: bookmark add / --remove persists across CLI invocations',
    withIsolatedStorage(async (tmpRoot, storage) => {
      storage.saveTweets([
        {
          tweet_id: '2200100001',
          text: 'Bookmarkable post',
          author_name: 'Alice',
          author_username: 'alice',
          created_at: '2026-12-26T10:00:00.000Z',
          like_count: 10,
          retweet_count: 1,
        },
      ]);
      storage.close();

      const addRes = await runCli(['bookmark', 'https://x.com/alice/status/2200100001', '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(addRes.exitCode).toBe(0);
      expect(JSON.parse(addRes.stdout.trim())).toEqual({
        ok: true,
        data: { action: 'add', updated_count: 1, bookmarked_count: 1 },
      });

      const rmRes = await runCli(['bookmark', '2200100001', '--remove', '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(rmRes.exitCode).toBe(0);
      expect(JSON.parse(rmRes.stdout.trim())).toEqual({
        ok: true,
        data: { action: 'remove', updated_count: 1, bookmarked_count: 0 },
      });
    }),
    20000
  );

  it(
    'E2E: view supports default save, --no-save, -o file.md, and -o newDir',
    withIsolatedStorage(async (tmpRoot, storage) => {
      storage.saveTweets([
        {
          tweet_id: '2300100001',
          text: 'Complete short tweet for view E2E test.',
          author_name: 'Alice',
          author_username: 'alice',
          created_at: '2026-12-26T10:00:00.000Z',
          like_count: 42,
          retweet_count: 7,
        },
      ]);
      storage.close();

      // 1. --no-save does not write markdown
      const noSave = await runCli(['view', '2300100001', '--no-save', '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(noSave.exitCode).toBe(0);
      const parsedNoSave = JSON.parse(noSave.stdout.trim());
      expect(parsedNoSave.ok).toBe(true);
      expect(parsedNoSave.data.saved_path).toBeNull();

      // 2. -o /path/to/custom/note.md saves file and creates sibling images/
      const customFile = path.join(tmpRoot, 'custom_view', 'note.md');
      const fileRes = await runCli(['view', '2300100001', '-o', customFile, '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(fileRes.exitCode).toBe(0);
      const parsedFile = JSON.parse(fileRes.stdout.trim());
      expect(parsedFile.ok).toBe(true);
      expect(parsedFile.data.saved_path).toBe(path.resolve(customFile));
      expect(fs.existsSync(customFile)).toBe(true);
      expect(fs.existsSync(path.join(tmpRoot, 'custom_view', 'images'))).toBe(true);

      // 3. -o /path/to/new_dir (non-existent dir) creates {new_dir}/alice/2300100001/index.md
      const newDir = path.join(tmpRoot, 'brand_new_dir');
      const dirRes = await runCli(['view', '2300100001', '-o', newDir, '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(dirRes.exitCode).toBe(0);
      const parsedDir = JSON.parse(dirRes.stdout.trim());
      expect(parsedDir.data.saved_path).toBe(path.join(newDir, 'alice', '2300100001', 'index.md'));
      expect(fs.existsSync(parsedDir.data.saved_path)).toBe(true);
    }),
    25000
  );

  it(
    'E2E: download and export (separate & merged) write complete Page Bundles to custom directories',
    withIsolatedStorage(async (tmpRoot, storage) => {
      storage.saveTweets([
        {
          tweet_id: '2400100001',
          text: 'First bookmarked post for download & export.',
          author_name: 'Alice',
          author_username: 'alice',
          created_at: '2026-12-26T10:00:00.000Z',
          like_count: 100,
          retweet_count: 10,
        },
        {
          tweet_id: '2400100002',
          text: 'Second bookmarked post for download & export.',
          author_name: 'Bob',
          author_username: 'bob',
          created_at: '2026-12-26T11:00:00.000Z',
          like_count: 200,
          retweet_count: 20,
        },
      ]);
      storage.setTweetsBookmarked(['2400100001', '2400100002'], true);
      storage.close();

      // 1. download to custom dir
      const dlDir = path.join(tmpRoot, 'dl_out');
      const dlRes = await runCli(['download', '2400100001', '2400100002', '-o', dlDir, '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(dlRes.exitCode).toBe(0);
      const parsedDl = JSON.parse(dlRes.stdout.trim());
      expect(parsedDl.ok).toBe(true);
      expect(parsedDl.data.downloaded).toHaveLength(2);
      expect(fs.existsSync(parsedDl.data.downloaded[0].path)).toBe(true);

      // 2. export --bookmarked --mode separate -o <dir>
      const sepDir = path.join(tmpRoot, 'exp_sep');
      const sepRes = await runCli(['export', '--bookmarked', '--mode', 'separate', '-o', sepDir, '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(sepRes.exitCode).toBe(0);
      const parsedSep = JSON.parse(sepRes.stdout.trim());
      expect(parsedSep.ok).toBe(true);
      expect(parsedSep.data.mode).toBe('separate');
      expect(parsedSep.data.exported_count).toBe(2);
      expect(fs.existsSync(path.join(sepDir, 'alice_2400100001', 'index.md'))).toBe(true);

      // 3. export --bookmarked --mode merged -o <dir>
      const mergedDir = path.join(tmpRoot, 'exp_merged');
      const mergedRes = await runCli(['export', '--bookmarked', '--mode', 'merged', '-o', mergedDir, '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(mergedRes.exitCode).toBe(0);
      const parsedMerged = JSON.parse(mergedRes.stdout.trim());
      expect(parsedMerged.ok).toBe(true);
      expect(parsedMerged.data.mode).toBe('merged');
      expect(parsedMerged.data.exported_count).toBe(2);
      expect(fs.existsSync(path.join(parsedMerged.data.output_path, 'index.md'))).toBe(true);
    }),
    25000
  );

  it(
    'E2E: delete enforces safety filter, supports --dry-run and -y cascade cleanup',
    withIsolatedStorage(async (tmpRoot, storage) => {
      storage.saveTweets([
        {
          tweet_id: '2500100001',
          text: 'Deletable post',
          author_name: 'Spam',
          author_username: 'spam_user',
          created_at: '2026-12-26T10:00:00.000Z',
          like_count: 1,
          retweet_count: 0,
        },
      ]);
      storage.close();

      // Without filter -> exit 1
      const noFilter = await runCli(['delete', '--json'], { XTRACT_STORAGE_ROOT: tmpRoot });
      expect(noFilter.exitCode).toBe(1);
      expect(JSON.parse(noFilter.stdout.trim()).ok).toBe(false);

      // Dry-run
      const dry = await runCli(['delete', '--user', 'spam_user', '--dry-run', '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(dry.exitCode).toBe(0);
      expect(JSON.parse(dry.stdout.trim())).toEqual({
        ok: true,
        data: {
          matched_count: 1,
          deleted_count: 0,
          deleted_dirs: [],
          deleted_files: [],
          dry_run: true,
        },
      });

      // Execute delete
      const execDel = await runCli(['delete', '--user', 'spam_user', '-y', '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(execDel.exitCode).toBe(0);
      expect(JSON.parse(execDel.stdout.trim()).data.deleted_count).toBe(1);
    }),
    20000
  );

  it('E2E: fetch validates mutually exclusive source flags before network access', async () => {
    const noneRes = await runCli(['fetch', '--json']);
    expect(noneRes.exitCode).toBe(1);
    expect(JSON.parse(noneRes.stdout.trim()).ok).toBe(false);

    const multiRes = await runCli(['fetch', '--following', '--recommended', '--json']);
    expect(multiRes.exitCode).toBe(1);
    expect(JSON.parse(multiRes.stdout.trim()).ok).toBe(false);
  }, 15000);

  it('E2E: auth --json handles authentication check gracefully with unified envelope', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract_auth_e2e_'));
    try {
      const { stdout } = await runCli(['auth', '--json'], { XTRACT_STORAGE_ROOT: tmpRoot });
      const parsed = JSON.parse(stdout.trim());
      expect(typeof parsed.ok).toBe('boolean');
      if (parsed.ok) {
        expect(parsed.data).toHaveProperty('authenticated', true);
      } else {
        expect(typeof parsed.error).toBe('string');
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }, 30000);
});
