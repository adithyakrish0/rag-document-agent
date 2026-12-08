import { NextResponse } from 'next/server';
import { ZodError } from 'zod';

import { isAppError } from '@/lib/errors';

/** Maps thrown errors to a consistent JSON error body for every API route. */
export function apiError(error: unknown, fallbackStatus = 500): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: error.issues[0]?.message ?? 'Invalid request.',
        code: 'invalid_request',
      },
      { status: 400 },
    );
  }
  if (isAppError(error)) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error('[api] unhandled error:', error);
  return NextResponse.json(
    { error: 'Something went wrong. Please try again.', code: 'internal_error' },
    { status: fallbackStatus },
  );
}

export function jsonOk<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, {
    ...init,
    headers: { 'Cache-Control': 'no-store', ...(init?.headers ?? {}) },
  });
}

/** Guard for routes that must not be cached or statically optimised. */
export const noStore = { 'Cache-Control': 'no-store' } as const;
