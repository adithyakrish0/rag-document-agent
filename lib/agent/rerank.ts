import type { SourceChunk } from '@/lib/types';

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did', 'for', 'of',
  'to', 'in', 'on', 'at', 'by', 'with', 'from', 'as', 'it', 'its', 'my', 'our', 'we', 'i',
  'you', 'your', 'they', 'their', 'what', 'which', 'who', 'how', 'when', 'where', 'why',
  'can', 'could', 'should', 'would', 'will', 'shall', 'may', 'might', 'must', 'about', 'into',
  'there', 'here', 'also', 'any', 'all', 'not', 'no', 'yes', 'me', 'us', 'them', 'has', 'have',
  'had', 'up', 'out', 'per', 'via', 'vs', 's',
]);

export function lexicalTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s₹.%]/g, ' ')
    .split(/\s+/)
    .map((token) => (token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token))
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Deterministic second-stage reranker. Blends the vector score with explicit
 * query-term coverage (which catches exact scheme names, amounts and acronyms),
 * rewards phrase hits, removes near-duplicate chunks and caps per-page density.
 * No extra API call, fully explainable — the trace shows the resulting scores.
 */
export function rerankChunks(
  chunks: SourceChunk[],
  queries: string[],
  limit = 8,
): SourceChunk[] {
  const primary = queries[0] ?? '';
  const queryTokens = new Set(queries.flatMap((query) => lexicalTokens(query)));
  if (queryTokens.size === 0 || chunks.length === 0) return chunks.slice(0, limit);

  const phrase = primary.trim().toLowerCase();
  const scored = chunks.map((chunk) => {
    const chunkTokens = new Set(lexicalTokens(chunk.content));
    let hits = 0;
    for (const token of queryTokens) if (chunkTokens.has(token)) hits += 1;
    const coverage = hits / queryTokens.size;
    const phraseBonus = phrase.length >= 12 && chunk.content.toLowerCase().includes(phrase) ? 0.08 : 0;
    const nameBonus = [...queryTokens].some(
      (token) => chunk.documentName.toLowerCase().includes(token) || (chunk.section ?? '').toLowerCase().includes(token),
    )
      ? 0.03
      : 0;
    const semantic = Math.min(1, Math.max(0, chunk.vectorScore));
    const keyword = Math.min(1, Math.log1p(Math.max(0, chunk.keywordScore)));
    const score =
      0.5 * semantic + 0.34 * coverage + 0.12 * keyword + phraseBonus + nameBonus;
    return { chunk, score, coverage };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: SourceChunk[] = [];
  const seenTokenSets: Array<Set<string>> = [];
  const pageCounts = new Map<string, number>();

  for (const { chunk, score } of scored) {
    if (selected.length >= limit) break;
    const tokens = new Set(lexicalTokens(chunk.content));
    if (seenTokenSets.some((seen) => jaccard(seen, tokens) > 0.8)) continue;
    const pageKey = `${chunk.documentId}:${chunk.page}`;
    const onPage = pageCounts.get(pageKey) ?? 0;
    if (onPage >= 2) continue;
    pageCounts.set(pageKey, onPage + 1);
    seenTokenSets.push(tokens);
    selected.push({ ...chunk, score: Number(score.toFixed(4)) });
  }

  // If diversity filters were too aggressive, top up with the best leftovers.
  if (selected.length < Math.min(limit, scored.length)) {
    for (const { chunk, score } of scored) {
      if (selected.length >= limit) break;
      if (selected.some((item) => item.chunkId === chunk.chunkId)) continue;
      selected.push({ ...chunk, score: Number(score.toFixed(4)) });
    }
  }

  return selected;
}
