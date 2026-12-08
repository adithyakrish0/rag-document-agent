import { NextResponse } from 'next/server';
import { z } from 'zod';

import { apiError, jsonOk } from '@/lib/api';
import {
  deleteConversation,
  getConversation,
  getMessages,
  renameConversation,
} from '@/lib/conversations';
import { AppError } from '@/lib/errors';
import { getSessionId } from '@/lib/session.server';
import { visitorWorkspace } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: { id: string } };

const patchSchema = z.object({ title: z.string().trim().min(1).max(120) });

export async function GET(_request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const workspaceId = visitorWorkspace(getSessionId());
    const conversation = await getConversation(params.id, workspaceId);
    if (!conversation) throw new AppError('Conversation not found.', 404, 'not_found');
    const messages = await getMessages(params.id, workspaceId);
    return jsonOk({ conversation, messages });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const { title } = patchSchema.parse(await request.json());
    const conversation = await renameConversation(params.id, visitorWorkspace(getSessionId()), title);
    return jsonOk({ conversation });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    await deleteConversation(params.id, visitorWorkspace(getSessionId()));
    return jsonOk({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
