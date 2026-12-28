import { Config } from './config.js';
import { resolveUserArgs, resolveVersion } from './cli/argv.js';
import { executeCli } from './cli/index.js';
import { createRequire } from 'node:module';

// Dual-mode dispatcher: determine CLI vs GUI
// 判定逻辑见 src/main/cli/argv.ts —— Electron 打包后 argv 少一层脚本路径，
// 用数组长度判断会让 dmg 用户完全进不了 CLI。
const nodeRequire = createRequire(import.meta.url);

/** CLI 版本号：优先取 Electron 应用版本（打包后与 DMG 名一致），否则读 package.json */
function cliVersion(): string {
  return resolveVersion(
    () => {
      const electron = nodeRequire('electron');
      return electron?.app?.isPackaged && typeof electron.app.getVersion === 'function'
        ? electron.app.getVersion()
        : null;
    },
    () => {
      // src/main/cli → src/main → src → 项目根；打包后 dist-electron/main → asar 根
      for (const rel of ['../../../package.json', '../../package.json', '../package.json']) {
        try {
          return nodeRequire(rel).version ?? null;
        } catch {
          /* 尝试下一个候选路径 */
        }
      }
      return null;
    }
  );
}

/**
 * 提示里展示的命令前缀。
 * 打包用户没有 pnpm，必须给可直接复制执行的真实可执行文件路径。
 */
const cmdHint = process.versions.electron ? `"${process.execPath}"` : 'pnpm dev:cli --';

const userArgs = resolveUserArgs(process.argv, {
  isElectron: Boolean(process.versions.electron),
  isDefaultApp: Boolean(process.defaultApp),
});
const isCLI = userArgs.length > 0;

if (isCLI) {
  const finish = (code: number) => {
    process.exitCode = code;
    const t = setTimeout(() => process.exit(code), 50);
    // 若事件循环已排空则自然退出，timer 不阻止进程结束
    (t as any).unref?.();
  };

  Config.detectLocalProxy()
    .then(() =>
      executeCli(userArgs, undefined, {
        version: cliVersion(),
        cmdHint,
      })
    )
    .then((code) => finish(code))
    .catch((err: any) => {
      process.stderr.write(`❌ 执行出错: ${err?.message || err}\n`);
      finish(1);
    });
} else {
  // Lazy import electron only when launching GUI
  import('electron').then(async ({ app, BrowserWindow, session, protocol }) => {
    const { registerIpcHandlers } = await import('./ipc/index.js');
    const { XTRACT_MEDIA_SCHEME, handleMediaProtocolRequest } = await import('./media-protocol.js');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');

    // 禁用非代理 WebRTC UDP 探针，消除 stun.l.google.com (-105) 噪声日志并防止泄露本地 IP
    app.commandLine?.appendSwitch?.('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');

    // 在 app.whenReady() 前声明受控本地媒体特权协议，启用 stream: true 以支持 <video> Range 拖动
    if (typeof protocol?.registerSchemesAsPrivileged === 'function') {
      protocol.registerSchemesAsPrivileged([
        {
          scheme: XTRACT_MEDIA_SCHEME,
          privileges: {
            standard: true,
            secure: true,
            supportFetchAPI: true,
            stream: true,
          },
        },
      ]);
    }

    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const fs = await import('node:fs');
    let preloadPath = path.resolve(__dirname, '../preload/index.cjs');
    if (!fs.existsSync(preloadPath)) {
      preloadPath = path.resolve(__dirname, '../preload/index.js');
    }

    let mainWindow: InstanceType<typeof BrowserWindow> | null = null;
    let isQuitting = false;

    const createWindow = () => {
      const win = new BrowserWindow({
        width: 1280,
        height: 850,
        minWidth: 900,
        minHeight: 600,
        title: 'Xtract - Intelligence Radar & AI Digest',
        backgroundColor: '#faf7f0',
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          preload: preloadPath,
        },
      });

      mainWindow = win;
      registerIpcHandlers(win);

      const devServerUrl = process.env.VITE_DEV_SERVER_URL;
      if (devServerUrl) {
        win.loadURL(devServerUrl);
      } else {
        const prodIndexPath = path.resolve(__dirname, '../../dist/renderer/index.html');
        if (fs.existsSync(prodIndexPath)) {
          win.loadFile(prodIndexPath);
        } else {
          win.loadURL('http://localhost:5173');
        }
      }

      // macOS 原生交互标准：用户点左上角 X 时隐藏而非销毁，点 Dock 图标无感毫秒级唤起
      win.on('close', (e) => {
        if (process.platform === 'darwin' && !isQuitting) {
          e.preventDefault();
          win.hide();
        }
      });

      win.on('closed', () => {
        mainWindow = null;
      });

      return win;
    };

    app.whenReady().then(async () => {
      // 启动前极速探活本机常见科学上网代理 (8118/7890/7897 等)，彻底解决直连 ERR_CONNECTION_CLOSED
      const proxyUrl = await Config.detectLocalProxy();
      if (proxyUrl && session.defaultSession) {
        await session.defaultSession.setProxy({
          proxyRules: proxyUrl,
        });
        process.stderr.write(`🌐 Electron 会话已成功挂载本地代理通道: ${proxyUrl}\n`);
      }

      // 为推特多媒体与视频流注入官方 Referer 和 Origin，彻底杜绝防盗链 403 导致媒体控制条禁用
      if (session.defaultSession) {
        session.defaultSession.webRequest.onBeforeSendHeaders(
          { urls: ['*://*.twimg.com/*', '*://video.twimg.com/*'] },
          (details, callback) => {
            const headers = { ...details.requestHeaders };
            headers['Referer'] = 'https://x.com/';
            headers['Origin'] = 'https://x.com';
            callback({ cancel: false, requestHeaders: headers });
          }
        );
      }

      // 注册受控本地视频/媒体协议，支持离线秒播与 Range 拖动（严格限定在 Config.ARTICLES_DIR 内）
      if (typeof protocol?.handle === 'function') {
        protocol.handle(XTRACT_MEDIA_SCHEME, (request) =>
          handleMediaProtocolRequest(request, Config.ARTICLES_DIR)
        );
      }

      createWindow();
    });

    app.on('before-quit', () => {
      isQuitting = true;
    });

    app.on('activate', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      } else {
        createWindow();
      }
    });

    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') app.quit();
    });
  });
}
