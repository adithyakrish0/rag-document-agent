import { z } from 'zod';

import { generateJson } from '@/lib/gemini';
import { buildSuggestionsPrompt } from '@/lib/agent/prompts';
import { getAdminClient } from '@/lib/supabase/admin';
import { DEMO_QUESTIONS } from '@/lib/demo';
import type { Suggestion } from '@/lib/types';
import { displayName } from '@/lib/utils';

const CACHE_TTL_MS = 10 * 60 * 1000;
/** One Gemini call per distinct set of visible workspaces. */
const cache = new Map<string, { at: number; suggestions: Suggestion[] }>();

const suggestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().trim().min(8).max(200),
        reason: z.string().trim().max(80).default('From your documents'),
      }),
    )
    .min(2)
    .max(6),
});

const responseSchema = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          question: { type: 'STRING' },
          reason: { type: 'STRING' },
        },
        required: ['question', 'reason'],
      },
    },
  },
  required: ['questions'],
};

/** Deterministic fallback so the panel is never empty. */
function fallback(): Suggestion[] {
  return DEMO_QUESTIONS.map((entry) => ({ question: entry.question, reason: entry.reason }));
}

export async function getSuggestions(
  workspaceIds: string[],
): Promise<{ suggestions: Suggestion[]; generated: boolean }> {
  const key = [...workspaceIds].sort().join('|');
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { suggestions: cached.suggestions, generated: true };
  }

  try {
    const supabase = getAdminClient();
    const { data: documents } = await supabase
      .from('documents')
      .select('name')
      .in('workspace_id', workspaceIds)
      .in('status', ['ready', 'needs_review'])
      .limit(8);

    const names = (documents ?? []).map((row) => displayName(row.name));
    if (names.length === 0) return { suggestions: fallback(), generated: false };

    const { data: chunks } = await supabase
      .from('chunks')
      .select('content')
      .in('workspace_id', workspaceIds)
      .limit(12);

    const excerpts = (chunks ?? []).map((row) => row.content.slice(0, 600));
    if (excerpts.length === 0) return { suggestions: fallback(), generated: false };

    const result = await generateJson({
      system: 'You write starter questions for a document Q&A product. Only ask what the excerpts support.',
      prompt: buildSuggestionsPrompt({ documentNames: names, excerpts }),
      schema: responseSchema,
      validate: (value) => suggestionsSchema.parse(value),
      temperature: 0.4,
      maxOutputTokens: 500,
      label: 'suggestions',
    });

    const suggestions = result.questions.slice(0, 4).map((entry) => ({
      question: entry.question,
      reason: entry.reason || 'From your documents',
    }));

    if (suggestions.length < 2) return { suggestions: fallback(), generated: false };
    cache.set(key, { at: Date.now(), suggestions });
    return { suggestions, generated: true };
  } catch (error) {
    console.warn('[suggestions] falling back to the curated list:', error);
    return { suggestions: fallback(), generated: false };
  }
}

export function invalidateSuggestions(): void {
  cache.clear();
}

export { fallback as fallbackSuggestions };
