import { RENDERER_TRUST_ARG_PREFIX, type RendererTrustConfig } from '@common/preload-trust';

export type { RendererTrustConfig };

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const toNonEmptyString = (value: unknown): string | undefined => {
  return typeof value === 'string' && value !== '' ? value : undefined;
};

const decodeBase64Url = (encoded: string): string | undefined => {
  if (!BASE64URL_PATTERN.test(encoded) || encoded.length % 4 === 1) {
    return undefined;
  }
  const base64 = encoded
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(encoded.length / 4) * 4, '=');
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
};

export const parseRendererConfig = (argv: string[]): RendererTrustConfig | undefined => {
  const matches = argv.filter((arg) => arg.startsWith(RENDERER_TRUST_ARG_PREFIX));
  if (matches.length !== 1) {
    return undefined;
  }
  try {
    const decoded = decodeBase64Url(matches[0].slice(RENDERER_TRUST_ARG_PREFIX.length));
    if (decoded === undefined) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(decoded);
    if (!isRecord(parsed) || Object.keys(parsed).length !== 1) {
      return undefined;
    }
    const rendererUrl = toNonEmptyString(parsed['rendererUrl']);
    const rendererFileUrl = toNonEmptyString(parsed['rendererFileUrl']);
    if ((rendererUrl === undefined) === (rendererFileUrl === undefined)) {
      return undefined;
    }
    return rendererUrl === undefined ? { rendererFileUrl } : { rendererUrl };
  } catch {
    return undefined;
  }
};

export const isTrustedDocumentUrl = (documentUrl: string | undefined, config: RendererTrustConfig | undefined): boolean => {
  if (config === undefined || documentUrl === undefined) {
    return false;
  }
  if ((config.rendererUrl === undefined) === (config.rendererFileUrl === undefined)) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(documentUrl);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') {
    return false;
  }
  if (config.rendererUrl !== undefined) {
    let trusted: URL;
    try {
      trusted = new URL(config.rendererUrl);
    } catch {
      return false;
    }
    if (trusted.protocol !== 'http:' && trusted.protocol !== 'https:') {
      return false;
    }
    if (trusted.username !== '' || trusted.password !== '') {
      return false;
    }
    return url.origin === trusted.origin && url.pathname === trusted.pathname;
  }
  if (config.rendererFileUrl !== undefined) {
    if (url.protocol !== 'file:') {
      return false;
    }
    let trusted: URL;
    try {
      trusted = new URL(config.rendererFileUrl);
    } catch {
      return false;
    }
    if (trusted.protocol !== 'file:' || trusted.username !== '' || trusted.password !== '') {
      return false;
    }
    if (trusted.pathname === '' || trusted.pathname === '/') {
      return false;
    }
    return url.host === trusted.host && url.pathname === trusted.pathname;
  }
  return false;
};

export const isTrustedRendererContext = (argv: string[]): boolean => {
  const config = parseRendererConfig(argv);
  if (config === undefined) {
    return false;
  }
  if (process.isMainFrame !== true) {
    return false;
  }
  const href = typeof window !== 'undefined' && window.location ? window.location.href : undefined;
  return isTrustedDocumentUrl(href, config);
};
