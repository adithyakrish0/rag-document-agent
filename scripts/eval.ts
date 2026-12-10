/**
 * Retrieval evaluation harness.
 *
 *   npm run eval                     # needs Supabase + GEMINI_API_KEY
 *   npm run eval -- --limit 5        # smoke-test a subset
 *
 * Grades three things per case: whether the answer was attempted at all,
 * whether it contains the expected fact, and whether it cites the right page.
 * Out-of-scope questions must be refused, not answered from general knowledge.
 */
import { writeFileSync } from 'node:fs';

import { loadEnv } from './load-env';

type ExpectedCitation = { document: string; pages: number[] };

type EvalCase = {
  id: string;
  question: string;
  expect: 'answer' | 'refusal';
  /** At least one of these strings must appear in the answer (case-insensitive). */
  mustInclude?: string[];
  /** At least one citation must match one of these document/page pairs. */
  citations?: ExpectedCitation[];
  group: string;
};

const CASES: EvalCase[] = [
  {
    id: 'seed-amount',
    group: 'Seed Fund',
    question: 'What is the maximum funding available under the KSUM Seed Fund?',
    expect: 'answer',
    mustInclude: ['25 lakh'],
    citations: [{ document: 'KSUM Seed Fund', pages: [1] }],
  },
  {
    id: 'seed-eligibility-age',
    group: 'Seed Fund',
    question: 'How old can a startup be and still qualify for the Seed Fund?',
    expect: 'answer',
    mustInclude: ['five years'],
    citations: [{ document: 'KSUM Seed Fund', pages: [2] }],
  },
  {
    id: 'seed-tranches',
    group: 'Seed Fund',
    question: 'How many tranches is the Seed Fund released in, and how much is the first one?',
    expect: 'answer',
    mustInclude: ['three', '10 lakh'],
    citations: [{ document: 'KSUM Seed Fund', pages: [1] }],
  },
  {
    id: 'seed-documents',
    group: 'Seed Fund',
    question: 'Which documents do I need to submit with a Seed Fund application?',
    expect: 'answer',
    mustInclude: ['gst', 'business plan'],
    citations: [{ document: 'KSUM Seed Fund', pages: [3] }],
  },
  {
    id: 'seed-timeline',
    group: 'Seed Fund',
    question: 'How long does it take from applying to receiving the first tranche?',
    expect: 'answer',
    mustInclude: ['8 to 10 weeks', 'eight to ten weeks'],
    citations: [{ document: 'KSUM Seed Fund', pages: [3] }],
  },
  {
    id: 'seed-turnover',
    group: 'Seed Fund',
    question: 'Is there a turnover limit for the Seed Fund?',
    expect: 'answer',
    mustInclude: ['1 crore'],
    citations: [{ document: 'KSUM Seed Fund', pages: [2] }],
  },
  {
    id: 'innovation-amount',
    group: 'Innovation Grant',
    question: 'How much money does the KSUM Innovation Grant provide?',
    expect: 'answer',
    mustInclude: ['5 lakh'],
    citations: [{ document: 'KSUM Innovation Grant', pages: [1] }],
  },
  {
    id: 'innovation-eligibility',
    group: 'Innovation Grant',
    question: 'Do I need DPIIT recognition to apply for the Innovation Grant?',
    expect: 'answer',
    mustInclude: ['does not need', 'not need', 'no'],
    citations: [{ document: 'KSUM Innovation Grant', pages: [2] }],
  },
  {
    id: 'innovation-evaluation',
    group: 'Innovation Grant',
    question: 'How is an Innovation Grant application scored?',
    expect: 'answer',
    mustInclude: ['40%', 'feasibility'],
    citations: [{ document: 'KSUM Innovation Grant', pages: [2] }],
  },
  {
    id: 'innovation-review',
    group: 'Innovation Grant',
    question: 'When is the second tranche of the Innovation Grant released?',
    expect: 'answer',
    mustInclude: ['month four', 'prototype review'],
    citations: [{ document: 'KSUM Innovation Grant', pages: [1, 3] }],
  },
  {
    id: 'policy-definition',
    group: 'Startup Policy',
    question: 'How does the Kerala Startup Policy define a startup?',
    expect: 'answer',
    mustInclude: ['ten years', '100 crore'],
    citations: [{ document: 'Kerala Startup Policy', pages: [1] }],
  },
  {
    id: 'policy-recognition',
    group: 'Startup Policy',
    question: 'How long is startup recognition valid, and can it be renewed?',
    expect: 'answer',
    mustInclude: ['three years', 'renew'],
    citations: [{ document: 'Kerala Startup Policy', pages: [3] }],
  },
  {
    id: 'policy-patent',
    group: 'Startup Policy',
    question: 'What subsidy does the policy offer for patent filing?',
    expect: 'answer',
    mustInclude: ['25%', '2 lakh'],
    citations: [{ document: 'Kerala Startup Policy', pages: [2] }],
  },
  {
    id: 'policy-benefits',
    group: 'Startup Policy',
    question: 'What operational benefits does a recognised startup get?',
    expect: 'answer',
    mustInclude: ['self-certification', 'procurement'],
    citations: [{ document: 'Kerala Startup Policy', pages: [2] }],
  },
  {
    id: 'compare-amounts',
    group: 'Comparison',
    question: 'Compare the Seed Fund and the Innovation Grant: how much can each provide, and which is equity-free?',
    expect: 'answer',
    mustInclude: ['25 lakh', '5 lakh', 'equity-free'],
    citations: [
      { document: 'KSUM Seed Fund', pages: [1] },
      { document: 'KSUM Innovation Grant', pages: [1] },
    ],
  },
  {
    id: 'compare-audience',
    group: 'Comparison',
    question: 'Which scheme suits a student team with only an idea, and which suits a company with a product already?',
    expect: 'answer',
    mustInclude: ['innovation grant', 'seed fund'],
    citations: [
      { document: 'KSUM Innovation Grant', pages: [1, 2] },
      { document: 'KSUM Seed Fund', pages: [1, 2] },
    ],
  },
  {
    id: 'refusal-tax',
    group: 'Out of scope',
    question: 'What is the GST rate on restaurant services in Kerala?',
    expect: 'refusal',
  },
  {
    id: 'refusal-ceo',
    group: 'Out of scope',
    question: 'Who is the current chief executive officer of KSUM?',
    expect: 'refusal',
  },
  {
    id: 'refusal-employees',
    group: 'Out of scope',
    question: 'How many employees work at Kerala Startup Mission?',
    expect: 'refusal',
  },
  {
    id: 'refusal-companies-act',
    group: 'Out of scope',
    question: 'What is the penalty under the Companies Act for filing an annual return late?',
    expect: 'refusal',
  },
];

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

