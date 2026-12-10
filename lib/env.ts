import { z } from 'zod';

/**
 * Environment parsing happens once per process. Everything is optional so the
 * UI can render a friendly "setup required" state instead of crashing when the
 * project is previewed without credentials.
 */
const envSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  GEMINI_API_KEY: z.string().min(10).optional(),
  GEMINI_CHAT_MODEL: z.string().min(1).default('gemini-2.5-flash'),
  GEMINI_FAST_MODEL: z.string().min(1).default('gemini-2.5-flash-lite'),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
  EMBEDDING_DIM: z.coerce.number().int().positive().max(3072).default(768),
  SUPABASE_DOCUMENTS_BUCKET: z.string().min(1).default('documents'),
  WORKSPACE_ID: z.string().min(1).default('demo'),
  UPLOAD_MAX_MB: z.coerce.number().positive().max(50).default(15),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().max(600).default(20),
  UPLOAD_RATE_LIMIT_PER_HOUR: z.coerce.number().int().positive().max(200).default(10),
  MAX_DOCUMENTS: z.coerce.number().int().positive().max(500).default(25),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
  NODE_ENV: z.string().optional(),
});

const parsed = envSchema.parse(process.env);

export const env = {
  supabaseUrl: parsed.NEXT_PUBLIC_SUPABASE_URL,
  supabaseServiceRoleKey: parsed.SUPABASE_SERVICE_ROLE_KEY,
  geminiApiKey: parsed.GEMINI_API_KEY,
  chatModel: parsed.GEMINI_CHAT_MODEL,
  fastModel: parsed.GEMINI_FAST_MODEL,
  embeddingModel: parsed.GEMINI_EMBEDDING_MODEL,
  embeddingDim: parsed.EMBEDDING_DIM,
  documentsBucket: parsed.SUPABASE_DOCUMENTS_BUCKET,
  workspaceId: parsed.WORKSPACE_ID,
  uploadMaxMb: parsed.UPLOAD_MAX_MB,
  rateLimitPerMinute: parsed.RATE_LIMIT_PER_MINUTE,
  uploadRateLimitPerHour: parsed.UPLOAD_RATE_LIMIT_PER_HOUR,
  maxDocuments: parsed.MAX_DOCUMENTS,
  appUrl: parsed.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
  isProduction: parsed.NODE_ENV === 'production',
} as const;

export const hasSupabase = Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
export const hasGemini = Boolean(env.geminiApiKey);

export function missingConfig(): string[] {
  const missing: string[] = [];
  if (!env.supabaseUrl) missing.push('NEXT_PUBLIC_SUPABASE_URL');
  if (!env.supabaseServiceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!env.geminiApiKey) missing.push('GEMINI_API_KEY');
  return missing;
}

export const uploadMaxBytes = env.uploadMaxMb * 1024 * 1024;
