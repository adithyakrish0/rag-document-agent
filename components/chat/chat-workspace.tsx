'use client';

import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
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
import { Badge, Card, CardContent, Skeleton } from '@/components/ui/card';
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
import { cn, pluralize } from '@/lib/utils';

type StreamState = {
  trace: TraceStep[];
  sources: SourceChunk[];
  text: string;
};

const CITATION_MARKER = /\[\s*[^[\]\n]{2,160}?,\s*(?:p\.?|pp\.?|page)\s*\d{1,4}\s*\]/gi;

function plainText(answer: string): string {
  return answer.replace(CITATION_MARKER, '').replace(/\s{2,}/g, ' ').trim();
}

function MessageBubble({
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
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-[14px] leading-6 text-primary-foreground shadow-sm">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary-muted text-accent-foreground">
        <Sparkles className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="rounded-2xl rounded-tl-md border border-border bg-card px-4 py-3 shadow-sm">
          {message.isRefusal ? (
            <div className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-500" />
              <p className="text-[14px] font-medium leading-6">{message.content}</p>
            </div>
          ) : (
            <AnswerContent
              text={message.content}
              onCitation={(documentName, page) => onCitation(message.sources, documentName, page)}
            />
          )}

          {message.isRefusal && message.sources.length > 0 ? (
            <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
              The closest passages I found are listed below — none of them contain the answer.
            </p>
          ) : null}

          <EvidencePanel
            sources={message.sources}
            trace={message.trace}
            warnings={message.warnings}
            claims={message.claims}
            onOpenSource={onOpenSource}
          />
        </div>

        <div className="mt-1.5 flex items-center gap-1 text-muted-foreground">
          <Button variant="ghost" size="icon-sm" onClick={copy} aria-label="Copy answer">
            {copied ? <Check className="text-emerald-600 dark:text-emerald-400" /> : <Copy />}
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={speak} aria-label="Read the answer aloud">
            <Volume2 />
          </Button>
          {message.citations.length > 0 ? (
            <span className="text-[11px]">
              {message.citations.length} cited {pluralize(message.citations.length, 'page')}
            </span>
          ) : null}
          <span className="ml-auto text-[10.5px] tabular-nums">
            {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      </div>
    </div>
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
        throw new Error(data.error ?? 'The assistant could not answer. Please try again.');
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
      if (!response.ok) throw new Error(data.error ?? data.errors?.[0] ?? 'Could not seed the demo.');
      if (data.errors && data.errors.length > 0) {
        toast.warning(`Seeded with warnings: ${data.errors[0]}`);
      } else {
        toast.success('Demo documents are ready — try one of the questions.');
      }
      await Promise.all([loadDocuments(), loadSuggestions()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not seed the demo.');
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
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4 sm:px-6">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold">Chat</h1>
          <p className="hidden truncate text-[11px] text-muted-foreground sm:block">
            {autoSeeding
              ? 'Loading the demo corpus…'
              : documentsLoaded
                ? `${readyDocuments.length} ${pluralize(readyDocuments.length, 'document')} indexed · answers cite the exact page`
                : 'Loading documents…'}
          </p>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5">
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
            <Button asChild variant="ghost" size="sm">
              <a href={`/api/conversations/${conversationId}/export`} download aria-label="Export conversation">
                <Download className="size-3.5" />
                <span className="hidden sm:inline">Export</span>
              </a>
            </Button>
          ) : null}
        </div>
      </header>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
          {setupRequired ? (
            <div className="mb-5">
              <SetupNotice missing={missing} />
            </div>
          ) : null}

          {loading ? (
            <div className="space-y-6">
              <Skeleton className="ml-auto h-16 w-2/3" />
              <Skeleton className="h-40 w-full" />
              <Skeleton className="ml-auto h-12 w-1/2" />
            </div>
          ) : messages.length === 0 && !stream ? (
            <div className="py-6">
              <div className="mb-8 text-center">
                <span className="mx-auto mb-4 grid size-11 place-items-center rounded-xl bg-primary-muted text-accent-foreground">
                  <Sparkles className="size-5" />
                </span>
                <h2 className="text-balance text-2xl font-semibold tracking-tight sm:text-[28px]">
                  Ask across your documents.
                </h2>
                <p className="mx-auto mt-2 max-w-xl text-balance text-[13.5px] leading-6 text-muted-foreground">
                  Every answer is built from retrieved passages, cited to the page, then re-checked claim by claim.
                  If the documents do not answer it, you will be told so.
                </p>
              </div>

              {!documentsLoaded || autoSeeding ? (
                <Card className="mb-5 border-primary/25 bg-primary-muted/40">
                  <CardContent className="flex items-center gap-2.5 p-4 pt-4 text-[12.5px] leading-5 text-muted-foreground">
                    <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
                    {autoSeeding
                      ? 'Loading the demo corpus (3 PDFs) — starter questions work as soon as it is ready.'
                      : 'Loading your documents…'}
                  </CardContent>
                </Card>
              ) : readyDocuments.length === 0 && !setupRequired ? (
                <Card className="mb-5 border-primary/25 bg-primary-muted/40">
                  <CardContent className="flex flex-col items-start gap-3 p-4 pt-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">No documents yet</p>
                      <p className="text-[12.5px] leading-5 text-muted-foreground">
                        Upload PDFs, or load the demo corpus (Kerala startup grants &amp; policies) to try it now.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={startDemo} disabled={seeding}>
                        {seeding ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                        {seeding ? 'Seeding…' : 'Try the demo'}
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link href="/documents">Upload</Link>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              <div className="grid gap-2 sm:grid-cols-2">
                {!suggestionsLoaded && suggestions.length === 0
                  ? [0, 1, 2, 3].map((index) => (
                      <Skeleton key={index} className="h-[74px] w-full rounded-xl" />
                    ))
                  : (suggestions.length > 0
                      ? suggestions
                      : [{ question: 'What can I ask?', reason: 'Upload a document to begin' }]
                    ).map((suggestion) => (
                  <button
                    key={suggestion.question}
                    type="button"
                    disabled={setupRequired || busy || autoSeeding}
                    onClick={() => void send(suggestion.question)}
                    className="group rounded-xl border border-border bg-card p-3.5 text-left transition-all hover:border-primary/40 hover:bg-primary-muted/30 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="flex items-start gap-2">
                      <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" />
                      <span className="text-[13px] font-medium leading-5">{suggestion.question}</span>
                    </span>
                    <span className="mt-1.5 block pl-5 text-[11px] text-muted-foreground">{suggestion.reason}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  onCitation={openCitation}
                  onOpenSource={openSource}
                />
              ))}

              {stream ? (
                <div className="flex gap-3">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary-muted text-accent-foreground">
                    <Loader2 className="size-3.5 animate-spin" />
                  </span>
                  <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-border bg-card px-4 py-3 shadow-sm">
                    {stream.text ? (
                      <p className="whitespace-pre-wrap text-[14px] leading-7">{stream.text}</p>
                    ) : (
                      <p className="text-[13px] text-muted-foreground">Reading your documents…</p>
                    )}

                    <ol className="mt-3 space-y-1.5">
                      {stream.trace.map((step, index) => (
                        <li key={`${step.step}-${index}`} className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
                          <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                          <span className="font-medium text-foreground/80">{step.label}</span>
                          {step.detail ? <span className="truncate">· {step.detail}</span> : null}
                        </li>
                      ))}
                      {stream.sources.length > 0 ? (
                        <li className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
                          <Badge tone="primary">{stream.sources.length} passages</Badge>
                          verifying claims against sources…
                        </li>
                      ) : null}
                    </ol>
                  </div>
                </div>
              ) : null}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {errorNotice ? (
        <div className="mx-auto w-full max-w-3xl px-4 sm:px-6">
          <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1 text-[12.5px] leading-5">
              <p className="font-medium">That answer did not finish</p>
              <p className="text-muted-foreground">{errorNotice}</p>
            </div>
            {lastQuestion ? (
              <Button
                size="sm"
                variant="outline"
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
              aria-label="Dismiss error"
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
            ? 'Add your Supabase and Gemini credentials to start'
            : documents.length === 0
              ? 'Upload a PDF first, or load the demo corpus'
              : 'Ask about your documents…'
        }
      />

      {citation ? <PdfViewer citation={citation} onClose={() => setCitation(null)} /> : null}
    </div>
  );
}
