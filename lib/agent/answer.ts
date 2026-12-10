import { SYSTEM_PROMPT, buildAnswerPrompt } from '@/lib/agent/prompts';
import { streamText } from '@/lib/gemini';
import type { SourceChunk } from '@/lib/types';

/**
 * Streams the draft answer as plain text: each yield is a token group from
 * Gemini, and the generator's return value is the full text. Claims are read
 * from the cited sentences afterwards, so the answer call stays short.
 */
export async function* answerStream(input: {
  question: string;
  subQuestions: string[];
  sources: SourceChunk[];
  memories: string[];
  summary: string | null;
}): AsyncGenerator<string, string, void> {
  return yield* streamText({
    system: SYSTEM_PROMPT,
    prompt: buildAnswerPrompt(input),
    temperature: 0.2,
    maxOutputTokens: 1200,
    label: 'answer',
  });
}
