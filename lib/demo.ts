import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { ingestPdf } from '@/lib/ingest/ingest';
import { listDocuments } from '@/lib/documents';
import { getAdminClient } from '@/lib/supabase/admin';
import { hasGemini, hasSupabase } from '@/lib/env';
import { displayName } from '@/lib/utils';
import { DEMO_WORKSPACE } from '@/lib/workspaces';

/**
 * The zero-setup demo corpus. Files are committed to public/demo, so a recruiter
 * can open the app and ask a real question without uploading anything.
 */
export const DEMO_DOCUMENTS = [
  {
    file: 'ksum-seed-fund-demo-summary.pdf',
    name: 'KSUM Seed Fund — Demo Summary',
    title: 'Kerala Startup Mission Seed Fund',
  },
  {
    file: 'kerala-startup-policy-demo-summary.pdf',
    name: 'Kerala Startup Policy 2015 — Demo Summary',
    title: 'Kerala Startup Policy',
  },
  {
    file: 'ksum-innovation-grant-demo-summary.pdf',
    name: 'KSUM Innovation Grant — Demo Summary',
    title: 'KSUM Innovation Grant',
  },
] as const;

export const DEMO_QUESTIONS = [
  {
    question: 'What is the maximum funding under the KSUM Seed Fund, and who is eligible?',
    reason: 'Amount + eligibility',
  },
  {
    question: 'Compare the Seed Fund and the Innovation Grant for a pre-revenue startup.',
    reason: 'Cross-document comparison',
  },
  {
    question: 'What registrations does a startup need before applying to KSUM schemes?',
    reason: 'Eligibility checklist',
  },
  {
    question: 'How long does the Seed Fund approval process take, and what documents are required?',
    reason: 'Process + paperwork',
  },
] as const;

export type DemoStatus = {
  seeded: boolean;
  documentCount: number;
  missing: string[];
};

async function readDemoFile(file: string): Promise<Uint8Array> {
  const absolute = path.join(process.cwd(), 'public', 'demo', file);
  const buffer = await readFile(absolute);
  return new Uint8Array(buffer);
}

export async function demoStatus(): Promise<DemoStatus> {
  const documents = await listDocuments([DEMO_WORKSPACE]);
  const demoDocs = documents.filter((document) => document.isDemo);
  return {
    seeded: demoDocs.length >= DEMO_DOCUMENTS.length,
    documentCount: demoDocs.length,
    missing: DEMO_DOCUMENTS.filter(
      (entry) => !demoDocs.some((document) => displayName(document.name) === displayName(entry.name)),
    ).map((entry) => entry.file),
  };
}

/**
 * Idempotent: ingestion de-duplicates by content hash, so calling this twice
 * only re-reads hashes. Individual failures are reported, not thrown, so one
 * bad file cannot block the demo.
 */
export async function seedDemoDocuments(): Promise<{ seeded: number; errors: string[] }> {
  if (!hasSupabase || !hasGemini) {
    throw new Error('Supabase and GEMINI_API_KEY must be configured before seeding the demo.');
  }
  const errors: string[] = [];
  let seeded = 0;

  for (const entry of DEMO_DOCUMENTS) {
    try {
      const buffer = await readDemoFile(entry.file);
      await ingestPdf({
        buffer,
        fileName: entry.name,
        sizeBytes: buffer.byteLength,
        workspaceId: DEMO_WORKSPACE,
        isDemo: true,
        publicPath: `/demo/${entry.file}`,
      });
      seeded += 1;
    } catch (error) {
      errors.push(`${entry.file}: ${error instanceof Error ? error.message : 'ingestion failed'}`);
    }
  }

  return { seeded, errors };
}

/** Used by the demo route to keep the sample corpus around after deletions. */
export async function ensureDemoDocuments(): Promise<{ added: number; errors: string[] }> {
  const status = await demoStatus();
  if (status.seeded) return { added: 0, errors: [] };
  const result = await seedDemoDocuments();
  return { added: result.seeded, errors: result.errors };
}

export async function demoDocumentExists(documentId: string): Promise<boolean> {
  const supabase = getAdminClient();
  const { data } = await supabase
    .from('documents')
    .select('id')
    .eq('id', documentId)
    .eq('workspace_id', DEMO_WORKSPACE)
    .eq('is_demo', true)
    .maybeSingle();
  return Boolean(data);
}
