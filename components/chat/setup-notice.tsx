'use client';

import { ArrowUpRight, KeyRound } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';

export function SetupNotice({ missing }: { missing: string[] }) {
  return (
    <Card className="border-amber-500/30 bg-amber-500/5">
      <CardContent className="flex gap-3 p-4 pt-4">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
          <KeyRound className="size-4" />
        </span>
        <div className="min-w-0 text-[13px] leading-6">
          <p className="font-medium text-foreground">Finish setup to ask questions</p>
          <p className="text-muted-foreground">
            Missing {missing.length > 0 ? missing.join(', ') : 'credentials'}. Add them to{' '}
            <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px]">.env.local</code>, run{' '}
            <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px]">
              db/migrations/0001_init.sql
            </code>{' '}
            in Supabase, then restart the dev server.
          </p>
          <a
            href="https://supabase.com/dashboard"
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
          >
            Open the Supabase dashboard <ArrowUpRight className="size-3" />
          </a>
        </div>
      </CardContent>
    </Card>
  );
}
