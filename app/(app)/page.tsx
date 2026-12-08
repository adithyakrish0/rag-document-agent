import { ChatWorkspace } from '@/components/chat/chat-workspace';
import { hasGemini, hasSupabase, missingConfig } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default function ChatPage({
  searchParams,
}: {
  searchParams: { c?: string };
}) {
  const missing = missingConfig();
  return (
    <ChatWorkspace
      initialConversationId={searchParams.c ?? null}
      setupRequired={missing.length > 0 || !hasSupabase || !hasGemini}
      missing={missing}
    />
  );
}
