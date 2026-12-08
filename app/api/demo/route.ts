import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { sweepStaleUploads } from '@/lib/cleanup';
import { DEMO_DOCUMENTS, demoStatus, seedDemoDocuments } from '@/lib/demo';
import { hasGemini, hasSupabase, missingConfig } from '@/lib/env';
import { clientKey, rateLimit, rateLimitHeaders } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(): Promise<NextResponse> {
  if (!hasSupabase) {
    return jsonOk({
      configured: false,
      seeded: false,
      documentCount: 0,
      total: DEMO_DOCUMENTS.length,
      missing: DEMO_DOCUMENTS.map((entry) => entry.file),
    });
  }
  try {
    // The demo status check is the app's first request, so it also runs the
    // expired-upload sweep.
    await sweepStaleUploads();
    const status = await demoStatus();
    return jsonOk({ configured: true, total: DEMO_DOCUMENTS.length, ...status });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  if (missingConfig().length > 0 || !hasSupabase || !hasGemini) {
    return jsonOk(
      {
        seeded: 0,
        errors: [
          `The demo needs ${missingConfig().join(', ') || 'Supabase and Gemini'} configured. See README → Setup.`,
        ],
        configured: false,
      },
      { status: 503 },
    );
  }
  // Seeding embeds three PDFs; keep it from being used as a free embedding pump.
  const limit = rateLimit(clientKey(request, 'demo'), 5, 10 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json(
      {
        error: `The demo was already loaded recently. Try again in ${Math.ceil(limit.retryAfterSeconds / 60)} minutes.`,
        code: 'rate_limited',
      },
      { status: 429, headers: rateLimitHeaders(limit) },
    );
  }
  try {
    const result = await seedDemoDocuments();
    return jsonOk({ configured: true, ...result });
  } catch (error) {
    return apiError(error);
  }
}
