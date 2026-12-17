import { z } from 'zod';

import { env } from '@/lib/env';
import { generateJson } from '@/lib/gemini';
import { SYSTEM_PROMPT, buildVerifyPrompt } from '@/lib/agent/prompts';
import type { SourceChunk } from '@/lib/types';
import { truncate } from '@/lib/utils';

const verdictSchema = z.object({
  results: z
    .array(
      z.object({
        claimId: z.coerce.number().int().min(0),
        supported: z.boolean(),
        reason: z.string().max(200).optional().default(''),
      }),
    )
    .max(40),
});

export type ClaimVerdict = { supported: boolean; reason: string };

const responseSchema = {
  type: 'OBJECT',
  properties: {
    results: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          claimId: { type: 'INTEGER' },
          supported: { type: 'BOOLEAN' },
          reason: { type: 'STRING' },
        },
        required: ['claimId', 'supported'],
      },
    },
  },
  required: ['results'],
};

/** One batched call on the given model. */
async function checkClaims(
  model: string,
  input: { claims: Array<{ text: string; sourceIds: string[] }>; sources: SourceChunk[] },
): Promise<ClaimVerdict[]> {
  const indexed = new Map<string, SourceChunk>();
  input.sources.forEach((source, index) => indexed.set(`S${index + 1}`, source));

  const payload = input.claims.slice(0, 12).map((claim, id) => {
    const chunks = claim.sourceIds
      .map((sourceId) => indexed.get(sourceId.toUpperCase()))
      .filter((source): source is SourceChunk => Boolean(source));
    return {
      id,
      text: claim.text,
      excerpt:
        chunks.length > 0
          ? chunks
              // The full chunk: a shortened excerpt makes a true claim look
              // unsupported when the detail sits further down the passage.
              .map((chunk) => `[${chunk.documentName}, p. ${chunk.page}] ${truncate(chunk.content, 1800)}`)
              .join('\n---\n')
          : '(no citation attached)',
    };
  });

  const result = await generateJson({
    system: SYSTEM_PROMPT,
    prompt: buildVerifyPrompt({ claims: payload }),
    schema: responseSchema,
    validate: (value) => verdictSchema.parse(value),
    temperature: 0,
    maxOutputTokens: 700,
    model,
    label: 'verify',
  });

  const byId = new Map<number, ClaimVerdict>();
  for (const verdict of result.results) {
    byId.set(verdict.claimId, {
      supported: verdict.supported,
      reason:
        verdict.reason.trim() ||
        (verdict.supported ? 'Supported by the cited passage.' : 'Not supported by the cited passage.'),
    });
  }

  return input.claims.map((claim, index) => {
    const verdict = byId.get(index);
    if (claim.sourceIds.length === 0) {
      return { supported: false, reason: 'No citation attached to this claim.' };
    }
    return verdict ?? { supported: false, reason: 'Verifier returned no verdict for this claim.' };
  });
}

/**
 * Second pass: each claim is re-checked against ONLY its cited chunk(s), in a
 * single batched call on the fast model. If the fast model is unavailable (its
 * small daily quota is used up, or it is briefly overloaded), the same check
 * runs on the main model, so verification is never silently skipped. Returns a
 * verdict for every claim (default: unsupported when missing).
 */
export async function verifyClaims(input: {
  claims: Array<{ text: string; sourceIds: string[] }>;
  sources: SourceChunk[];
}): Promise<ClaimVerdict[]> {
  if (input.claims.length === 0) return [];

  if (env.fastModel !== env.chatModel) {
    try {
      return await checkClaims(env.fastModel, input);
    } catch (error) {
      console.warn(
        `[verify] ${env.fastModel} unavailable, checking on ${env.chatModel}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return checkClaims(env.chatModel, input);
}
