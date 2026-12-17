'use client';

import { FileText, Loader2, Menu, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { ErrorNotice } from '@/components/ui/error-notice';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/menu';
import { ThemeToggle } from '@/components/theme-toggle';
import {
  onActiveConversation,
  onConversationsChanged,
} from '@/lib/client/bus';
import type { Conversation } from '@/lib/types';
import { cn, formatRelativeTime, truncate } from '@/lib/utils';

const NAV = [
  { href: '/', label: 'Ask' },
  { href: '/documents', label: 'Documents' },
  { href: '/memory', label: 'Memory' },
] as const;

export function AppShell({
  children,
  initialConversations,
}: {
  children: React.ReactNode;
  initialConversations: Conversation[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [conversations, setConversations] = React.useState(initialConversations);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState<Conversation | null>(null);
  const [renaming, setRenaming] = React.useState<Conversation | null>(null);
  const [renameValue, setRenameValue] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [renameError, setRenameError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    try {
      const response = await fetch('/api/conversations', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as { conversations: Conversation[] };
      setConversations(data.conversations);
    } catch {
      /* sidebar refresh is best-effort */
    }
  }, []);

  React.useEffect(() => onConversationsChanged(() => void refresh()), [refresh]);
  React.useEffect(() => onActiveConversation((id) => setActiveId(id)), []);

  React.useEffect(() => {
    if (pathname !== '/') setActiveId(null);
    setMobileOpen(false);
  }, [pathname]);

  const handleDelete = async (): Promise<void> => {
    if (!deleting) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/conversations/${deleting.id}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Could not delete the conversation.');
      }
      setConversations((previous) => previous.filter((item) => item.id !== deleting.id));
      toast.success('Conversation deleted');
      if (activeId === deleting.id) {
        router.push('/');
      }
      setDeleteError(null);
      setDeleting(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete the conversation.');
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (): Promise<void> => {
    if (!renaming) return;
    const title = renameValue.trim();
    if (title.length === 0) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/conversations/${renaming.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        conversation?: Conversation;
        error?: string;
      };
      if (!response.ok || !data.conversation) {
        throw new Error(data.error ?? 'Could not rename the conversation.');
      }
      setConversations((previous) =>
        previous.map((item) => (item.id === data.conversation?.id ? data.conversation : item)),
      );
      toast.success('Renamed');
      setRenameError(null);
      setRenaming(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not rename the conversation.';
      setRenameError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh bg-background">
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-30 bg-foreground/25 lg:hidden"
          role="presentation"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[16rem] flex-col border-r border-border/70 bg-background transition-transform duration-200 lg:static lg:w-[14.5rem] lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center gap-2 px-5">
          <Link href="/" className="group flex min-h-11 min-w-0 items-center gap-1.5">
            <span className="font-display text-[19px] leading-none">Document Agent</span>
            <span className="size-1.5 rounded-full bg-primary" aria-hidden />
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          >
            <X />
          </Button>
        </div>

        <div className="px-3">
          <Link
            href="/"
            className="flex min-h-11 items-center gap-2 rounded-md border border-input px-2.5 py-1.5 text-[13px] font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/50 active:bg-secondary/70"
          >
            <Plus className="size-3.5 text-primary" />
            New question
          </Link>
        </div>

        <nav className="mt-5 space-y-0.5 px-2">
          {NAV.map((item) => {
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center gap-2 rounded-md py-1.5 pl-2.5 pr-2 text-[13.5px] transition-colors active:bg-secondary/80',
                  active
                    ? 'bg-secondary font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                )}
              >
                {active ? <span className="size-1 rounded-full bg-primary" aria-hidden /> : <span className="size-1" aria-hidden />}
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-6 flex min-h-0 flex-1 flex-col">
          <div className="px-5 pb-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            History
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 space-y-px overflow-y-auto px-2 pb-2">
            {conversations.length === 0 ? (
              <p className="px-3 py-4 text-[12px] leading-5 text-muted-foreground">
                Your questions stay here, in this browser only.
              </p>
            ) : (
              conversations.map((conversation) => (
                <div
                  key={conversation.id}
                  className={cn(
                    'group flex items-center gap-1 rounded-md pr-0.5 transition-colors hover:bg-secondary/60',
                    activeId === conversation.id && 'bg-secondary/70',
                  )}
                >
                  <Link
                    href={`/?c=${conversation.id}`}
                    className="min-h-11 min-w-0 flex-1 px-2.5 py-1.5"
                    onClick={() => setActiveId(conversation.id)}
                  >
                    <span
                      className={cn(
                        'block truncate text-[12.5px] leading-5',
                        activeId === conversation.id ? 'text-foreground' : 'text-foreground/85',
                      )}
                    >
                      {truncate(conversation.title, 34)}
                    </span>
                    <span className="block text-[10.5px] text-muted-foreground">
                      {formatRelativeTime(conversation.updatedAt)}
                    </span>
                  </Link>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label="Conversation actions"
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => {
                          setRenameError(null);
                          setRenaming(conversation);
                          setRenameValue(conversation.title);
                        }}
                      >
                        <Pencil /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem destructive onClick={() => setDeleting(conversation)}>
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-border/70 px-3 py-2">
          <Link
            href="/documents"
            className="flex min-h-11 min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground active:opacity-70"
          >
            <FileText className="size-3 shrink-0" />
            <span className="truncate">Your files, this browser</span>
          </Link>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border/70 bg-background/90 px-4 backdrop-blur lg:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu />
          </Button>
          <span className="font-display text-[17px]">Document Agent</span>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>
        <main className="min-h-0 flex-1">{children}</main>
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
            setDeleteError(null);
          }
        }}
        title="Delete this conversation?"
        description="Its messages and citations are removed permanently. Uploaded documents are not affected."
        loading={busy}
        error={deleteError}
        onConfirm={handleDelete}
      />

      {renaming ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/25 p-4">
          <form
            className="w-full max-w-sm rounded-md border border-border bg-popover p-5"
            onSubmit={(event) => {
              event.preventDefault();
              void handleRename();
            }}
          >
            <h2 className="font-display text-lg">Rename conversation</h2>
            <Input
              className="mt-3"
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              autoFocus
              maxLength={120}
            />
            {renameError ? (
              <ErrorNotice
                className="mt-3"
                message={renameError}
                busy={busy}
                onRetry={() => void handleRename()}
              />
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setRenaming(null);
                  setRenameError(null);
                }}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy || renameValue.trim().length === 0} aria-busy={busy}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                {busy ? 'Working…' : 'Save'}
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
