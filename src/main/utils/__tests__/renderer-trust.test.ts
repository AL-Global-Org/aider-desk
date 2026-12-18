import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RENDERER_TRUST_ARG_PREFIX } from '@common/preload-trust';

import { isTrustedDocumentUrl, parseRendererConfig } from '../../../preload/renderer-trust';

import { getRendererTrustArgs, resolveRendererTarget } from '@/utils/renderer-trust';

const mockIs = vi.hoisted(() => ({ dev: true }));

vi.mock('@electron-toolkit/utils', () => ({
  is: mockIs,
}));

const RENDERER_PATH = '/opt/aiderdesk/resources/app.asar/out/renderer/index.html';

describe('renderer-trust (main)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    mockIs.dev = true;
    vi.stubEnv('ELECTRON_RENDERER_URL', undefined);
  });

  it('encodes the dev renderer URL when the dev server is running', () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');

    const target = resolveRendererTarget(RENDERER_PATH);
    const args = getRendererTrustArgs(target);

    expect(target.url).toBe('http://localhost:5173');
    expect(args).toHaveLength(1);
    expect(args[0]?.startsWith(RENDERER_TRUST_ARG_PREFIX)).toBe(true);
    expect(parseRendererConfig(args)).toEqual({ rendererUrl: 'http://localhost:5173' });
  });

  it('encodes the canonical packaged renderer file URL when no dev server is running', () => {
    const target = resolveRendererTarget(RENDERER_PATH);
    const args = getRendererTrustArgs(target);

    expect(target.url).toBe('file:///opt/aiderdesk/resources/app.asar/out/renderer/index.html');
    expect(parseRendererConfig(args)).toEqual({ rendererFileUrl: target.url });
  });

  it('ignores ELECTRON_RENDERER_URL in packaged builds when is.dev is false', () => {
    mockIs.dev = false;
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://evil.example:5173');

    const target = resolveRendererTarget(RENDERER_PATH);
    const args = getRendererTrustArgs(target);

    expect(target.url).toBe('file:///opt/aiderdesk/resources/app.asar/out/renderer/index.html');
    expect(parseRendererConfig(args)).toEqual({ rendererFileUrl: target.url });
  });

  it('rejects relative renderer paths', () => {
    expect(() => resolveRendererTarget('../renderer/index.html')).toThrow(/must be absolute/i);
  });

  it('round-trips packaged paths containing spaces, %, and # through loadURL and preload trust check', () => {
    const specialPath = '/opt/Aider Desk 100%/c#app/out/renderer/index.html';
    const target = resolveRendererTarget(specialPath);
    const config = parseRendererConfig(getRendererTrustArgs(target));

    expect(target.url).toBe('file:///opt/Aider%20Desk%20100%25/c%23app/out/renderer/index.html');
    expect(isTrustedDocumentUrl(target.url, config)).toBe(true);
    expect(isTrustedDocumentUrl(`${target.url}#/home?project=%2Fwork%2Frepo`, config)).toBe(true);
  });

  it('round-trips dev target through the preload parser and URL check', () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');

    const target = resolveRendererTarget(RENDERER_PATH);
    const config = parseRendererConfig(getRendererTrustArgs(target));

    expect(config).toEqual({ rendererUrl: 'http://localhost:5173' });
    expect(isTrustedDocumentUrl(`${target.url}/#/home`, config)).toBe(true);
  });
});
