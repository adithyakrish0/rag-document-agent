'use client';

import { Check, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';

import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { ErrorNotice } from '@/components/ui/error-notice';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Label, Textarea } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/menu';
import type { MemoryItem } from '@/lib/types';
import { cn, formatRelativeTime } from '@/lib/utils';

const CATEGORIES = ['profile', 'preference', 'goal', 'constraint', 'other'] as const;
type Category = (typeof CATEGORIES)[number];

const CATEGORY_LABEL: Record<Category, string> = {
  profile: 'About me',
  preference: 'Preference',
  goal: 'Goal',
  constraint: 'Constraint',
  other: 'Other',
};

function CategoryPicker({
  value,
  onChange,
}: {
  value: Category;
  onChange: (category: Category) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="gap-1 text-[12.5px] text-muted-foreground">
          {CATEGORY_LABEL[value]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {CATEGORIES.map((category) => (
          <DropdownMenuItem key={category} onClick={() => onChange(category)}>
            {CATEGORY_LABEL[category]}
            {value === category ? <Check className="ml-auto text-primary" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MemoryView({
  setupRequired,
  missing,
}: {
  setupRequired: boolean;
  missing: string[];
}) {
  const [memories, setMemories] = React.useState<MemoryItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [draft, setDraft] = React.useState('');
  const [draftCategory, setDraftCategory] = React.useState<Category>('profile');
  const [saving, setSaving] = React.useState(false);
  const [editing, setEditing] = React.useState<MemoryItem | null>(null);
  const [editValue, setEditValue] = React.useState('');
  const [editCategory, setEditCategory] = React.useState<Category>('other');
  const [deleting, setDeleting] = React.useState<MemoryItem | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [addError, setAddError] = React.useState<string | null>(null);
  const [editError, setEditError] = React.useState<string | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const response = await fetch('/api/memory', { cache: 'no-store' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Could not load your facts (${response.status}).`);
      }
      const data = (await response.json()) as { memories: MemoryItem[] };
      setMemories(data.memories);
      setLoadError(null);
    } catch (error) {
      // Keep the current list and show a persistent error with a retry.
      setLoadError(error instanceof Error ? error.message : 'Could not load your facts.');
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
    if (!setupRequired) void load();
    else setLoading(false);
  }, [load, setupRequired]);

  const add = async (): Promise<void> => {
    const content = draft.trim();
    if (content.length < 3) {
      toast.error('Write at least a few words.');
      return;
    }
    if (saving) return;
    setSaving(true);
    setAddError(null);
    try {
      const response = await fetch('/api/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, category: draftCategory }),
      });
      const data = (await response.json().catch(() => ({}))) as { memory?: MemoryItem; error?: string };
      if (!response.ok || !data.memory) throw new Error(data.error ?? 'That was not saved.');
      setMemories((previous) => [data.memory as MemoryItem, ...previous]);
      setDraft('');
      toast.success('Saved. I will use it when it matters.');
    } catch (error) {
      setAddError(error instanceof Error ? error.message : 'That was not saved.');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (): Promise<void> => {
    if (!editing || busy) return;
    setBusy(true);
    setEditError(null);
    try {
      const response = await fetch(`/api/memory/${editing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editValue.trim(), category: editCategory }),
      });
      const data = (await response.json().catch(() => ({}))) as { memory?: MemoryItem; error?: string };
      if (!response.ok || !data.memory) throw new Error(data.error ?? 'That change was not saved.');
      setMemories((previous) =>
        previous.map((item) => (item.id === data.memory?.id ? (data.memory as MemoryItem) : item)),
      );
      setEditing(null);
      toast.success('Saved');
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'That change was not saved.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!deleting || busy) return;
    setBusy(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/memory/${deleting.id}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Could not delete that.');
      }
      setMemories((previous) => previous.filter((item) => item.id !== deleting.id));
      toast.success('Removed');
      setDeleteError(null);
      setDeleting(null);
    } catch (error) {
      // Keep the dialog open so the user can try again.
      setDeleteError(error instanceof Error ? error.message : 'Could not delete that.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col lg:h-dvh">
      <PageHeader
        title="Memory"
        description={`${memories.length} saved ${memories.length === 1 ? 'fact' : 'facts'} · used only when it matters`}
      />

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[46rem] space-y-9 px-5 py-8 sm:px-8 sm:py-10">
          <section>
            <h2 className="font-display text-[22px] leading-tight">Facts about you</h2>
            <p className="mt-1.5 max-w-[36rem] text-[14px] leading-6 text-muted-foreground">
              Your role, sector, stage and limits. The assistant reads these when they help, and you can
              change or remove any of them.
            </p>

            {setupRequired ? (
              <p className="mt-4 border-l-2 border-warning/60 pl-3 text-[13px] leading-6 text-muted-foreground">
                Memory needs {missing.length > 0 ? missing.join(', ') : 'keys'} in{' '}
                <code className="rounded bg-secondary px-1 font-mono text-[11.5px]">.env.local</code>.
              </p>
            ) : (
              <form
                className="mt-4 rounded border border-border bg-card p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void add();
                }}
              >
                <Label htmlFor="memory-input" className="sr-only">
                  New fact
                </Label>
                <Textarea
                  id="memory-input"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={300}
                  placeholder="For example: we are a DPIIT-registered agri-tech startup in Kochi, pre-revenue."
                  className="min-h-[72px] resize-y border-0 bg-transparent px-1 py-1 focus-visible:ring-0"
                />
                <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-border/70 pt-2">
                  <CategoryPicker value={draftCategory} onChange={setDraftCategory} />
                  <span className="ml-auto text-[10.5px] tabular-nums text-muted-foreground">
                    {draft.length}/300
                  </span>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving || draft.trim().length < 3}
                    aria-busy={saving}
                    className="gap-1.5"
                  >
                    {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                    {saving ? 'Working…' : 'Add'}
                  </Button>
                </div>
              </form>
            )}
            {addError ? (
              <ErrorNotice
                className="mt-3"
                title="That fact was not saved."
                message={addError}
                onRetry={() => void add()}
                busy={saving}
                onDismiss={() => setAddError(null)}
              />
            ) : null}
          </section>

          <section>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                Saved
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void refresh()}
                disabled={refreshing}
                aria-busy={refreshing}
                className="gap-1.5 text-[12px]"
              >
                <Loader2 className={cn('size-3', refreshing && 'animate-spin')} />
                {refreshing ? 'Working…' : 'Refresh'}
              </Button>
            </div>

            {loadError ? (
              <ErrorNotice
                className="mt-3"
                title="Your facts could not be loaded."
                message={loadError}
                onRetry={() => void refresh()}
                busy={refreshing}
                onDismiss={() => setLoadError(null)}
              />
            ) : null}

            {loading ? (
              <div className="mt-3 space-y-4 border-t border-border/70 pt-4">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-5 w-1/2" />
              </div>
            ) : memories.length === 0 ? (
              <div className="mt-2 border-t border-border/70 py-8 text-[13.5px] leading-6 text-muted-foreground">
                Nothing saved yet. Facts are also picked up from what you say in a conversation, and
                they appear here for you to keep or remove.
              </div>
            ) : (
              <ul className="mt-2 border-t border-border/70">
                {memories.map((memory) => (
                  <li key={memory.id} className="flex items-start gap-3 border-b border-border/70 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                        {CATEGORY_LABEL[memory.category]}
                      </p>
                      <p className="mt-0.5 text-[14.5px] leading-6">{memory.content}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        changed {formatRelativeTime(memory.updatedAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Edit this fact"
                        onClick={() => {
                          setEditing(memory);
                          setEditValue(memory.content);
                          setEditCategory(memory.category);
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete this fact"
                        className="hover:text-destructive"
                        onClick={() => setDeleting(memory)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) {
            setEditing(null);
            setEditError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit this fact</DialogTitle>
            <DialogDescription>
              Keep durable facts only. Questions and one-off details do not belong here.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Textarea
              value={editValue}
              onChange={(event) => setEditValue(event.target.value)}
              maxLength={300}
              className={cn('min-h-[90px]')}
            />
            <div className="flex items-center justify-between">
              <CategoryPicker value={editCategory} onChange={setEditCategory} />
              <span className="text-[10.5px] tabular-nums text-muted-foreground">{editValue.length}/300</span>
            </div>
          </div>
          {editError ? (
            <ErrorNotice
              title="That change was not saved."
              message={editError}
              onRetry={() => void saveEdit()}
              busy={busy}
              onDismiss={() => setEditError(null)}
            />
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={saveEdit} disabled={busy || editValue.trim().length < 3} aria-busy={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {busy ? 'Working…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Remove this fact?"
        description={deleting?.content ?? ''}
        confirmLabel="Remove"
        loading={busy}
        error={deleteError}
        onConfirm={remove}
      />
    </div>
  );
}
