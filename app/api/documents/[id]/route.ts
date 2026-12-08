import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { deleteDocument, getDocument } from '@/lib/documents';
import { AppError } from '@/lib/errors';
import { getSessionId } from '@/lib/session.server';
import { invalidateSuggestions } from '@/lib/suggestions';
import { visibleWorkspaces, visitorWorkspace } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: { id: string } };

export async function GET(_request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const document = await getDocument(params.id, visibleWorkspaces(getSessionId()));
    if (!document) throw new AppError('Document not found.', 404, 'not_found');
    return jsonOk({ document });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    // Only this browser's own uploads can be deleted; the demo corpus is protected.
    await deleteDocument(params.id, visitorWorkspace(getSessionId()));
    invalidateSuggestions();
    return jsonOk({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
