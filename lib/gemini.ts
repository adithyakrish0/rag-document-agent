import { env, hasGemini } from '@/lib/env';
import { AppError } from '@/lib/errors';

const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta';

export class GeminiError extends AppError {
  constructor(message: string, status: number) {
    super(message, status, 'gemini_error');
    this.name = 'GeminiError';
  }
}

type GeminiPart = { text?: string };
type GeminiResponse = {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
};

/** Removes markdown fences and stray prose around a JSON object. */
export function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const body = fenced?.[1] ?? trimmed;
  const firstBrace = body.indexOf('{');
  const lastBrace = body.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return body;
  return body.slice(firstBrace, lastBrace + 1);
}

function requireKey(): string {
  if (!hasGemini || !env.geminiApiKey) {
    throw new AppError(
      'GEMINI_API_KEY is not configured. Add it to .env.local and restart the server.',
      503,
      'missing_gemini_key',
    );
  }
  return env.geminiApiKey;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const RATE_LIMIT_ATTEMPTS = 3;

/**
 * Free-tier keys allow only a handful of requests per minute, and the agent
 * makes several calls per question. Retry 429s with the server's Retry-After
 * (bounded) instead of failing the whole answer.
 */
async function post(path: string, body: unknown, timeoutMs = 60_000): Promise<GeminiResponse> {
  const key = requireKey();

  for (let attempt = 0; attempt < RATE_LIMIT_ATTEMPTS; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(`${API_ROOT}/${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      throw new GeminiError(
        timedOut
          ? 'Gemini took too long to respond. Try a narrower question.'
          : 'Could not reach the Gemini API. Check the server network and GEMINI_API_KEY.',
        504,
      );
    }

    const text = await response.text();
    let payload: GeminiResponse = {};
    try {
      payload = text ? (JSON.parse(text) as GeminiResponse) : {};
    } catch {
      payload = {};
    }

    // 429 = quota; 500/502/503 = transient upstream overload ("model is
    // experiencing high demand"). Both are worth retrying before failing a
    // whole answer.
    const retryable =
      response.status === 429 ||
      response.status === 500 ||
      response.status === 502 ||
      response.status === 503;
    if (retryable) {
      if (attempt < RATE_LIMIT_ATTEMPTS - 1) {
        const retryAfter = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
        const waitMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 30_000)
            : response.status === 429
              ? 15_000 * (attempt + 1)
              : 3_000 * (attempt + 1);
        console.warn(`[gemini] ${response.status}, retrying in ${Math.round(waitMs / 1000)}s`);
        await sleep(waitMs);
        continue;
      }
      throw new GeminiError(
        response.status === 429
          ? 'Gemini rate limit reached (free tier). Wait a minute and try again, or raise the quota on your key.'
          : 'Gemini is momentarily overloaded. Please ask that again in a few seconds.',
        response.status === 429 ? 429 : 503,
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new GeminiError('Gemini rejected the API key. Update GEMINI_API_KEY and redeploy.', 502);
    }
    if (!response.ok) {
      const detail = payload.error?.message ?? text.slice(0, 300);
      throw new GeminiError(`Gemini request failed (${response.status}): ${detail || 'unknown error'}`, 502);
    }
    if (payload.promptFeedback?.blockReason) {
      throw new GeminiError(
        `Gemini blocked the prompt (${payload.promptFeedback.blockReason}). Rephrase your question.`,
        422,
      );
    }
    return payload;
  }

  throw new GeminiError('Gemini rate limit reached (free tier). Try again in a minute.', 429);
}

function extractText(payload: GeminiResponse): string {
  const parts = payload.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .map((part) => part.text ?? '')
    .join('')
    .trim();
  if (!text) {
    const reason = payload.candidates?.[0]?.finishReason;
    throw new GeminiError(
      reason === 'SAFETY'
        ? 'Gemini refused to answer this question on safety grounds.'
        : 'Gemini returned an empty response. Try rephrasing.',
      502,
    );
  }
  return text;
}

/** 2.5 models accept a thinking budget; older models reject the field. */
function thinkingConfig(): Record<string, unknown> | null {
  return env.chatModel.includes('2.5') ? { thinkingBudget: 0 } : null;
}

type GenerateJsonOptions<T> = {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  validate: (value: unknown) => T;
  temperature?: number;
  maxOutputTokens?: number;
  label?: string;
};

/**
 * Calls Gemini in JSON mode, validates with Zod and retries once with the
 * validation error appended when the model returns something off-schema.
 */
export async function generateJson<T>(options: GenerateJsonOptions<T>): Promise<T> {
  const {
    system,
    prompt,
    schema,
    validate,
    temperature = 0.15,
    maxOutputTokens = 2048,
    label = 'gemini',
  } = options;

  const thinking = thinkingConfig();
  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens,
    responseMimeType: 'application/json',
    responseSchema: schema,
  };
  if (thinking) generationConfig.thinkingConfig = thinking;

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const attemptPrompt =
      attempt === 0
        ? prompt
        : `${prompt}\n\nYour previous reply failed schema validation with: ${
            lastError instanceof Error ? lastError.message : String(lastError)
          }\nReturn ONLY a JSON object that satisfies the schema.`;
    const payload = await post(`models/${env.chatModel}:generateContent`, {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: attemptPrompt }] }],
      generationConfig,
      safetySettings: [],
    });
    const raw = extractText(payload);
    try {
      return validate(JSON.parse(stripJsonFences(raw)));
    } catch (error) {
      lastError = error;
      console.warn(`[gemini:${label}] validation failed on attempt ${attempt + 1}:`, error);
    }
  }
  throw new GeminiError(
    `Gemini could not produce a valid structured ${label} response. Please try again.`,
    502,
  );
}

export async function generateText(options: {
  system: string;
  prompt: string;
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<string> {
  const generationConfig: Record<string, unknown> = {
    temperature: options.temperature ?? 0.2,
    maxOutputTokens: options.maxOutputTokens ?? 512,
  };
  const thinking = thinkingConfig();
  if (thinking) generationConfig.thinkingConfig = thinking;

  const payload = await post(`models/${env.chatModel}:generateContent`, {
    systemInstruction: { parts: [{ text: options.system }] },
    contents: [{ role: 'user', parts: [{ text: options.prompt }] }],
    generationConfig,
  });
  return extractText(payload);
}

export const EMBED_BATCH_SIZE = 16;

/**
 * Embeds text with Gemini. gemini-embedding-001 truncates >3072-d vectors, and
 * truncated vectors are NOT unit-normalised, so we L2-normalise ourselves so
 * cosine distance in pgvector behaves.
 */
export async function embedTexts(
  texts: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' | 'SEMANTIC_SIMILARITY',
): Promise<number[][]> {
  if (texts.length === 0) return [];
  requireKey();
  const out: number[][] = [];

  for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
    const batch = texts.slice(start, start + EMBED_BATCH_SIZE);
    const payload = await post(
      `models/${env.embeddingModel}:batchEmbedContents`,
      {
        requests: batch.map((text) => ({
          model: `models/${env.embeddingModel}`,
          content: { parts: [{ text: text.slice(0, 8000) }] },
          // REST: taskType / outputDimensionality sit on the request item itself.
          // (The JS SDK's `embedContentConfig` wrapper is ignored by v1beta and
          // silently returns the full 3072-d vector.)
          taskType,
          outputDimensionality: env.embeddingDim,
        })),
      },
      90_000,
    );

    const embeddings = (payload as unknown as { embeddings?: Array<{ values?: number[] }> }).embeddings;
    if (!embeddings || embeddings.length !== batch.length) {
      throw new GeminiError('Gemini returned an unexpected number of embeddings.', 502);
    }
    for (const item of embeddings) {
      const values = item.values;
      if (!values || values.length !== env.embeddingDim) {
        throw new AppError(
          `Embedding dimension mismatch (got ${values?.length ?? 0}, expected ${env.embeddingDim}). ` +
            'Set EMBEDDING_DIM and the vector(n) column to the same value, then re-index documents.',
          500,
          'embedding_dim_mismatch',
        );
      }
      out.push(l2Normalize(values));
    }
  }
  return out;
}

export function l2Normalize(vector: number[]): number[] {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);
  if (norm === 0) return vector.map(() => 0);
  return vector.map((value) => value / norm);
}

/** Postgres pgvector literal: `[0.1,0.2,...]` */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.map((value) => (Number.isFinite(value) ? value.toFixed(6) : '0')).join(',')}]`;
}
