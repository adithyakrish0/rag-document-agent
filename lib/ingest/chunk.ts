/**
 * Section-aware chunking that never crosses a page boundary, so every chunk has
 * exactly one page number. Deterministic and dependency-free (unit tested).
 */

export type PageText = { page: number; text: string };

export type TextChunk = {
  page: number;
  index: number;
  section: string | null;
  content: string;
  tokenEstimate: number;
};

export type ChunkOptions = {
  /** Target maximum tokens per chunk. */
  maxTokens?: number;
  /** Tokens repeated from the previous chunk of the same page. */
  overlapTokens?: number;
  /** Rough characters-per-token ratio for budgeting. */
  charsPerToken?: number;
};

export const DEFAULT_CHUNK_OPTIONS: Required<ChunkOptions> = {
  maxTokens: 500,
  overlapTokens: 80,
  charsPerToken: 4,
};

export function estimateTokens(text: string): number {
  return Math.ceil(text.trim().length / DEFAULT_CHUNK_OPTIONS.charsPerToken);
}

const HEADING_PATTERNS = [
  /^(\d+(?:\.\d+)*)[.)]?\s+\S/,
  /^(section|chapter|part|annexure|annex|schedule|appendix)\b/i,
  /^(eligibility|funding|how to apply|application process|documents required|timeline|benefits|faq)\b/i,
];

const SENTENCE_SPLIT = /(?<=[.!?])\s+(?=[A-Z0-9"'“(\[])/;

function isHeading(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 100) return false;
  if (/[.!?;,:]$/.test(trimmed)) return false;
  if (HEADING_PATTERNS.some((pattern) => pattern.test(trimmed))) return true;
  const letters = trimmed.replace(/[^A-Za-z]/g, '');
  const upper = trimmed.replace(/[^A-Z]/g, '');
  return letters.length >= 4 && upper.length / letters.length > 0.85;
}

function splitLongUnit(unit: string, maxChars: number): string[] {
  if (unit.length <= maxChars) return [unit];
  const sentences = unit.split(SENTENCE_SPLIT).map((part) => part.trim()).filter(Boolean);
  const pieces: string[] = [];
  let buffer = '';
  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      // Last resort: hard split on word boundaries.
      const words = sentence.split(/\s+/);
      let line = '';
      for (const word of words) {
        if (`${line} ${word}`.trim().length > maxChars && line) {
          pieces.push(line.trim());
          line = word;
        } else {
          line = `${line} ${word}`.trim();
        }
      }
      if (line.trim()) pieces.push(line.trim());
      continue;
    }
    if (`${buffer} ${sentence}`.trim().length > maxChars && buffer) {
      pieces.push(buffer.trim());
      buffer = sentence;
    } else {
      buffer = `${buffer} ${sentence}`.trim();
    }
  }
  if (buffer.trim()) pieces.push(buffer.trim());
  return pieces;
}

/** Trailing whole sentences worth up to `overlapChars`, used as chunk overlap. */
function overlapTail(text: string, overlapChars: number): string {
  if (overlapChars <= 0) return '';
  const sentences = text.split(SENTENCE_SPLIT).map((part) => part.trim()).filter(Boolean);
  let tail = '';
  for (let index = sentences.length - 1; index >= 0; index -= 1) {
    const sentence = sentences[index];
    if (sentence === undefined) continue;
    if ((tail + sentence).length > overlapChars) break;
    tail = `${sentence} ${tail}`.trim();
  }
  return tail;
}

type Unit = { text: string; section: string | null };

/**
 * Splits a page into blocks. A heading closes the block before it (which keeps
 * that block's own section) and becomes the section + leading line of the block
 * after it, so a chunk never claims a heading it does not contain.
 */
function pageUnits(page: PageText, currentSection: string | null): {
  units: Unit[];
  nextSection: string | null;
} {
  const lines = page.text.split('\n');
  const units: Unit[] = [];
  let buffer: string[] = [];
  let section = currentSection;
  let pendingHeading: string | null = null;

  const flush = () => {
    const block = buffer.join('\n').trim();
    buffer = [];
    if (!block) return;
    const heading = pendingHeading;
    pendingHeading = null;
    units.push({
      text: heading && !block.startsWith(heading) ? `${heading}\n${block}` : block,
      section,
    });
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    if (isHeading(trimmed)) {
      flush();
      section = trimmed.slice(0, 120);
      pendingHeading = trimmed;
      continue;
    }
    buffer.push(trimmed);
  }
  flush();

  return { units, nextSection: section };
}

export function chunkPages(pages: PageText[], options: ChunkOptions = {}): TextChunk[] {
  const { maxTokens, overlapTokens, charsPerToken } = { ...DEFAULT_CHUNK_OPTIONS, ...options };
  const maxChars = Math.max(200, Math.floor(maxTokens * charsPerToken));
  const overlapChars = Math.max(0, Math.floor(overlapTokens * charsPerToken));

  const chunks: TextChunk[] = [];
  let index = 0;
  let section: string | null = null;

  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;

    const { units, nextSection } = pageUnits({ ...page, text }, section);
    section = nextSection;

    let buffer = '';
    let bufferSection: string | null = units[0]?.section ?? section;

    const emit = () => {
      const content = buffer.trim();
      if (!content) return;
      chunks.push({
        page: page.page,
        index,
        section: bufferSection,
        content,
        tokenEstimate: estimateTokens(content),
      });
      index += 1;
      const tail = overlapTail(content, overlapChars);
      buffer = tail;
      bufferSection = bufferSection;
    };

    for (const unit of units) {
      for (const piece of splitLongUnit(unit.text, maxChars)) {
        const candidate = buffer ? `${buffer}\n\n${piece}` : piece;
        if (candidate.length > maxChars && buffer.trim()) {
          emit();
          buffer = `${buffer.trim()}\n\n${piece}`.trim();
          bufferSection = unit.section;
        } else {
          if (!buffer.trim()) bufferSection = unit.section;
          buffer = candidate;
        }
      }
    }
    if (buffer.trim()) {
      chunks.push({
        page: page.page,
        index,
        section: bufferSection,
        content: buffer.trim(),
        tokenEstimate: estimateTokens(buffer.trim()),
      });
      index += 1;
    }
  }

  return chunks;
}
