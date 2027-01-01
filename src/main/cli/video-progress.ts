import type { ExportVideoProgressHandler } from '../storage/exporter.js';

export interface CliVideoProgressOptions {
  write: (chunk: string) => void;
  isTTY: boolean;
  prefix?: string;
}

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/**
 * Formats byte count into a human-readable size string (B / KB / MB / GB).
 */
export function formatVideoBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe >= GB) return `${(safe / GB).toFixed(2)} GB`;
  if (safe >= MB) return `${(safe / MB).toFixed(1)} MB`;
  if (safe >= KB) return `${(safe / KB).toFixed(1)} KB`;
  return `${Math.round(safe)} B`;
}

function formatVideoSizeSuffix(downloadedBytes: number, totalBytes: number): string {
  const dl = Number.isFinite(downloadedBytes) && downloadedBytes > 0 ? downloadedBytes : 0;
  const total = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0;

  if (total > 0) {
    if (total >= GB && dl >= GB) {
      return ` · ${(dl / GB).toFixed(2)} / ${(total / GB).toFixed(2)} GB`;
    }
    if (total >= MB && total < GB && dl >= MB) {
      return ` · ${(dl / MB).toFixed(1)} / ${(total / MB).toFixed(1)} MB`;
    }
    if (total >= KB && total < MB && dl >= KB) {
      return ` · ${(dl / KB).toFixed(1)} / ${(total / KB).toFixed(1)} KB`;
    }
    return ` · ${formatVideoBytes(dl)} / ${formatVideoBytes(total)}`;
  }

  if (dl > 0) {
    return ` · ${formatVideoBytes(dl)}`;
  }
  return '';
}

/**
 * Creates a CLI stderr video download progress reporter:
 * - TTY (`isTTY === true`): smooth single-line in-place refresh using `\r\x1b[K` with live MB progress,
 *   ending with a single newline at 100%.
 * - Non-TTY (`isTTY === false`): deduplicated milestone lines (`0% / 25% / 50% / 75% / 100%`),
 *   at most once per video per milestone, with zero `\r` or ANSI escape sequences.
 */
export function createCliVideoProgressReporter(
  options: CliVideoProgressOptions
): ExportVideoProgressHandler {
  const { write, isTTY } = options;
  const prefix = options.prefix ?? '';

  // TTY state
  let activeTtyIndex: number | null = null;
  let activeTtyFinished = true;
  const completedTtyIndexes = new Set<number>();

  // Non-TTY state: video index -> last emitted milestone (-1 means none yet)
  const lastMilestoneByIndex = new Map<number, number>();

  return (p) => {
    const safePercent = Math.max(0, Math.min(100, Math.round(p.percent)));
    const label = `⬇️ ${prefix}下载视频 (${p.index + 1}/${p.total})`;

    if (isTTY) {
      if (safePercent >= 100 && completedTtyIndexes.has(p.index)) {
        return;
      }
      if (activeTtyIndex !== null && activeTtyIndex !== p.index && !activeTtyFinished) {
        write('\n');
      }
      const sizeSuffix = formatVideoSizeSuffix(p.downloadedBytes, p.totalBytes);
      const line = `${label}: ${safePercent}%${sizeSuffix}`;
      activeTtyIndex = p.index;

      if (safePercent >= 100) {
        completedTtyIndexes.add(p.index);
        activeTtyFinished = true;
        write(`\r\x1b[K${line}\n`);
      } else {
        activeTtyFinished = false;
        write(`\r\x1b[K${line}`);
      }
      return;
    }

    const milestone = safePercent >= 100 ? 100 : Math.floor(safePercent / 25) * 25;
    const prev = lastMilestoneByIndex.get(p.index) ?? -1;
    if (milestone <= prev) {
      return;
    }
    lastMilestoneByIndex.set(p.index, milestone);
    const sizeSuffix = formatVideoSizeSuffix(p.downloadedBytes, p.totalBytes);
    write(`${label}: ${milestone}%${sizeSuffix}\n`);
  };
}
