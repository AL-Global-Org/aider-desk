import { Buffer } from 'node:buffer';

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RENDERER_TRUST_ARG_PREFIX } from '@common/preload-trust';

import { isTrustedDocumentUrl, isTrustedRendererContext, parseRendererConfig, type RendererTrustConfig } from '../renderer-trust';

const DEV_CONFIG: RendererTrustConfig = { rendererUrl: 'http://localhost:5173' };
const RENDERER_FILE_URL = 'file:///opt/aiderdesk/resources/app.asar/out/renderer/index.html';
const PROD_CONFIG: RendererTrustConfig = { rendererFileUrl: RENDERER_FILE_URL };

const encodeConfig = (config: Record<string, unknown>): string => RENDERER_TRUST_ARG_PREFIX + Buffer.from(JSON.stringify(config)).toString('base64url');

const originalIsMainFrame = Object.getOwnPropertyDescriptor(process, 'isMainFrame');

const setIsMainFrame = (value: boolean | undefined): void => {
  Object.defineProperty(process, 'isMainFrame', { value, configurable: true });
};

const stubWindowLocation = (href: string | undefined): void => {
  if (href === undefined) {
    vi.unstubAllGlobals();
    return;
  }
  vi.stubGlobal('window', { location: { href } });
};

afterAll(() => {
  if (originalIsMainFrame) {
    Object.defineProperty(process, 'isMainFrame', originalIsMainFrame);
  } else {
    setIsMainFrame(undefined);
    delete (process as { isMainFrame?: boolean }).isMainFrame;
  }
});

describe('parseRendererConfig', () => {
  it('accepts a valid dev config argument', () => {
    expect(parseRendererConfig([encodeConfig(DEV_CONFIG as Record<string, unknown>)])).toEqual(DEV_CONFIG);
  });

  it('accepts a valid packaged config argument', () => {
    expect(parseRendererConfig([encodeConfig(PROD_CONFIG as Record<string, unknown>)])).toEqual(PROD_CONFIG);
  });

  it('accepts UTF-8 characters in encoded config values', () => {
    const unicodeConfig: RendererTrustConfig = {
      rendererFileUrl: 'file:///opt/aider-desk-čé/out/renderer/index.html',
    };
    expect(parseRendererConfig([encodeConfig(unicodeConfig as Record<string, unknown>)])).toEqual(unicodeConfig);
  });

  it('fails closed when the argument is missing', () => {
    expect(parseRendererConfig(['--some-other-arg=1'])).toBeUndefined();
  });

  it('fails closed when duplicate config arguments are present', () => {
    expect(
      parseRendererConfig([encodeConfig({ rendererUrl: 'http://evil.example:5173' }), encodeConfig(DEV_CONFIG as Record<string, unknown>)]),
    ).toBeUndefined();
  });

  it('fails closed on empty payload', () => {
    expect(parseRendererConfig([RENDERER_TRUST_ARG_PREFIX])).toBeUndefined();
  });

  it('fails closed on invalid base64', () => {
    expect(parseRendererConfig([`${RENDERER_TRUST_ARG_PREFIX}%%%not-base64%%%/`])).toBeUndefined();
    expect(parseRendererConfig([`${encodeConfig(DEV_CONFIG as Record<string, unknown>)}!!!`])).toBeUndefined();
  });

  it('fails closed on invalid JSON', () => {
    expect(parseRendererConfig([RENDERER_TRUST_ARG_PREFIX + Buffer.from('{not json').toString('base64url')])).toBeUndefined();
  });

  it('fails closed when neither key is present', () => {
    expect(parseRendererConfig([encodeConfig({})])).toBeUndefined();
  });

  it('fails closed when both keys are present', () => {
    expect(parseRendererConfig([encodeConfig({ ...DEV_CONFIG, ...PROD_CONFIG })])).toBeUndefined();
  });

  it('fails closed on unexpected or extra keys', () => {
    expect(parseRendererConfig([encodeConfig({ rendererUrl: 'http://localhost:5173', rendererFileUrl: 123 })])).toBeUndefined();
    expect(parseRendererConfig([encodeConfig({ rendererUrl: 'http://localhost:5173', extra: 'value' })])).toBeUndefined();
  });

  it('fails closed on non-string values', () => {
    expect(parseRendererConfig([encodeConfig({ rendererUrl: 12345 })])).toBeUndefined();
  });

  it('fails closed on empty values', () => {
    expect(parseRendererConfig([encodeConfig({ rendererUrl: '' })])).toBeUndefined();
    expect(parseRendererConfig([encodeConfig({ rendererFileUrl: '' })])).toBeUndefined();
  });

  it('fails closed on non-object JSON', () => {
    expect(parseRendererConfig([RENDERER_TRUST_ARG_PREFIX + Buffer.from('["x"]').toString('base64url')])).toBeUndefined();
  });
});

