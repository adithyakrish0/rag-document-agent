import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { createConversation, createConversationSchema, listConversations } from '@/lib/conversations';
import { getSessionId } from '@/lib/session.server';
import { visitorWorkspace } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    const conversations = await listConversations(visitorWorkspace(getSessionId()));
    return jsonOk({ conversations });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const raw = await request.json().catch(() => ({}));
    const input = createConversationSchema.parse(raw ?? {});
    const conversation = await createConversation(visitorWorkspace(getSessionId()), input.title);
    return jsonOk({ conversation }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
