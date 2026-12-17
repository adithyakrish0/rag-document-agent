'use client';

import { Check, ChevronRight, CircleDashed, Scale, XCircle } from 'lucide-react';
import * as React from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/controls';
import type { Claim, SourceChunk, TraceStep } from '@/lib/types';
import { cn, truncate } from '@/lib/utils';

function StatusIcon({ status }: { status: TraceStep['status'] }) {
  if (status === 'done') return <Check className="size-3 text-success" />;
  if (status === 'error') return <XCircle className="size-3 text-destructive" />;
  if (status === 'skipped') return <CircleDashed className="size-3 text-muted-foreground" />;
  return <Scale className="size-3 animate-pulse text-primary" />;
}

export function SourceList({
  sources,
  onOpenSource,
}: {
  sources: SourceChunk[];
  onOpenSource: (source: SourceChunk) => void;
  open?: string;
}) {
  if (sources.length === 0) {
    return <p className="py-2 text-[12.5px] text-muted-foreground">No passages were retrieved.</p>;
  }
  return (
    <ol className="divide-y divide-border/70 border-y border-border/70">
      {sources.map((source, index) => (
        <li key={source.chunkId}>
          <button
            type="button"
            onClick={() => onOpenSource(source)}
            className="group min-h-11 w-full py-2.5 text-left active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <span className="flex items-baseline gap-2">
              <span className="text-[10.5px] tabular-nums text-muted-foreground">S{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground">
                {source.documentName}
              </span>
              <span className="shrink-0 text-[11.5px] tabular-nums text-primary">p. {source.page}</span>
            </span>
            <span className="mt-0.5 block pl-[1.35rem] text-[12px] leading-5 text-muted-foreground">
              {truncate(source.content.replace(/\s+/g, ' '), 150)}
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
    <div className="mt-4 space-y-1">
      <Collapsible open={sourcesOpen} onOpenChange={setSourcesOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex min-h-11 w-full items-center gap-2 py-1 text-left text-[12px] text-muted-foreground transition-colors hover:text-foreground active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <span>Sources</span>
            <span className="text-[11px] tabular-nums opacity-80">{sources.length}</span>
            <ChevronRight
              className={cn('size-3 translate-y-0.5 opacity-70 transition-transform', sourcesOpen && 'rotate-90')}
              aria-hidden
            />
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
            className="flex min-h-11 w-full items-center gap-2 py-1 text-left text-[12px] text-muted-foreground transition-colors hover:text-foreground active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <span>How I answered</span>
            <span className="text-[11px] tabular-nums opacity-80">
              {trace.length} step{trace.length === 1 ? '' : 's'}
              {totalMs > 0 ? ` · ${(totalMs / 1000).toFixed(1)}s` : ''}
            </span>
            <ChevronRight
              className={cn('size-3 translate-y-0.5 opacity-70 transition-transform', traceOpen && 'rotate-90')}
              aria-hidden
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-1">
          <ol className="space-y-2 border-l border-border pl-3">
            {trace.map((step, index) => (
              <li key={`${step.step}-${index}`} className="flex gap-2">
                <span className="mt-0.5">
                  <StatusIcon status={step.status} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] leading-5">{step.label}</span>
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
        <details className="mt-2 border-l-2 border-warning/50 pl-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-[12px] text-warning">
            {removed.length} claim{removed.length === 1 ? '' : 's'} removed, because no page supported
            {removed.length === 1 ? ' it' : ' them'}
          </summary>
          <ul className="mt-2 space-y-1.5">
            {removed.map((claim, index) => (
              <li key={index} className="text-[11.5px] leading-4 text-muted-foreground">
                {claim.text}
                {claim.reason ? <span className="block italic">{claim.reason}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {warnings.length > 0 ? (
        <ul className="mt-2 space-y-1 border-l-2 border-warning/50 pl-3">
          {warnings.map((warning, index) => (
            <li key={index} className="text-[11.5px] leading-4 text-warning">
              {warning}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
