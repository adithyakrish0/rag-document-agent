import { z } from 'zod';

import { AppError } from '@/lib/errors';
import { generateText } from '@/lib/gemini';
import { buildSummaryPrompt } from '@/lib/agent/prompts';
import { getAdminClient } from '@/lib/supabase/admin';
import type { ConversationRow, MessageRow } from '@/lib/supabase/types';
import type { ChatRole, ChatTurn, Conversation, StoredMessage } from '@/lib/types';

const citationSchema = z.object({
  documentId: z.string(),
  documentName: z.string(),
  page: z.number().int(),
  chunkIds: z.array(z.number().int()).default([]),
  passage: z.string().default(''),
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

const traceSchema = z.object({
  step: z.enum(['rewrite', 'plan', 'retrieve', 'rerank', 'answer', 'verify', 'memory']),
  label: z.string(),
  status: z.enum(['running', 'done', 'skipped', 'error']),
  detail: z.string().optional(),
  ms: z.number().optional(),
});

const claimSchema = z.object({
  text: z.string(),
  sourceIds: z.array(z.string()).default([]),
  supported: z.boolean().default(true),
  reason: z.string().optional(),
  citationLabels: z.array(z.string()).default([]),
});

/** Parses a JSONB column without trusting its shape (defensive against old rows). */
function parseArray<T>(schema: z.ZodTypeAny, value: unknown): T[] {
  const result = z.array(schema).safeParse(value ?? []);
  return result.success ? (result.data as T[]) : [];
}

export function mapConversation(row: ConversationRow, messageCount?: number): Conversation {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(messageCount === undefined ? {} : { messageCount }),
  };
}

export function mapMessage(row: MessageRow): StoredMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role === 'assistant' ? 'assistant' : 'user',
    content: row.content,
    citations: parseArray(citationSchema, row.citations),
    sources: parseArray(sourceSchema, row.sources),
    trace: parseArray(traceSchema, row.trace),
    claims: parseArray(claimSchema, row.claims),
    warnings: parseArray(z.string(), row.warnings),
    isRefusal: row.is_refusal,
    createdAt: row.created_at,
  };
}

export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

export async function listConversations(workspaceId: string): Promise<Conversation[]> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('conversations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })
    .limit(60);
  if (error) throw new AppError(`Could not load conversations: ${error.message}`, 500);
  return (data ?? []).map((row) => mapConversation(row));
}

export async function getConversation(id: string, workspaceId: string): Promise<Conversation | null> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('conversations')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error) throw new AppError(`Could not load the conversation: ${error.message}`, 500);
  return data ? mapConversation(data) : null;
}

export async function createConversation(workspaceId: string, title?: string): Promise<Conversation> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('conversations')
    .insert({ workspace_id: workspaceId, title: title?.trim() || 'New conversation' })
    .select('*')
    .single();
  if (error || !data) throw new AppError(`Could not create a conversation: ${error?.message}`, 500);
  return mapConversation(data);
}

export async function renameConversation(
  id: string,
  workspaceId: string,
  title: string,
): Promise<Conversation> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('conversations')
    .update({ title: title.trim().slice(0, 120) })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('*')
    .maybeSingle();
  if (error) throw new AppError(`Could not rename the conversation: ${error.message}`, 500);
  if (!data) throw new AppError('Conversation not found.', 404, 'not_found');
  return mapConversation(data);
}

export async function deleteConversation(id: string, workspaceId: string): Promise<void> {
  const supabase = getAdminClient();
  const { error } = await supabase
    .from('conversations')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId);
  if (error) throw new AppError(`Could not delete the conversation: ${error.message}`, 500);
}

export async function getMessages(conversationId: string, workspaceId: string): Promise<StoredMessage[]> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw new AppError(`Could not load messages: ${error.message}`, 500);
  return (data ?? []).map(mapMessage);
}

