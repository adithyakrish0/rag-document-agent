import { NextResponse } from 'next/server';

import { env, hasGemini, hasSupabase, missingConfig } from '@/lib/env';
import { hasStorageBucket } from '@/lib/supabase/storage';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(): Promise<NextResponse> {
  const missing = missingConfig();
  const storage = missing.length === 0 ? await hasStorageBucket() : { ok: false, error: 'not configured' };

  return NextResponse.json(
    {
      ok: missing.length === 0 && storage.ok,
      checks: {
        supabase: hasSupabase,
        gemini: hasGemini,
        storage: storage.ok,
      },
      models: { chat: env.chatModel, embedding: env.embeddingModel, dimensions: env.embeddingDim },
      missing,
      storageError: storage.error ?? null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
