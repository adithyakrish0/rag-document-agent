import { describe, expect, it } from 'vitest';

import { chunkPages, estimateTokens } from '@/lib/ingest/chunk';

const longParagraph = (sentences: number): string =>
  Array.from({ length: sentences }, (_, index) => `Sentence number ${index + 1} explains the scheme in detail.`).join(' ');

describe('chunkPages', () => {
  it('keeps every chunk on a single page', () => {
    const chunks = chunkPages([
      { page: 1, text: 'KSUM Seed Fund\n\nEligibility rules apply to all applicants.' },
      { page: 2, text: 'How to apply\n\nSubmit the form on the portal before the deadline.' },
    ]);

    expect(chunks.length).toBeGreaterThan(0);
    for (const chunk of chunks) {
      expect([1, 2]).toContain(chunk.page);
      if (chunk.page === 1) expect(chunk.content).not.toContain('portal');
      if (chunk.page === 2) expect(chunk.content).not.toContain('Eligibility');
    }
  });

  it('splits a long page into several chunks under the token budget', () => {
    const chunks = chunkPages([{ page: 1, text: longParagraph(140) }], {
      maxTokens: 120,
      overlapTokens: 20,
      charsPerToken: 4,
    });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      // Allow slack for overlap + whole-sentence boundaries.
      expect(estimateTokens(chunk.content)).toBeLessThanOrEqual(200);
      expect(chunk.content.trim().length).toBeGreaterThan(0);
    }
  });

  it('assigns unique, increasing chunk indexes across pages', () => {
    const chunks = chunkPages([
      { page: 1, text: 'Page one text about eligibility and funding.' },
      { page: 2, text: 'Page two text about the application process.' },
      { page: 3, text: 'Page three text about reporting duties.' },
    ]);

    const indexes = chunks.map((chunk) => chunk.index);
    expect(new Set(indexes).size).toBe(indexes.length);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it('records the nearest heading as the chunk section', () => {
    const chunks = chunkPages([
      {
        page: 1,
        text: '2. Eligibility\n\nA startup must be incorporated in Kerala.\n\n3. Funding\n\nThe grant is capped at twenty five lakh rupees.',
      },
    ]);

    const sections = chunks.map((chunk) => chunk.section).filter(Boolean).join(' | ');
    expect(sections).toContain('Eligibility');
  });

  it('drops blank pages instead of emitting empty chunks', () => {
    const chunks = chunkPages([
      { page: 1, text: '   \n\n   ' },
      { page: 2, text: 'Real content lives only on this page.' },
    ]);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.page).toBe(2);
    expect(chunks[0]?.content).toContain('Real content');
  });

  it('estimates tokens with the documented chars-per-token ratio', () => {
    expect(estimateTokens('12345678')).toBe(2);
    expect(estimateTokens('')).toBe(0);
  });
});
