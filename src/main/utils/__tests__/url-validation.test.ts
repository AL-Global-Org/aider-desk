import { describe, expect, it } from 'vitest';

import { isSafeExternalUrl } from '@/utils/url-validation';

describe('isSafeExternalUrl', () => {
  it('accepts well-formed http and https URLs', () => {
    expect(isSafeExternalUrl('http://example.com')).toBe(true);
    expect(isSafeExternalUrl('https://example.com')).toBe(true);
    expect(isSafeExternalUrl('HTTPS://EXAMPLE.COM/path')).toBe(true);
    expect(isSafeExternalUrl('https://example.com/path?query=1&other=2#fragment')).toBe(true);
    expect(isSafeExternalUrl('https://localhost:5173/callback?code=abc')).toBe(true);
  });

  it('rejects dangerous schemes', () => {
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('JaVaScRiPt:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('javascript://example.com')).toBe(false);
    expect(isSafeExternalUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeExternalUrl('ssh://user@host')).toBe(false);
    expect(isSafeExternalUrl('vscode://file/path')).toBe(false);
    expect(isSafeExternalUrl('file:http://example.com')).toBe(false);
  });

  it('rejects control characters, surrounding whitespace, and missing authority slashes', () => {
    expect(isSafeExternalUrl('https://example.com\u0000')).toBe(false);
    expect(isSafeExternalUrl('https://example.com\nX-Injected: 1')).toBe(false);
    expect(isSafeExternalUrl('\thttps://example.com')).toBe(false);
    expect(isSafeExternalUrl(' https://example.com')).toBe(false);
    expect(isSafeExternalUrl('https://example.com ')).toBe(false);
    expect(isSafeExternalUrl('http:example.com')).toBe(false);
    expect(isSafeExternalUrl('https:example.com/path')).toBe(false);
  });

  it('rejects malformed and empty input', () => {
    expect(isSafeExternalUrl('')).toBe(false);
    expect(isSafeExternalUrl('not a url')).toBe(false);
    expect(isSafeExternalUrl('example.com')).toBe(false);
    expect(isSafeExternalUrl('//example.com')).toBe(false);
    expect(isSafeExternalUrl('https://')).toBe(false);
  });
});
