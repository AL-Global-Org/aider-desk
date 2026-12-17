import { DEFAULT_SERVER_HOST, SERVER_HOST } from '@/constants';

export const LOOPBACK_HOST = '127.0.0.1';

let activeServerHost: string | undefined;

export const resolveServerHost = (configuredHost?: string): string => {
  const host = SERVER_HOST || configuredHost?.trim();
  return host || DEFAULT_SERVER_HOST;
};

export const setActiveServerHost = (host: string): void => {
  activeServerHost = host;
};

export const getLocalServerHost = (fallbackHost?: string): string => {
  const bindHost = activeServerHost ?? resolveServerHost(fallbackHost);
  if (bindHost === '0.0.0.0') {
    return '127.0.0.1';
  }
  if (bindHost === '::') {
    return '[::1]';
  }
  return bindHost.includes(':') && !bindHost.startsWith('[') ? `[${bindHost}]` : bindHost;
};
