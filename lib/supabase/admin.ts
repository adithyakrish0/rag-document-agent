import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { env, hasSupabase } from '@/lib/env';
import { AppError } from '@/lib/errors';
import type { Database } from '@/lib/supabase/types';

let client: SupabaseClient<Database> | null = null;

/**
 * Service-role client. Never import this module from a client component — the
 * key bypasses RLS by design, and all reads/writes are scoped server-side.
 */
export function getAdminClient(): SupabaseClient<Database> {
  if (!hasSupabase || !env.supabaseUrl || !env.supabaseServiceRoleKey) {
    throw new AppError(
      'Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local, then run the migration.',
      503,
      'missing_supabase_config',
    );
  }
  if (!client) {
    client = createClient<Database>(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { 'x-application-name': 'document-agent' } },
    });
  }
  return client;
}

export function table<T extends keyof Database['public']['Tables']>(name: T) {
  return getAdminClient().from(name);
}
