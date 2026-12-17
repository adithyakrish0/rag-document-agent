'use client';

import {
  AlertTriangle,
  Check,
  FileText,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';

import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { ErrorNotice } from '@/components/ui/error-notice';
import type { DocumentRecord } from '@/lib/types';
import { cn, formatBytes, formatRelativeTime, pluralize } from '@/lib/utils';

type UploadResult = {
  ok: boolean;
  error?: string;
  documentId?: string;
  pages?: number;
  chunks?: number;
  warning?: string | null;
  duplicate?: boolean;
};

type UploadTask = {
  id: string;
  name: string;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  message?: string;
};

const MAX_MB = 15;

function uploadFile(file: File, onProgress: (percent: number) => void): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents');
    xhr.responseType = 'text';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      let payload: { results?: UploadResult[]; error?: string } = {};
      try {
        payload = JSON.parse(xhr.responseText) as typeof payload;
      } catch {
        /* fall through to the generic error */
      }
      const result = payload.results?.[0];
      if (xhr.status >= 200 && xhr.status < 400 && result?.ok) {
        resolve(result);
      } else {
        reject(new Error(payload.error ?? result?.error ?? `Upload failed (${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error('The network dropped during upload.'));
    xhr.ontimeout = () => reject(new Error('The upload timed out. Try a smaller file.'));
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

const STATUS_META: Record<DocumentRecord['status'], { label: string; className: string }> = {
  processing: { label: 'Reading', className: 'text-primary' },
  ready: { label: 'Ready', className: 'text-success' },
  needs_review: { label: 'Partly read', className: 'text-warning' },
  failed: { label: 'Failed', className: 'text-destructive' },
};

export function DocumentsView({
  setupRequired,
  missing,
}: {
  setupRequired: boolean;
  missing: string[];
}) {
  const [documents, setDocuments] = React.useState<DocumentRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [dragging, setDragging] = React.useState(false);
  const [tasks, setTasks] = React.useState<UploadTask[]>([]);
  const [deleting, setDeleting] = React.useState<DocumentRecord | null>(null);
  const [reindexing, setReindexing] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<{ message: string; document: DocumentRecord } | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async () => {
    try {
      const response = await fetch('/api/documents', { cache: 'no-store' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Could not load your documents (${response.status}).`);
      }
      const data = (await response.json()) as { documents: DocumentRecord[] };
      setDocuments(data.documents);
      setLoadError(null);
    } catch (error) {
      // Keep the list as-is and show a persistent error with a retry.
      setLoadError(error instanceof Error ? error.message : 'Could not load your documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  const refresh = React.useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load, refreshing]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const uploadFiles = async (files: File[]): Promise<void> => {
    const pdfs = files.filter((file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
    if (pdfs.length === 0) {
      toast.error('Only PDF files can be added.');
      return;
    }
    for (const file of pdfs) {
      const id = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setTasks((previous) => [...previous, { id, name: file.name, progress: 0, status: 'uploading' }]);

      if (file.size > MAX_MB * 1024 * 1024) {
        setTasks((previous) =>
          previous.map((task) =>
            task.id === id
              ? { ...task, status: 'error', message: `Larger than ${MAX_MB} MB.` }
              : task,
          ),
        );
        continue;
      }

      try {
        const result = await uploadFile(file, (percent) =>
          setTasks((previous) =>
            previous.map((task) => (task.id === id ? { ...task, progress: percent } : task)),
          ),
        );
        setTasks((previous) =>
          previous.map((task) =>
            task.id === id
              ? {
                  ...task,
                  progress: 100,
                  status: 'done',
                  message: result.duplicate
                    ? 'The same file was already here, so it was reused.'
                    : `${result.pages ?? 0} pages, ${result.chunks ?? 0} passages`,
                }
              : task,
          ),
        );
        if (result.warning) toast.warning(result.warning);
        else toast.success('Document added', { description: file.name });
      } catch (error) {
        setTasks((previous) =>
          previous.map((task) =>
            task.id === id
              ? {
                  ...task,
                  status: 'error',
                  message: error instanceof Error ? error.message : 'The upload failed.',
                }
              : task,
          ),
        );
      }
    }
    await load();
  };

  const onDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragging(false);
    if (setupRequired) return;
    void uploadFiles(Array.from(event.dataTransfer.files));
  };

  const handleDelete = async (): Promise<void> => {
    if (!deleting) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/documents/${deleting.id}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Could not delete the document.');
      }
      setDocuments((previous) => previous.filter((document) => document.id !== deleting.id));
      toast.success('Document removed');
      setDeleteError(null);
      setDeleting(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete the document.');
    } finally {
      setBusy(false);
    }
  };

  const handleReindex = async (document: DocumentRecord): Promise<void> => {
    if (reindexing) return;
    setReindexing(document.id);
    setActionError(null);
    try {
      const response = await fetch(`/api/documents/${document.id}/reindex`, { method: 'POST' });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? 'The document was not read again.');
      toast.success('The document was read again');
      await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The document was not read again.';
      setActionError({ message, document });
    } finally {
      setReindexing(null);
    }
  };

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col lg:h-dvh">
      <PageHeader
        title="Documents"
        description={`${documents.length} ${pluralize(documents.length, 'file')} · answers point to the page`}
      >
        <Button
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={setupRequired}
          className="gap-1.5"
        >
          <Upload className="size-3.5" /> Add a PDF
        </Button>
      </PageHeader>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[52rem] space-y-8 px-5 py-8 sm:px-8 sm:py-10">
          {setupRequired ? (
            <div className="border-l-2 border-warning/60 pl-3.5 text-[13px] leading-6">
              <p className="font-medium">Adding files needs the database and Gemini keys.</p>
              <p className="text-muted-foreground">
                Missing {missing.length > 0 ? missing.join(', ') : 'keys'}. Add them to{' '}
                <code className="rounded bg-secondary px-1 font-mono text-[11.5px]">.env.local</code>{' '}
                and apply the migration in Supabase.
              </p>
            </div>
          ) : null}

          {loadError ? (
            <ErrorNotice
              title="Your documents could not be loaded."
              message={loadError}
              onRetry={() => void refresh()}
              busy={refreshing}
              onDismiss={() => setLoadError(null)}
            />
          ) : null}

          {actionError ? (
            <ErrorNotice
              title="The document could not be read again."
              message={actionError.message}
              onRetry={() => void handleReindex(actionError.document)}
              busy={reindexing !== null}
              onDismiss={() => setActionError(null)}
            />
          ) : null}

          <div
            role="button"
            tabIndex={0}
            onClick={() => !setupRequired && inputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
            }}
            onDragOver={(event) => {
              event.preventDefault();
              if (!setupRequired) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'cursor-pointer rounded border border-dashed border-input px-5 py-8 text-center transition-colors hover:border-foreground/30 hover:bg-secondary/40',
              dragging && 'border-primary bg-primary-muted/40',
              setupRequired && 'pointer-events-none opacity-60',
            )}
          >
            <p className="text-[14px] text-foreground">
              Drop a PDF here, or{' '}
              <span className="underline decoration-border underline-offset-4">choose a file</span>
            </p>
            <p className="mt-1 text-[12.5px] leading-5 text-muted-foreground">
              Up to {MAX_MB} MB each. Files stay in this browser and are deleted after 24 hours.
            </p>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                void uploadFiles(files);
              }}
            />
          </div>

          {tasks.length > 0 ? (
            <ul className="space-y-2">
              {tasks.map((task) => (
                <li key={task.id} className="border-b border-border/70 pb-2">
                  <div className="flex items-center gap-2 text-[12.5px]">
                    {task.status === 'uploading' ? (
                      <Loader2 className="size-3.5 animate-spin text-primary" />
                    ) : task.status === 'done' ? (
                      <Check className="size-3.5 text-success" />
                    ) : (
                      <AlertTriangle className="size-3.5 text-destructive" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{task.name}</span>
                    <span className="text-[11.5px] text-muted-foreground">
                      {task.message ?? `${task.progress}%`}
                    </span>
                    {task.status !== 'uploading' ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Dismiss"
                        onClick={() => setTasks((previous) => previous.filter((item) => item.id !== task.id))}
                      >
                        <X />
                      </Button>
                    ) : null}
                  </div>
                  {task.status === 'uploading' ? (
                    <div className="mt-2 h-px w-full bg-border">
                      <div
                        className="h-px bg-primary transition-all"
                        style={{ width: `${task.progress}%` }}
                      />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          <section>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                In this browser
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void refresh()}
                disabled={refreshing}
                aria-busy={refreshing}
                className="gap-1.5 text-[12px]"
              >
                <RefreshCw className={cn('size-3', refreshing && 'animate-spin')} />
                {refreshing ? 'Working…' : 'Refresh'}
              </Button>
            </div>

            {loading ? (
              <div className="mt-3 space-y-4 border-t border-border/70 pt-4">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-5 w-1/3" />
              </div>
            ) : documents.length === 0 ? (
              <div className="mt-2 border-t border-border/70 py-8 text-[13.5px] leading-6 text-muted-foreground">
                No documents here yet. The three sample scheme documents load from the Ask page.
              </div>
            ) : (
              <ul className="mt-2 border-t border-border/70">
                {documents.map((document) => {
                  const meta = STATUS_META[document.status];
                  return (
                    <li
                      key={document.id}
                      className="flex items-start gap-3 border-b border-border/70 py-3.5"
                    >
                      <FileText className="mt-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] text-foreground">{document.name}</p>
                        <p className="mt-0.5 text-[12px] tabular-nums text-muted-foreground">
                          <span className={meta.className}>{meta.label}</span>
                          {' · '}
                          {document.isDemo ? 'Sample · ' : ''}
                          {document.pageCount} {pluralize(document.pageCount, 'page')} ·{' '}
                          {document.chunkCount} {pluralize(document.chunkCount, 'passage')} ·{' '}
                          {formatBytes(document.sizeBytes)} · added {formatRelativeTime(document.createdAt)}
                        </p>
                        {document.emptyPages.length > 0 ? (
                          <p className="mt-1 text-[11.5px] leading-5 text-warning">
                            No text on page{document.emptyPages.length === 1 ? '' : 's'}{' '}
                            {document.emptyPages.slice(0, 8).join(', ')}
                            {document.emptyPages.length > 8 ? '…' : ''} — probably a scan, so it is not
                            searched.
                          </p>
                        ) : null}
                        {document.error ? (
                          <p className="mt-1 text-[11.5px] leading-5 text-destructive">{document.error}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {document.isDemo ? (
                          <span
                            className="flex items-center gap-1 pr-1 text-[11px] text-muted-foreground"
                            title="Sample documents are locked. They cannot be deleted or read again."
                          >
                            <Lock className="size-3" />
                            <span className="hidden sm:inline">Locked</span>
                          </span>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={reindexing === document.id ? 'Working…' : 'Read the document again'}
                              aria-busy={reindexing === document.id}
                              onClick={() => void handleReindex(document)}
                              disabled={reindexing !== null}
                            >
                              <RefreshCw
                                className={cn('size-3.5', reindexing === document.id && 'animate-spin')}
                              />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Delete the document"
                              onClick={() => setDeleting(document)}
                              className="hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
            setDeleteError(null);
          }
        }}
        title="Delete this document?"
        description={`“${deleting?.name ?? ''}” and its indexed passages are removed. Old answers keep their text, but the page viewer will not open it again.`}
        loading={busy}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </div>
  );
}
