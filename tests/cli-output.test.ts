import { describe, it, expect } from 'vitest';
import { formatJsonOk, formatJsonError } from '../src/main/cli/output.js';

describe('CLI 统一 JSON 响应信封 (output.ts)', () => {
  it('formatJsonOk 输出 { ok: true, data } 合法 JSON', () => {
    const raw = formatJsonOk([{ tweet_id: '1' }]);
    expect(JSON.parse(raw)).toEqual({ ok: true, data: [{ tweet_id: '1' }] });
    expect(raw.endsWith('\n')).toBe(true);
  });

  it('formatJsonError 输出 { ok: false, error } 并在提供 data 时附带 data', () => {
    const raw1 = formatJsonError('认证已失效');
    expect(JSON.parse(raw1)).toEqual({ ok: false, error: '认证已失效' });

    const raw2 = formatJsonError('全部失败', { downloaded: [], failed: [{ tweet_id: '1', error: '404' }] });
    expect(JSON.parse(raw2)).toEqual({
      ok: false,
      error: '全部失败',
      data: { downloaded: [], failed: [{ tweet_id: '1', error: '404' }] },
    });
  });
});
