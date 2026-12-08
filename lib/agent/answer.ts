import { z } from 'zod';

import { generateJson } from '@/lib/gemini';
import { SYSTEM_PROMPT, buildAnswerPrompt } from '@/lib/agent/prompts';
import type { SourceChunk } from '@/lib/types';

const draftSchema = z.object({
  found: z.boolean(),
  answer: z.string().min(1).max(6000),
  claims: z
    .array(
      z.object({
        text: z.string().min(3).max(600),
        sourceIds: z.array(z.string().regex(/^S\d{1,2}$/i)).max(6).default([]),
      }),
    )
    .max(40)
    .default([]),
});

export type AnswerDraft = z.infer<typeof draftSchema>;

const responseSchema = {
  type: 'OBJECT',
  properties: {
    found: { type: 'BOOLEAN' },
    answer: { type: 'STRING' },
    claims: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          text: { type: 'STRING' },
          sourceIds: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['text', 'sourceIds'],
      },
    },
  },
  required: ['found', 'answer', 'claims'],
};

export async function draftAnswer(input: {
  question: string;
  subQuestions: string[];
  sources: SourceChunk[];
  memories: string[];
  summary: string | null;
}): Promise<AnswerDraft> {
  return generateJson({
    system: SYSTEM_PROMPT,
    prompt: buildAnswerPrompt(input),
    schema: responseSchema,
    validate: (value) => draftSchema.parse(value),
    temperature: 0.2,
    maxOutputTokens: 2048,
    label: 'answer',
  });
}
