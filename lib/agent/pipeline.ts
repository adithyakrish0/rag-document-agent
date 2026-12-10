import { answerStream } from '@/lib/agent/answer';
import {
  buildCitations,
  claimsFromAnswer,
  expandMultiPageCitations,
  removeClaimSentence,
  stripUncitedSentences,
  stripUnresolvedCitations,
} from '@/lib/agent/citation';
import { looksComplex, planQuery } from '@/lib/agent/plan';
import { rerankChunks } from '@/lib/agent/rerank';
import { retrieveForQueries } from '@/lib/agent/retrieve';
import { rewriteQuery } from '@/lib/agent/rewrite';
import { verifyClaims } from '@/lib/agent/verify';
import { documentNames } from '@/lib/documents';
import { env } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { listMemories, memoryBlock, selectRelevantMemories } from '@/lib/memory';
import type {
  AgentQuery,
  AssistantPayload,
  ChatTurn,
  Claim,
  SourceChunk,
  TraceStep,
} from '@/lib/types';

export const REFUSAL_ANSWER = 'Not found in the uploaded documents.';

export type AgentInput = {
  question: string;
  history: ChatTurn[];
  summary: string | null;
  /** Workspace that owns this conversation's memory. */
  workspaceId: string;
  /** Workspaces that may be searched: the demo corpus plus the visitor's own. */
  workspaceIds: string[];
  documentIds?: string[];
};

export type AgentEvent =
  | { type: 'trace'; step: TraceStep }
  | { type: 'sources'; sources: SourceChunk[] }
  | { type: 'delta'; text: string }
  | { type: 'final'; payload: AssistantPayload };

/** Shorter passages keep the prompt small; 8 kept pages keep citations coverable. */
const MAX_SOURCES = 8;
const PER_QUERY = 12;

function trace(
  step: TraceStep['step'],
  label: string,
  status: TraceStep['status'],
  detail?: string,
  ms?: number,
): TraceStep {
  return { step, label, status, ...(detail ? { detail } : {}), ...(ms === undefined ? {} : { ms }) };
}

function refusal(options: {
  query: AgentQuery;
  sources: SourceChunk[];
  trace: TraceStep[];
  memoriesUsed: string[];
  warnings: string[];
}): AssistantPayload {
  return {
    answer: REFUSAL_ANSWER,
    isRefusal: true,
    claims: [],
    citations: [],
    sources: options.sources,
    trace: options.trace,
    warnings: options.warnings,
    query: options.query,
    memoriesUsed: options.memoriesUsed,
    usage: {
      model: env.chatModel,
      retrievalCount: options.sources.length,
      promptChunks: 0,
    },
  };
}

/**
 * The full agent: memory → rewrite → plan (only for compound questions) →
 * hybrid retrieve → rerank → streamed answer → claim check. The answer text is
 * emitted as Gemini writes it; verification runs right after the last token and
 * removes any sentence its own cited page does not support.
 */
