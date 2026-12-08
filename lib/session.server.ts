import { cookies } from 'next/headers';

import {
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  isValidSessionId,
  newSessionId,
} from '@/lib/session';

/**
 * The current visitor's session id. `middleware.ts` plants the cookie on the
 * first request and rewrites that request's headers, so this normally just
 * reads it. The fallback keeps scripts and direct API calls working.
 */
export function getSessionId(): string {
  const store = cookies();
  const existing = store.get(SESSION_COOKIE)?.value;
  if (isValidSessionId(existing)) return existing;

  const sessionId = newSessionId();
  try {
    store.set(SESSION_COOKIE, sessionId, SESSION_COOKIE_OPTIONS);
  } catch {
    // Server components render with a read-only cookie store; middleware has
    // already set the cookie for this request.
  }
  return sessionId;
}
