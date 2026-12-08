'use client';

import { ExternalLink, Loader2, X } from 'lucide-react';
import * as React from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/esm/Page/TextLayer.css';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import type { Citation } from '@/lib/types';

// The worker in /public is copied from react-pdf's own pdfjs-dist by
// scripts/prepare-pdfjs.mjs; a version mismatch makes every page fail.
pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

function normalizeWords(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 4);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function PdfViewer({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [numPages, setNumPages] = React.useState<number | null>(null);
  const [width, setWidth] = React.useState(520);

  // Words from the cited passage, used to highlight the matching runs of text
  // inside the rendered page's text layer.
  const passageWords = React.useMemo(
    () => new Set(normalizeWords(citation.passage)),
    [citation.passage],
  );

  const renderTextItem = React.useCallback(
    ({ str }: { str: string }): string => {
      const words = normalizeWords(str);
      if (words.length < 2 || passageWords.size === 0) return escapeHtml(str);
      const hits = words.filter((word) => passageWords.has(word)).length;
      if (hits / words.length < 0.6) return escapeHtml(str);
      return `<mark class="pdf-highlight">${escapeHtml(str)}</mark>`;
    },
    [passageWords],
  );

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  React.useEffect(() => {
    let cancelled = false;
    setUrl(null);
    setError(null);
    setNumPages(null);
    (async () => {
      try {
        const response = await fetch(`/api/pdf/${citation.documentId}`, { cache: 'no-store' });
        const data = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!response.ok || !data.url) {
          throw new Error(data.error ?? 'The source PDF is not available for this document.');
        }
        if (!cancelled) setUrl(data.url);
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'Could not open the PDF.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [citation.documentId]);

  React.useEffect(() => {
    const update = (): void => setWidth(Math.max(280, Math.min(620, window.innerWidth - 56)));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] lg:hidden"
        role="presentation"
        onClick={onClose}
      />
      <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-border bg-background shadow-2xl">
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{citation.documentName}</p>
            <p className="text-[11px] text-muted-foreground">
              Page {citation.page}
              {numPages ? ` of ${numPages}` : ''} · cited passage highlighted below
            </p>
          </div>
          <div className="ml-auto flex items-center gap-1">
            {url ? (
              <Button asChild variant="ghost" size="icon-sm" aria-label="Open PDF in a new tab">
                <a href={url} target="_blank" rel="noreferrer">
                  <ExternalLink />
                </a>
              </Button>
            ) : null}
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close viewer">
              <X />
            </Button>
          </div>
        </header>

        <div className="scrollbar-thin flex-1 overflow-y-auto bg-secondary/40 p-3">
          {error ? (
            <div className="rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">
              {error}
            </div>
          ) : !url ? (
            <div className="space-y-3">
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="h-[420px] w-full" />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div className="overflow-hidden rounded-lg border border-border bg-white shadow-sm">
                <Document
                  file={url}
                  onLoadSuccess={(pdf) => setNumPages(pdf.numPages)}
                  loading={
                    <div className="grid h-40 w-full place-items-center text-muted-foreground">
                      <Loader2 className="size-5 animate-spin" />
                    </div>
                  }
                  error={
                    <div className="p-4 text-sm text-muted-foreground">This PDF could not be rendered.</div>
                  }
                >
                  <Page
                    pageNumber={Math.min(citation.page, numPages ?? citation.page)}
                    width={width}
                    renderAnnotationLayer={false}
                    renderTextLayer
                    customTextRenderer={renderTextItem}
                  />
                </Document>
              </div>

              <div className="w-full rounded-lg border border-primary/25 bg-primary-muted/60 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-accent-foreground">
                  Cited passage · p. {citation.page}
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-[12.5px] leading-6 text-foreground/90">
                  {citation.passage}
                </p>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
