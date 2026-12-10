import { embedTexts, toVectorLiteral } from '@/lib/gemini';
import { AppError } from '@/lib/errors';
import { getAdminClient } from '@/lib/supabase/admin';
import type { HybridSearchRow } from '@/lib/supabase/types';
import type { SourceChunk } from '@/lib/types';
import { displayName } from '@/lib/utils';

export type RetrieveOptions = {
  /** Workspaces this request may search: the demo corpus plus the visitor's own. */
  workspaces: string[];
  documentIds?: string[];
  /** Chunks requested per query from Postgres before dedupe/rerank. */
  perQuery?: number;
  /** Extra keyword terms from memory to steer hybrid search. */
  keywordHints?: string[];
};

const DEFAULT_PER_QUERY = 8;

function cleanFilter(documentIds: string[] | undefined): string[] | null {
  if (!documentIds || documentIds.length === 0) return null;
  const valid = documentIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  return valid.length > 0 ? valid : null;
}

function mapRow(row: HybridSearchRow): SourceChunk {
  return {
    chunkId: row.chunk_id,
    documentId: row.document_id,
    documentName: displayName(row.document_name),
    page: row.page,
    chunkIndex: row.chunk_index,
    content: row.content,
    section: row.section,
    vectorScore: row.vector_score,
    keywordScore: row.keyword_score,
    score: row.score,
  };
}

/**
 * Hybrid search, run once per visible workspace and merged by chunk id. The
 * RPC takes a single workspace, so searching the demo corpus and the visitor's
 * uploads together means two calls; both are cheap and run in parallel.
 */
export async function searchChunks(params: {
  embedding: number[];
  queryText: string;
  workspaces: string[];
  documentIds?: string[];
  limit?: number;
}): Promise<SourceChunk[]> {
  const supabase = getAdminClient();
  const queryText = params.queryText.slice(0, 1000);
  const filterIds = cleanFilter(params.documentIds);
  const limit = params.limit ?? DEFAULT_PER_QUERY;

  const results = await Promise.all(
    params.workspaces.map(async (workspace) => {
      const { data, error } = await supabase.rpc('hybrid_search', {
        query_embedding: toVectorLiteral(params.embedding),
        query_text: queryText,
        filter_document_ids: filterIds,
        match_count: limit,
        workspace,
      });

      if (error) {
        console.error('[retrieve] hybrid_search failed:', error.message);
        throw new AppError(
          'Retrieval failed. Make sure db/migrations/0001_init.sql has been applied to your Supabase project (it creates the hybrid_search function).',
          500,
          'retrieval_failed',
        );
      }
      return data ?? [];
    }),
  );

  const merged = new Map<number, SourceChunk>();
  for (const rows of results) {
    for (const row of rows) {
      const chunk = mapRow(row);
      const existing = merged.get(chunk.chunkId);
      if (!existing || chunk.score > existing.score) merged.set(chunk.chunkId, chunk);
    }
  }

  return [...merged.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Runs hybrid search for every sub-question and merges results by chunk id.
 * Chunks found by more than one sub-question get a small bonus.
 */
export async function retrieveForQueries(
  queries: string[],
  options: RetrieveOptions,
): Promise<SourceChunk[]> {
  if (queries.length === 0) return [];
  const embeddings = await embedTexts(queries, 'RETRIEVAL_QUERY');
  const hints = (options.keywordHints ?? []).join(' ').slice(0, 200);

  const results = await Promise.all(
    queries.map(async (query, index) => {
      const embedding = embeddings[index];
      if (!embedding) return [];
      return searchChunks({
        embedding,
        queryText: hints ? `${query} ${hints}` : query,
        workspaces: options.workspaces,
        documentIds: options.documentIds,
        limit: options.perQuery ?? DEFAULT_PER_QUERY,
      });
    }),
  );

  const merged = new Map<number, { chunk: SourceChunk; hits: number; best: number }>();
  for (const list of results) {
    for (const chunk of list) {
      const existing = merged.get(chunk.chunkId);
      if (existing) {
        existing.hits += 1;
        existing.best = Math.max(existing.best, chunk.score);
      } else {
        merged.set(chunk.chunkId, { chunk, hits: 1, best: chunk.score });
      }
    }
  }

  return [...merged.values()]
    .map(({ chunk, hits, best }) => ({ ...chunk, score: best + 0.03 * (hits - 1) }))
    .sort((a, b) => b.score - a.score);
}
