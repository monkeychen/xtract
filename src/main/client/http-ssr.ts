import { Config } from '../config.js';
import type { Tweet } from '../types.js';
import { extractSsrTweetPayloadsFromHtml, parseTweetResult } from './parser.js';
import { buildXCookieHeader } from './hidden-browser.js';

export function isLoopbackHost(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

/**
 * 纯 Node.js HTTP SSR 直取单推 / X Article（含全部内嵌推文卡片与视频链接）：
 * - 零浏览器启动、零弹窗，耗时约 0.7~1.2 秒；
 * - 适用于 X 新版 x-web (TanStack Router SSR) 直出页面。
 */
export async function fetchTweetThreadViaHttpSsr(
  targetUrl: string,
  cleanId: string,
  options?: { cookieHeader?: string; proxyUrl?: string; timeoutMs?: number }
): Promise<Tweet[]> {
  const cookieHeader = options?.cookieHeader !== undefined ? options.cookieHeader : buildXCookieHeader();
  const proxyUrl = options?.proxyUrl !== undefined ? options.proxyUrl : Config.HTTP_PROXY;
  const timeoutMs = options?.timeoutMs ?? 20000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { fetch: undiciFetch, ProxyAgent } = await import('undici');
    const fetchOpts: Record<string, unknown> = {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      redirect: 'follow',
      signal: controller.signal,
    };
    if (proxyUrl && !isLoopbackHost(targetUrl)) {
      fetchOpts.dispatcher = new ProxyAgent(proxyUrl);
    }

    const res = await undiciFetch(targetUrl, fetchOpts as any);
    if (!res.ok) return [];
    const html = await res.text();
    const ssrPayloads = extractSsrTweetPayloadsFromHtml(html);
    if (ssrPayloads.size === 0) return [];

    let rawMain: any = null;
    const embeddedMap = new Map<string, Tweet>();
    for (const [restId, rawMerged] of ssrPayloads.entries()) {
      if (restId === cleanId) {
        rawMain = rawMerged;
      } else {
        const emb = parseTweetResult(rawMerged);
        if (emb && emb.tweet_id) {
          embeddedMap.set(emb.tweet_id, emb);
        }
      }
    }

    if (!rawMain) return [];
    const enrichedMain = parseTweetResult(rawMain, embeddedMap);
    if (!enrichedMain || !enrichedMain.tweet_id) return [];

    return [enrichedMain, ...Array.from(embeddedMap.values())];
  } finally {
    clearTimeout(timer);
  }
}
