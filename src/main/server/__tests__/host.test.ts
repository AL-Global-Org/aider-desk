import { afterEach, describe, expect, it, vi } from 'vitest';

const importHost = async (envHost?: string) => {
  vi.resetModules();
  vi.doMock('@/constants', () => ({
    SERVER_HOST: envHost,
    DEFAULT_SERVER_HOST: '0.0.0.0',
  }));
  return await import('@/server/host');
};

describe('server host resolution', () => {
  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('defaults to 0.0.0.0 and respects configured host or env override', async () => {
    const hostModule = await importHost(undefined);
    expect(hostModule.resolveServerHost(undefined)).toBe('0.0.0.0');
    expect(hostModule.resolveServerHost('   ')).toBe('0.0.0.0');
    expect(hostModule.resolveServerHost(' 127.0.0.1 ')).toBe('127.0.0.1');

    const envHostModule = await importHost('127.0.0.1');
    expect(envHostModule.resolveServerHost('0.0.0.0')).toBe('127.0.0.1');
  });

  it('resolves loopback connect host from active or fallback bind host', async () => {
    const { getLocalServerHost, setActiveServerHost } = await importHost(undefined);

    expect(getLocalServerHost('0.0.0.0')).toBe('127.0.0.1');
    expect(getLocalServerHost('127.0.0.1')).toBe('127.0.0.1');
    expect(getLocalServerHost('::')).toBe('[::1]');
    expect(getLocalServerHost('::1')).toBe('[::1]');
    expect(getLocalServerHost('192.168.1.50')).toBe('192.168.1.50');

    setActiveServerHost('127.0.0.1');
    expect(getLocalServerHost('192.168.1.50')).toBe('127.0.0.1');
  });
});
