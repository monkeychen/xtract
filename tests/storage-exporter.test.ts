import { describe, it, expect } from 'vitest';
import {
  normalizeExportTweetBody,
  collectTweetVideoUrls,
  deriveImageFilenameParts,
} from '../src/main/storage/exporter.js';

describe('Storage Exporter Shared Helpers (AC25.1)', () => {
  it('normalizeExportTweetBody cleans escaped newlines, trailing media t.co, and expands t.co links', () => {
    const body = normalizeExportTweetBody({
      text: 'Line 1\\nLine 2\\r\\nRead https://t.co/abc123 https://t.co/media999',
      media_urls: ['https://pbs.twimg.com/media/photo1.jpg'],
      urls: ['https://github.com/karpathy/nanoGPT'],
    });

    expect(body).toContain('Line 1\nLine 2\n');
    expect(body).toContain('[github.com](https://github.com/karpathy/nanoGPT)');
    expect(body).not.toContain('https://t.co/media999');
  });

  it('normalizeExportTweetBody preserves trailing t.co when explicitly listed in urls', () => {
    const body = normalizeExportTweetBody({
      text: 'Check link https://t.co/keepme',
      media_urls: ['https://pbs.twimg.com/media/photo1.jpg'],
      urls: ['https://t.co/keepme'],
    });
    expect(body).toContain('https://t.co/keepme');
  });

  it('collectTweetVideoUrls deduplicates video_url, media_urls, and inline video markdown in order', () => {
    const urls = collectTweetVideoUrls(
      {
        video_url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/a.mp4',
        media_urls: [
          'https://pbs.twimg.com/media/pic.jpg',
          'https://video.twimg.com/ext_tw_video/1/pu/vid/a.mp4',
          'https://video.twimg.com/ext_tw_video/2/pu/vid/b.mp4',
        ],
      },
      'Intro\n🎬 [视频](https://video.twimg.com/ext_tw_video/2/pu/vid/b.mp4 "poster=https://p.jpg")\n🎬 [视频](https://video.twimg.com/ext_tw_video/3/pu/vid/c.mp4)\n'
    );

    expect(urls).toEqual([
      'https://video.twimg.com/ext_tw_video/1/pu/vid/a.mp4',
      'https://video.twimg.com/ext_tw_video/2/pu/vid/b.mp4',
      'https://video.twimg.com/ext_tw_video/3/pu/vid/c.mp4',
    ]);
  });

  it('deriveImageFilenameParts extracts extension from pathname or format query and sanitizes stem', () => {
    expect(
      deriveImageFilenameParts('https://pbs.twimg.com/media/G9xABC123?format=png&name=large', 0)
    ).toEqual({ ext: '.png', cleanStem: 'G9xABC123' });

    expect(
      deriveImageFilenameParts('https://pbs.twimg.com/media/photo_final.webp', 2)
    ).toEqual({ ext: '.webp', cleanStem: 'photo_final' });

    expect(deriveImageFilenameParts('not-a-valid-url', 1)).toEqual({
      ext: '.jpg',
      cleanStem: 'img_2',
    });
  });
});
