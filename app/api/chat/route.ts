import { NextResponse } from 'next/server';
import { z } from 'zod';

import { runAgent } from '@/lib/agent/pipeline';
import { apiError } from '@/lib/api';
import {
  appendMessage,
  createConversation,
  getConversation,
  historyForPrompt,
  maybeSummarize,
  renameConversation,
} from '@/lib/conversations';
import { env, hasGemini, hasSupabase, missingConfig } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { extractMemoriesFromMessage } from '@/lib/memory';
import { clientKey, rateLimit, rateLimitHeaders } from '@/lib/rate-limit';
import { getSessionId } from '@/lib/session.server';
import type { ChatStreamEvent } from '@/lib/types';
import { visibleWorkspaces, visitorWorkspace } from '@/lib/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const bodySchema = z.object({
  message: z.string().trim().min(1, 'Type a question first.').max(2000, 'That question is too long.'),
  conversationId: z.string().uuid().nullish(),
  documentIds: z.array(z.string().uuid()).max(25).optional(),
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Splits the verified answer into small word groups for a live-typing effect. */
function chunks(text: string): string[] {
  const words = text.split(/(\s+)/).filter((part) => part.length > 0);
  const out: string[] = [];
  let buffer = '';
  let wordCount = 0;
  for (const word of words) {
    buffer += word;
    if (!/^\s+$/.test(word)) wordCount += 1;
    if (wordCount >= 4) {
      out.push(buffer);
      buffer = '';
      wordCount = 0;
    }
  }
  if (buffer) out.push(buffer);
  return out;
}

export async function POST(request: Request): Promise<Response> {
  const limit = rateLimit(clientKey(request, 'chat'), env.rateLimitPerMinute);
  if (!limit.ok) {
    return NextResponse.json(
      {
        error: `Too many questions in a minute. Try again in ${limit.retryAfterSeconds}s.`,
        code: 'rate_limited',
      },
      { status: 429, headers: rateLimitHeaders(limit) },
    );
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch (error) {
    return apiError(error);
  }

  if (missingConfig().length > 0 || !hasSupabase || !hasGemini) {
    return NextResponse.json(
      {
        error: `Chat needs ${missingConfig().join(', ') || 'Supabase and Gemini'} to be configured. Add them to .env.local and restart.`,
        code: 'missing_config',
      },
      { status: 503 },
    );
  }

  // Conversations, memory and uploads belong to this browser session; retrieval
  // additionally sees the shared demo corpus.
  const workspaceId = visitorWorkspace(getSessionId());
  const workspaceIds = visibleWorkspaces(getSessionId());

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: ChatStreamEvent): void => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };

      try {
        const existing = body.conversationId
          ? await getConversation(body.conversationId, workspaceId)
          : null;
        const conversation =
          existing ?? (await createConversation(workspaceId, body.message.slice(0, 60)));
        if (!existing && body.conversationId) {
          throw new AppError('That conversation no longer exists. Start a new chat.', 404, 'not_found');
        }

        const history = await historyForPrompt(conversation.id, workspaceId, 8);
        const summary = conversation.summary;

        const userMessage = await appendMessage({
          conversationId: conversation.id,
          workspaceId,
          role: 'user',
          content: body.message,
        });

        if (/^new conversation$/i.test(conversation.title)) {
          const title = body.message.replace(/\s+/g, ' ').slice(0, 70);
          await renameConversation(conversation.id, workspaceId, title);
        }

        send({ type: 'start', conversationId: conversation.id, userMessageId: userMessage.id });

        let answered = false;
        for await (const event of runAgent({
          question: body.message,
          history,
          summary,
          workspaceId,
          workspaceIds,
          documentIds: body.documentIds,
        })) {
          if (event.type === 'trace') {
            send({ type: 'trace', step: event.step });
          } else if (event.type === 'sources') {
            send({ type: 'sources', sources: event.sources });
          } else if (event.type === 'final') {
            const payload = event.payload;
            const message = await appendMessage({
              conversationId: conversation.id,
              workspaceId,
              role: 'assistant',
              content: payload.answer,
              citations: payload.citations,
              sources: payload.sources,
              trace: payload.trace,
              claims: payload.claims,
              warnings: payload.warnings,
              isRefusal: payload.isRefusal,
            });

            for (const piece of chunks(payload.answer)) {
              send({ type: 'delta', text: piece });
              await sleep(14);
            }

            const updated = await getConversation(conversation.id, workspaceId);
            send({ type: 'final', message, conversation: updated });
            answered = true;

            // Long-term memory and rolling summary are best-effort side effects.
            void (async () => {
              try {
                if (payload.isRefusal) return;
                await extractMemoriesFromMessage(body.message, workspaceId);
                await maybeSummarize(conversation.id, workspaceId);
              } catch (error) {
                console.warn('[chat] post-processing failed:', error);
              }
            })();
          }
        }

        if (!answered) {
          send({
            type: 'error',
            message: 'The agent stopped before answering. Please try again.',
            code: 'no_answer',
          });
        }
      } catch (error) {
        const message =
          error instanceof AppError
            ? error.message
            : 'Something went wrong while answering. Please try again.';
        if (!(error instanceof AppError)) console.error('[chat] failed:', error);
        send({ type: 'error', message, code: error instanceof AppError ? error.code : 'internal_error' });
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed by the client */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...rateLimitHeaders(limit),
    },
  });
}
