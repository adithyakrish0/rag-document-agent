import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { deleteMemory, updateMemory, updateMemorySchema } from '@/lib/memory';
import { getSessionId } from '@/lib/session.server';
import { visitorWorkspace } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: { id: string } };

export async function PATCH(request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const input = updateMemorySchema.parse(await request.json());
    const memory = await updateMemory(params.id, visitorWorkspace(getSessionId()), input);
    return jsonOk({ memory });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    await deleteMemory(params.id, visitorWorkspace(getSessionId()));
    return jsonOk({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
