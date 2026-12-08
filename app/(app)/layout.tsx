import type { ReactNode } from 'react';

import { AppShell } from '@/components/app-shell';
import { listConversations } from '@/lib/conversations';
import { hasSupabase } from '@/lib/env';
import type { Conversation } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: ReactNode }) {
  let conversations: Conversation[] = [];
  if (hasSupabase) {
    try {
      conversations = await listConversations();
    } catch {
      conversations = [];
    }
  }
  return <AppShell initialConversations={conversations}>{children}</AppShell>;
}
