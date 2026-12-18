import os from 'os';
import { spawnSync, type SpawnSyncReturns } from 'child_process';

import { shell } from 'electron';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { isElectron } from '@/app';
import logger from '@/logger';
import { openUrl } from '@/utils/open-url';
import { isSafeExternalUrl } from '@/utils/url-validation';

vi.mock('child_process', () => ({
  spawnSync: vi.fn(() => ({ status: 0 })),
}));

vi.mock('os', () => ({
  default: {
    release: vi.fn(() => '5.15.0-generic'),
    EOL: '\n',
  },
  release: vi.fn(() => '5.15.0-generic'),
}));

vi.mock('../../../../resources/icon.png?asset', () => ({
  default: 'mocked-icon.png',
}));

vi.mock('@/app', () => ({
  isElectron: vi.fn(),
}));

const { MockBrowserWindow, createdWindows } = vi.hoisted(() => {
  const createdWindows: MockBrowserWindow[] = [];

  class MockBrowserWindow {
    loadURL = vi.fn().mockResolvedValue(undefined);
    removeMenu = vi.fn();
    maximize = vi.fn();
    webContents = {
      setWindowOpenHandler: vi.fn(),
    };

    constructor() {
      createdWindows.push(this);
    }
  }

  return { MockBrowserWindow, createdWindows };
});

vi.mock('electron', () => ({
  shell: {
    openExternal: vi.fn(),
  },
  BrowserWindow: MockBrowserWindow,
}));

