import { env, hasSupabase } from '@/lib/env';
import { getAdminClient } from '@/lib/supabase/admin';

/** Visitor uploads are temporary; the demo corpus is exempt (is_demo = true). */
export const UPLOAD_TTL_HOURS = 24;
const UPLOAD_TTL_MS = UPLOAD_TTL_HOURS * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 15 * 60 * 1000;
const BATCH_SIZE = 200;

let lastSweepAt = 0;
let inFlight: Promise<number> | null = null;

async function runSweep(now: number): Promise<number> {
  const supabase = getAdminClient();
  const cutoff = new Date(now - UPLOAD_TTL_MS).toISOString();

  const { data, error } = await supabase
    .from('documents')
    .select('id, storage_path')
    .eq('is_demo', false)
    .lt('created_at', cutoff)
    .limit(BATCH_SIZE);

  if (error) {
    console.warn('[cleanup] could not list stale uploads:', error.message);
    return 0;
  }

  const rows = data ?? [];
  if (rows.length === 0) return 0;

  const paths = rows
    .map((row) => row.storage_path)
    .filter((path): path is string => Boolean(path));
  if (paths.length > 0) {
    const { error: storageError } = await supabase.storage.from(env.documentsBucket).remove(paths);
    if (storageError) console.warn('[cleanup] could not remove stored PDFs:', storageError.message);
  }

  // Chunks cascade with the document row.
  const { error: deleteError } = await supabase
    .from('documents')
    .delete()
    .in(
      'id',
      rows.map((row) => row.id),
    );
  if (deleteError) {
    console.warn('[cleanup] could not delete stale uploads:', deleteError.message);
    return 0;
  }

  console.info(`[cleanup] removed ${rows.length} visitor upload(s) older than ${UPLOAD_TTL_HOURS}h`);
  return rows.length;
}

/**
 * Deletes visitor uploads older than 24 hours. Called opportunistically from
 * the document and demo list endpoints and throttled per instance, so the
 * deployment cleans itself up without a cron job.
 */
export async function sweepStaleUploads(options: { force?: boolean } = {}): Promise<number> {
  if (!hasSupabase) return 0;
  if (inFlight) return inFlight;

  const now = Date.now();
  if (!options.force && now - lastSweepAt < SWEEP_INTERVAL_MS) return 0;
  lastSweepAt = now;

  inFlight = runSweep(now)
    .catch((error: unknown) => {
      console.warn('[cleanup] sweep failed:', error);
      return 0;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}
