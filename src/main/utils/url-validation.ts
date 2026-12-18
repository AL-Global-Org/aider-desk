const SAFE_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:']);

const hasControlChars = (value: string): boolean => {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
};

/**
 * Checks that a URL is well-formed and uses a safe protocol (http/https) before
 * it may be handed to shell.openExternal or an external browser launcher.
 */
export const isSafeExternalUrl = (url: string): boolean => {
  if (typeof url !== 'string' || url.length === 0 || url !== url.trim() || hasControlChars(url)) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return SAFE_EXTERNAL_PROTOCOLS.has(parsed.protocol) && url.slice(parsed.protocol.length).startsWith('//');
  } catch {
    return false;
  }
};
