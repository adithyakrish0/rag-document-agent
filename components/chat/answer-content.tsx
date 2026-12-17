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
          className="relative mx-0.5 inline-flex items-baseline gap-1 whitespace-nowrap rounded border border-border bg-secondary/70 px-1.5 py-[1px] align-baseline text-[12px] font-medium leading-5 tabular-nums text-foreground transition-colors after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] hover:border-primary/60 hover:bg-primary-muted active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          title={`Open ${documentName}, page ${page}`}
        >
          <span className="text-[11.5px] font-normal text-muted-foreground">{documentName}</span>
          <span className="text-primary">· p. {page}</span>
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
 * markers turned into small page tags that open the cited PDF page.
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
