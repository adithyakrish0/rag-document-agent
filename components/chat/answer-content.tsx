'use client';

import * as React from 'react';

const INLINE_RE =
  /(\*\*[^*]+\*\*)|(\[\s*([^[\]\n]{2,160}?)\s*,\s*(?:p\.?|pp\.?|page)\s*(\d{1,4})\s*\])/gi;

function inline(
  text: string,
  onCitation: (documentName: string, page: number) => void,
  keyPrefix: string,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = new RegExp(INLINE_RE.source, 'gi');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const raw = match[0];
    if (raw.startsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${index}`}>{raw.slice(2, -2)}</strong>,
      );
    } else {
      const documentName = (match[3] ?? '').trim();
      const page = Number.parseInt(match[4] ?? '0', 10);
      nodes.push(
        <button
          key={`${keyPrefix}-c-${index}`}
          type="button"
          onClick={() => onCitation(documentName, page)}
          className="mx-0.5 inline-flex translate-y-[-1px] items-center gap-1 rounded-md border border-primary/25 bg-primary-muted px-1.5 py-0.5 align-baseline text-[11px] font-medium leading-4 text-accent-foreground transition-colors hover:border-primary/50 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          title={`Open ${documentName}, page ${page}`}
        >
          {documentName.length > 28 ? `${documentName.slice(0, 27)}…` : documentName}
          <span className="text-muted-foreground">p. {page}</span>
        </button>,
      );
    }
    lastIndex = match.index + raw.length;
    index += 1;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

/**
 * Renders the model's answer: paragraphs, flat lists and inline `[Doc, p. N]`
 * markers turned into buttons that open the cited PDF page.
 */
export function AnswerContent({
  text,
  onCitation,
}: {
  text: string;
  onCitation: (documentName: string, page: number) => void;
}) {
  const blocks = React.useMemo(() => text.split(/\n{2,}/).filter((block) => block.trim().length > 0), [text]);

  return (
    <div className="answer-prose">
      {blocks.map((block, blockIndex) => {
        const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
        const isBullet = lines.length > 0 && lines.every((line) => /^[-•*]\s+/.test(line));
        const isOrdered = lines.length > 1 && lines.every((line) => /^\d+[.)]\s+/.test(line));

        if (isBullet) {
          return (
            <ul key={`block-${blockIndex}`}>
              {lines.map((line, lineIndex) => (
                <li key={`line-${lineIndex}`}>
                  {inline(line.replace(/^[-•*]\s+/, ''), onCitation, `${blockIndex}-${lineIndex}`)}
                </li>
              ))}
            </ul>
          );
        }
        if (isOrdered) {
          return (
            <ol key={`block-${blockIndex}`}>
              {lines.map((line, lineIndex) => (
                <li key={`line-${lineIndex}`}>
                  {inline(line.replace(/^\d+[.)]\s+/, ''), onCitation, `${blockIndex}-${lineIndex}`)}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={`block-${blockIndex}`}>
            {inline(block.replace(/\n/g, ' '), onCitation, `${blockIndex}`)}
          </p>
        );
      })}
    </div>
  );
}
