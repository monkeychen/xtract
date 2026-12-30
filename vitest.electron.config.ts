import { defineConfig } from 'vitest/config';
import path from 'node:path';

/**
 * 真实 Electron 桌面端全栈 E2E 专用配置（pnpm test:electron）。
 * 必须在 `pnpm build` 产出最新 dist/ 与 dist-electron/ 之后运行。
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  test: {
    root: path.resolve(import.meta.dirname),
    include: ['tests/electron-gui.e2e.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