describe('isTrustedDocumentUrl', () => {
  describe('development configuration', () => {
    it('trusts the exact dev origin', () => {
      expect(isTrustedDocumentUrl('http://localhost:5173/', DEV_CONFIG)).toBe(true);
    });

    it('trusts hash routes on the dev origin', () => {
      expect(isTrustedDocumentUrl('http://localhost:5173/#/home?project=/work/repo', DEV_CONFIG)).toBe(true);
      expect(isTrustedDocumentUrl('http://localhost:5173/#/logs', DEV_CONFIG)).toBe(true);
      expect(isTrustedDocumentUrl('http://localhost:5173/#/diff?project=%2Fwork%2Frepo&task=1', DEV_CONFIG)).toBe(true);
    });

    it('trusts query parameters without a hash', () => {
      expect(isTrustedDocumentUrl('http://localhost:5173/?foo=bar', DEV_CONFIG)).toBe(true);
    });

    it('matches non-root pathname when configured in rendererUrl', () => {
      const subpathConfig: RendererTrustConfig = { rendererUrl: 'http://localhost:5173/app/' };
      expect(isTrustedDocumentUrl('http://localhost:5173/app/#/home', subpathConfig)).toBe(true);
      expect(isTrustedDocumentUrl('http://localhost:5173/', subpathConfig)).toBe(false);
    });

    it('rejects other hosts including IP addresses and suffixed hostnames', () => {
      expect(isTrustedDocumentUrl('http://localhost:5173.evil.com/', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('http://127.0.0.1:5173/', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('http://[::1]:5173/', DEV_CONFIG)).toBe(false);
    });

    it('rejects other ports and other local servers', () => {
      expect(isTrustedDocumentUrl('http://localhost:5174/', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('http://localhost:24337/', DEV_CONFIG)).toBe(false);
    });

    it('rejects other schemes', () => {
      expect(isTrustedDocumentUrl('https://localhost:5173/', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('file:///opt/aiderdesk/out/renderer/index.html', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('about:blank', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('data:text/html,<script>alert(1)</script>', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('javascript:alert(1)', DEV_CONFIG)).toBe(false);
    });

    it('rejects unexpected paths on the trusted origin', () => {
      expect(isTrustedDocumentUrl('http://localhost:5173/index.html', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('http://localhost:5173/proxy?url=https://evil.com', DEV_CONFIG)).toBe(false);
    });

    it('rejects embedded credentials in document or trusted URL', () => {
      expect(isTrustedDocumentUrl('http://user:pass@localhost:5173/', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('http://localhost:5173/', { rendererUrl: 'http://user:pass@localhost:5173/' })).toBe(false);
    });

    it('rejects attacker-parsed lookalike URLs', () => {
      expect(isTrustedDocumentUrl('http://evil.com\\@localhost:5173/', DEV_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('http://localhost:5173%2f.evil.com/', DEV_CONFIG)).toBe(false);
    });
  });

  describe('packaged configuration', () => {
    it('trusts the exact packaged renderer file', () => {
      expect(isTrustedDocumentUrl(RENDERER_FILE_URL, PROD_CONFIG)).toBe(true);
    });

    it('trusts hash routes on the packaged renderer file', () => {
      expect(isTrustedDocumentUrl(`${RENDERER_FILE_URL}#/home?project=/work/repo`, PROD_CONFIG)).toBe(true);
      expect(isTrustedDocumentUrl(`${RENDERER_FILE_URL}#/logs`, PROD_CONFIG)).toBe(true);
    });

    it('rejects unrelated file paths and traversal', () => {
      expect(isTrustedDocumentUrl('file:///etc/passwd', PROD_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl(`${RENDERER_FILE_URL}.evil`, PROD_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl(`${RENDERER_FILE_URL}/../other.html`, PROD_CONFIG)).toBe(false);
    });

    it('rejects remote hosts claiming the renderer path', () => {
      expect(isTrustedDocumentUrl('file://evil.com/opt/aiderdesk/resources/app.asar/out/renderer/index.html', PROD_CONFIG)).toBe(false);
    });

    it('rejects other schemes and malformed URLs', () => {
      expect(isTrustedDocumentUrl('http://localhost:5173/', PROD_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('about:blank', PROD_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('data:text/html,<script>alert(1)</script>', PROD_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl('not a url at all', PROD_CONFIG)).toBe(false);
    });

    it('rejects embedded credentials and invalid trusted file URLs', () => {
      expect(isTrustedDocumentUrl('file://user:pass@/opt/aiderdesk/resources/app.asar/out/renderer/index.html', PROD_CONFIG)).toBe(false);
      expect(isTrustedDocumentUrl(RENDERER_FILE_URL, { rendererFileUrl: 'http://localhost:5173/' })).toBe(false);
      expect(isTrustedDocumentUrl('file:///', { rendererFileUrl: 'file:///' })).toBe(false);
      expect(
        isTrustedDocumentUrl(RENDERER_FILE_URL, {
          rendererFileUrl: 'file://user:pass@/opt/aiderdesk/resources/app.asar/out/renderer/index.html',
        }),
      ).toBe(false);
    });
  });

  it('fails closed without a config, without a document URL, or with ambiguous config', () => {
    expect(isTrustedDocumentUrl('http://localhost:5173/', undefined)).toBe(false);
    expect(isTrustedDocumentUrl(undefined, DEV_CONFIG)).toBe(false);
    expect(isTrustedDocumentUrl('http://localhost:5173/', { ...DEV_CONFIG, ...PROD_CONFIG })).toBe(false);
  });
});

describe('isTrustedRendererContext', () => {
  beforeEach(() => {
    setIsMainFrame(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes when the main frame loads the trusted dev URL', () => {
    stubWindowLocation('http://localhost:5173/#/home');
    expect(isTrustedRendererContext([encodeConfig(DEV_CONFIG as Record<string, unknown>)])).toBe(true);
  });

  it('exposes when the main frame loads the trusted packaged file', () => {
    stubWindowLocation(`${RENDERER_FILE_URL}#/logs`);
    expect(isTrustedRendererContext([encodeConfig(PROD_CONFIG as Record<string, unknown>)])).toBe(true);
  });

  it('fails closed without a config argument', () => {
    stubWindowLocation('http://localhost:5173/');
    expect(isTrustedRendererContext(['--unrelated=1'])).toBe(false);
  });

  it('fails closed when duplicate config arguments are passed', () => {
    stubWindowLocation('http://localhost:5173/');
    expect(isTrustedRendererContext([encodeConfig(DEV_CONFIG as Record<string, unknown>), encodeConfig(DEV_CONFIG as Record<string, unknown>)])).toBe(false);
  });

  it('fails closed for subframes (iframes, webviews) even on the trusted URL', () => {
    stubWindowLocation('http://localhost:5173/');
    setIsMainFrame(false);
    expect(isTrustedRendererContext([encodeConfig(DEV_CONFIG as Record<string, unknown>)])).toBe(false);
  });

  it('fails closed when process.isMainFrame is unavailable', () => {
    stubWindowLocation('http://localhost:5173/');
    setIsMainFrame(undefined);
    expect(isTrustedRendererContext([encodeConfig(DEV_CONFIG as Record<string, unknown>)])).toBe(false);
  });

  it('fails closed when the document navigated away to an external site', () => {
    stubWindowLocation('https://evil.com/');
    expect(isTrustedRendererContext([encodeConfig(DEV_CONFIG as Record<string, unknown>)])).toBe(false);
  });

  it('fails closed for another local server', () => {
    stubWindowLocation('http://localhost:24337/');
    expect(isTrustedRendererContext([encodeConfig(DEV_CONFIG as Record<string, unknown>)])).toBe(false);
  });

  it('fails closed for unrelated file paths in the packaged configuration', () => {
    stubWindowLocation('file:///etc/passwd');
    expect(isTrustedRendererContext([encodeConfig(PROD_CONFIG as Record<string, unknown>)])).toBe(false);
  });

  it('fails closed when no document URL is readable', () => {
    stubWindowLocation(undefined);
    expect(isTrustedRendererContext([encodeConfig(DEV_CONFIG as Record<string, unknown>)])).toBe(false);
  });
});
