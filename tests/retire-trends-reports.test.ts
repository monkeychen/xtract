import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { IPC_CHANNELS } from '../src/preload/channels.js';
import { Config } from '../src/main/config.js';
import { Storage } from '../src/main/storage/index.js';
import {
  getLLMProvider,
  OpenAICompatProvider,
  GeminiAccountProvider,
  applyReasoningParameters,
  PROVIDER_CONFIGS,
} from '../src/main/llm/index.js';

describe('v0.2.2 M1: Retire AI reports & trends while keeping LLM foundation (AC23.1, AC23.2)', () => {
  const tempDirs: string[] = [];
  const origStorageRoot = process.env.XTRACT_STORAGE_ROOT;

  afterEach(() => {
    if (origStorageRoot === undefined) {
      delete process.env.XTRACT_STORAGE_ROOT;
    } else {
      process.env.XTRACT_STORAGE_ROOT = origStorageRoot;
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('AC23.1: removes orphan reports/trends view, component, and summarizer files', () => {
    const retiredFiles = [
      'src/renderer/src/views/ReportsView.tsx',
      'src/renderer/src/views/TrendsView.tsx',
      'src/renderer/src/components/ThinkingBlock.tsx',
      'src/main/pipeline/summarizer.ts',
    ];
    for (const rel of retiredFiles) {
      expect(fs.existsSync(path.resolve(rel)), `${rel} should be deleted`).toBe(false);
    }
  });

  it('AC23.1: removes trends and digest IPC channels', () => {
    const channelKeys = Object.keys(IPC_CHANNELS);
    expect(channelKeys).not.toContain('TRENDS_FETCH');
    expect(channelKeys).not.toContain('TRENDS_DIGEST');
    expect(channelKeys).not.toContain('DIGEST_DAILY');
  });

  it('AC23.1: fresh Storage DB does not create trends_cache table and still reads legacy source_type="trends"', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract-m1-storage-'));
    tempDirs.push(tmpDir);
    const dbPath = path.join(tmpDir, 'tweets.db');
    const storage = new Storage(dbPath, path.join(tmpDir, 'articles'));

    try {
      storage.saveTweets(
        [
          {
            tweet_id: '777001',
            author_name: 'Legacy Author',
            author_username: 'legacy_author',
            text: 'Historical tweet captured under trends source_type',
            created_at: '2026-01-01T00:00:00Z',
            like_count: 10,
            retweet_count: 2,
          },
        ],
        'trends'
      );
      const saved = storage.getTweetById('777001');
      expect(saved).not.toBeNull();
      expect(saved?.source_type).toBe('trends');
    } finally {
      storage.close();
    }

    const db = new Database(dbPath, { readonly: true });
    try {
      const table = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='trends_cache'")
        .get();
      expect(table).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it('AC23.1: Config.ensureDirectories does not create reports/ directory and removes REPORTS_DIR', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract-m1-config-'));
    tempDirs.push(tmpDir);
    process.env.XTRACT_STORAGE_ROOT = tmpDir;

    Config.ensureDirectories();
    Config.ensureDirs();

    expect(fs.existsSync(path.join(tmpDir, 'data'))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'articles'))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'reports'))).toBe(false);
    expect('REPORTS_DIR' in Config).toBe(false);
  });

  it('AC23.2: keeps generic LLM foundation intact (7 providers, reasoning params, factory)', () => {
    expect(Object.keys(PROVIDER_CONFIGS)).toEqual(
      expect.arrayContaining([
        'openai',
        'deepseek',
        'qwen',
        'qwen_token_plan',
        'zhipu',
        'zhipu_code_plan',
        'minimax',
        'kimi',
        'gemini_api',
      ])
    );
    expect(typeof getLLMProvider).toBe('function');
    expect(typeof applyReasoningParameters).toBe('function');
    expect(new GeminiAccountProvider('gemini-3.8-flash').providerName).toContain('Google Gemini');
    expect(
      new OpenAICompatProvider({ provider: 'deepseek', apiKey: 'test-key' }).modelName
    ).toBe('deepseek-flash');
  });
});
