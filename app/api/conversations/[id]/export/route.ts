import { NextResponse } from 'next/server';

import { apiError } from '@/lib/api';
import { getConversation, getMessages, toMarkdown } from '@/lib/conversations';
import { AppError } from '@/lib/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: { id: string } };

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'conversation';
}

export async function GET(_request: Request, { params }: RouteContext): Promise<Response> {
  try {
    const conversation = await getConversation(params.id);
    if (!conversation) throw new AppError('Conversation not found.', 404, 'not_found');
    const messages = await getMessages(params.id);
    const markdown = toMarkdown(conversation, messages);

    return new NextResponse(markdown, {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${slug(conversation.title)}.md"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
