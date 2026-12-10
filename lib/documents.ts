import { env } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { getAdminClient } from '@/lib/supabase/admin';
import type { DocumentOverviewRow } from '@/lib/supabase/types';
import type { DocumentRecord, DocumentStatus } from '@/lib/types';
import { displayName } from '@/lib/utils';
import { DEMO_WORKSPACE } from '@/lib/workspaces';

const STATUSES: DocumentStatus[] = ['processing', 'ready', 'needs_review', 'failed'];

function mapStatus(value: string): DocumentStatus {
  return (STATUSES as string[]).includes(value) ? (value as DocumentStatus) : 'needs_review';
}

export function mapDocument(row: DocumentOverviewRow): DocumentRecord {
  return {
    id: row.id,
    name: displayName(row.name),
    pageCount: row.page_count,
    readablePageCount: row.readable_page_count,
    emptyPages: row.empty_pages ?? [],
    status: mapStatus(row.status),
    error: row.error,
    chunkCount: Number(row.chunk_count ?? 0),
    sizeBytes: row.size_bytes,
    isDemo: row.is_demo,
    createdAt: row.created_at,
    indexedAt: row.indexed_at,
  };
}

/** The demo corpus ships with the app and is shared by every visitor. */
export function protectedDemoError(): AppError {
  return new AppError(
    'The demo documents are protected: they cannot be deleted or re-indexed.',
    403,
    'protected_demo',
  );
}

/** Visible documents: the demo corpus plus the visitor's own uploads. */
export async function listDocuments(workspaceIds: string[]): Promise<DocumentRecord[]> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('document_overview')
    .select('*')
    .in('workspace_id', workspaceIds)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new AppError(`Could not load documents: ${error.message}`, 500);
  return (data ?? []).map(mapDocument);
}

export async function getDocument(id: string, workspaceIds: string[]): Promise<DocumentRecord | null> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('document_overview')
    .select('*')
    .eq('id', id)
    .in('workspace_id', workspaceIds)
    .maybeSingle();
  if (error) throw new AppError(`Could not load the document: ${error.message}`, 500);
  return data ? mapDocument(data) : null;
}

/**
 * Removes the row (chunks cascade) and the stored PDF. Only the caller's own
 * uploads can be deleted; demo documents are read-only for everyone.
 */
export async function deleteDocument(id: string, workspaceId: string): Promise<void> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('documents')
    .select('id, name, is_demo, workspace_id, storage_path')
    .eq('id', id)
    .in('workspace_id', [workspaceId, DEMO_WORKSPACE])
    .maybeSingle();
  if (error) throw new AppError(`Could not load the document: ${error.message}`, 500);
  if (!data) throw new AppError('Document not found.', 404, 'not_found');
  if (data.is_demo || data.workspace_id !== workspaceId) throw protectedDemoError();

  if (data.storage_path) {
    const { error: storageError } = await supabase.storage
      .from(env.documentsBucket)
      .remove([data.storage_path]);
    if (storageError) {
      console.warn('[documents] could not remove stored PDF:', storageError.message);
    }
  }

  const { error: deleteError } = await supabase
    .from('documents')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId);
  if (deleteError) throw new AppError(`Could not delete the document: ${deleteError.message}`, 500);
}

export async function documentNames(workspaceIds: string[]): Promise<string[]> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('documents')
    .select('name')
    .in('workspace_id', workspaceIds)
    .neq('status', 'failed')
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) throw new AppError(`Could not list document names: ${error.message}`, 500);
  return (data ?? []).map((row) => displayName(row.name));
}

export async function readyDocumentIds(workspaceIds: string[]): Promise<string[]> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('documents')
    .select('id')
    .in('workspace_id', workspaceIds)
    .in('status', ['ready', 'needs_review'])
    .limit(100);
  if (error) throw new AppError(`Could not list documents: ${error.message}`, 500);
  return (data ?? []).map((row) => row.id);
}

export async function readyDocumentCount(workspaceIds: string[]): Promise<number> {
  const supabase = getAdminClient();
  const { count, error } = await supabase
    .from('documents')
    .select('id', { count: 'exact', head: true })
    .in('workspace_id', workspaceIds)
    .in('status', ['ready', 'needs_review']);
  if (error) throw new AppError(`Could not count documents: ${error.message}`, 500);
  return count ?? 0;
}

/** Uploads only; used for the per-session document cap. */
export async function countWorkspaceDocuments(workspaceId: string): Promise<number> {
  const supabase = getAdminClient();
  const { count, error } = await supabase
    .from('documents')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId);
  if (error) throw new AppError(`Could not count documents: ${error.message}`, 500);
  return count ?? 0;
}
