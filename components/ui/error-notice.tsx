'use client';

import { AlertTriangle, Loader2, RefreshCw, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Persistent error message with a "Try again" action. Unlike a toast it stays
 * on screen until the retry works or the user dismisses it.
 */
export function ErrorNotice({
  title,
  message,
  onRetry,
  busy = false,
  onDismiss,
  className,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  busy?: boolean;
  onDismiss?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-start gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-[13px] leading-6',
        className,
      )}
    >
      <AlertTriangle className="mt-1 size-4 shrink-0 text-destructive" aria-hidden />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-medium text-destructive">{title}</p> : null}
        <p className="text-muted-foreground">{message}</p>
      </div>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry} disabled={busy} aria-busy={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {busy ? 'Working…' : 'Try again'}
        </Button>
      ) : null}
      {onDismiss ? (
        <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={onDismiss}>
          <X />
        </Button>
      ) : null}
    </div>
  );
}
