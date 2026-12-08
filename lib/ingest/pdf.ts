import { extractText, getDocumentProxy } from 'unpdf';

import { AppError } from '@/lib/errors';

export type ExtractedPage = {
  page: number;
  text: string;
  /** Whitespace-stripped character count, used to flag scanned pages. */
  charCount: number;
  empty: boolean;
};

export type PdfExtraction = {
  totalPages: number;
  pages: ExtractedPage[];
  emptyPages: number[];
  readablePages: number;
  warning: string | null;
};

/** Below this many visible characters a page is treated as scanned/blank. */
const MIN_PAGE_CHARS = 40;

function sanitize(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[\u00ad]/g, '')
    .trim();
}

function printableRatio(value: string): number {
  if (!value) return 0;
  const printable = value.replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, '');
  return printable.length / value.length;
}

/**
 * Extracts text page by page so citations can always point at a real page.
 * Throws AppError for unreadable/encrypted files instead of returning silence.
 */
export async function extractPdfPages(data: Uint8Array): Promise<PdfExtraction> {
  if (data.byteLength === 0) {
    throw new AppError('The uploaded file is empty.', 422, 'empty_file');
  }

  let totalPages = 0;
  let rawPages: string[] = [];
  try {
    // pdf.js can transfer (detach) the buffer it is given. Hand it a copy so the
    // caller can still upload the original bytes to Storage afterwards.
    const pdf = await getDocumentProxy(new Uint8Array(data));
    totalPages = pdf.numPages;
    const result = await extractText(pdf, { mergePages: false });
    rawPages = Array.isArray(result.text) ? result.text : [String(result.text)];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/password|encrypt/i.test(message)) {
      throw new AppError(
        'This PDF is password-protected. Remove the password and upload it again.',
        422,
        'encrypted_pdf',
      );
    }
    throw new AppError(
      'This PDF could not be read. It may be corrupted or not a real PDF file.',
      422,
      'unreadable_pdf',
    );
  }

  if (totalPages === 0) {
    throw new AppError('This PDF has no pages.', 422, 'empty_pdf');
  }

  const pages: ExtractedPage[] = [];
  for (let index = 0; index < totalPages; index += 1) {
    const text = sanitize(rawPages[index] ?? '');
    const charCount = text.replace(/\s/g, '').length;
    const empty = charCount < MIN_PAGE_CHARS || printableRatio(text) < 0.6;
    pages.push({ page: index + 1, text: empty ? '' : text, charCount, empty });
  }

  const emptyPages = pages.filter((page) => page.empty).map((page) => page.page);
  const readablePages = pages.length - emptyPages.length;

  let warning: string | null = null;
  if (readablePages === 0) {
    warning =
      'No extractable text found on any page. This looks like a scanned document — OCR is not supported, so this file cannot be cited.';
  } else if (emptyPages.length > 0) {
    warning = `No extractable text on ${emptyPages.length} page${emptyPages.length === 1 ? '' : 's'} (${emptyPages
      .slice(0, 8)
      .join(', ')}${emptyPages.length > 8 ? '…' : ''}). These pages are likely scanned images and are excluded from search.`;
  }

  return { totalPages, pages, emptyPages, readablePages, warning };
}
