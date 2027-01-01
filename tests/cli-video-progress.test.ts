import { describe, it, expect } from 'vitest';
import {
  createCliVideoProgressReporter,
  formatVideoBytes,
} from '../src/main/cli/video-progress.js';

describe('CLI Video Progress Reporter (F36 / v0.2.6)', () => {
  it('formatVideoBytes formats B / KB / MB / GB cleanly', () => {
    expect(formatVideoBytes(0)).toBe('0 B');
    expect(formatVideoBytes(512)).toBe('512 B');
    expect(formatVideoBytes(1536)).toBe('1.5 KB');
    expect(formatVideoBytes(90 * 1024 * 1024)).toBe('90.0 MB');
    expect(formatVideoBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB');
  });

  it('non-TTY mode deduplicates repeated 0/25/50/75 callbacks and emits each milestone at most once without ANSI/CR', () => {
    const writes: string[] = [];
    const report = createCliVideoProgressReporter({
      write: (chunk) => writes.push(chunk),
      isTTY: false,
      prefix: '[2138669509494141080] ',
    });

    const total = 90 * 1024 * 1024;
    // Simulate 3 repeated 120ms ticks at each milestone (reproducing the reported 90MB symptom)
    const ticks = [0, 0, 0, 12, 25, 25, 25, 49, 50, 50, 50, 74, 75, 75, 75, 99, 100, 100];
    for (const percent of ticks) {
      report({
        index: 0,
        total: 1,
        videoUrl: 'https://video.twimg.com/test.mp4',
        downloadedBytes: Math.round((total * percent) / 100),
        totalBytes: total,
        percent,
      });
    }

    expect(writes).toHaveLength(5);
    expect(writes[0]).toContain('0%');
    expect(writes[1]).toContain('25%');
    expect(writes[2]).toContain('50%');
    expect(writes[3]).toContain('75%');
    expect(writes[4]).toContain('100%');
    for (const line of writes) {
      expect(line).toContain('[2138669509494141080] 下载视频 (1/1)');
      expect(line.endsWith('\n')).toBe(true);
      expect(line).not.toContain('\r');
      expect(line).not.toContain('\x1b[');
    }
  });

  it('non-TTY mode catches skipped exact milestones (e.g. 24% -> 26%) and emits 0% only once when totalBytes is 0', () => {
    const writes: string[] = [];
    const report = createCliVideoProgressReporter({
      write: (chunk) => writes.push(chunk),
      isTTY: false,
    });

    // Video 1 jumps straight over 25 and 50
    for (const p of [10, 26, 60, 88, 100]) {
      report({
        index: 0,
        total: 2,
        videoUrl: 'https://video.twimg.com/v1.mp4',
        downloadedBytes: p * 1000,
        totalBytes: 100000,
        percent: p,
      });
    }
    expect(writes.map((l) => l.match(/(\d+)%/)?.[1])).toEqual(['0', '25', '50', '75', '100']);

    // Video 2 has unknown Content-Length (totalBytes = 0, percent stays 0 until 100)
    writes.length = 0;
    for (let i = 0; i < 5; i++) {
      report({
        index: 1,
        total: 2,
        videoUrl: 'https://video.twimg.com/v2.mp4',
        downloadedBytes: (i + 1) * 512 * 1024,
        totalBytes: 0,
        percent: 0,
      });
    }
    report({
      index: 1,
      total: 2,
      videoUrl: 'https://video.twimg.com/v2.mp4',
      downloadedBytes: 3 * 1024 * 1024,
      totalBytes: 3 * 1024 * 1024,
      percent: 100,
    });
    expect(writes).toHaveLength(2);
    expect(writes[0]).toContain('0%');
    expect(writes[1]).toContain('100%');
  });

  it('TTY mode updates smoothly in place with \\r\\x1b[K and MB sizes, ending cleanly with a single newline at 100%', () => {
    const writes: string[] = [];
    const report = createCliVideoProgressReporter({
      write: (chunk) => writes.push(chunk),
      isTTY: true,
      prefix: '[2127845762830881151] ',
    });

    const total = 90 * 1024 * 1024;
    report({
      index: 0,
      total: 2,
      videoUrl: 'https://video.twimg.com/v1.mp4',
      downloadedBytes: 18 * 1024 * 1024,
      totalBytes: total,
      percent: 20,
    });
    report({
      index: 0,
      total: 2,
      videoUrl: 'https://video.twimg.com/v1.mp4',
      downloadedBytes: 38.2 * 1024 * 1024,
      totalBytes: total,
      percent: 42,
    });
    report({
      index: 0,
      total: 2,
      videoUrl: 'https://video.twimg.com/v1.mp4',
      downloadedBytes: total,
      totalBytes: total,
      percent: 100,
    });
    // Duplicate 100% callback should be ignored
    report({
      index: 0,
      total: 2,
      videoUrl: 'https://video.twimg.com/v1.mp4',
      downloadedBytes: total,
      totalBytes: total,
      percent: 100,
    });

    expect(writes).toHaveLength(3);
    expect(writes[0]).toBe('\r\x1b[K⬇️ [2127845762830881151] 下载视频 (1/2): 20% · 18.0 / 90.0 MB');
    expect(writes[1]).toBe('\r\x1b[K⬇️ [2127845762830881151] 下载视频 (1/2): 42% · 38.2 / 90.0 MB');
    expect(writes[2]).toBe('\r\x1b[K⬇️ [2127845762830881151] 下载视频 (1/2): 100% · 90.0 / 90.0 MB\n');

    // Switching to video 2 if previous video never reached 100% inserts a newline first
    writes.length = 0;
    report({
      index: 1,
      total: 2,
      videoUrl: 'https://video.twimg.com/v2.mp4',
      downloadedBytes: 1024 * 1024,
      totalBytes: 0,
      percent: 0,
    });
    expect(writes[0]).toBe('\r\x1b[K⬇️ [2127845762830881151] 下载视频 (2/2): 0% · 1.0 MB');
  });
});
