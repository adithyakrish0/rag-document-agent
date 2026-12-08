import type { ReactNode } from 'react';

import { AppShell } from '@/components/app-shell';
import { listConversations } from '@/lib/conversations';
import { hasSupabase } from '@/lib/env';
import { getSessionId } from '@/lib/session.server';
import type { Conversation } from '@/lib/types';
import { visitorWorkspace } from '@/lib/workspaces';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: ReactNode }) {
  let conversations: Conversation[] = [];
  if (hasSupabase) {
    try {
      conversations = await listConversations(visitorWorkspace(getSessionId()));
    } catch {
      conversations = [];
    }
  }
  return <AppShell initialConversations={conversations}>{children}</AppShell>;
}