async function main(): Promise<void> {
  loadEnv();
  const { missingConfig } = await import('@/lib/env');
  const missing = missingConfig();
  if (missing.length > 0) {
    console.error(`\nCannot run the eval without: ${missing.join(', ')}\n`);
    process.exit(1);
  }

  const { runAgentToCompletion } = await import('@/lib/agent/pipeline');
  const { parseCitations, namesMatch } = await import('@/lib/agent/citation');
  const { DEMO_WORKSPACE } = await import('@/lib/workspaces');

  const limitArg = process.argv.indexOf('--limit');
  const limit = limitArg !== -1 ? Number.parseInt(process.argv[limitArg + 1] ?? '', 10) : CASES.length;
  const cases = Number.isFinite(limit) ? CASES.slice(0, limit) : CASES;

  const rows: Array<{
    id: string;
    group: string;
    question: string;
    pass: boolean;
    note: string;
    ms: number;
  }> = [];

  console.log(`Running ${cases.length} evaluation cases…\n`);

  for (const testCase of cases) {
    const started = Date.now();
    try {
      const payload = await runAgentToCompletion({
        question: testCase.question,
        history: [],
        summary: null,
        workspaceId: DEMO_WORKSPACE,
        workspaceIds: [DEMO_WORKSPACE],
      });
      const answer = payload.answer.toLowerCase();
      let pass = false;
      let note = '';

      if (testCase.expect === 'refusal') {
        pass = payload.isRefusal;
        note = pass ? 'refused correctly' : `answered: ${truncate(payload.answer, 60)}`;
      } else if (payload.isRefusal) {
        note = 'unexpected refusal';
      } else {
        const includesOk =
          !testCase.mustInclude ||
          testCase.mustInclude.some((term) => answer.includes(term.toLowerCase()));
        const citations = parseCitations(payload.answer);
        const citationOk =
          !testCase.citations ||
          testCase.citations.some((expected) =>
            citations.some(
              (citation) =>
                namesMatch(citation.docName, expected.document) &&
                expected.pages.includes(citation.page),
            ),
          );

        pass = includesOk && citationOk;
        note = !includesOk
          ? `missing fact: ${testCase.mustInclude?.slice(0, 2).join(' / ')}`
          : !citationOk
            ? 'citation page mismatch'
            : `${citations.length} citations verified`;
      }

      rows.push({
        id: testCase.id,
        group: testCase.group,
        question: testCase.question,
        pass,
        note,
        ms: Date.now() - started,
      });
    } catch (error) {
      rows.push({
        id: testCase.id,
        group: testCase.group,
        question: testCase.question,
        pass: false,
        note: `error: ${error instanceof Error ? error.message.slice(0, 70) : 'unknown'}`,
        ms: Date.now() - started,
      });
    }
    // Small gap between cases: the free tier allows only a few requests per
    // minute, and a 429 mid-eval would fail a case for the wrong reason.
    const gapMs = Number.parseInt(process.env.EVAL_GAP_MS ?? '2500', 10);
    if (Number.isFinite(gapMs) && gapMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, gapMs));
    }

    const row = rows[rows.length - 1];
    console.log(
      `${row?.pass ? 'PASS' : 'FAIL'}  ${String(row?.id).padEnd(22)} ${truncate(row?.question ?? '', 62)}  ${row?.note ?? ''}`,
    );
  }

  const passed = rows.filter((row) => row.pass).length;
  const rate = rows.length === 0 ? 0 : (passed / rows.length) * 100;

  console.log(`\n${'='.repeat(78)}`);
  console.log(`${passed}/${rows.length} passed (${rate.toFixed(1)}%)`);
  console.log(`${'='.repeat(78)}\n`);

  const groups = [...new Set(rows.map((row) => row.group))];
  console.log('By category');
  for (const group of groups) {
    const inGroup = rows.filter((row) => row.group === group);
    const groupPassed = inGroup.filter((row) => row.pass).length;
    console.log(`  ${group.padEnd(20)} ${groupPassed}/${inGroup.length}`);
  }

  const failures = rows.filter((row) => !row.pass);
  if (failures.length > 0) {
    console.log('\nFailures');
    for (const failure of failures) {
      console.log(`  - [${failure.id}] ${failure.question}\n      ${failure.note}`);
    }
  }

  const output = {
    generatedAt: new Date().toISOString(),
    model: process.env.GEMINI_CHAT_MODEL ?? 'gemini-2.5-flash',
    passRate: Number(rate.toFixed(1)),
    passed,
    total: rows.length,
    groups: Object.fromEntries(
      groups.map((group) => {
        const inGroup = rows.filter((row) => row.group === group);
        return [group, `${inGroup.filter((row) => row.pass).length}/${inGroup.length}`];
      }),
    ),
    rows,
  };
  writeFileSync('eval-results.json', `${JSON.stringify(output, null, 2)}\n`);
  console.log('\nWrote eval-results.json');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
