/**
 * Step-level profile of the live agent path.
 *
 *   npx tsx scripts/profile-agent.ts "What is the maximum funding under the KSUM Seed Fund?"
 *
 * Prints each trace step with its own timing and the total, three times, so
 * cold-start noise is visible.
 */
import { loadEnv } from './load-env';

loadEnv();

const question =
  process.argv[2] ?? 'What is the maximum funding available under the KSUM Seed Fund?';
const RUNS = Number.parseInt(process.env.PROFILE_RUNS ?? '2', 10);

async function main(): Promise<void> {
  const { runAgentToCompletion } = await import('@/lib/agent/pipeline');
  const { DEMO_WORKSPACE } = await import('@/lib/workspaces');

  for (let run = 1; run <= RUNS; run += 1) {
    const started = Date.now();
    const payload = await runAgentToCompletion({
      question,
      history: [],
      summary: null,
      workspaceId: DEMO_WORKSPACE,
      workspaceIds: [DEMO_WORKSPACE],
    });
    const total = Date.now() - started;
    console.log(`\nrun ${run}: ${total}ms  (refusal=${payload.isRefusal}, ${payload.sources.length} sources, ${payload.claims.length} claims)\n`);
    for (const step of payload.trace) {
      console.log(
        `  ${step.step.padEnd(9)} ${String(step.ms ?? '-').padStart(6)}ms  ${step.status.padEnd(8)} ${step.label}${
          step.detail ? ` — ${step.detail}` : ''
        }`,
      );
    }
    console.log(`  ${'answer'.padEnd(9)} ${payload.answer.slice(0, 400).replace(/\s+/g, ' ')}`);
    for (const warning of payload.warnings) console.log(`  warning   ${warning}`);
    for (const claim of payload.claims) console.log(`  claim     ${claim.supported ? 'ok  ' : 'drop'} ${claim.text.slice(0, 120)}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
