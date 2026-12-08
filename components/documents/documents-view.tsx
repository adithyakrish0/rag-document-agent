'use client';

import {
  AlertTriangle,
  CheckCircle2,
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
import { Badge, Card, CardContent, Skeleton } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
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
    xhr.onerror = () => reject(new Error('Network error during upload.'));
    xhr.ontimeout = () => reject(new Error('The upload timed out. Try a smaller file.'));
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

const STATUS_META: Record<
  DocumentRecord['status'],
  { label: string; tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' }
> = {
  processing: { label: 'Processing', tone: 'primary' },
  ready: { label: 'Ready', tone: 'success' },
  needs_review: { label: 'Needs review', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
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
  const inputRef = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async () => {
    try {
      const response = await fetch('/api/documents', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as { documents: DocumentRecord[] };
      setDocuments(data.documents);
    } catch {
      /* the list stays as-is */
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const uploadFiles = async (files: File[]): Promise<void> => {
    const pdfs = files.filter((file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
    if (pdfs.length === 0) {
      toast.error('Only PDF files are supported.');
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
                    ? 'Already indexed — reused the existing copy.'
                    : `${result.pages ?? 0} pages · ${result.chunks ?? 0} chunks`,
                }
              : task,
          ),
        );
        if (result.warning) toast.warning(result.warning);
      } catch (error) {
        setTasks((previous) =>
          previous.map((task) =>
            task.id === id
              ? {
                  ...task,
                  status: 'error',
                  message: error instanceof Error ? error.message : 'Upload failed.',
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
      toast.success('Document deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete the document.');
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  const handleReindex = async (document: DocumentRecord): Promise<void> => {
    setReindexing(document.id);
    try {
      const response = await fetch(`/api/documents/${document.id}/reindex`, { method: 'POST' });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? 'Re-indexing failed.');
      toast.success('Document re-indexed');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Re-indexing failed.');
    } finally {
      setReindexing(null);
    }
  };

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col lg:h-dvh">
      <PageHeader
        title="Documents"
        description={`${documents.length} ${pluralize(documents.length, 'PDF')} · page-level citations`}
      >
        <Button
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={setupRequired}
          className="gap-1.5"
        >
          <Upload className="size-3.5" /> Upload PDFs
        </Button>
      </PageHeader>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
          {setupRequired ? (
            <Card className="border-amber-500/30 bg-amber-500/5">
              <CardContent className="p-4 pt-4 text-[13px] leading-6">
                <p className="font-medium">Uploads are disabled until setup is complete</p>
                <p className="text-muted-foreground">
                  Missing {missing.length > 0 ? missing.join(', ') : 'credentials'}. Add them to{' '}
                  <code className="rounded bg-secondary px-1 font-mono text-[11px]">.env.local</code> and apply the
                  migration in Supabase.
                </p>
              </CardContent>
            </Card>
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
              'cursor-pointer rounded-xl border-2 border-dashed border-border bg-card/60 p-8 text-center transition-colors hover:border-primary/40 hover:bg-primary-muted/20',
              dragging && 'border-primary bg-primary-muted/40',
              setupRequired && 'pointer-events-none opacity-60',
            )}
          >
            <span className="mx-auto mb-3 grid size-10 place-items-center rounded-xl bg-primary-muted text-accent-foreground">
              <Upload className="size-4" />
            </span>
            <p className="text-sm font-medium">Drop PDFs here, or click to choose files</p>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Up to {MAX_MB} MB per file · private to this browser · deleted after 24 hours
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
            <div className="space-y-2">
              {tasks.map((task) => (
                <div key={task.id} className="rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center gap-2 text-[12px]">
                    {task.status === 'uploading' ? (
                      <Loader2 className="size-3.5 animate-spin text-primary" />
                    ) : task.status === 'done' ? (
                      <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <AlertTriangle className="size-3.5 text-destructive" />
                    )}
                    <span className="min-w-0 flex-1 truncate font-medium">{task.name}</span>
                    <span className="text-[11px] text-muted-foreground">{task.message ?? `${task.progress}%`}</span>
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
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${task.progress}%` }}
                      />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold">Library</h2>
              <Button variant="ghost" size="sm" onClick={() => void load()} className="gap-1.5">
                <RefreshCw className="size-3.5" /> Refresh
              </Button>
            </div>

            {loading ? (
              <div className="space-y-2">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            ) : documents.length === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
                  <FileText className="size-6 text-muted-foreground" />
                  <p className="text-sm font-medium">No documents yet</p>
                  <p className="max-w-sm text-[12.5px] leading-5 text-muted-foreground">
                    Upload a PDF, or load the demo corpus from the chat page to see citations in action.
                  </p>
                </CardContent>
              </Card>
            ) : (
              documents.map((document) => {
                const meta = STATUS_META[document.status];
                return (
                  <Card key={document.id}>
                    <CardContent className="p-4 pt-4">
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-muted-foreground">
                          <FileText className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[13.5px] font-medium">{document.name}</p>
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                            {document.isDemo ? <Badge tone="primary">Demo</Badge> : null}
                          </div>
                          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                            {document.pageCount} {pluralize(document.pageCount, 'page')} ·{' '}
                            {document.chunkCount} {pluralize(document.chunkCount, 'chunk')} ·{' '}
                            {formatBytes(document.sizeBytes)} · {formatRelativeTime(document.createdAt)}
                          </p>
                          {document.emptyPages.length > 0 ? (
                            <p className="mt-1 flex items-start gap-1 text-[11px] leading-4 text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                              No text on page{document.emptyPages.length === 1 ? '' : 's'}{' '}
                              {document.emptyPages.slice(0, 8).join(', ')}
                              {document.emptyPages.length > 8 ? '…' : ''} (likely scanned — excluded from search)
                            </p>
                          ) : null}
                          {document.error ? (
                            <p className="mt-1 text-[11px] leading-4 text-destructive">{document.error}</p>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {document.isDemo ? (
                            <span
                              className="flex items-center gap-1 px-1.5 py-1 text-[11px] text-muted-foreground"
                              title="Demo documents are protected: they cannot be deleted or re-indexed."
                            >
                              <Lock className="size-3" />
                              <span className="hidden sm:inline">Protected</span>
                            </span>
                          ) : (
                            <>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Re-index document"
                                onClick={() => void handleReindex(document)}
                                disabled={reindexing === document.id}
                              >
                                <RefreshCw
                                  className={cn('size-3.5', reindexing === document.id && 'animate-spin')}
                                />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Delete document"
                                onClick={() => setDeleting(document)}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this document?"
        description={`“${deleting?.name ?? ''}” and all of its indexed chunks will be removed. Conversations that cited it keep their text but the page viewer will no longer open.`}
        loading={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}
