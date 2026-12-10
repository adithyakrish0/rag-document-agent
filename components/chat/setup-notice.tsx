'use client';

import { ArrowUpRight } from 'lucide-react';

export function SetupNotice({ missing }: { missing: string[] }) {
  return (
    <div className="border-l-2 border-warning/60 pl-3.5 text-[13px] leading-6">
      <p className="font-medium text-foreground">Setup is not finished, so questions cannot run yet.</p>
      <p className="text-muted-foreground">
        Missing {missing.length > 0 ? missing.join(', ') : 'keys'}. Add them to{' '}
        <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11.5px]">.env.local</code>,
        run{' '}
        <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11.5px]">
          db/migrations/0001_init.sql
        </code>{' '}
        in Supabase, then restart the server.
      </p>
      <a
        href="https://supabase.com/dashboard"
        target="_blank"
        rel="noreferrer"
        className="mt-1 inline-flex items-center gap-1 text-[12.5px] text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
      >
        Open the Supabase dashboard <ArrowUpRight className="size-3" />
      </a>
    </div>
  );
}
