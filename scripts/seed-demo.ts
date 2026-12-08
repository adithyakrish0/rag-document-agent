/**
 * Indexes the demo corpus into Supabase.
 *
 *   npm run demo:pdfs && npm run seed:demo
 *
 * Idempotent: ingestion de-duplicates by content hash, so re-running only
 * reuses existing rows.
 */
import { loadEnv } from './load-env';

async function main(): Promise<void> {
  loadEnv();
  const { missingConfig } = await import('@/lib/env');
  const missing = missingConfig();
  if (missing.length > 0) {
    console.error(`\nMissing environment variables: ${missing.join(', ')}`);
    console.error('Copy .env.example to .env.local, fill them in, then run this again.\n');
    process.exit(1);
  }

  const { seedDemoDocuments, DEMO_DOCUMENTS } = await import('@/lib/demo');
  console.log(`Seeding ${DEMO_DOCUMENTS.length} demo documents…\n`);

  const started = Date.now();
  const result = await seedDemoDocuments();

  console.log(`\nProcessed ${result.seeded}/${DEMO_DOCUMENTS.length} files in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (result.errors.length > 0) {
    console.error('\nErrors:');
    for (const error of result.errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log('Demo corpus ready. Open the app and try a suggested question.\n');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
