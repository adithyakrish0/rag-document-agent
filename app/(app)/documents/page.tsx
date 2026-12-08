import { DocumentsView } from '@/components/documents/documents-view';
import { hasGemini, hasSupabase, missingConfig } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default function DocumentsPage() {
  return (
    <DocumentsView
      setupRequired={missingConfig().length > 0 || !hasSupabase || !hasGemini}
      missing={missingConfig()}
    />
  );
}
