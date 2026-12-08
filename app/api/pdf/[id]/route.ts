import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { env } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { getSessionId } from '@/lib/session.server';
import { getAdminClient } from '@/lib/supabase/admin';
import { visibleWorkspaces } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: { id: string } };

/** Returns a short-lived URL the browser can hand to react-pdf. */
export async function GET(_request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const supabase = getAdminClient();
    const { data: row, error } = await supabase
      .from('documents')
      .select('id, name, public_path, storage_path')
      .eq('id', params.id)
      .in('workspace_id', visibleWorkspaces(getSessionId()))
      .maybeSingle();
    if (error) throw new AppError(`Could not load the document: ${error.message}`, 500);
    if (!row) throw new AppError('Document not found.', 404, 'not_found');

    if (row.public_path) {
      return jsonOk({ url: row.public_path, name: row.name, source: 'public' });
    }
    if (!row.storage_path) {
      throw new AppError(
        'The original PDF is not stored for this document. Re-upload it to enable the page viewer.',
        404,
        'pdf_missing',
      );
    }

    const { data: signed, error: signedError } = await supabase.storage
      .from(env.documentsBucket)
      .createSignedUrl(row.storage_path, 60 * 30);
    if (signedError || !signed?.signedUrl) {
      throw new AppError(`Could not sign the PDF URL: ${signedError?.message ?? 'unknown error'}`, 500);
    }
    return jsonOk({ url: signed.signedUrl, name: row.name, source: 'storage' });
  } catch (error) {
    return apiError(error);
  }
}
