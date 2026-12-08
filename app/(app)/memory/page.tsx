import { MemoryView } from '@/components/memory/memory-view';
import { hasGemini, hasSupabase, missingConfig } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default function MemoryPage() {
  return (
    <MemoryView
      setupRequired={missingConfig().length > 0 || !hasSupabase || !hasGemini}
      missing={missingConfig()}
    />
  );
}
