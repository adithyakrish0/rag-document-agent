import { z } from 'zod';

import { generateJson } from '@/lib/gemini';
import { AppError } from '@/lib/errors';
import { buildMemoryPrompt } from '@/lib/agent/prompts';
import { getAdminClient } from '@/lib/supabase/admin';
import type { MemoryRow } from '@/lib/supabase/types';
import type { MemoryItem } from '@/lib/types';
import { truncate } from '@/lib/utils';

export const memoryCategories = ['profile', 'preference', 'goal', 'constraint', 'other'] as const;
export type MemoryCategory = (typeof memoryCategories)[number];

export const createMemorySchema = z.object({
  content: z.string().trim().min(3, 'Memory must be at least 3 characters.').max(300),
  category: z.enum(memoryCategories).default('other'),
});

export const updateMemorySchema = z.object({
  content: z.string().trim().min(3).max(300).optional(),
  category: z.enum(memoryCategories).optional(),
});

function mapMemory(row: MemoryRow): MemoryItem {
  const category = (memoryCategories as readonly string[]).includes(row.category)
    ? (row.category as MemoryCategory)
    : 'other';
  return {
    id: row.id,
    content: row.content,
    category,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listMemories(workspaceId: string): Promise<MemoryItem[]> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('memories')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })
    .limit(80);
  if (error) throw new AppError(`Could not load memory: ${error.message}`, 500);
  return (data ?? []).map(mapMemory);
}

export async function createMemory(
  workspaceId: string,
  input: { content: string; category?: MemoryCategory },
): Promise<MemoryItem> {
  const parsed = createMemorySchema.parse(input);
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('memories')
    .insert({ workspace_id: workspaceId, content: parsed.content, category: parsed.category })
    .select('*')
    .single();
  if (error || !data) throw new AppError(`Could not save that memory: ${error?.message}`, 500);
  return mapMemory(data);
}

export async function updateMemory(
  id: string,
  workspaceId: string,
  input: { content?: string; category?: MemoryCategory },
): Promise<MemoryItem> {
  const parsed = updateMemorySchema.parse(input);
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('memories')
    .update({ ...parsed, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('*')
    .maybeSingle();
  if (error) throw new AppError(`Could not update that memory: ${error.message}`, 500);
  if (!data) throw new AppError('Memory not found.', 404, 'not_found');
  return mapMemory(data);
}

export async function deleteMemory(id: string, workspaceId: string): Promise<void> {
  const supabase = getAdminClient();
  const { error } = await supabase
    .from('memories')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId);
  if (error) throw new AppError(`Could not delete that memory: ${error.message}`, 500);
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'what', 'which', 'who', 'how',
  'are', 'was', 'were', 'you', 'your', 'our', 'about', 'into', 'can', 'could', 'should',
  'would', 'will', 'does', 'did', 'not', 'but', 'all', 'any', 'there', 'their', 'them',
]);

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9₹%.\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

/**
 * Memory is only injected when it actually overlaps the question — otherwise it
 * quietly biases every answer. Deterministic, no extra embedding call.
 */
export function selectRelevantMemories(
  question: string,
  memories: MemoryItem[],
  limit = 4,
): MemoryItem[] {
  const questionTokens = new Set(tokens(question));
  if (questionTokens.size === 0 || memories.length === 0) return [];

  const scored = memories.map((memory) => {
    const memoryTokens = new Set(tokens(memory.content));
    let hits = 0;
    for (const token of memoryTokens) if (questionTokens.has(token)) hits += 1;
    const coverage = memoryTokens.size === 0 ? 0 : hits / memoryTokens.size;
    return { memory, score: hits === 0 ? 0 : coverage + Math.min(0.4, hits * 0.1) };
  });

  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.memory);
}

export function memoryBlock(memories: MemoryItem[]): string[] {
  return memories.map((memory) => truncate(memory.content, 240));
}

const FIRST_PERSON_FACT =
  /\b(i am|i'm|i work|we are|we're|we build|we run|we need|we want|we're building|i run|i founded|i lead|my (company|startup|team|role|goal|budget)|our (company|startup|team|product|budget|goal|deadline)|based in|we're based|i'm based)\b/i;

const memorySchema = z.object({
  facts: z
    .array(
      z.object({
        content: z.string().trim().min(3).max(200),
        category: z.enum(memoryCategories).default('other'),
      }),
    )
    .max(3)
    .default([]),
});

const responseSchema = {
  type: 'OBJECT',
  properties: {
    facts: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          content: { type: 'STRING' },
          category: {
            type: 'STRING',
            enum: ['profile', 'preference', 'goal', 'constraint', 'other'],
          },
        },
        required: ['content', 'category'],
      },
    },
  },
  required: ['facts'],
};

const MAX_MEMORIES = 80;

/**
 * Extracts durable first-person facts from a user message. Gated by a cheap
 * regex so ordinary questions never cost a model call.
 */
export async function extractMemoriesFromMessage(
  message: string,
  workspaceId: string,
): Promise<MemoryItem[]> {
  if (!FIRST_PERSON_FACT.test(message) || message.length < 12) return [];

  const existing = await listMemories(workspaceId);
  if (existing.length >= MAX_MEMORIES) return [];

  const known = existing.map((memory) => memory.content.toLowerCase());

  try {
    const result = await generateJson({
      system: 'You extract long-term user facts for a document assistant. Never invent details.',
      prompt: buildMemoryPrompt(message),
      schema: responseSchema,
      validate: (value) => memorySchema.parse(value),
      temperature: 0,
      maxOutputTokens: 400,
      label: 'memory',
    });

    const saved: MemoryItem[] = [];
    for (const fact of result.facts.slice(0, 3)) {
      const content = fact.content.trim().replace(/\s+/g, ' ');
      if (content.length < 3) continue;
      if (known.some((item) => item === content.toLowerCase())) continue;
      known.push(content.toLowerCase());
      saved.push(await createMemory(workspaceId, { content, category: fact.category }));
    }
    return saved;
  } catch (error) {
    // Memory is a nice-to-have; never break the chat over it.
    console.warn('[memory] extraction failed:', error);
    return [];
  }
}
