import { NextResponse, type NextRequest } from 'next/server';

import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS, isValidSessionId, newSessionId } from '@/lib/session';

/**
 * Gives every visitor an anonymous session id on their first request. The new
 * cookie is also injected into the forwarded request headers, so the very first
 * render/API call already sees the same id it hands back to the browser.
 */
export function middleware(request: NextRequest): NextResponse {
  const existing = request.cookies.get(SESSION_COOKIE)?.value;
  if (isValidSessionId(existing)) return NextResponse.next();

  const sessionId = newSessionId();
  const headers = new Headers(request.headers);
  const cookie = headers.get('cookie');
  headers.set('cookie', cookie ? `${cookie}; ${SESSION_COOKIE}=${sessionId}` : `${SESSION_COOKIE}=${sessionId}`);

  const response = NextResponse.next({ request: { headers } });
  response.cookies.set(SESSION_COOKIE, sessionId, SESSION_COOKIE_OPTIONS);
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|demo/|.*\\.(?:png|jpg|jpeg|svg|ico|webp|pdf|mjs)$).*)',
  ],
};
