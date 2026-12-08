import { draftAnswer } from '@/lib/agent/answer';
import { buildCitations, removeClaimSentence, stripUnresolvedCitations } from '@/lib/agent/citation';
import { planQuery } from '@/lib/agent/plan';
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

const MAX_SOURCES = 8;

function trace(
  step: TraceStep['step'],
  label: string,
  status: TraceStep['status'],
  detail?: string,
  ms?: number,
): TraceStep {
  return { step, label, status, ...(detail ? { detail } : {}), ...(ms === undefined ? {} : { ms }) };
}

function emptyQuery(question: string): AgentQuery {
  return { standalone: question, subQuestions: [question], rewritten: false };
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
 * The full agent: memory → rewrite → plan → hybrid retrieve → rerank → answer →
 * verify. Emits the trace and sources live so the UI can show the reasoning as
 * it happens; the caller streams the final answer text.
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

  // 2. Standalone question.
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

  // 3. Plan sub-questions.
  const planStart = Date.now();
  let names: string[] = [];
  try {
    names = await documentNames(input.workspaceIds);
  } catch {
    names = [];
  }
  let subQuestions = [standalone];
  try {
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

  const query: AgentQuery = { standalone, subQuestions, rewritten };

  // 4. Hybrid retrieval.
  const retrieveStart = Date.now();
  let retrieved: SourceChunk[] = [];
  try {
    retrieved = await retrieveForQueries(subQuestions, {
      workspaces: input.workspaceIds,
      documentIds: input.documentIds,
      perQuery: 12,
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

  // 6. Draft the answer from the retrieved chunks only.
  const answerStart = Date.now();
  let draft;
  try {
    draft = await draftAnswer({
      question: standalone,
      subQuestions,
      sources,
      memories: memoriesUsed,
      summary: input.summary,
    });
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

  yield emit(
    trace(
      'answer',
      'Drafted the answer',
      draft.found ? 'done' : 'skipped',
      draft.found
        ? `${draft.claims.length} claim${draft.claims.length === 1 ? '' : 's'} with citations`
        : 'The passages do not answer the question',
      Date.now() - answerStart,
    ),
  );

  if (!draft.found) {
    yield { type: 'final', payload: refusal({ query, sources, trace: steps, memoriesUsed, warnings }) };
    return;
  }

  // 7. Verification pass. Every claim is re-checked against its own sources.
  const verifyStart = Date.now();
  let answer = draft.answer.trim();
  const claims: Claim[] = draft.claims.map((claim) => ({
    text: claim.text,
    sourceIds: claim.sourceIds,
    supported: true,
    citationLabels: [],
  }));

  try {
    const verdicts = await verifyClaims({ claims: draft.claims, sources });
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

  // 8. Drop citation markers that do not map to a retrieved passage.
  const stripped = stripUnresolvedCitations(answer, sources);
  answer = stripped.text;
  if (stripped.removed > 0) {
    warnings.push(`${stripped.removed} citation${stripped.removed === 1 ? '' : 's'} could not be matched to a retrieved passage and were removed.`);
  }

  const supportedClaims = claims.filter((claim) => claim.supported);
  const hasCitations = /\[\s*[^\[\]\n]{2,160}?,\s*(?:p\.?|pp\.?|page)\s*\d{1,4}\s*\]/i.test(answer);

  if (answer.length < 8 || supportedClaims.length === 0 || !hasCitations) {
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
