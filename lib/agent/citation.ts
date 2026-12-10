import type { Citation, SourceChunk } from '@/lib/types';
import { normalizeWhitespace } from '@/lib/utils';

/** Matches `[Doc name, p. 12]` (also `pp.`/`page`, case insensitive). */
const CITATION_SOURCE = String.raw`\[\s*([^\[\]\n]{2,160}?)\s*,\s*(?:p\.?|pp\.?|page)\s*(\d{1,4})\s*\]`;
const CITATION_RE = new RegExp(CITATION_SOURCE, 'gi');

export type ParsedCitation = {
  raw: string;
  docName: string;
  page: number;
  start: number;
  end: number;
};

export function parseCitations(text: string): ParsedCitation[] {
  const regex = new RegExp(CITATION_SOURCE, 'gi');
  const found: ParsedCitation[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const docName = match[1];
    const page = match[2];
    if (!docName || !page) continue;
    found.push({
      raw: match[0],
      docName: docName.trim(),
      page: Number.parseInt(page, 10),
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return found;
}

export function formatCitation(documentName: string, page: number): string {
  return `[${documentName}, p. ${page}]`;
}

export function normalizeDocName(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.pdf$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(demo|summary|final|copy)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value: string): string[] {
  return normalizeDocName(value)
    .split(' ')
    .filter((token) => token.length > 1);
}

/** Forgiving document-name match: exact, substring, or 60% token overlap. */
export function namesMatch(cited: string, actual: string): boolean {
  const a = normalizeDocName(cited);
  const b = normalizeDocName(actual);
  if (!a || !b) return false;
  if (a === b || b.includes(a) || a.includes(b)) return true;
  const citedTokens = new Set(tokens(cited));
  const actualTokens = new Set(tokens(actual));
  if (citedTokens.size === 0) return false;
  let hits = 0;
  for (const token of citedTokens) if (actualTokens.has(token)) hits += 1;
  return hits / citedTokens.size >= 0.6;
}

export function resolveCitation(
  citation: Pick<ParsedCitation, 'docName' | 'page'>,
  sources: SourceChunk[],
): SourceChunk | null {
  let best: SourceChunk | null = null;
  for (const source of sources) {
    if (source.page !== citation.page) continue;
    if (!namesMatch(citation.docName, source.documentName)) continue;
    if (!best || source.score > best.score) best = source;
  }
  return best;
}

/** Drops citation markers that do not map to a retrieved source. */
export function stripUnresolvedCitations(
  text: string,
  sources: SourceChunk[],
): { text: string; removed: number } {
  const parsed = parseCitations(text);
  if (parsed.length === 0) return { text, removed: 0 };
  let removed = 0;
  let output = text;
  for (const citation of [...parsed].reverse()) {
    if (resolveCitation(citation, sources)) continue;
    output = `${output.slice(0, citation.start)}${output.slice(citation.end)}`;
    removed += 1;
  }
  return { text: output.replace(/[ \t]{2,}/g, ' ').trim(), removed };
}

// The lookbehind stops "p. 2" inside a citation from ending a sentence.
const SENTENCE_SPLIT = /(?<=[.!?])(?<![pP]\.)\s+(?=[A-Z0-9"'“(\[])/;

function contentTokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(new RegExp(CITATION_SOURCE, 'gi'), ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length > 2),
  );
}

/**
 * Overlap coefficient: the claim is usually much shorter than its sentence, so
 * dividing by the smaller set finds the right sentence without demanding that
 * the sentence share the claim's exact length.
 */
function overlapRatio(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let hits = 0;
  for (const token of a) if (b.has(token)) hits += 1;
  return hits / Math.min(a.size, b.size);
}

/**
 * Removes the sentence in `answer` that best matches an unsupported claim.
 * Returns `removed: false` when the claim cannot be located (the UI then shows
 * the claim in the "unverified" list instead).
 */
export function removeClaimSentence(
  answer: string,
  claimText: string,
): { answer: string; removed: boolean } {
  const claimTokens = contentTokens(claimText);
  if (claimTokens.size === 0) return { answer, removed: false };
  const sentences = answer.split(SENTENCE_SPLIT);
  let bestIndex = -1;
  let bestScore = 0;
  sentences.forEach((sentence, index) => {
    const score = overlapRatio(claimTokens, contentTokens(sentence));
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });
  if (bestIndex === -1 || bestScore < 0.55) return { answer, removed: false };
  const remaining = sentences.filter((_, index) => index !== bestIndex);
  return { answer: normalizeWhitespace(remaining.join(' ')), removed: true };
}

/**
 * Rewrites "[Doc, p. 1, p. 2]" into "[Doc, p. 1] [Doc, p. 2]" so every
 * marker can be resolved, counted and shown as its own page tag.
 */
export function expandMultiPageCitations(text: string): string {
  const multi = /\[\s*([^\[\]\n]{2,160}?)\s*,\s*((?:(?:p\.?|pp\.?|page)\s*\d{1,4}\s*,?\s*){2,})\]/gi;
  return text.replace(multi, (match, doc: string, pages: string) => {
    const numbers = [...pages.matchAll(/(?:p\.?|pp\.?|page)\s*(\d{1,4})/gi)].map((item) => item[1]);
    if (numbers.length < 2) return match;
    return numbers.map((page) => formatCitation(doc.trim(), Number.parseInt(page ?? '0', 10))).join(' ');
  });
}

/**
 * Reads claims from the answer itself: every sentence that carries a resolved
 * citation is a claim, and its cited chunks are the evidence it must survive.
 * Sentences with no citation are not claims; the pipeline deletes them.
 */
export function claimsFromAnswer(
  answer: string,
  sources: SourceChunk[],
): Array<{ text: string; sourceIds: string[] }> {
  const labelByChunk = new Map<number, string>();
  sources.forEach((source, index) => labelByChunk.set(source.chunkId, `S${index + 1}`));

  const claims: Array<{ text: string; sourceIds: string[] }> = [];
  for (const sentence of answer.split(SENTENCE_SPLIT)) {
    const text = sentence.trim();
    if (text.length < 8) continue;
    const sourceIds = new Set<string>();
    for (const citation of parseCitations(text)) {
      const source = resolveCitation(citation, sources);
      const label = source ? labelByChunk.get(source.chunkId) : undefined;
      if (label) sourceIds.add(label);
    }
    if (sourceIds.size === 0) continue;
    claims.push({ text, sourceIds: [...sourceIds] });
  }
  return claims;
}

/**
 * Deletes factual sentences that carry no citation, so nothing reaches the UI
 * on trust alone. Short lines (headings, "Steps:") are kept.
 */
export function stripUncitedSentences(answer: string): { text: string; removed: number } {
  let removed = 0;
  const kept: string[] = [];
  for (const sentence of answer.split(SENTENCE_SPLIT)) {
    const text = sentence.trim();
    if (!text) continue;
    const hasCitation = parseCitations(text).length > 0;
    const isHeading = text.length < 30 || text.endsWith(':') || /^[-*•]\s*$/.test(text);
    if (hasCitation || isHeading) {
      kept.push(text);
    } else {
      removed += 1;
    }
  }
  return { text: normalizeWhitespace(kept.join(' ')), removed };
}

/** Builds the citation list the UI renders and links to the PDF panel. */
export function buildCitations(input: {
  answer: string;
  sources: SourceChunk[];
  claims: Array<{ text: string; sourceIds: string[]; supported: boolean }>;
}): Citation[] {
  // Every retrieved chunk on the cited page travels with the citation, so the
  // viewer can show the whole page rather than one arbitrary chunk.
  const byPage = new Map<string, SourceChunk[]>();
  for (const source of input.sources) {
    const key = `${source.documentId}:${source.page}`;
    const group = byPage.get(key);
    if (group) group.push(source);
    else byPage.set(key, [source]);
  }

  const byKey = new Map<string, Citation>();
  for (const citation of parseCitations(input.answer)) {
    const source = resolveCitation(citation, input.sources);
    if (!source) continue;
    const key = `${source.documentId}:${source.page}`;
    if (byKey.has(key)) continue;
    const group = [...(byPage.get(key) ?? [source])].sort((a, b) => b.score - a.score);
    byKey.set(key, {
      documentId: source.documentId,
      documentName: source.documentName,
      page: source.page,
      chunkIds: group.map((chunk) => chunk.chunkId),
      passage: (group[0] ?? source).content.slice(0, 1600),
    });
  }

  return [...byKey.values()].sort((a, b) => a.documentName.localeCompare(b.documentName) || a.page - b.page);
}
