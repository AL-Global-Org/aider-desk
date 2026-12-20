import { execSync } from 'child_process';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/logger', () => ({ default: { info: vi.fn(), debug: vi.fn(), error: vi.fn() } }));
vi.mock('@/app', () => ({ getElectronApp: () => ({ isPackaged: true }) }));
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execSync: vi.fn(),
}));
vi.mock('os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('os')>()),
  homedir: () => '/mock',
}));
vi.mock('fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('fs')>()),
  existsSync: (dir: string) => dir === '/bin/zsh' || dir.startsWith('/mock/.nvm/'),
  readdirSync: () => ['v22.23.4', 'v24.22.1'],
}));

const originalPlatform = process.platform;
const node22 = '/mock/.nvm/versions/node/v22.23.4/bin';
const node24 = '/mock/.nvm/versions/node/v24.22.1/bin';

describe('getShellPath in a packaged macOS app', () => {
  beforeEach(() => {
    vi.resetModules();
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
    vi.stubEnv('SHELL', '/bin/zsh');
    vi.stubEnv('PATH', '/usr/bin:/bin:/usr/sbin:/sbin');
    vi.mocked(execSync).mockReturnValue('');
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('prefers the version selected in .zshrc and keeps the inherited PATH ahead of fallbacks', async () => {
    const { getShellPath } = await import('../shell');
    vi.mocked(execSync).mockReturnValueOnce(`${node22}:/usr/bin:/bin`);

    expect(getShellPath()).toBe(`${node22}:/usr/bin:/bin:/usr/sbin:/sbin:${node24}`);
    expect(execSync).toHaveBeenCalledWith(expect.stringContaining('/mock/.zshrc'), expect.anything());
  });

  it('falls back to nvm versions newest first when the shell returns only system paths', async () => {
    const { getShellPath } = await import('../shell');
    vi.mocked(execSync).mockReturnValueOnce('/usr/bin:/bin');

    expect(getShellPath()).toBe(`/usr/bin:/bin:/usr/sbin:/sbin:${node24}:${node22}`);
  });
});
