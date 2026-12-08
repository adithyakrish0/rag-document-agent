import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { createConversation, createConversationSchema, listConversations } from '@/lib/conversations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    const conversations = await listConversations();
    return jsonOk({ conversations });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const raw = await request.json().catch(() => ({}));
    const input = createConversationSchema.parse(raw ?? {});
    const conversation = await createConversation(input.title);
    return jsonOk({ conversation }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
