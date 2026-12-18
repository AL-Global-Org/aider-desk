import { spawnSync } from 'child_process';
import { join } from 'path';
import os from 'os';

import icon from '../../../resources/icon.png?asset';

import { isElectron } from '@/app';
import logger from '@/logger';
import { isSafeExternalUrl } from '@/utils/url-validation';

/**
 * Opens a URL either in external browser or a new BrowserWindow.
 * In Node/Docker environments, 'window' falls back to external with a warning.
 *
 * @param url - URL to open
 * @param target - Where to open: 'external' (system browser) or 'window' (new Electron window)
 * @param title - Window title (only used when opening in a new window)
 */
export const openUrl = async (url: string, target: 'external' | 'window' = 'window', title?: string): Promise<Electron.BrowserWindow | null> => {
  logger.debug(`[openUrl] Opening URL: ${url} (position: ${target})`);

  if (isElectron()) {
    const { shell, BrowserWindow } = await import('electron');

    if (target === 'window') {
      const isInternalRoute = url.startsWith('#/');
      if (!isInternalRoute && !isSafeExternalUrl(url)) {
        logger.warn(`[openUrl] Blocked opening window with unsafe URL scheme: ${url}`);
        return null;
      }

      try {
        const win = new BrowserWindow({
          width: 1200,
          height: 800,
          title: title || 'AiderDesk',
          icon,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
          },
        });
        win.removeMenu();
        win.maximize();

        win.webContents.setWindowOpenHandler((details) => {
          if (isSafeExternalUrl(details.url)) {
            void shell.openExternal(details.url);
          } else {
            logger.warn(`[openUrl] Blocked opening window with unsafe URL scheme: ${details.url}`);
          }
          return { action: 'deny' };
        });

        // If URL starts with #/, it's an internal app route
        let loadUrl = url;
        if (isInternalRoute) {
          loadUrl = process.env['ELECTRON_RENDERER_URL']
            ? `${process.env['ELECTRON_RENDERER_URL']}${url}`
            : `file://${join(__dirname, '../renderer/index.html')}${url}`;
        }

        await win.loadURL(loadUrl);
        return win;
      } catch (error) {
        logger.error('[openUrl] Failed to create BrowserWindow:', error);
        throw error;
      }
    } else {
      if (!isSafeExternalUrl(url)) {
        logger.warn(`[openUrl] Blocked opening URL with unsafe scheme: ${url}`);
        return null;
      }
      await shell.openExternal(url);
      return null;
    }
  } else {
    if (target === 'window') {
      logger.warn('[openUrl] Opening URL in window not supported in headless mode, opening externally');
    }
    if (!isSafeExternalUrl(url)) {
      logger.warn(`[openUrl] Blocked opening URL with unsafe scheme: ${url}`);
      return null;
    }
    openInExternalBrowser(url);
    return null;
  }
};

/**
 * Opens a URL in the system's default browser using platform-specific commands.
 * Works in Node.js environments without Electron.
 */
const openInExternalBrowser = (url: string): void => {
  try {
    const browser = process.env.PLANNOTATOR_BROWSER || process.env.BROWSER;
    const platform = process.platform;
    const wsl = platform === 'linux' && os.release().toLowerCase().includes('microsoft');

    let command: string;
    let args: string[];
    if (browser) {
      if (process.env.PLANNOTATOR_BROWSER && platform === 'darwin') {
        command = 'open';
        args = ['-a', browser, url];
      } else {
        command = browser;
        args = [url];
      }
    } else if (platform === 'win32' || wsl) {
      command = 'rundll32.exe';
      args = ['url.dll,FileProtocolHandler', url];
    } else if (platform === 'darwin') {
      command = 'open';
      args = [url];
    } else {
      command = 'xdg-open';
      args = [url];
    }

    const result = spawnSync(command, args, { stdio: 'ignore', shell: false });
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new Error(`[openUrl] External browser command failed with exit code: ${result.status}`);
    }
  } catch (error) {
    logger.error('[openUrl] Failed to open URL in external browser:', error);
    throw error;
  }
};
