import { getAdminClient } from '@/lib/supabase/admin';
import { env } from '@/lib/env';

/**
 * The upload path needs a bucket to store source PDFs for the citation viewer.
 * Missing buckets are reported as a friendly setup error, never a crash.
 */
export async function hasStorageBucket(): Promise<{ ok: boolean; error?: string }> {
  try {
    const supabase = getAdminClient();
    const { data, error } = await supabase.storage.getBucket(env.documentsBucket);
    if (error || !data) {
      return {
        ok: false,
        error: `Storage bucket "${env.documentsBucket}" is missing. Apply db/migrations/0001_init.sql or create it in Supabase Storage.`,
      };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Storage check failed.' };
  }
}
