import { z } from 'zod';

/** A chunk row joined with its document, as used by retrieval + the UI. */
export type SourceChunk = {
  chunkId: number;
  documentId: string;
  documentName: string;
  page: number;
  chunkIndex: number;
  content: string;
  section: string | null;
  vectorScore: number;
  keywordScore: number;
  score: number;
};

export type Claim = {
  text: string;
  sourceIds: string[];
  supported: boolean;
  /** Present when verification rejected the claim. */
  reason?: string;
  citationLabels: string[];
};

export type Citation = {
  documentId: string;
  documentName: string;
  page: number;
  chunkIds: number[];
  passage: string;
};

export type TraceStepName =
  | 'rewrite'
  | 'plan'
  | 'retrieve'
  | 'rerank'
  | 'answer'
  | 'verify'
  | 'memory';

export type TraceStep = {
  step: TraceStepName;
  label: string;
  status: 'running' | 'done' | 'skipped' | 'error';
  detail?: string;
  ms?: number;
};

export type AgentQuery = {
  standalone: string;
  subQuestions: string[];
  rewritten: boolean;
};

export type AssistantPayload = {
  answer: string;
  isRefusal: boolean;
  claims: Claim[];
  citations: Citation[];
  sources: SourceChunk[];
  trace: TraceStep[];
  warnings: string[];
  query: AgentQuery;
  memoriesUsed: string[];
  usage: { model: string; retrievalCount: number; promptChunks: number } | null;
};

export type ChatRole = 'user' | 'assistant';

export type ChatTurn = {
  role: ChatRole;
  content: string;
};

export type StoredMessage = {
  id: string;
  conversationId: string;
  role: ChatRole;
  content: string;
  citations: Citation[];
  sources: SourceChunk[];
  trace: TraceStep[];
  claims: Claim[];
  warnings: string[];
  isRefusal: boolean;
  createdAt: string;
};

export type Conversation = {
  id: string;
  title: string;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
};

export type MemoryItem = {
  id: string;
  content: string;
  category: 'profile' | 'preference' | 'goal' | 'constraint' | 'other';
  createdAt: string;
  updatedAt: string;
};

export type DocumentStatus = 'processing' | 'ready' | 'needs_review' | 'failed';

export type DocumentRecord = {
  id: string;
  name: string;
  pageCount: number;
  readablePageCount: number;
  emptyPages: number[];
  status: DocumentStatus;
  error: string | null;
  chunkCount: number;
  sizeBytes: number;
  isDemo: boolean;
  createdAt: string;
  indexedAt: string | null;
};

export type Suggestion = {
  question: string;
  reason: string;
};

const citationSchema = z.object({
  documentId: z.string(),
  documentName: z.string(),
  page: z.number().int().positive(),
  chunkIds: z.array(z.number().int()).default([]),
  passage: z.string().default(''),
});

const claimSchema = z.object({
  text: z.string(),
  sourceIds: z.array(z.string()).default([]),
  supported: z.boolean().default(true),
  reason: z.string().optional(),
  citationLabels: z.array(z.string()).default([]),
});

const traceSchema = z.object({
  step: z.enum(['rewrite', 'plan', 'retrieve', 'rerank', 'answer', 'verify', 'memory']),
  label: z.string(),
  status: z.enum(['running', 'done', 'skipped', 'error']),
  detail: z.string().optional(),
  ms: z.number().optional(),
});

const sourceSchema = z.object({
  chunkId: z.number().int(),
  documentId: z.string(),
  documentName: z.string(),
  page: z.number().int(),
  chunkIndex: z.number().int(),
  content: z.string(),
  section: z.string().nullable(),
  vectorScore: z.number(),
  keywordScore: z.number(),
  score: z.number(),
});

export const assistantPayloadSchema = z.object({
  answer: z.string(),
  isRefusal: z.boolean(),
  claims: z.array(claimSchema),
  citations: z.array(citationSchema),
  sources: z.array(sourceSchema),
  trace: z.array(traceSchema),
  warnings: z.array(z.string()),
  query: z.object({
    standalone: z.string(),
    subQuestions: z.array(z.string()),
    rewritten: z.boolean(),
  }),
  memoriesUsed: z.array(z.string()),
  usage: z
    .object({
      model: z.string(),
      retrievalCount: z.number().int(),
      promptChunks: z.number().int(),
    })
    .nullable(),
});

/** Wire format for streamed pipeline events. */
export type ChatStreamEvent =
  | { type: 'start'; userMessageId: string; conversationId: string }
  | { type: 'trace'; step: TraceStep }
  | { type: 'sources'; sources: SourceChunk[] }
  | { type: 'delta'; text: string }
  | { type: 'final'; message: StoredMessage; conversation: Conversation | null }
  | { type: 'error'; message: string; code: string };
