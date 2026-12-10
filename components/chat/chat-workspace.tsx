'use client';

import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Volume2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { toast } from 'sonner';

import { AnswerContent } from '@/components/chat/answer-content';
import { Composer } from '@/components/chat/composer';
import { EvidencePanel } from '@/components/chat/evidence-panel';
import { PdfViewer } from '@/components/chat/pdf-viewer';
import { SetupNotice } from '@/components/chat/setup-notice';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/menu';
import { resolveCitation } from '@/lib/agent/citation';
import {
  emitActiveConversation,
  emitConversationsChanged,
} from '@/lib/client/bus';
import type {
  ChatStreamEvent,
  Citation,
  DocumentRecord,
  SourceChunk,
  StoredMessage,
  Suggestion,
  TraceStep,
} from '@/lib/types';
import { pluralize } from '@/lib/utils';

type StreamState = {
  trace: TraceStep[];
  sources: SourceChunk[];
  text: string;
};

const CITATION_MARKER = /\[\s*[^[\]\n]{2,160}?,\s*(?:p\.?|pp\.?|page)\s*\d{1,4}\s*\]/gi;

function plainText(answer: string): string {
  return answer.replace(CITATION_MARKER, '').replace(/\s{2,}/g, ' ').trim();
}

function MessageBlock({
  message,
  onCitation,
  onOpenSource,
}: {
  message: StoredMessage;
  onCitation: (answerSources: SourceChunk[], documentName: string, page: number) => void;
  onOpenSource: (source: SourceChunk) => void;
}) {
  const [copied, setCopied] = React.useState(false);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(plainText(message.content));
      setCopied(true);
      toast.success('Answer copied');
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy to the clipboard.');
    }
  };

  const speak = (): void => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      toast.error('This browser cannot read answers aloud.');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(plainText(message.content));
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  };

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] border-b border-border pb-2 text-right">
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            You asked
          </p>
          <p className="mt-1 font-display text-[18px] leading-7 text-foreground">{message.content}</p>
        </div>
      </div>
    );
  }

  return (
    <article>
      {message.isRefusal ? (
        <div className="border-l-2 border-primary/50 pl-4 sm:pl-5">
          <p className="font-display text-[19px] leading-8 text-foreground">{message.content}</p>
          <p className="mt-1.5 max-w-prose text-[14px] leading-6 text-muted-foreground">
            The question is outside these documents. There is no answer to give from the pages that
            were read.
          </p>
        </div>
      ) : (
        <AnswerContent
          text={message.content}
          onCitation={(documentName, page) => onCitation(message.sources, documentName, page)}
        />
      )}

      <EvidencePanel
        sources={message.sources}
        trace={message.trace}
        warnings={message.warnings}
        claims={message.claims}
        onOpenSource={onOpenSource}
      />

      <div className="mt-4 flex items-center gap-1 text-muted-foreground">
        <Button variant="ghost" size="icon-sm" onClick={copy} aria-label="Copy answer">
          {copied ? <Check className="text-success" /> : <Copy />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={speak} aria-label="Read the answer aloud">
          <Volume2 />
        </Button>
        {message.citations.length > 0 ? (
          <span className="ml-1 text-[11.5px]">
            {message.citations.length} cited {pluralize(message.citations.length, 'page')}
          </span>
        ) : null}
        <span className="ml-auto text-[11px] tabular-nums">
          {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
    </article>
  );
}

function KnowledgeList({ documents }: { documents: DocumentRecord[] }) {
  const pages = documents.reduce((sum, document) => sum + document.pageCount, 0);
  return (
    <section className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
          What it has read
        </h2>
        <span className="text-[11.5px] tabular-nums text-muted-foreground">
          {documents.length} {pluralize(documents.length, 'document')} · {pages}{' '}
          {pluralize(pages, 'page')}
        </span>
      </div>
      <ul className="mt-2 border-t border-border/70">
        {documents.slice(0, 4).map((document) => (
          <li
            key={document.id}
            className="flex items-baseline gap-3 border-b border-border/70 py-2"
          >
            <FileText className="size-3.5 shrink-0 translate-y-0.5 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[14px] text-foreground">{document.name}</span>
            {document.isDemo ? (
              <span className="hidden shrink-0 text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground sm:block">
                Sample
              </span>
            ) : null}
            <span className="w-14 shrink-0 text-right text-[12.5px] tabular-nums text-muted-foreground">
              {document.pageCount} pp.
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-[12.5px] text-muted-foreground">
        <Link href="/documents" className="underline decoration-border underline-offset-4 hover:decoration-primary">
          Add a PDF
        </Link>{' '}
        and it is searchable in a minute or two.
      </p>
    </section>
  );
}

export function ChatWorkspace({
  initialConversationId,
  setupRequired,
  missing,
}: {
  initialConversationId: string | null;
  setupRequired: boolean;
  missing: string[];
}) {
  const [conversationId, setConversationId] = React.useState<string | null>(initialConversationId);
  const [messages, setMessages] = React.useState<StoredMessage[]>([]);
  const [stream, setStream] = React.useState<StreamState | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [loading, setLoading] = React.useState(Boolean(initialConversationId));
  const [documents, setDocuments] = React.useState<DocumentRecord[]>([]);
  const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
  const [documentsLoaded, setDocumentsLoaded] = React.useState(false);
  const [suggestionsLoaded, setSuggestionsLoaded] = React.useState(false);
  const [autoSeeding, setAutoSeeding] = React.useState(false);
  const [filterDocumentId, setFilterDocumentId] = React.useState<string | null>(null);
  const [citation, setCitation] = React.useState<Citation | null>(null);
  const [seeding, setSeeding] = React.useState(false);
  const [errorNotice, setErrorNotice] = React.useState<string | null>(null);
  const [lastQuestion, setLastQuestion] = React.useState<string | null>(null);
  const bottomRef = React.useRef<HTMLDivElement>(null);

  const loadDocuments = React.useCallback(async () => {
    try {
      const response = await fetch('/api/documents', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as { documents: DocumentRecord[] };
      setDocuments(data.documents);
    } catch {
      /* the header just shows no documents */
    } finally {
      setDocumentsLoaded(true);
    }
  }, []);

  const loadSuggestions = React.useCallback(async () => {
    try {
      const response = await fetch('/api/suggestions', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as { suggestions: Suggestion[] };
      setSuggestions(data.suggestions);
    } catch {
      /* suggestions are optional */
    } finally {
      setSuggestionsLoaded(true);
    }
  }, []);

  React.useEffect(() => {
    void loadDocuments();
    void loadSuggestions();
  }, [loadDocuments, loadSuggestions]);

  // Zero-setup first visit: an empty workspace seeds the bundled demo corpus
  // once per browser session, so a public link never lands on an empty screen.
  const autoSeedStarted = React.useRef(false);
  React.useEffect(() => {
    if (!documentsLoaded || setupRequired || documents.length > 0) return;
    if (typeof window === 'undefined' || autoSeedStarted.current) return;
    if (window.sessionStorage.getItem('demo-autoseed') === '1') return;
    autoSeedStarted.current = true;
    window.sessionStorage.setItem('demo-autoseed', '1');
    setAutoSeeding(true);
    void (async () => {
      try {
        await fetch('/api/demo', { method: 'POST' });
        await Promise.all([loadDocuments(), loadSuggestions()]);
      } catch {
        /* the "Try the demo" button stays available as a manual fallback */
      } finally {
        setAutoSeeding(false);
      }
    })();
  }, [documentsLoaded, documents.length, setupRequired, loadDocuments, loadSuggestions]);

  React.useEffect(() => {
    emitActiveConversation(initialConversationId);
    if (!initialConversationId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/conversations/${initialConversationId}`, { cache: 'no-store' });
        const data = (await response.json().catch(() => ({}))) as {
          messages?: StoredMessage[];
          error?: string;
        };
        if (!response.ok || !data.messages) {
          throw new Error(data.error ?? 'Could not load that conversation.');
        }
        if (!cancelled) {
          setMessages(data.messages);
          setConversationId(initialConversationId);
        }
      } catch (error) {
        if (!cancelled) toast.error(error instanceof Error ? error.message : 'Could not load the conversation.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialConversationId]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, stream?.text, stream?.trace]);

  const openCitation = (answerSources: SourceChunk[], documentName: string, page: number): void => {
    const source = resolveCitation({ docName: documentName, page }, answerSources);
    if (!source) {
      toast.error('That citation does not match a retrieved passage.');
      return;
    }
    setCitation({
      documentId: source.documentId,
      documentName: source.documentName,
      page: source.page,
      chunkIds: [source.chunkId],
      passage: source.content.slice(0, 1800),
    });
  };

  const openSource = (source: SourceChunk): void => {
    setCitation({
      documentId: source.documentId,
      documentName: source.documentName,
      page: source.page,
      chunkIds: [source.chunkId],
      passage: source.content.slice(0, 1800),
    });
  };

  const send = async (text: string): Promise<void> => {
    if (busy || setupRequired) return;
    const question = text.trim();
    if (question.length === 0) return;

    const localMessage: StoredMessage = {
      id: `local-${Date.now()}`,
      conversationId: conversationId ?? '',
      role: 'user',
      content: question,
      citations: [],
      sources: [],
      trace: [],
      claims: [],
      warnings: [],
      isRefusal: false,
      createdAt: new Date().toISOString(),
    };

    setMessages((previous) => [...previous, localMessage]);
    setStream({ trace: [], sources: [], text: '' });
    setBusy(true);
    setErrorNotice(null);
    setLastQuestion(question);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: question,
          conversationId,
          documentIds: filterDocumentId ? [filterDocumentId] : undefined,
        }),
      });

      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'The answer did not arrive. Please try again.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finished = false;

      const handle = (event: ChatStreamEvent): void => {
        if (event.type === 'start') {
          setConversationId(event.conversationId);
          emitActiveConversation(event.conversationId);
          emitConversationsChanged();
          window.history.replaceState(null, '', `/?c=${event.conversationId}`);
        } else if (event.type === 'trace') {
          setStream((previous) =>
            previous ? { ...previous, trace: [...previous.trace, event.step] } : previous,
          );
        } else if (event.type === 'sources') {
          setStream((previous) => (previous ? { ...previous, sources: event.sources } : previous));
        } else if (event.type === 'delta') {
          setStream((previous) => (previous ? { ...previous, text: previous.text + event.text } : previous));
        } else if (event.type === 'final') {
          finished = true;
          setMessages((previous) => [...previous, event.message]);
          setStream(null);
          emitConversationsChanged();
        } else if (event.type === 'error') {
          finished = true;
          setStream(null);
          setErrorNotice(event.message);
        }
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const dataLine = frame
            .split('\n')
            .map((line) => line.trim())
            .find((line) => line.startsWith('data:'));
          if (dataLine) {
            try {
              handle(JSON.parse(dataLine.slice(5).trim()) as ChatStreamEvent);
            } catch {
              /* ignore malformed frames */
            }
          }
          boundary = buffer.indexOf('\n\n');
        }
      }

      if (!finished) {
        setStream(null);
        setErrorNotice('The connection closed before the answer finished. Try again.');
      }
    } catch (error) {
      setStream(null);
      setErrorNotice(error instanceof Error ? error.message : 'Something went wrong.');
    } finally {
      setBusy(false);
      void loadDocuments();
    }
  };

  const startDemo = async (): Promise<void> => {
    setSeeding(true);
    try {
      const response = await fetch('/api/demo', { method: 'POST' });
      const data = (await response.json().catch(() => ({}))) as {
        seeded?: number;
        errors?: string[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? data.errors?.[0] ?? 'Could not load the sample documents.');
      if (data.errors && data.errors.length > 0) {
        toast.warning(`Loaded with one problem: ${data.errors[0]}`);
      } else {
        toast.success('The sample documents are ready.');
      }
      await Promise.all([loadDocuments(), loadSuggestions()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load the sample documents.');
    } finally {
      setSeeding(false);
    }
  };

  const readyDocuments = documents.filter((document) => document.status !== 'failed');
  const filterName = filterDocumentId
    ? readyDocuments.find((document) => document.id === filterDocumentId)?.name ?? 'One document'
    : 'All documents';

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col lg:h-dvh">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/70 px-5 sm:px-8">
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="font-display text-[17px] leading-tight">Ask the documents</h1>
          <p className="hidden truncate text-[12px] text-muted-foreground md:block">
            {autoSeeding
              ? 'Loading the sample documents…'
              : documentsLoaded
                ? `${readyDocuments.length} ${pluralize(readyDocuments.length, 'document')} ready`
                : 'Loading…'}
          </p>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-1.5 text-[12.5px]">
                <FileText className="size-3.5" />
                <span className="max-w-[9rem] truncate">{filterName}</span>
                <ChevronDown className="size-3 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
              <DropdownMenuLabel>Search in</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setFilterDocumentId(null)}>
                All documents
                {filterDocumentId === null ? <Check className="ml-auto text-primary" /> : null}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {readyDocuments.length === 0 ? (
                <DropdownMenuItem disabled>No documents yet</DropdownMenuItem>
              ) : (
                readyDocuments.map((document) => (
                  <DropdownMenuItem
                    key={document.id}
                    onClick={() => setFilterDocumentId(document.id)}
                    className="max-w-[16rem]"
                  >
                    <span className="truncate">{document.name}</span>
                    {filterDocumentId === document.id ? (
                      <Check className="ml-auto shrink-0 text-primary" />
                    ) : null}
                  </DropdownMenuItem>
                ))
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {conversationId ? (
            <Button asChild variant="ghost" size="sm" className="text-[12.5px]">
              <a href={`/api/conversations/${conversationId}/export`} download aria-label="Export conversation">
                <Download className="size-3.5" />
                <span className="hidden sm:inline">Export</span>
              </a>
            </Button>
          ) : null}
        </div>
      </header>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[48rem] px-5 pb-10 pt-7 sm:px-8 sm:pt-9">
          {setupRequired ? (
            <div className="mb-6">
              <SetupNotice missing={missing} />
            </div>
          ) : null}

          {loading ? (
            <div className="space-y-6">
              <Skeleton className="ml-auto h-10 w-1/2" />
              <Skeleton className="h-32 w-full" />
              <Skeleton className="ml-auto h-10 w-1/3" />
            </div>
          ) : messages.length === 0 && !stream ? (
            <div>
              <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                Kerala startup grants
              </p>
              <h2 className="mt-2.5 max-w-[34rem] font-display text-[27px] leading-[1.15] text-foreground sm:text-[32px]">
                A policy assistant for Kerala startup grant documents.
              </h2>
              <p className="mt-3 max-w-[36rem] text-[16px] leading-7 text-muted-foreground">
                Ask about eligibility, amounts or process. The answer comes from the pages below, and
                each claim carries the page number it was taken from.
              </p>

              {!documentsLoaded || autoSeeding ? (
                <p className="mt-8 flex items-center gap-2 text-[13px] text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  {autoSeeding ? 'Loading the sample documents…' : 'Loading your documents…'}
                </p>
              ) : readyDocuments.length === 0 && !setupRequired ? (
                <div className="mt-8 border-y border-border/70 py-5">
                  <p className="text-[14px] text-foreground">No documents yet.</p>
                  <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
                    Upload a PDF, or load the three sample scheme documents to try it.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Button size="sm" onClick={startDemo} disabled={seeding}>
                      {seeding ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                      {seeding ? 'Loading…' : 'Load sample documents'}
                    </Button>
                    <Link
                      href="/documents"
                      className="text-[13px] underline decoration-border underline-offset-4 hover:decoration-primary"
                    >
                      Upload a PDF
                    </Link>
                  </div>
                </div>
              ) : (
                <KnowledgeList documents={readyDocuments} />
              )}

              <section className="mt-7">
                <h2 className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                  Try one
                </h2>
                {!suggestionsLoaded && suggestions.length === 0 ? (
                  <div className="mt-2 space-y-3 border-t border-border/70 pt-3">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-4 w-4/5" />
                  </div>
                ) : (
                  <ul className="mt-2 divide-y divide-border/70 border-y border-border/70">
                    {(suggestions.length > 0
                      ? suggestions
                      : [{ question: 'What can I ask?', reason: '' }]
                    ).map((suggestion) => (
                      <li key={suggestion.question}>
                        <button
                          type="button"
                          disabled={setupRequired || busy || autoSeeding}
                          onClick={() => void send(suggestion.question)}
                          className="group flex w-full items-start gap-4 py-2.5 text-left transition-colors hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <span className="text-[15px] leading-6">{suggestion.question}</span>
                          <ArrowUpRight
                            className="ml-auto mt-1 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
                            aria-hidden
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : (
            <div className="space-y-9 pb-4">
              {messages.map((message) => (
                <MessageBlock
                  key={message.id}
                  message={message}
                  onCitation={openCitation}
                  onOpenSource={openSource}
                />
              ))}

              {stream ? (
                <article className="animate-fade-up">
                  {stream.text ? (
                    <AnswerContent
                      text={stream.text}
                      onCitation={(documentName, page) => openCitation(stream.sources, documentName, page)}
                    />
                  ) : (
                    <p className="flex items-center gap-2 text-[13.5px] text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" />
                      Reading the documents…
                    </p>
                  )}

                  <ol className="mt-4 space-y-1">
                    {stream.trace.map((step, index) => (
                      <li
                        key={`${step.step}-${index}`}
                        className="flex items-baseline gap-2 text-[11.5px] text-muted-foreground"
                      >
                        <span className="size-1 rounded-full bg-primary/60" aria-hidden />
                        <span>{step.label}</span>
                        {step.detail ? <span className="truncate opacity-80">· {step.detail}</span> : null}
                      </li>
                    ))}
                    {stream.sources.length > 0 ? (
                      <li className="flex items-baseline gap-2 text-[11.5px] text-muted-foreground">
                        <span className="size-1 rounded-full bg-primary/60" aria-hidden />
                        {stream.sources.length} passages found, checking each claim
                      </li>
                    ) : null}
                  </ol>
                </article>
              ) : null}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {errorNotice ? (
        <div className="mx-auto w-full max-w-[48rem] px-5 sm:px-8">
          <div className="flex items-start gap-3 border-l-2 border-destructive/70 py-2 pl-3">
            <div className="min-w-0 flex-1 text-[13px] leading-6">
              <p className="font-medium">The answer stopped before it finished.</p>
              <p className="text-muted-foreground">{errorNotice}</p>
            </div>
            {lastQuestion ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setErrorNotice(null);
                  void send(lastQuestion);
                }}
              >
                Try again
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Dismiss"
              onClick={() => setErrorNotice(null)}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}

      <Composer
        onSend={send}
        busy={busy}
        disabled={setupRequired}
        placeholder={
          setupRequired
            ? 'Add your Supabase and Gemini keys to start'
            : documents.length === 0
              ? 'Upload a PDF first, or load the sample documents'
              : 'Ask about eligibility, amounts or process…'
        }
      />

      {citation ? <PdfViewer citation={citation} onClose={() => setCitation(null)} /> : null}
    </div>
  );
}