export type AppendMessageInput = {
  conversationId: string;
  workspaceId: string;
  role: ChatRole;
  content: string;
  citations?: unknown;
  sources?: unknown;
  trace?: unknown;
  claims?: unknown;
  warnings?: unknown;
  isRefusal?: boolean;
};

export async function appendMessage(input: AppendMessageInput): Promise<StoredMessage> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: input.conversationId,
      workspace_id: input.workspaceId,
      role: input.role,
      content: input.content,
      citations: input.citations ?? [],
      sources: input.sources ?? [],
      trace: input.trace ?? [],
      claims: input.claims ?? [],
      warnings: input.warnings ?? [],
      is_refusal: input.isRefusal ?? false,
    })
    .select('*')
    .single();
  if (error || !data) throw new AppError(`Could not save the message: ${error?.message}`, 500);

  await supabase
    .from('conversations')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', input.conversationId)
    .eq('workspace_id', input.workspaceId);

  return mapMessage(data);
}

/** Recent turns for the prompt, oldest first. */
export async function historyForPrompt(
  conversationId: string,
  workspaceId: string,
  limit = 8,
): Promise<ChatTurn[]> {
  const messages = await getMessages(conversationId, workspaceId);
  return messages.slice(-limit).map((message) => ({
    role: message.role,
    content: message.role === 'assistant' ? message.content.slice(0, 1200) : message.content,
  }));
}

const KEEP_RECENT = 6;

/**
 * Rolls older turns into a compact summary once the conversation gets long, so
 * the prompt stays small without losing decisions or entities.
 */
export async function maybeSummarize(conversationId: string, workspaceId: string): Promise<string | null> {
  const supabase = getAdminClient();
  const { data: row, error } = await supabase
    .from('conversations')
    .select('*')
    .eq('id', conversationId)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error || !row) return null;

  const messages = await getMessages(conversationId, workspaceId);
  if (messages.length <= KEEP_RECENT + 6) return row.summary;

  const upto = messages.length - KEEP_RECENT;
  const older = messages.slice(Math.min(row.summary_upto, upto), upto);
  if (older.length < 4) return row.summary;

  const transcript = older
    .map((message) => `${message.role === 'user' ? 'User' : 'Assistant'}: ${message.content.slice(0, 700)}`)
    .join('\n');

  try {
    const summary = await generateText({
      system: 'You compress conversations for later retrieval. No preamble, no markdown headings.',
      prompt: buildSummaryPrompt(transcript),
      temperature: 0.1,
      maxOutputTokens: 320,
    });
    const text = summary.trim().slice(0, 1600);
    if (!text) return row.summary;
    await supabase
      .from('conversations')
      .update({ summary: text, summary_upto: upto })
      .eq('id', conversationId)
      .eq('workspace_id', workspaceId);
    return text;
  } catch (error) {
    console.warn('[conversations] summary failed, keeping raw history:', error);
    return row.summary;
  }
}

/** Export a conversation as Markdown with its citations preserved. */
export function toMarkdown(
  conversation: Conversation,
  messages: StoredMessage[],
  exportedAt = new Date(),
): string {
  const lines: string[] = [
    `# ${conversation.title}`,
    '',
    `_Exported from Document Agent on ${exportedAt.toISOString().slice(0, 10)}_`,
    '',
  ];

  if (conversation.summary) {
    lines.push(`> ${conversation.summary}`, '');
  }

  for (const message of messages) {
    lines.push(message.role === 'user' ? '## You' : '## Document Agent', '', message.content, '');
    if (message.citations.length > 0) {
      lines.push('**Sources**', '');
      for (const citation of message.citations) {
        lines.push(`- ${citation.documentName}, p. ${citation.page}`);
      }
      lines.push('');
    }
    const unsupported = message.claims.filter((claim) => !claim.supported);
    if (unsupported.length > 0) {
      lines.push('**Removed during verification**', '');
      for (const claim of unsupported) lines.push(`- ${claim.text}`);
      lines.push('');
    }
  }

  lines.push('---', '', '_Answers are generated only from the uploaded documents and verified against cited passages._');
  return lines.join('\n');
}
