import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isAllSelected, resetStudioOverlays } from '../src/renderer/src/views/studio/logic.js';
import { resolveSingleOutputTarget } from '../src/main/cli/argv.js';
import { Storage } from '../src/main/storage/index.js';

/**
 * 已修复缺陷的回归护栏（全部直接调用真实生产代码，禁止恒真自建断言）
 */

describe('缺陷1: allChecked 全选语义（已修复）', () => {
  it('must not equate "all selected" with equal set sizes', () => {
    // 关键词过滤后可见项变少，勾选集合仍持有被过滤掉的 id。
    // 按大小比较会误判为「未全选」，按包含关系判断才是正确语义。
    const visible = ['a', 'b'];
    const checked = new Set(['a', 'b', 'c', 'd', 'e']);
    expect(checked.size === visible.length).toBe(false);
    expect(isAllSelected(visible, checked)).toBe(true);
  });
});

describe('缺陷2 & 4-7: 单篇导出路径派生与无作者名兜底（真实调用 resolveSingleOutputTarget & Storage）', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('derives real bundleDir and mdFile for default dir, custom dir, and custom .md file', () => {
    const baseDir = path.join(os.tmpdir(), 'xtract-kd-base');
    const customDir = path.join(os.tmpdir(), 'xtract-kd-custom');
    const customMd = path.join(os.tmpdir(), 'xtract-kd-note', 'saved.md');

    const defaultRes = resolveSingleOutputTarget(undefined, baseDir, 'karpathy', '2001');
    expect(defaultRes.bundleDir).toBe(path.join(baseDir, 'karpathy', '2001'));
    expect(defaultRes.mdFile).toBe(path.join(baseDir, 'karpathy', '2001', 'index.md'));

    const customDirRes = resolveSingleOutputTarget(customDir, baseDir, 'karpathy', '2001');
    expect(customDirRes.bundleDir).toBe(path.join(path.resolve(customDir), 'karpathy', '2001'));
    expect(customDirRes.mdFile).toBe(path.join(path.resolve(customDir), 'karpathy', '2001', 'index.md'));

    const customMdRes = resolveSingleOutputTarget(customMd, baseDir, 'karpathy', '2001');
    expect(customMdRes.mdFile).toBe(path.resolve(customMd));
    expect(customMdRes.bundleDir).toBe(path.dirname(path.resolve(customMd)));
  });

  it('falls back to "unknown" directory in real Storage.exportSingleTweetMarkdown when author_username is empty', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtract-kd-storage-'));
    tempDirs.push(tmpDir);
    const dbPath = path.join(tmpDir, 'tweets.db');
    const articlesDir = path.join(tmpDir, 'articles');
    const storage = new Storage(dbPath, articlesDir);

    try {
      storage.saveTweets([
        {
          tweet_id: '2001',
          author_name: 'Unknown',
          author_username: '',
          text: 'Missing username fallback test',
          created_at: '2026-12-01T00:00:00Z',
          like_count: 1,
          retweet_count: 0,
        },
        {
          tweet_id: '2002',
          author_name: 'Karpathy',
          author_username: 'karpathy',
          text: 'Normal author test',
          created_at: '2026-12-01T00:00:00Z',
          like_count: 5,
          retweet_count: 1,
        },
      ]);

      const fallbackRes = await storage.exportSingleTweetMarkdown('2001', { downloadImages: false });
      expect(fallbackRes.filePath).toBe(path.join(articlesDir, 'unknown', '2001', 'index.md'));
      expect(fs.existsSync(fallbackRes.filePath)).toBe(true);
      expect(storage.resolveLocalMarkdownPath({ tweet_id: '2001', author_username: '' })).toBe(
        fallbackRes.filePath
      );

      const normalRes = await storage.exportSingleTweetMarkdown('2002', { downloadImages: false });
      expect(normalRes.filePath).toBe(path.join(articlesDir, 'karpathy', '2002', 'index.md'));
      expect(fs.existsSync(normalRes.filePath)).toBe(true);
      expect(storage.resolveLocalMarkdownPath({ tweet_id: '2002', author_username: 'karpathy' })).toBe(
        normalRes.filePath
      );
    } finally {
      storage.close();
    }
  });
});

describe('缺陷3: 切源重置悬空浮层（真实调用 resetStudioOverlays）', () => {
  it('closes all delete, batch-export, and lightbox overlays in one batch', () => {
    const state = {
      deleteConfirmOpen: true,
      batchDeleteConfirmOpen: true,
      batchExportDialogOpen: true,
      previewImage: 'https://pbs.twimg.com/media/demo.jpg' as string | null,
    };

    resetStudioOverlays({
      setDeleteConfirmOpen: (v) => {
        state.deleteConfirmOpen = v;
      },
      setBatchDeleteConfirmOpen: (v) => {
        state.batchDeleteConfirmOpen = v;
      },
      setBatchExportDialogOpen: (v) => {
        state.batchExportDialogOpen = v;
      },
      setPreviewImage: (v) => {
        state.previewImage = v;
      },
    });

    expect(state.deleteConfirmOpen).toBe(false);
    expect(state.batchDeleteConfirmOpen).toBe(false);
    expect(state.batchExportDialogOpen).toBe(false);
    expect(state.previewImage).toBeNull();
  });
});

describe('缺陷8: 硬编码假凭据（已修复）', () => {
  it('must not ship a placeholder API key that resembles a real credential', () => {
    const dir = path.resolve('src/renderer/src');
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) {
          const src = fs.readFileSync(full, 'utf8');
          if (/DummyKeyForPrototype|cza5500\d/.test(src)) offenders.push(full);
        }
      }
    };
    walk(dir);
    expect(offenders).toEqual([]);
  });
});
