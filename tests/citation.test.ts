import { describe, expect, it } from 'vitest';

import {
  buildCitations,
  claimsFromAnswer,
  expandMultiPageCitations,
  formatCitation,
  namesMatch,
  parseCitations,
  removeClaimSentence,
  resolveCitation,
  stripUncitedSentences,
  stripUnresolvedCitations,
} from '@/lib/agent/citation';
import type { SourceChunk } from '@/lib/types';

function source(overrides: Partial<SourceChunk> = {}): SourceChunk {
  return {
    chunkId: 1,
    documentId: '11111111-1111-1111-1111-111111111111',
    documentName: 'KSUM Seed Fund — Demo Summary',
    page: 3,
    chunkIndex: 0,
    content: 'The maximum grant is ₹25 lakh, released in three tranches.',
    section: '2. Eligibility',
    vectorScore: 0.82,
    keywordScore: 0.4,
    score: 0.7,
    ...overrides,
  };
}

describe('parseCitations', () => {
  it('parses the canonical [Doc name, p. N] form', () => {
    const parsed = parseCitations('The cap is ₹25 lakh [KSUM Seed Fund — Demo Summary, p. 3].');
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.docName).toBe('KSUM Seed Fund — Demo Summary');
    expect(parsed[0]?.page).toBe(3);
  });

  it('accepts page/page-number variants and multiple citations', () => {
    const parsed = parseCitations(
      'First fact [Policy Summary, page 2]. Second fact [Innovation Grant, pp. 4].',
    );
    expect(parsed.map((item) => item.page)).toEqual([2, 4]);
  });

  it('ignores bracketed numbers that are not citations', () => {
    expect(parseCitations('See [1] and [2] for details.')).toHaveLength(0);
  });

  it('formats a citation back to the canonical string', () => {
    expect(formatCitation('KSUM Seed Fund', 7)).toBe('[KSUM Seed Fund, p. 7]');
  });
});

describe('expandMultiPageCitations', () => {
  it('splits one multi-page tag into one tag per page', () => {
    expect(expandMultiPageCitations('Fact [Grant, p. 1, p. 2].')).toBe(
      'Fact [Grant, p. 1] [Grant, p. 2].',
    );
  });

  it('leaves a single-page tag alone', () => {
    expect(expandMultiPageCitations('Fact [Grant, p. 2].')).toBe('Fact [Grant, p. 2].');
  });
});

describe('resolveCitation', () => {
  it('matches a shortened or re-cased document name', () => {
    const match = resolveCitation({ docName: 'ksum seed fund demo summary', page: 3 }, [source()]);
    expect(match?.chunkId).toBe(1);
  });

  it('rejects a citation pointing at a page that was never retrieved', () => {
    expect(resolveCitation({ docName: 'KSUM Seed Fund — Demo Summary', page: 99 }, [source()])).toBeNull();
  });

  it('does not confuse two different documents', () => {
    expect(namesMatch('Kerala Startup Policy', 'KSUM Innovation Grant')).toBe(false);
  });
});

describe('stripUnresolvedCitations', () => {
  it('removes only the markers that do not map to a retrieved chunk', () => {
    const text = 'Eligible startups get ₹25 lakh [KSUM Seed Fund — Demo Summary, p. 3]. Invented [Ghost Doc, p. 9].';
    const result = stripUnresolvedCitations(text, [source()]);
    expect(result.removed).toBe(1);
    expect(result.text).not.toContain('Ghost Doc');
    expect(result.text).toContain('p. 3');
  });
});

describe('removeClaimSentence', () => {
  it('removes the sentence that matches an unsupported claim', () => {
    const answer =
      'The maximum grant is ₹25 lakh [KSUM Seed Fund — Demo Summary, p. 3]. Applicants must be over 21 years old [KSUM Seed Fund — Demo Summary, p. 3].';
    const result = removeClaimSentence(answer, 'Applicants must be over 21 years old.');
    expect(result.removed).toBe(true);
    expect(result.answer).not.toContain('over 21');
    expect(result.answer).toContain('25 lakh');
  });

  it('reports when the claim cannot be located in the answer', () => {
    const result = removeClaimSentence('A short answer about funding.', 'Completely unrelated statement about taxes.');
    expect(result.removed).toBe(false);
  });
});

describe('claimsFromAnswer', () => {
  it('keeps a citation intact at "p. 3" and maps it to its source', () => {
    const answer =
      'The maximum grant is ₹25 lakh, released in three tranches [KSUM Seed Fund — Demo Summary, p. 3].';
    const claims = claimsFromAnswer(answer, [source()]);
    expect(claims).toHaveLength(1);
    expect(claims[0]?.sourceIds).toEqual(['S1']);
  });

  it('ignores a sentence whose citation does not resolve', () => {
    expect(claimsFromAnswer('DWARF planets number five [Ghost Doc, p. 9].', [source()])).toHaveLength(0);
  });
});

describe('stripUncitedSentences', () => {
  it('removes a factual sentence with no citation and keeps the cited one', () => {
    const result = stripUncitedSentences(
      'The maximum grant is ₹25 lakh [KSUM Seed Fund — Demo Summary, p. 3]. Startups must also be registered in Kerala.',
    );
    expect(result.removed).toBe(1);
    expect(result.text).toContain('25 lakh');
    expect(result.text).not.toContain('registered in Kerala');
  });

  it('leaves a heading alone', () => {
    expect(stripUncitedSentences('Eligibility').removed).toBe(0);
  });
});

describe('buildCitations', () => {
  it('deduplicates by document and page and preserves cited pages', () => {
    const citations = buildCitations({
      answer: 'Fact one [KSUM Seed Fund — Demo Summary, p. 3]. Fact two [KSUM Seed Fund — Demo Summary, p. 3].',
      sources: [source(), source({ chunkId: 2, content: 'Second chunk on the same page.' })],
      claims: [{ text: 'Fact one', sourceIds: ['S1'], supported: true }],
    });

    expect(citations).toHaveLength(1);
    expect(citations[0]?.chunkIds).toEqual([1, 2]);
    expect(citations[0]?.page).toBe(3);
  });

  it('returns no citations when the answer has none', () => {
    expect(buildCitations({ answer: 'No markers here.', sources: [source()], claims: [] })).toHaveLength(0);
  });
});
