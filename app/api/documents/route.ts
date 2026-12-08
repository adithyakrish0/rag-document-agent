import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { sweepStaleUploads } from '@/lib/cleanup';
import { countWorkspaceDocuments, listDocuments } from '@/lib/documents';
import { env, uploadMaxBytes, hasGemini, hasSupabase, missingConfig } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { ingestPdf } from '@/lib/ingest/ingest';
import { clientKey, rateLimit, rateLimitHeaders } from '@/lib/rate-limit';
import { getSessionId } from '@/lib/session.server';
import { invalidateSuggestions } from '@/lib/suggestions';
import { visibleWorkspaces, visitorWorkspace } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_FILES = 5;

export async function GET(): Promise<NextResponse> {
  try {
    // Opportunistic housekeeping: visitor uploads only live for 24 hours.
    await sweepStaleUploads();
    const documents = await listDocuments(visibleWorkspaces(getSessionId()));
    return jsonOk({ documents });
  } catch (error) {
    return apiError(error);
  }
}

/**
 * Multipart upload. One file per request is what the client sends so each row
 * gets its own progress bar, but several files in one request also work.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    if (missingConfig().length > 0 || !hasSupabase || !hasGemini) {
      throw new AppError(
        `Uploads need ${missingConfig().join(', ') || 'Supabase and Gemini'} to be configured.`,
        503,
        'missing_config',
      );
    }

    // Cheap quota guards first: every upload spends embedding quota.
    const limit = rateLimit(clientKey(request, 'upload'), env.uploadRateLimitPerHour, 60 * 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json(
        {
          error: `Upload limit reached for this hour (${env.uploadRateLimitPerHour} uploads). Try again in ${Math.ceil(
            limit.retryAfterSeconds / 60,
          )} minutes — this is a shared public demo with a limited Gemini quota.`,
          code: 'rate_limited',
        },
        { status: 429, headers: rateLimitHeaders(limit) },
      );
    }

    const declaredLength = Number.parseInt(request.headers.get('content-length') ?? '', 10);
    if (Number.isFinite(declaredLength) && declaredLength > uploadMaxBytes * MAX_FILES + 1_000_000) {
      throw new AppError(
        `That upload is ${(declaredLength / 1024 / 1024).toFixed(1)} MB. Upload at most ${MAX_FILES} PDFs of ${Math.round(
          uploadMaxBytes / 1024 / 1024,
        )} MB each.`,
        413,
        'payload_too_large',
      );
    }

    const workspaceId = visitorWorkspace(getSessionId());
    if ((await countWorkspaceDocuments(workspaceId)) >= env.maxDocuments) {
      throw new AppError(
        `This browser has reached its upload limit (${env.maxDocuments} documents). Delete one on the Documents page to make room.`,
        429,
        'workspace_full',
      );
    }

    const form = await request.formData().catch(() => null);
    if (!form) {
      throw new AppError('Send the PDF as multipart/form-data with a "file" field.', 400, 'invalid_form');
    }
    const files = form
      .getAll('file')
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);

    if (files.length === 0) {
      throw new AppError('Choose at least one PDF to upload.', 400, 'no_file');
    }
    if (files.length > MAX_FILES) {
      throw new AppError(`Upload at most ${MAX_FILES} PDFs at a time.`, 400, 'too_many_files');
    }

    const results: Array<{ name: string; ok: boolean; error?: string; documentId?: string; pages?: number; chunks?: number; warning?: string | null; duplicate?: boolean }> = [];

    for (const file of files) {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (!isPdf) {
        results.push({ name: file.name, ok: false, error: 'Only PDF files are supported.' });
        continue;
      }
      if (file.size > uploadMaxBytes) {
        results.push({
          name: file.name,
          ok: false,
          error: `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${Math.round(uploadMaxBytes / 1024 / 1024)} MB.`,
        });
        continue;
      }

      try {
        const buffer = new Uint8Array(await file.arrayBuffer());
        const result = await ingestPdf({
          buffer,
          fileName: file.name,
          sizeBytes: file.size,
          workspaceId,
        });
        results.push({
          name: file.name,
          ok: true,
          documentId: result.documentId,
          pages: result.pageCount,
          chunks: result.chunkCount,
          warning: result.warning,
          duplicate: result.duplicate,
        });
      } catch (error) {
        results.push({
          name: file.name,
          ok: false,
          error: error instanceof Error ? error.message : 'Ingestion failed.',
        });
      }
    }

    invalidateSuggestions();
    const failed = results.filter((result) => !result.ok);
    return jsonOk({ results }, { status: failed.length === results.length ? 400 : 200 });
  } catch (error) {
    return apiError(error);
  }
}
