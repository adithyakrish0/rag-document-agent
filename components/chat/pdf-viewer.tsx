'use client';

import { ArrowUpRight, Loader2, X } from 'lucide-react';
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
          throw new Error(data.error ?? 'The PDF for this document is not available.');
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
        className="fixed inset-0 z-40 bg-foreground/30 lg:hidden"
        role="presentation"
        onClick={onClose}
      />
      <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-border bg-background">
        <header className="flex items-start gap-2 border-b border-border/70 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate font-display text-[15px] leading-snug">{citation.documentName}</p>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">
              Page {citation.page}
              {numPages ? ` of ${numPages}` : ''} · the cited text is marked on the page
            </p>
          </div>
          <div className="ml-auto flex items-center gap-0.5">
            {url ? (
              <Button asChild variant="ghost" size="icon-sm" aria-label="Open the PDF in a new tab">
                <a href={url} target="_blank" rel="noreferrer">
                  <ArrowUpRight />
                </a>
              </Button>
            ) : null}
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close the page viewer">
              <X />
            </Button>
          </div>
        </header>

        <div className="scrollbar-thin flex-1 overflow-y-auto bg-secondary/40 p-3 sm:p-4">
          {error ? (
            <div className="border-l-2 border-destructive/60 pl-3 text-[13px] text-muted-foreground">
              {error}
            </div>
          ) : !url ? (
            <div className="space-y-3">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-[420px] w-full" />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div className="overflow-hidden border border-border bg-white">
                <Document
                  file={url}
                  onLoadSuccess={(pdf) => setNumPages(pdf.numPages)}
                  loading={
                    <div className="grid h-40 w-full place-items-center text-muted-foreground">
                      <Loader2 className="size-5 animate-spin" />
                    </div>
                  }
                  error={
                    <div className="p-4 text-[13px] text-muted-foreground">
                      This PDF could not be shown here.
                    </div>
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

              <div className="w-full border-t border-border pt-3">
                <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  Cited text · page {citation.page}
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-[13.5px] leading-6 text-foreground/90">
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
