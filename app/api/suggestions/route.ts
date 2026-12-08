import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { hasGemini, hasSupabase } from '@/lib/env';
import { fallbackSuggestions, getSuggestions } from '@/lib/suggestions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  if (!hasSupabase || !hasGemini) {
    return jsonOk({ suggestions: fallbackSuggestions(), generated: false });
  }
  try {
    const result = await getSuggestions();
    return jsonOk(result);
  } catch (error) {
    return apiError(error);
  }
}
