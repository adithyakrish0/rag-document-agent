import { NextResponse } from 'next/server';

import { apiError, jsonOk } from '@/lib/api';
import { createMemory, createMemorySchema, listMemories } from '@/lib/memory';
import { getSessionId } from '@/lib/session.server';
import { visitorWorkspace } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    const memories = await listMemories(visitorWorkspace(getSessionId()));
    return jsonOk({ memories });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const input = createMemorySchema.parse(await request.json());
    const memory = await createMemory(visitorWorkspace(getSessionId()), input);
    return jsonOk({ memory }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
