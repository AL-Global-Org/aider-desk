import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Store } from '@/store';

const createStore = (basicAuth: { enabled: boolean; username: string; password: string }): Store =>
  ({
    getSettings: () => ({
      server: {
        basicAuth,
      },
    }),
  }) as unknown as Store;

const importAuth = async (envAuth?: { username?: string; password?: string }) => {
  vi.resetModules();
  vi.doMock('@/constants', () => ({
    AUTH_USERNAME: envAuth?.username,
    AUTH_PASSWORD: envAuth?.password,
  }));
  return await import('@/server/auth');
};

const basicHeader = (username: string, password: string): string => `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;

describe('timingSafeEqualString', () => {
  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('returns true for identical ASCII and UTF-8 strings', async () => {
    const { timingSafeEqualString } = await importAuth();

    expect(timingSafeEqualString('secret-token', 'secret-token')).toBe(true);
    expect(timingSafeEqualString('pässwörd:🔑', 'pässwörd:🔑')).toBe(true);
  });

  it('returns false for different strings of equal or unequal byte length', async () => {
    const { timingSafeEqualString } = await importAuth();

    expect(timingSafeEqualString('secret-token', 'secret-tokeN')).toBe(false);
    expect(timingSafeEqualString('short', 'longer-string')).toBe(false);
    expect(timingSafeEqualString('', 'a')).toBe(false);
  });
});

describe('verifyBasicAuth', () => {
  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('authorizes when Basic Auth is disabled in both env and settings', async () => {
    const { verifyBasicAuth } = await importAuth();
    const store = createStore({ enabled: false, username: '', password: '' });

    expect(verifyBasicAuth(undefined, store)).toEqual({ enabled: false, authorized: true });
  });

  it('requires Basic header when enabled in settings', async () => {
    const { verifyBasicAuth } = await importAuth();
    const store = createStore({ enabled: true, username: 'admin', password: 'secret' });

    expect(verifyBasicAuth(undefined, store)).toEqual({ enabled: true, authorized: false, reason: 'missing' });
    expect(verifyBasicAuth('Bearer token', store)).toEqual({ enabled: true, authorized: false, reason: 'missing' });
  });

  it('rejects malformed or mismatched credentials', async () => {
    const { verifyBasicAuth } = await importAuth();
    const store = createStore({ enabled: true, username: 'admin', password: 'secret' });

    expect(verifyBasicAuth('Basic ', store)).toEqual({ enabled: true, authorized: false, reason: 'invalid' });
    expect(verifyBasicAuth(`Basic ${Buffer.from('nocolon').toString('base64')}`, store)).toEqual({
      enabled: true,
      authorized: false,
      reason: 'invalid',
    });
    expect(verifyBasicAuth(basicHeader('admin', 'wrong'), store)).toEqual({
      enabled: true,
      authorized: false,
      reason: 'invalid',
    });
    expect(verifyBasicAuth(basicHeader('wrong', 'secret'), store)).toEqual({
      enabled: true,
      authorized: false,
      reason: 'invalid',
    });
  });

  it('accepts valid credentials including colons and UTF-8 characters in password', async () => {
    const { verifyBasicAuth } = await importAuth();
    const store = createStore({ enabled: true, username: 'üser', password: 'p:a:s:s:🔑' });

    expect(verifyBasicAuth(basicHeader('üser', 'p:a:s:s:🔑'), store)).toEqual({ enabled: true, authorized: true });
    expect(verifyBasicAuth(`basic ${Buffer.from('üser:p:a:s:s:🔑', 'utf8').toString('base64')}`, store)).toEqual({
      enabled: true,
      authorized: true,
    });
  });

  it('overrides settings when environment variables are set', async () => {
    const { verifyBasicAuth } = await importAuth({ username: 'env-user', password: 'env:password' });
    const store = createStore({ enabled: false, username: 'settings-user', password: 'settings-password' });

    expect(verifyBasicAuth(undefined, store)).toEqual({ enabled: true, authorized: false, reason: 'missing' });
    expect(verifyBasicAuth(basicHeader('settings-user', 'settings-password'), store)).toEqual({
      enabled: true,
      authorized: false,
      reason: 'invalid',
    });
    expect(verifyBasicAuth(basicHeader('env-user', 'env:password'), store)).toEqual({
      enabled: true,
      authorized: true,
    });
  });
});
