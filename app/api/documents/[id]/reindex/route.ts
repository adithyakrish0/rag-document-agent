import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { protectedDemoError } from '@/lib/documents';
import { env } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { ingestPdf } from '@/lib/ingest/ingest';
import { clientKey, rateLimit, rateLimitHeaders } from '@/lib/rate-limit';
import { getSessionId } from '@/lib/session.server';
import { getAdminClient } from '@/lib/supabase/admin';
import { invalidateSuggestions } from '@/lib/suggestions';
import { visitorWorkspace } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type RouteContext = { params: { id: string } };

async function loadSource(row: {
  public_path: string | null;
  storage_path: string | null;
}): Promise<Uint8Array> {
  if (row.public_path) {
    const absolute = path.join(process.cwd(), 'public', row.public_path.replace(/^\/+/, ''));
    const buffer = await readFile(absolute);
    return new Uint8Array(buffer);
  }
  if (row.storage_path) {
    const supabase = getAdminClient();
    const { data, error } = await supabase.storage.from(env.documentsBucket).download(row.storage_path);
    if (error || !data) {
      throw new AppError(
        `The stored PDF could not be downloaded (${error?.message ?? 'not found'}). Upload it again instead.`,
        422,
        'source_missing',
      );
    }
    return new Uint8Array(await data.arrayBuffer());
  }
  throw new AppError('This document has no stored PDF to re-index. Upload it again.', 422, 'source_missing');
}

export async function POST(request: Request, { params }: RouteContext): Promise<NextResponse> {
  // Re-indexing re-embeds every page, so it counts against the same hourly quota as uploads.
  const limit = rateLimit(clientKey(request, 'reindex'), env.uploadRateLimitPerHour, 60 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json(
      {
        error: `Re-index limit reached for this hour. Try again in ${Math.ceil(
          limit.retryAfterSeconds / 60,
        )} minutes — this is a shared public demo with a limited Gemini quota.`,
        code: 'rate_limited',
      },
      { status: 429, headers: rateLimitHeaders(limit) },
    );
  }

  try {
    const workspaceId = visitorWorkspace(getSessionId());
    const supabase = getAdminClient();
    // Look across the whole demo workspace so a demo document can be answered
    // with a clear "protected" error instead of a confusing 404.
    const { data: row, error } = await supabase
      .from('documents')
      .select('*')
      .eq('id', params.id)
      .in('workspace_id', [workspaceId, env.workspaceId])
      .maybeSingle();
    if (error) throw new AppError(`Could not load the document: ${error.message}`, 500);
    if (!row) throw new AppError('Document not found.', 404, 'not_found');
    if (row.is_demo || row.workspace_id !== workspaceId) throw protectedDemoError();

    const buffer = await loadSource(row);
    const result = await ingestPdf({
      buffer,
      fileName: row.name,
      sizeBytes: buffer.byteLength,
      workspaceId,
      isDemo: row.is_demo,
      publicPath: row.public_path,
      existingDocumentId: row.id,
    });
    invalidateSuggestions();
    return jsonOk({ result });
  } catch (error) {
    return apiError(error);
  }
}
