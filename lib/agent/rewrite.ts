import { z } from 'zod';

import { env } from '@/lib/env';
import { generateJson } from '@/lib/gemini';
import { SYSTEM_PROMPT, buildRewritePrompt } from '@/lib/agent/prompts';
import type { ChatTurn } from '@/lib/types';

const rewriteSchema = z.object({
  standalone: z.string().min(3).max(600),
  rewritten: z.boolean().default(true),
});

const responseSchema = {
  type: 'OBJECT',
  properties: {
    standalone: { type: 'STRING' },
    rewritten: { type: 'BOOLEAN' },
  },
  required: ['standalone', 'rewritten'],
};

/** Turns follow-ups into standalone queries using the rolling history. */
export async function rewriteQuery(input: {
  question: string;
  history: ChatTurn[];
  summary: string | null;
}): Promise<{ standalone: string; rewritten: boolean }> {
  const trimmed = input.question.trim();
  if (input.history.length === 0) return { standalone: trimmed, rewritten: false };

  const result = await generateJson({
    system: SYSTEM_PROMPT,
    prompt: buildRewritePrompt(input),
    schema: responseSchema,
    validate: (value) => rewriteSchema.parse(value),
    temperature: 0.1,
    maxOutputTokens: 256,
    model: env.fastModel,
    label: 'rewrite',
  });

  return { standalone: result.standalone.trim(), rewritten: result.rewritten };
}

function buildPrompt(input: { question: string; history: ChatTurn[]; summary: string | null }): string {
  const turns = input.history
    .slice(-6)
    .map((turn) => `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.content.slice(0, 600)}`)
    .join('\n');
  return `Rewrite the user's latest message into a standalone search query using the conversation so far.

Conversation summary: ${input.summary ?? '(none)'}

Recent turns:
${turns || '(none)'}

Latest user message: ${input.question}

Rules:
- Resolve pronouns and ellipsis ("what about its deadline?" → "KSUM Seed Fund application deadline").
- Keep proper nouns exactly as written. Do NOT answer the question.
- If already standalone, return it unchanged with rewritten=false.`;
}
