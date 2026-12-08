import { createHash } from 'node:crypto';

import { embedTexts, toVectorLiteral } from '@/lib/gemini';
import { env } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { chunkPages } from '@/lib/ingest/chunk';
import { extractPdfPages } from '@/lib/ingest/pdf';
import { getAdminClient } from '@/lib/supabase/admin';
import type { DocumentRow } from '@/lib/supabase/types';

export type IngestInput = {
  buffer: Uint8Array;
  fileName: string;
  sizeBytes: number;
  /** Workspace that owns the document: the demo corpus or one visitor session. */
  workspaceId: string;
  isDemo?: boolean;
  publicPath?: string | null;
  /** Re-index an existing document row instead of creating a new one. */
  existingDocumentId?: string;
};

export type IngestResult = {
  documentId: string;
  status: 'ready' | 'needs_review';
  pageCount: number;
  readablePages: number;
  emptyPages: number[];
  chunkCount: number;
  warning: string | null;
  duplicate: boolean;
};

const CHUNK_INSERT_BATCH = 100;

function sha256(buffer: Uint8Array): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function safeName(fileName: string): string {
  return fileName.replace(/[^\w.\- ()]/g, '_').slice(0, 180) || 'document.pdf';
}

export function documentStatusFor(emptyPages: number[], readablePages: number): 'ready' | 'needs_review' {
  if (readablePages === 0) return 'needs_review';
  return emptyPages.length > 0 ? 'needs_review' : 'ready';
}

/** Uploads the source PDF so citations can render the exact page later. */
async function uploadSource(
  workspaceId: string,
  documentId: string,
  fileName: string,
  buffer: Uint8Array,
): Promise<string | null> {
  const supabase = getAdminClient();
  const path = `${workspaceId}/${documentId}-${safeName(fileName)}`;
  const { error } = await supabase.storage
    .from(env.documentsBucket)
    .upload(path, buffer, { contentType: 'application/pdf', upsert: true });
  if (error) {
    console.warn('[ingest] storage upload failed, falling back to public path:', error.message);
    return null;
  }
  return path;
}

export async function ingestPdf(input: IngestInput): Promise<IngestResult> {
  const supabase = getAdminClient();
  const hash = sha256(input.buffer);
  const name = safeName(input.fileName);

  if (!input.existingDocumentId) {
    const { data: duplicate, error: duplicateError } = await supabase
      .from('documents')
      .select('*')
      .eq('workspace_id', input.workspaceId)
      .eq('content_hash', hash)
      .maybeSingle();
    if (duplicateError) throw new AppError(`Database error: ${duplicateError.message}`, 500);
    if (duplicate) {
      const { count } = await supabase
        .from('chunks')
        .select('id', { count: 'exact', head: true })
        .eq('document_id', duplicate.id);
      const chunkCount = count ?? 0;
      // A row with the same bytes but no usable index (a previous run failed,
      // or it was only reserved) must be re-indexed in place rather than
      // reported as a successful duplicate — otherwise retrying a failed
      // upload silently does nothing.
      if (duplicate.status !== 'failed' && chunkCount > 0) {
        return {
          documentId: duplicate.id,
          status: duplicate.status === 'ready' ? 'ready' : 'needs_review',
          pageCount: duplicate.page_count,
          readablePages: duplicate.readable_page_count,
          emptyPages: duplicate.empty_pages,
          chunkCount,
          warning: duplicate.warning,
          duplicate: true,
        };
      }
      return ingestPdf({ ...input, existingDocumentId: duplicate.id });
    }
  }

  // 1. Reserved row so the UI can show "processing" immediately.
  let document: DocumentRow;
  if (input.existingDocumentId) {
    const { data, error } = await supabase
      .from('documents')
      .update({ status: 'processing', error: null, warning: null })
      .eq('id', input.existingDocumentId)
      .select('*')
      .single();
    if (error || !data) throw new AppError(`Could not load document to re-index: ${error?.message}`, 500);
    document = data;
    await supabase.from('chunks').delete().eq('document_id', document.id);
  } else {
    const { data, error } = await supabase
      .from('documents')
      .insert({
        workspace_id: input.workspaceId,
        name,
        size_bytes: input.sizeBytes,
        status: 'processing',
        content_hash: hash,
        is_demo: input.isDemo ?? false,
        public_path: input.publicPath ?? null,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new AppError(`Could not create the document record: ${error?.message}`, 500);
    }
    document = data;
  }

  try {
    // 2. Extract page by page.
    const extraction = await extractPdfPages(input.buffer);

    // 3. Chunk within page boundaries.
    const chunks = chunkPages(
      extraction.pages.map((page) => ({ page: page.page, text: page.text })),
    );

    if (chunks.length === 0) {
      throw new AppError(
        'No readable text found in this PDF. Scanned documents need OCR first.',
        422,
        'no_text',
      );
    }

    // 4. Embed (server only) and store with vectors.
    const embeddings = await embedTexts(
      chunks.map((chunk) => chunk.content),
      'RETRIEVAL_DOCUMENT',
    );

    for (let start = 0; start < chunks.length; start += CHUNK_INSERT_BATCH) {
      const batch = chunks.slice(start, start + CHUNK_INSERT_BATCH).map((chunk, offset) => ({
        document_id: document.id,
        workspace_id: input.workspaceId,
        page: chunk.page,
        chunk_index: chunk.index,
        section: chunk.section,
        content: chunk.content,
        token_estimate: chunk.tokenEstimate,
        embedding: toVectorLiteral(embeddings[start + offset] ?? []),
      }));
      const { error } = await supabase.from('chunks').insert(batch);
      if (error) throw new AppError(`Could not store chunks: ${error.message}`, 500);
    }

    // 5. Source PDF for the citation viewer.
    const storagePath =
      input.publicPath && input.isDemo
        ? null
        : await uploadSource(input.workspaceId, document.id, name, input.buffer);

    const status = documentStatusFor(extraction.emptyPages, extraction.readablePages);
    const { data: updated, error: updateError } = await supabase
      .from('documents')
      .update({
        page_count: extraction.totalPages,
        readable_page_count: extraction.readablePages,
        empty_pages: extraction.emptyPages,
        status,
        warning: extraction.warning,
        storage_path: storagePath ?? document.storage_path,
        public_path: input.publicPath ?? document.public_path,
        indexed_at: new Date().toISOString(),
        error: null,
        size_bytes: input.sizeBytes,
        content_hash: hash,
      })
      .eq('id', document.id)
      .select('*')
      .single();
    if (updateError || !updated) {
      throw new AppError(`Could not finalize the document: ${updateError?.message}`, 500);
    }

    return {
      documentId: document.id,
      status,
      pageCount: extraction.totalPages,
      readablePages: extraction.readablePages,
      emptyPages: extraction.emptyPages,
      chunkCount: chunks.length,
      warning: extraction.warning,
      duplicate: false,
    };
  } catch (error) {
    await supabase
      .from('documents')
      .update({
        status: 'failed',
        error: error instanceof Error ? error.message.slice(0, 500) : 'Ingestion failed.',
      })
      .eq('id', document.id);
    throw error;
  }
}
