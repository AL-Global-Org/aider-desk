import { timingSafeEqual } from 'crypto';

import { AUTH_PASSWORD, AUTH_USERNAME } from '@/constants';
import { Store } from '@/store';

export const timingSafeEqualString = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
};

export type BasicAuthResult =
  | { enabled: false; authorized: true }
  | { enabled: true; authorized: true }
  | { enabled: true; authorized: false; reason: 'missing' | 'invalid' };

export const verifyBasicAuth = (authHeader: string | undefined, store: Store): BasicAuthResult => {
  const useEnvAuth = Boolean(AUTH_USERNAME && AUTH_PASSWORD);
  const basicAuth = store.getSettings().server.basicAuth;

  if (!useEnvAuth && !basicAuth.enabled) {
    return { enabled: false, authorized: true };
  }

  if (!authHeader || !/^Basic\s+/i.test(authHeader)) {
    return { enabled: true, authorized: false, reason: 'missing' };
  }

  const base64Credentials = authHeader.replace(/^Basic\s+/i, '').trim();
  if (!base64Credentials) {
    return { enabled: true, authorized: false, reason: 'invalid' };
  }

  const credentials = Buffer.from(base64Credentials, 'base64').toString('utf8');
  const separatorIndex = credentials.indexOf(':');
  if (separatorIndex === -1) {
    return { enabled: true, authorized: false, reason: 'invalid' };
  }

  const username = credentials.slice(0, separatorIndex);
  const password = credentials.slice(separatorIndex + 1);

  const expectedUsername = useEnvAuth ? (AUTH_USERNAME as string) : basicAuth.username;
  const expectedPassword = useEnvAuth ? (AUTH_PASSWORD as string) : basicAuth.password;

  const usernameMatch = timingSafeEqualString(username, expectedUsername);
  const passwordMatch = timingSafeEqualString(password, expectedPassword);

  if (!usernameMatch || !passwordMatch) {
    return { enabled: true, authorized: false, reason: 'invalid' };
  }

  return { enabled: true, authorized: true };
};
