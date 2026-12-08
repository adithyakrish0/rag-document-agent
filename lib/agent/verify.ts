import { z } from 'zod';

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

/**
 * Second pass: each claim is re-checked against ONLY its cited chunk(s).
 * Returns a verdict for every claim (default: unsupported when missing).
 */
export async function verifyClaims(input: {
  claims: Array<{ text: string; sourceIds: string[] }>;
  sources: SourceChunk[];
}): Promise<ClaimVerdict[]> {
  if (input.claims.length === 0) return [];

  const indexed = new Map<string, SourceChunk>();
  input.sources.forEach((source, index) => indexed.set(`S${index + 1}`, source));

  const payload = input.claims.map((claim, id) => {
    const chunks = claim.sourceIds
      .map((sourceId) => indexed.get(sourceId.toUpperCase()))
      .filter((source): source is SourceChunk => Boolean(source));
    return {
      id,
      text: claim.text,
      excerpt:
        chunks.length > 0
          ? chunks
              .map((chunk) => `[${chunk.documentName}, p. ${chunk.page}] ${truncate(chunk.content, 1400)}`)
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
    maxOutputTokens: 1200,
    label: 'verify',
  });

  const byId = new Map<number, ClaimVerdict>();
  for (const verdict of result.results) {
    byId.set(verdict.claimId, {
      supported: verdict.supported,
      reason: verdict.reason.trim() || (verdict.supported ? 'Supported by the cited passage.' : 'Not supported by the cited passage.'),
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
