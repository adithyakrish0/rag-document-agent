/**
 * Anonymous per-browser sessions.
 *
 * A public deployment has no sign-in, so one random id in an httpOnly cookie is
 * the identity that scopes uploads, conversations and memory to a single
 * visitor. The cookie lives for a year; clearing it starts a new, empty session.
 */
export const SESSION_COOKIE = 'da_session';
export const SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export const SESSION_ID_PATTERN = /^[0-9a-f]{32}$/;

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: SESSION_COOKIE_MAX_AGE,
} as const;

export function newSessionId(): string {
  // Web Crypto is available on both the Node and the Edge runtime.
  return crypto.randomUUID().replace(/-/g, '');
}

export function isValidSessionId(value: string | null | undefined): value is string {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value);
}

/** Reads the session id out of a raw Cookie header (used by middleware). */
export function readSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== SESSION_COOKIE) continue;
    const value = decodeURIComponent(part.slice(separator + 1).trim());
    return isValidSessionId(value) ? value : null;
  }
  return null;
}
