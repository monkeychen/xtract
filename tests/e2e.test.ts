import { describe, it, expect, beforeAll } from 'vitest';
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

describe('End-to-End (E2E) CLI & Pipeline Integration', () => {
  beforeAll(() => {
    const storage = new Storage();
    storage.saveTweets([
      {
        tweet_id: '2100170356271255650',
        text: 'Claude 3.7 Sonnet hybrid reasoning architecture released today.',
        author_id: '123456',
        author_name: 'AI Insider',
        author_username: 'ai_insider',
        created_at: new Date().toISOString(),
        like_count: 500,
        retweet_count: 100,
        reply_count: 50,
        has_rich_content: 1,
      } as any,
    ]);
    storage.close();
  });
  it('E2E: --version and -v both print the app version (exit 0)', async () => {
    const { version } = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
    // 回归背景：-v 曾未定义别名报 unknown option（commander 默认只给 -V）
    for (const flag of ['--version', '-v']) {
      const res = await runCli([flag]);
      expect(res.exitCode).toBe(0);
      expect(res.stdout).toContain(version);
    }
  });

  it('E2E: --help prints all crawl & LLM flags', async () => {
    const { stdout, exitCode } = await runCli(['--help']);
    expect(exitCode).toBe(0);
    expect(stdout).toContain('--trends');
    expect(stdout).toContain('--trends-digest');
    expect(stdout).toContain('--search');
    expect(stdout).toContain('--user');
    expect(stdout).toContain('--x-list');
    expect(stdout).toContain('--fetch-only');
    expect(stdout).toContain('--report-only');
    expect(stdout).toContain('--json');
    expect(stdout).toContain('--min-likes');
    expect(stdout).toContain('--min-retweets');
    expect(stdout).toContain('--provider');
    expect(stdout).toContain('--content-types');
    expect(stdout).toContain('--download-videos');
    expect(stdout).toContain('--bookmarked');
    expect(stdout).toContain('--brief');
  }, 15000);

  it('E2E: --list --json returns pure valid JSON array from SQLite', async () => {
    const { stdout, exitCode } = await runCli(['--list', '2', '--json']);
    expect(exitCode).toBe(0);
    const parsed = JSON.parse(stdout.trim());
    expect(Array.isArray(parsed)).toBe(true);
    if (parsed.length > 0) {
      expect(parsed[0]).toHaveProperty('tweet_id');
      expect(parsed[0]).toHaveProperty('author_name');
      expect(parsed[0]).toHaveProperty('text');
      expect(parsed[0]).toHaveProperty('local_markdown_path');
      expect(
        parsed[0].local_markdown_path === null || typeof parsed[0].local_markdown_path === 'string'
      ).toBe(true);
    }
  }, 15000);

  it('E2E: --view <id> --json returns structured JSON and exports Markdown', async () => {
    const { stdout, exitCode } = await runCli(['--view', '2100170356271255650', '--json']);
    expect(exitCode).toBe(0);
    const parsed = JSON.parse(stdout.trim());
    expect(parsed).toHaveProperty('tweet');
    expect(parsed.tweet.tweet_id).toBe('2100170356271255650');
    expect(parsed).toHaveProperty('exportedMarkdown');
    expect(Array.isArray(parsed.downloadedVideos)).toBe(true);
    if (parsed.exportedMarkdown) {
      expect(fs.existsSync(parsed.exportedMarkdown)).toBe(true);
    }
  }, 30000);

  it('E2E: --export --json exports markdown document and returns json confirmation', async () => {
    const { stdout, exitCode } = await runCli(['--export', '3', '--json']);
    expect(exitCode).toBe(0);
    const parsed = JSON.parse(stdout.trim());
    expect(parsed.status).toBe('ok');
    expect(parsed).toHaveProperty('file');
    expect(fs.existsSync(parsed.file)).toBe(true);
  }, 15000);

  it('E2E: --check-auth handles authentication check gracefully', async () => {
    // When no auth token or in headless check, it provides clear structured response or exit
    const { stdout, stderr } = await runCli(['--check-auth', '--json']);
    // Either valid session or structured error
    if (stdout.trim()) {
      const parsed = JSON.parse(stdout.trim());
      expect(parsed).toHaveProperty('status');
    } else {
      expect(stderr).toContain('认证');
    }
  }, 30000);

  it('E2E: --delete without filter aborts with safety error', async () => {
    const { stderr, exitCode } = await runCli(['--delete']);
    expect(exitCode).toBe(1);
    expect(stderr).toContain('至少一个筛选条件');
  }, 15000);

  it('E2E: --delete --user <name> --dry-run --json returns dryRun preview', async () => {
    const { stdout, exitCode } = await runCli([
      '--delete',
      '--user',
      'non_existent_author',
      '--dry-run',
      '--json',
    ]);
    expect(exitCode).toBe(0);
    const parsed = JSON.parse(stdout.trim());
    expect(parsed).toHaveProperty('matchedCount', 0);
  }, 15000);

  it('UT-5 E2E: --list --bookmarked --json returns only bookmarked tweets sorted by bookmarked_at with local_markdown_path', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract_cli_bm_'));
    try {
      const articlesDir = path.join(tmpRoot, 'articles');
      const storage = new Storage(path.join(tmpRoot, 'data', 'tweets.db'), articlesDir);
      storage.saveTweets([
        {
          tweet_id: 'cli_bm_1',
          text: 'Bookmarked article 1 (exported)',
          author_id: 'u1',
          author_name: 'Author One',
          author_username: 'author_one',
          created_at: '2026-11-29T10:00:00Z',
          like_count: 50,
          retweet_count: 5,
          reply_count: 1,
          is_article: true,
        },
        {
          tweet_id: 'cli_bm_2',
          text: 'Unbookmarked article 2',
          author_id: 'u2',
          author_name: 'Author Two',
          author_username: 'author_two',
          created_at: '2026-11-30T10:00:00Z',
          like_count: 500,
          retweet_count: 50,
          reply_count: 10,
          is_article: true,
        },
        {
          tweet_id: 'cli_bm_3',
          text: 'Bookmarked article 3 (not exported yet)',
          author_id: 'u3',
          author_name: 'Author Three',
          author_username: 'author_three',
          created_at: '2026-11-28T10:00:00Z',
          like_count: 80,
          retweet_count: 8,
          reply_count: 2,
          is_article: true,
        },
      ]);
      storage.setTweetBookmarked('cli_bm_3', true);
      storage.setTweetBookmarked('cli_bm_1', true);
      // Ensure deterministic bookmarked_at order: cli_bm_1 newer than cli_bm_3
      (storage as any).db
        .prepare('UPDATE tweets SET bookmarked_at = ? WHERE tweet_id = ?')
        .run('2026-11-30T01:00:00.000Z', 'cli_bm_3');
      (storage as any).db
        .prepare('UPDATE tweets SET bookmarked_at = ? WHERE tweet_id = ?')
        .run('2026-11-30T02:00:00.000Z', 'cli_bm_1');

      // Export only cli_bm_1 to local Page Bundle
      const exported = await storage.exportSingleTweetMarkdown('cli_bm_1', {
        downloadImages: false,
        downloadVideos: false,
      });
      storage.close();

      const { stdout, exitCode } = await runCli(['--list', '--bookmarked', '--json'], {
        XTRACT_STORAGE_ROOT: tmpRoot,
      });
      expect(exitCode).toBe(0);
      const parsed = JSON.parse(stdout.trim());
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed.length).toBe(2);
      expect(parsed[0].tweet_id).toBe('cli_bm_1');
      expect(parsed[0].is_bookmarked).toBe(true);
      expect(parsed[0].local_markdown_path).toBe(path.resolve(exported.filePath));
      expect(fs.existsSync(parsed[0].local_markdown_path)).toBe(true);

      expect(parsed[1].tweet_id).toBe('cli_bm_3');
      expect(parsed[1].is_bookmarked).toBe(true);
      expect(parsed[1].local_markdown_path).toBeNull();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  }, 15000);

  it('E2E: --list 50 --bookmarked --brief --json returns compact 6-field metadata without body text', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract_cli_brief_'));
    try {
      const articlesDir = path.join(tmpRoot, 'articles');
      const storage = new Storage(path.join(tmpRoot, 'data', 'tweets.db'), articlesDir);
      storage.saveTweets([
        {
          tweet_id: 'brief_1',
          text: '# Building Agentic CLIs\n\nLong article body that must NOT appear in brief JSON output.',
          author_id: 'u1',
          author_name: 'Alice',
          author_username: 'alice_dev',
          created_at: '2026-12-20T10:00:00Z',
          like_count: 120,
          retweet_count: 15,
          is_article: true,
        },
        {
          tweet_id: 'brief_2',
          text: 'Quick note without markdown export yet',
          author_id: 'u2',
          author_name: 'Bob',
          author_username: 'bob_dev',
          created_at: '2026-12-21T10:00:00Z',
          like_count: 30,
          retweet_count: 2,
        },
      ]);
      storage.setTweetBookmarked('brief_2', true);
      storage.setTweetBookmarked('brief_1', true);
      (storage as any).db
        .prepare('UPDATE tweets SET bookmarked_at = ? WHERE tweet_id = ?')
        .run('2026-12-27T01:00:00.000Z', 'brief_2');
      (storage as any).db
        .prepare('UPDATE tweets SET bookmarked_at = ? WHERE tweet_id = ?')
        .run('2026-12-27T02:00:00.000Z', 'brief_1');

      const exported = await storage.exportSingleTweetMarkdown('brief_1', {
        downloadImages: false,
        downloadVideos: false,
      });
      storage.close();

      const { stdout, exitCode } = await runCli(
        ['--list', '50', '--bookmarked', '--brief', '--json'],
        { XTRACT_STORAGE_ROOT: tmpRoot }
      );
      expect(exitCode).toBe(0);
      const parsed = JSON.parse(stdout.trim());
      expect(parsed).toEqual([
        {
          tweet_id: 'brief_1',
          title: 'Building Agentic CLIs',
          author_username: 'alice_dev',
          url: 'https://x.com/alice_dev/status/brief_1',
          bookmarked_at: '2026-12-27T02:00:00.000Z',
          local_markdown_path: path.resolve(exported.filePath),
        },
        {
          tweet_id: 'brief_2',
          title: 'Quick note without markdown export yet',
          author_username: 'bob_dev',
          url: 'https://x.com/bob_dev/status/brief_2',
          bookmarked_at: '2026-12-27T01:00:00.000Z',
          local_markdown_path: null,
        },
      ]);
      expect(parsed[0]).not.toHaveProperty('text');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  }, 15000);
});