vi.mock('@/logger', () => ({
  default: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));

const spawnResult = (overrides: Partial<SpawnSyncReturns<string>> = {}): SpawnSyncReturns<string> => ({
  pid: 1234,
  output: [null, '', ''],
  stdout: '',
  stderr: '',
  signal: null,
  status: 0,
  ...overrides,
});

const originalPlatform = process.platform;
const originalPlannotatorBrowser = process.env.PLANNOTATOR_BROWSER;
const originalBrowser = process.env.BROWSER;

const setPlatform = (platform: string): void => {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
};

const mockedSpawnSync = vi.mocked(spawnSync);
const mockedIsElectron = vi.mocked(isElectron);
const mockedRelease = vi.mocked(os.release);

const SAFE_URL = 'https://example.com/path';

describe('openUrl', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createdWindows.length = 0;
    setPlatform('linux');
    mockedRelease.mockReturnValue('5.15.0-generic');
    mockedSpawnSync.mockReturnValue(spawnResult());
    delete process.env.PLANNOTATOR_BROWSER;
    delete process.env.BROWSER;
  });

  afterAll(() => {
    setPlatform(originalPlatform);
    if (originalPlannotatorBrowser === undefined) {
      delete process.env.PLANNOTATOR_BROWSER;
    } else {
      process.env.PLANNOTATOR_BROWSER = originalPlannotatorBrowser;
    }
    if (originalBrowser === undefined) {
      delete process.env.BROWSER;
    } else {
      process.env.BROWSER = originalBrowser;
    }
  });

  describe('headless mode (no Electron)', () => {
    beforeEach(() => {
      mockedIsElectron.mockReturnValue(false);
    });

    it('uses xdg-open with the URL as a separate argument on Linux', async () => {
      await openUrl(SAFE_URL, 'external');

      expect(mockedSpawnSync).toHaveBeenCalledWith('xdg-open', [SAFE_URL], { stdio: 'ignore', shell: false });
    });

    it('uses the BROWSER binary with the URL as a separate argument on Linux', async () => {
      process.env.BROWSER = '/usr/bin/firefox';

      await openUrl(SAFE_URL, 'external');

      expect(mockedSpawnSync).toHaveBeenCalledWith('/usr/bin/firefox', [SAFE_URL], { stdio: 'ignore', shell: false });
    });

    it('uses open -a on macOS with PLANNOTATOR_BROWSER', async () => {
      setPlatform('darwin');
      process.env.PLANNOTATOR_BROWSER = '/Applications/Firefox.app';

      await openUrl(SAFE_URL, 'external');

      expect(mockedSpawnSync).toHaveBeenCalledWith('open', ['-a', '/Applications/Firefox.app', SAFE_URL], {
        stdio: 'ignore',
        shell: false,
      });
    });

    it('uses open on macOS without a browser override', async () => {
      setPlatform('darwin');

      await openUrl(SAFE_URL, 'external');

      expect(mockedSpawnSync).toHaveBeenCalledWith('open', [SAFE_URL], { stdio: 'ignore', shell: false });
    });

    it('uses rundll32.exe without cmd.exe on Windows', async () => {
      setPlatform('win32');

      await openUrl(SAFE_URL, 'external');

      expect(mockedSpawnSync).toHaveBeenCalledWith('rundll32.exe', ['url.dll,FileProtocolHandler', SAFE_URL], {
        stdio: 'ignore',
        shell: false,
      });
    });

    it('uses rundll32.exe without cmd.exe on WSL when no browser override is set', async () => {
      mockedRelease.mockReturnValue('5.15.0-microsoft-standard-WSL2');

      await openUrl(SAFE_URL, 'external');

      expect(mockedSpawnSync).toHaveBeenCalledWith('rundll32.exe', ['url.dll,FileProtocolHandler', SAFE_URL], {
        stdio: 'ignore',
        shell: false,
      });
    });

    it('spawns the custom BROWSER binary directly on Windows and WSL without cmd.exe', async () => {
      mockedRelease.mockReturnValue('5.15.0-microsoft-standard-WSL2');
      process.env.BROWSER = '/mnt/c/Program Files/Mozilla Firefox/firefox.exe';

      await openUrl(SAFE_URL, 'external');

      expect(mockedSpawnSync).toHaveBeenCalledWith('/mnt/c/Program Files/Mozilla Firefox/firefox.exe', [SAFE_URL], {
        stdio: 'ignore',
        shell: false,
      });
    });

    it('never passes metacharacter URLs through a shell on Linux or Windows', async () => {
      const trickyUrl = 'https://example.com/$(rm -rf /)?x=`id`&y=a;b|c';
      expect(isSafeExternalUrl(trickyUrl)).toBe(true);

      await openUrl(trickyUrl, 'external');
      expect(mockedSpawnSync).toHaveBeenCalledWith('xdg-open', [trickyUrl], { stdio: 'ignore', shell: false });

      mockedSpawnSync.mockClear();
      setPlatform('win32');

      await openUrl(trickyUrl, 'external');
      expect(mockedSpawnSync).toHaveBeenCalledWith('rundll32.exe', ['url.dll,FileProtocolHandler', trickyUrl], {
        stdio: 'ignore',
        shell: false,
      });
    });

    it('throws when the browser command fails', async () => {
      mockedSpawnSync.mockReturnValue(spawnResult({ status: 1 }));

      await expect(openUrl(SAFE_URL, 'external')).rejects.toThrow();
      expect(logger.error).toHaveBeenCalled();
    });

    it('throws when the browser command cannot be spawned', async () => {
      mockedSpawnSync.mockReturnValue({ ...spawnResult({ status: null }), error: new Error('spawn xdg-open ENOENT') });

      await expect(openUrl(SAFE_URL, 'external')).rejects.toThrow('ENOENT');
    });

    it('blocks URLs with unsafe schemes without spawning any process', async () => {
      const result = await openUrl('javascript:alert(1)', 'external');

      expect(result).toBeNull();
      expect(mockedSpawnSync).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('javascript:alert(1)'));
    });

    it('blocks malformed URLs without spawning any process', async () => {
      const result = await openUrl('not a url at all', 'external');

      expect(result).toBeNull();
      expect(mockedSpawnSync).not.toHaveBeenCalled();
    });
  });

  describe('Electron mode', () => {
    beforeEach(() => {
      mockedIsElectron.mockReturnValue(true);
    });

    it('opens safe URLs with shell.openExternal', async () => {
      await openUrl(SAFE_URL, 'external');

      expect(shell.openExternal).toHaveBeenCalledWith(SAFE_URL);
    });

    it('blocks unsafe URLs without calling shell.openExternal', async () => {
      const result = await openUrl('file:///etc/passwd', 'external');

      expect(result).toBeNull();
      expect(shell.openExternal).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalled();
    });

    it('opens internal hash routes in a BrowserWindow without calling shell.openExternal', async () => {
      const win = await openUrl('#/home', 'window');

      expect(win).not.toBeNull();
      expect(shell.openExternal).not.toHaveBeenCalled();
      expect(createdWindows).toHaveLength(1);
    });

    it('blocks unsafe non-hash URLs for the window target without creating a BrowserWindow', async () => {
      const result = await openUrl('file:///etc/passwd', 'window');

      expect(result).toBeNull();
      expect(createdWindows).toHaveLength(0);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('file:///etc/passwd'));
    });

    it('attaches a safe window open handler on newly created windows', async () => {
      await openUrl(SAFE_URL, 'window');

      expect(createdWindows).toHaveLength(1);
      const handler = createdWindows[0].webContents.setWindowOpenHandler.mock.calls[0]?.[0] as ((details: { url: string }) => { action: string }) | undefined;
      expect(handler).toBeDefined();

      expect(handler?.({ url: SAFE_URL })).toEqual({ action: 'deny' });
      expect(shell.openExternal).toHaveBeenCalledWith(SAFE_URL);

      vi.mocked(shell.openExternal).mockClear();
      expect(handler?.({ url: 'file:///etc/passwd' })).toEqual({ action: 'deny' });
      expect(shell.openExternal).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('file:///etc/passwd'));
    });
  });
});
