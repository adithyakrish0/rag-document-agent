'use client';

import { AlertTriangle, Check, ChevronDown, CircleDashed, Scale, XCircle } from 'lucide-react';
import * as React from 'react';

import { Badge } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/controls';
import type { Claim, SourceChunk, TraceStep } from '@/lib/types';
import { cn, truncate } from '@/lib/utils';

function StatusIcon({ status }: { status: TraceStep['status'] }) {
  if (status === 'done') return <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />;
  if (status === 'error') return <XCircle className="size-3.5 text-destructive" />;
  if (status === 'skipped') return <CircleDashed className="size-3.5 text-muted-foreground" />;
  return <Scale className="size-3.5 animate-pulse text-primary" />;
}

export function SourceList({
  sources,
  onOpenSource,
  open,
}: {
  sources: SourceChunk[];
  onOpenSource: (source: SourceChunk) => void;
  open?: string;
}) {
  if (sources.length === 0) {
    return <p className="px-1 py-2 text-xs text-muted-foreground">No passages were retrieved.</p>;
  }
  return (
    <ol className="space-y-1.5">
      {sources.map((source, index) => (
        <li key={source.chunkId}>
          <button
            type="button"
            onClick={() => onOpenSource(source)}
            className="w-full rounded-lg border border-border bg-background p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <span className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-muted-foreground">S{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{source.documentName}</span>
              <Badge tone="neutral">p. {source.page}</Badge>
            </span>
            <span className="mt-1 block text-[12px] leading-5 text-muted-foreground">
              {truncate(source.content.replace(/\s+/g, ' '), 160)}
            </span>
            {source.section ? (
              <span className="mt-1 block text-[11px] text-muted-foreground/80">§ {truncate(source.section, 60)}</span>
            ) : null}
            <span className="mt-1 block text-[10px] tabular-nums text-muted-foreground/70">
              score {source.score.toFixed(3)} · cosine {Math.max(0, source.vectorScore).toFixed(3)}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function EvidencePanel({
  sources,
  trace,
  warnings,
  claims,
  onOpenSource,
  defaultOpen = false,
}: {
  sources: SourceChunk[];
  trace: TraceStep[];
  warnings: string[];
  claims: Claim[];
  onOpenSource: (source: SourceChunk) => void;
  defaultOpen?: boolean;
}) {
  const [sourcesOpen, setSourcesOpen] = React.useState(defaultOpen);
  const [traceOpen, setTraceOpen] = React.useState(false);
  const removed = claims.filter((claim) => !claim.supported);
  const totalMs = trace.reduce((sum, step) => sum + (step.ms ?? 0), 0);

  return (
    <div className="mt-3 space-y-1.5">
      <Collapsible open={sourcesOpen} onOpenChange={setSourcesOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronDown
              className={cn('size-3.5 transition-transform', sourcesOpen ? '' : '-rotate-90')}
            />
            Retrieved sources
            <span className="text-muted-foreground/70">({sources.length})</span>
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-1">
          <SourceList sources={sources} onOpenSource={onOpenSource} />
        </CollapsibleContent>
      </Collapsible>

      <Collapsible open={traceOpen} onOpenChange={setTraceOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronDown className={cn('size-3.5 transition-transform', traceOpen ? '' : '-rotate-90')} />
            How I answered
            <span className="text-muted-foreground/70">
              {trace.length} step{trace.length === 1 ? '' : 's'}
              {totalMs > 0 ? ` · ${(totalMs / 1000).toFixed(1)}s` : ''}
            </span>
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-1">
          <ol className="space-y-2 rounded-lg border border-border bg-background/60 p-3">
            {trace.map((step, index) => (
              <li key={`${step.step}-${index}`} className="flex gap-2.5">
                <span className="mt-0.5">
                  <StatusIcon status={step.status} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium leading-5">{step.label}</span>
                  {step.detail ? (
                    <span className="block text-[11px] leading-4 text-muted-foreground">{step.detail}</span>
                  ) : null}
                </span>
                {step.ms !== undefined ? (
                  <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground/70">
                    {step.ms}ms
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        </CollapsibleContent>
      </Collapsible>

      {removed.length > 0 ? (
        <details className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
          <summary className="cursor-pointer text-[12px] font-medium text-amber-700 dark:text-amber-300">
            {removed.length} unsupported claim{removed.length === 1 ? '' : 's'} removed during verification
          </summary>
          <ul className="mt-2 space-y-1.5">
            {removed.map((claim, index) => (
              <li key={index} className="text-[11px] leading-4 text-muted-foreground">
                {claim.text}
                {claim.reason ? <span className="block italic">{claim.reason}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {warnings.length > 0 ? (
        <ul className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
          {warnings.map((warning, index) => (
            <li key={index} className="flex gap-2 text-[11px] leading-4 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {warning}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
