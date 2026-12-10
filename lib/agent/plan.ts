import { z } from 'zod';

import { env } from '@/lib/env';
import { generateJson } from '@/lib/gemini';
import { SYSTEM_PROMPT, buildPlanPrompt } from '@/lib/agent/prompts';
import type { ChatTurn } from '@/lib/types';

const planSchema = z.object({
  complex: z.boolean().default(false),
  subQuestions: z.array(z.string().min(3).max(300)).min(1).max(4),
});

const responseSchema = {
  type: 'OBJECT',
  properties: {
    complex: { type: 'BOOLEAN' },
    subQuestions: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['complex', 'subQuestions'],
};

const COMPLEX_HINTS =
  /\b(and|also|plus|compare|comparison|versus|vs\.?|difference|differences|both|each|respectively|as well as|which one|better)\b/i;

/** Cheap heuristic first, one LLM call only when the question looks compound. */
export function looksComplex(question: string): boolean {
  if (question.length > 140) return true;
  if ((question.match(/\?/g) ?? []).length > 1) return true;
  return COMPLEX_HINTS.test(question);
}

export async function planQuery(input: {
  standalone: string;
  history: ChatTurn[];
  documentNames: string[];
}): Promise<{ complex: boolean; subQuestions: string[] }> {
  if (!looksComplex(input.standalone)) {
    return { complex: false, subQuestions: [input.standalone] };
  }

  try {
    const result = await generateJson({
      system: SYSTEM_PROMPT,
      prompt: buildPlanPrompt(input),
      schema: responseSchema,
      validate: (value) => planSchema.parse(value),
      temperature: 0.1,
      maxOutputTokens: 400,
      model: env.fastModel,
      label: 'plan',
    });

    const seen = new Set<string>();
    const subQuestions = result.subQuestions
      .map((question) => question.trim())
      .filter((question) => {
        const key = question.toLowerCase();
        if (key.length < 3 || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 4);

    if (subQuestions.length === 0) return { complex: false, subQuestions: [input.standalone] };
    return { complex: result.complex || subQuestions.length > 1, subQuestions };
  } catch (error) {
    // Planning is an optimisation, never a hard dependency.
    console.warn('[plan] falling back to a single query:', error);
    return { complex: false, subQuestions: [input.standalone] };
  }
}
