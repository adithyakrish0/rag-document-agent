'use client';

import {
  Brain,
  FileText,
  Menu,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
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
  { href: '/', label: 'Chat', icon: MessageSquarePlus },
  { href: '/documents', label: 'Documents', icon: FileText },
  { href: '/memory', label: 'Memory', icon: Brain },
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
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete the conversation.');
    } finally {
      setBusy(false);
      setDeleting(null);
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
      setRenaming(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not rename the conversation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh bg-background">
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          role="presentation"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[17.5rem] flex-col border-r border-border bg-card transition-transform duration-200 lg:static lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 items-center gap-2 px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <Sparkles className="size-4" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">Document Agent</span>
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

        <div className="px-3 pb-2">
          <Button asChild className="w-full justify-start gap-2" size="sm">
            <Link href="/">
              <MessageSquarePlus className="size-4" /> New chat
            </Link>
          </Button>
        </div>

        <nav className="space-y-0.5 px-3 py-2">
          {NAV.map((item) => {
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground',
                  active && 'bg-primary-muted text-accent-foreground hover:bg-primary-muted',
                )}
              >
                <item.icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-2 flex min-h-0 flex-1 flex-col">
          <div className="px-4 pb-1.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Recent
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
            {conversations.length === 0 ? (
              <p className="px-2 py-6 text-center text-xs leading-relaxed text-muted-foreground">
                No conversations yet.
                <br />
                Ask your first question to start one.
              </p>
            ) : (
              conversations.map((conversation) => (
                <div
                  key={conversation.id}
                  className={cn(
                    'group flex items-center gap-1 rounded-lg pr-1 transition-colors hover:bg-secondary',
                    activeId === conversation.id && 'bg-secondary',
                  )}
                >
                  <Link
                    href={`/?c=${conversation.id}`}
                    className="min-w-0 flex-1 rounded-lg px-2.5 py-2"
                    onClick={() => setActiveId(conversation.id)}
                  >
                    <span className="block truncate text-[13px] font-medium">
                      {truncate(conversation.title, 38)}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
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

        <div className="flex items-center justify-between border-t border-border px-3 py-2">
          <span className="text-[11px] text-muted-foreground">Demo workspace</span>
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-background/85 px-3 backdrop-blur lg:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu />
          </Button>
          <span className="text-sm font-semibold">Document Agent</span>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>
        <main className="min-h-0 flex-1">{children}</main>
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this conversation?"
        description="Its messages and citations are removed permanently. Uploaded documents are not affected."
        loading={busy}
        onConfirm={handleDelete}
      />

      {renaming ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <form
            className="w-full max-w-sm rounded-xl border border-border bg-background p-5 shadow-xl"
            onSubmit={(event) => {
              event.preventDefault();
              void handleRename();
            }}
          >
            <h2 className="text-base font-semibold">Rename conversation</h2>
            <Input
              className="mt-3"
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              autoFocus
              maxLength={120}
            />
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || renameValue.trim().length === 0}>
                Save
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