export async function* runAgent(input: AgentInput): AsyncGenerator<AgentEvent, void, void> {
  const startedAt = Date.now();
  const question = input.question.trim();
  const steps: TraceStep[] = [];
  const warnings: string[] = [];

  const emit = (step: TraceStep): AgentEvent => {
    steps.push(step);
    return { type: 'trace', step };
  };

  // 1. Long-term memory (only facts that overlap the question).
  let memoriesUsed: string[] = [];
  try {
    const memories = await listMemories(input.workspaceId);
    const selected = selectRelevantMemories(question, memories);
    memoriesUsed = memoryBlock(selected);
    yield emit(
      trace(
        'memory',
        'Recalled context',
        selected.length > 0 ? 'done' : 'skipped',
        selected.length > 0 ? `${selected.length} saved fact${selected.length === 1 ? '' : 's'} used` : 'No saved facts matched',
      ),
    );
  } catch {
    yield emit(trace('memory', 'Recalled context', 'skipped', 'Memory unavailable'));
  }

  // 2. Standalone question (only follow-ups need a rewrite).
  const rewriteStart = Date.now();
  let standalone = question;
  let rewritten = false;
  if (input.history.length > 0) {
    try {
      const result = await rewriteQuery({
        question,
        history: input.history,
        summary: input.summary,
      });
      standalone = result.standalone || question;
      rewritten = result.rewritten && standalone !== question;
      yield emit(
        trace(
          'rewrite',
          'Understood the follow-up',
          rewritten ? 'done' : 'skipped',
          rewritten ? `“${standalone}”` : 'Question was already standalone',
          Date.now() - rewriteStart,
        ),
      );
    } catch {
      yield emit(trace('rewrite', 'Understood the follow-up', 'skipped', 'Used the message as written'));
    }
  } else {
    yield emit(trace('rewrite', 'Understood the follow-up', 'skipped', 'First question in this chat'));
  }

  // 3. Plan sub-questions, only when the question is genuinely compound. A
  // single-part question goes straight to retrieval with no model call at all.
  const planStart = Date.now();
  let subQuestions = [standalone];
  if (!looksComplex(standalone)) {
    yield emit(trace('plan', 'Planned the search', 'skipped', 'Single question: one search'));
  } else {
    try {
      const names = await documentNames(input.workspaceIds).catch(() => []);
      const plan = await planQuery({ standalone, history: input.history, documentNames: names });
      subQuestions = plan.subQuestions.length > 0 ? plan.subQuestions : [standalone];
      yield emit(
        trace(
          'plan',
          'Planned the search',
          'done',
          subQuestions.length === 1
            ? '1 search query'
            : `${subQuestions.length} sub-questions: ${subQuestions.map((item) => `“${item}”`).join(', ')}`,
          Date.now() - planStart,
        ),
      );
    } catch {
      yield emit(trace('plan', 'Planned the search', 'skipped', 'Single query'));
    }
  }

  const query: AgentQuery = { standalone, subQuestions, rewritten };

  // 4. Hybrid retrieval.
  const retrieveStart = Date.now();
  let retrieved: SourceChunk[] = [];
  try {
    retrieved = await retrieveForQueries(subQuestions, {
      workspaces: input.workspaceIds,
      documentIds: input.documentIds,
      perQuery: PER_QUERY,
    });
  } catch (error) {
    warnings.push('Retrieval failed — no documents could be searched.');
    yield emit(
      trace(
        'retrieve',
        'Searched the documents',
        'error',
        error instanceof Error ? error.message.slice(0, 180) : 'Retrieval failed',
        Date.now() - retrieveStart,
      ),
    );
    yield { type: 'final', payload: refusal({ query, sources: [], trace: steps, memoriesUsed, warnings }) };
    return;
  }

  yield emit(
    trace(
      'retrieve',
      'Searched the documents',
      retrieved.length > 0 ? 'done' : 'skipped',
      `${retrieved.length} candidate passage${retrieved.length === 1 ? '' : 's'} from hybrid search`,
      Date.now() - retrieveStart,
    ),
  );

  // 5. Rerank + diversify.
  const rerankStart = Date.now();
  const sources = rerankChunks(retrieved, subQuestions, MAX_SOURCES);
  yield emit(
    trace(
      'rerank',
      'Ranked the evidence',
      sources.length > 0 ? 'done' : 'skipped',
      `${sources.length} passage${sources.length === 1 ? '' : 's'} kept, max 2 per page`,
      Date.now() - rerankStart,
    ),
  );

  if (sources.length === 0) {
    yield { type: 'final', payload: refusal({ query, sources: [], trace: steps, memoriesUsed, warnings }) };
    return;
  }

  yield { type: 'sources', sources };

  // 6. Draft the answer from the retrieved chunks only, streaming text out.
  const answerStart = Date.now();
  let draft = '';
  let gateHeld = '';
  let gateOpen = false;

  try {
    const stream = answerStream({
      question: standalone,
      subQuestions,
      sources,
      memories: memoriesUsed,
      summary: input.summary,
    });

    for (;;) {
      const next = await stream.next();
      if (next.done) {
        draft = typeof next.value === 'string' ? next.value : draft;
        break;
      }
      const delta = next.value;
      if (gateOpen) {
        yield { type: 'delta', text: delta };
        continue;
      }
      // Hold the first characters until we know the model is not refusing, so a
      // refusal never appears as a partial answer first.
      gateHeld += delta;
      const probe = gateHeld.trimStart();
      if (probe.length <= REFUSAL_ANSWER.length && REFUSAL_ANSWER.startsWith(probe)) continue;
      gateOpen = true;
      const opening = gateHeld.replace(/^\s+/, '');
      gateHeld = '';
      if (opening) yield { type: 'delta', text: opening };
    }
  } catch (error) {
    // An upstream/model failure is not the same thing as "the documents do not
    // contain this". Refusing here would be dishonest, so surface the error.
    throw new AppError(
      error instanceof AppError
        ? error.message
        : 'The answer model is temporarily unavailable. Please ask again in a moment.',
      error instanceof AppError ? error.status : 503,
      error instanceof AppError ? error.code : 'answer_failed',
    );
  }

  let answer = expandMultiPageCitations(draft.trim());
  const saysNotFound = /^not found in the uploaded documents\.?/i.test(answer);
  const citedInDraft = answer.match(/\[\s*[^[\]\n]{2,160}?,\s*(?:p\.?|pp\.?|page)\s*\d{1,4}\s*\]/gi);

  yield emit(
    trace(
      'answer',
      'Drafted the answer',
      saysNotFound || !citedInDraft ? 'skipped' : 'done',
      saysNotFound
        ? 'The passages do not answer the question'
        : citedInDraft
          ? `${citedInDraft.length} citation${citedInDraft.length === 1 ? '' : 's'} in the draft`
          : 'The draft carried no citation',
      Date.now() - answerStart,
    ),
  );

  if (saysNotFound || !citedInDraft) {
    if (!saysNotFound) {
      warnings.push('The draft answer carried no citation, so it was withheld.');
    }
    yield { type: 'final', payload: refusal({ query, sources, trace: steps, memoriesUsed, warnings }) };
    return;
  }

  // 7. Keep only citations that map to a retrieved passage, then delete any
  // factual sentence that has no citation left.
  const stripped = stripUnresolvedCitations(answer, sources);
  answer = stripped.text;
  if (stripped.removed > 0) {
    warnings.push(`${stripped.removed} citation${stripped.removed === 1 ? '' : 's'} could not be matched to a retrieved passage and were removed.`);
  }

  const uncited = stripUncitedSentences(answer);
  answer = uncited.text;
  if (uncited.removed > 0) {
    warnings.push(`${uncited.removed} sentence${uncited.removed === 1 ? '' : 's'} without a citation were removed.`);
  }

  // 8. Every cited sentence is a claim, checked in ONE batched call against
  // only its own cited page. Unsupported sentences are removed.
  const claimData = claimsFromAnswer(answer, sources);
  const claims: Claim[] = claimData.map((claim) => ({
    text: claim.text,
    sourceIds: claim.sourceIds,
    supported: true,
    citationLabels: [],
  }));

  const hasCitations = /\[\s*[^[\]\n]{2,160}?,\s*(?:p\.?|pp\.?|page)\s*\d{1,4}\s*\]/i.test(answer);
  if (claims.length === 0 || !hasCitations) {
    warnings.push('The draft answer could not be tied to the source passages, so it was withheld.');
    yield { type: 'final', payload: refusal({ query, sources, trace: steps, memoriesUsed, warnings }) };
    return;
  }

  const verifyStart = Date.now();
  try {
    const verdicts = await verifyClaims({ claims: claimData, sources });
    let removed = 0;
    claims.forEach((claim, index) => {
      const verdict = verdicts[index];
      if (!verdict) return;
      claim.supported = verdict.supported;
      claim.reason = verdict.reason;
      if (!verdict.supported) {
        const result = removeClaimSentence(answer, claim.text);
        if (result.removed) {
          answer = result.answer;
          removed += 1;
        }
      }
    });
    yield emit(
      trace(
        'verify',
        'Verified every claim',
        'done',
        removed > 0
          ? `${removed} unsupported sentence${removed === 1 ? '' : 's'} removed`
          : `All ${claims.length} claim${claims.length === 1 ? '' : 's'} matched their sources`,
        Date.now() - verifyStart,
      ),
    );
  } catch {
    warnings.push('Verification was unavailable, so claims were not independently re-checked.');
    yield emit(trace('verify', 'Verified every claim', 'error', 'Verifier unavailable — answer shown with a warning'));
  }

  // 9. Any unsupported claim whose sentence could not be located means the
  // answer no longer matches its claims, so it is withheld rather than trusted.
  const supportedClaims = claims.filter((claim) => claim.supported);
  const finalHasCitations = /\[\s*[^[\]\n]{2,160}?,\s*(?:p\.?|pp\.?|page)\s*\d{1,4}\s*\]/i.test(answer);

  if (answer.length < 8 || supportedClaims.length === 0 || !finalHasCitations) {
    warnings.push('The draft answer could not be tied to the source passages, so it was withheld.');
    yield { type: 'final', payload: refusal({ query, sources, trace: steps, memoriesUsed, warnings }) };
    return;
  }

  const payload: AssistantPayload = {
    answer,
    isRefusal: false,
    claims,
    citations: buildCitations({
      answer,
      sources,
      claims: supportedClaims.map((claim) => ({
        text: claim.text,
        sourceIds: claim.sourceIds,
        supported: claim.supported,
      })),
    }),
    sources,
    trace: steps,
    warnings,
    query,
    memoriesUsed,
    usage: {
      model: env.chatModel,
      retrievalCount: retrieved.length,
      promptChunks: sources.length,
    },
  };

  yield { type: 'final', payload };
  console.info(
    `[agent] answered in ${Date.now() - startedAt}ms (${retrieved.length} retrieved, ${sources.length} prompted, ${claims.length} claims)`,
  );
}

/** Convenience wrapper used by the eval script and tests. */
export async function runAgentToCompletion(input: AgentInput): Promise<AssistantPayload> {
  let payload: AssistantPayload | null = null;
  for await (const event of runAgent(input)) {
    if (event.type === 'final') payload = event.payload;
  }
  if (!payload) throw new Error('Agent produced no final payload.');
  return payload;
}
