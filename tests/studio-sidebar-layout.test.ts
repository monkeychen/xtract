import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_STORAGE_KEY,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  clampSidebarWidth,
} from '../src/renderer/src/views/studio/logic.js';

describe('Studio Sidebar Layout & Resize Bounds (v0.2.4)', () => {
  it('exports expected default, min, max width constants and storage keys', () => {
    expect(DEFAULT_SIDEBAR_WIDTH).toBe(380);
    expect(MIN_SIDEBAR_WIDTH).toBe(280);
    expect(MAX_SIDEBAR_WIDTH).toBe(560);
    expect(SIDEBAR_WIDTH_STORAGE_KEY).toBe('xtract:studio:sidebarWidth');
    expect(SIDEBAR_COLLAPSED_STORAGE_KEY).toBe('xtract:studio:sidebarCollapsed');
  });

  it('falls back to DEFAULT_SIDEBAR_WIDTH for NaN or non-finite inputs', () => {
    expect(clampSidebarWidth(Number.NaN)).toBe(380);
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY)).toBe(380);
    expect(clampSidebarWidth(Number.NEGATIVE_INFINITY)).toBe(380);
  });

  it('clamps below MIN_SIDEBAR_WIDTH (280) and above MAX_SIDEBAR_WIDTH (560)', () => {
    expect(clampSidebarWidth(120)).toBe(280);
    expect(clampSidebarWidth(279)).toBe(280);
    expect(clampSidebarWidth(280)).toBe(280);
    expect(clampSidebarWidth(420)).toBe(420);
    expect(clampSidebarWidth(560)).toBe(560);
    expect(clampSidebarWidth(900)).toBe(560);
  });

  it('respects 50% container width cap on narrow viewports while never dropping below MIN_SIDEBAR_WIDTH', () => {
    // 900px 窗口上限 450px
    expect(clampSidebarWidth(520, 900)).toBe(450);
    expect(clampSidebarWidth(400, 900)).toBe(400);
    // 1400px 窗口仍封顶 MAX_SIDEBAR_WIDTH (560px)
    expect(clampSidebarWidth(650, 1400)).toBe(560);
    // 极窄 500px 容器下不低于 MIN_SIDEBAR_WIDTH (280px)
    expect(clampSidebarWidth(350, 500)).toBe(280);
  });

  it('rounds fractional pixel widths to integers', () => {
    expect(clampSidebarWidth(399.6)).toBe(400);
    expect(clampSidebarWidth(300.2)).toBe(300);
  });
});
