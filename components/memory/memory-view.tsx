'use client';

import { Brain, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';

import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, Skeleton } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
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
  profile: 'Profile',
  preference: 'Preference',
  goal: 'Goal',
  constraint: 'Constraint',
  other: 'Other',
};

const CATEGORY_TONE: Record<Category, 'primary' | 'success' | 'warning' | 'neutral' | 'danger'> = {
  profile: 'primary',
  preference: 'success',
  goal: 'warning',
  constraint: 'danger',
  other: 'neutral',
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
        <Button type="button" variant="outline" size="sm" className="justify-between">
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

  const load = React.useCallback(async () => {
    try {
      const response = await fetch('/api/memory', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as { memories: MemoryItem[] };
      setMemories(data.memories);
    } catch {
      /* keep the current list */
    } finally {
      setLoading(false);
    }
  }, []);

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
    setSaving(true);
    try {
      const response = await fetch('/api/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, category: draftCategory }),
      });
      const data = (await response.json().catch(() => ({}))) as { memory?: MemoryItem; error?: string };
      if (!response.ok || !data.memory) throw new Error(data.error ?? 'Could not save that memory.');
      setMemories((previous) => [data.memory as MemoryItem, ...previous]);
      setDraft('');
      toast.success('Saved — I will use this when it is relevant');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save that memory.');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (): Promise<void> => {
    if (!editing) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/memory/${editing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editValue.trim(), category: editCategory }),
      });
      const data = (await response.json().catch(() => ({}))) as { memory?: MemoryItem; error?: string };
      if (!response.ok || !data.memory) throw new Error(data.error ?? 'Could not update that memory.');
      setMemories((previous) =>
        previous.map((item) => (item.id === data.memory?.id ? (data.memory as MemoryItem) : item)),
      );
      setEditing(null);
      toast.success('Memory updated');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update that memory.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!deleting) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/memory/${deleting.id}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Could not delete that memory.');
      }
      setMemories((previous) => previous.filter((item) => item.id !== deleting.id));
      toast.success('Memory deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete that memory.');
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col lg:h-dvh">
      <PageHeader
        title="Memory"
        description={`${memories.length} saved ${memories.length === 1 ? 'fact' : 'facts'} · used only when relevant`}
      />

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6">
          <Card>
            <CardContent className="space-y-3 p-4 pt-4">
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-lg bg-primary-muted text-accent-foreground">
                  <Brain className="size-3.5" />
                </span>
                <div>
                  <p className="text-[13px] font-medium">Long-term memory</p>
                  <p className="text-[11.5px] text-muted-foreground">
                    Facts you tell me — role, sector, stage, constraints. Editable and deletable at any time.
                  </p>
                </div>
              </div>

              {setupRequired ? (
                <p className="rounded-lg bg-secondary p-3 text-[12px] text-muted-foreground">
                  Memory needs {missing.length > 0 ? missing.join(', ') : 'credentials'} configured in{' '}
                  <code className="font-mono text-[11px]">.env.local</code>.
                </p>
              ) : (
                <form
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void add();
                  }}
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="memory-input" className="sr-only">
                      New memory
                    </Label>
                    <Textarea
                      id="memory-input"
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      maxLength={300}
                      placeholder="e.g. We are a DPIIT-registered agri-tech startup based in Kochi, pre-revenue."
                      className="min-h-[72px] resize-y"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CategoryPicker value={draftCategory} onChange={setDraftCategory} />
                    <Button type="submit" size="sm" disabled={saving || draft.trim().length < 3} className="gap-1.5">
                      <Plus className="size-3.5" /> {saving ? 'Saving…' : 'Add memory'}
                    </Button>
                    <span className="ml-auto text-[10.5px] tabular-nums text-muted-foreground">
                      {draft.length}/300
                    </span>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          {loading ? (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : memories.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center">
                <p className="text-sm font-medium">Nothing remembered yet</p>
                <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-5 text-muted-foreground">
                  Useful facts are also picked up automatically from what you say in chat, then shown here for review.
                </p>
              </CardContent>
            </Card>
          ) : (
            <ul className="space-y-2">
              {memories.map((memory) => (
                <li key={memory.id}>
                  <Card>
                    <CardContent className="flex items-start gap-3 p-3.5 pt-3.5">
                      <Badge tone={CATEGORY_TONE[memory.category]} className="mt-0.5 shrink-0">
                        {CATEGORY_LABEL[memory.category]}
                      </Badge>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] leading-5">{memory.content}</p>
                        <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                          updated {formatRelativeTime(memory.updatedAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Edit memory"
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
                          aria-label="Delete memory"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => setDeleting(memory)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit memory</DialogTitle>
            <DialogDescription>Only keep durable facts — questions and one-off details should not live here.</DialogDescription>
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
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={saveEdit} disabled={busy || editValue.trim().length < 3}>
              {busy ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Forget this fact?"
        description={deleting?.content ?? ''}
        loading={busy}
        onConfirm={remove}
      />
    </div>
  );
}
