-- ---------------------------------------------------------------------------
-- Document Agent — initial schema (Supabase / Postgres + pgvector)
--
-- Apply once in the Supabase SQL editor (or `supabase db push`). Everything is
-- scoped by workspace_id because the demo runs single-workspace; add auth and
-- per-user policies before exposing this to real tenants.
-- ---------------------------------------------------------------------------

create extension if not exists vector;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null default 'demo',
  name text not null,
  storage_path text,
  public_path text,
  size_bytes integer not null default 0,
  page_count integer not null default 0,
  readable_page_count integer not null default 0,
  empty_pages integer[] not null default '{}',
  status text not null default 'processing'
    check (status in ('processing', 'ready', 'needs_review', 'failed')),
  error text,
  warning text,
  content_hash text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  indexed_at timestamptz
);

create index if not exists documents_workspace_idx on public.documents (workspace_id, created_at desc);
create unique index if not exists documents_workspace_hash_key
  on public.documents (workspace_id, content_hash)
  where content_hash is not null;

-- ---------------------------------------------------------------------------
-- Chunks (page-scoped, so a citation can always open the exact PDF page)
-- ---------------------------------------------------------------------------
create table if not exists public.chunks (
  id bigserial primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  workspace_id text not null default 'demo',
  page integer not null check (page > 0),
  chunk_index integer not null,
  section text,
  content text not null,
  token_estimate integer not null default 0,
  embedding vector(768),
  fts tsvector generated always as (to_tsvector('english', content)) stored,
  created_at timestamptz not null default now()
);

create index if not exists chunks_document_idx on public.chunks (document_id, page, chunk_index);
create index if not exists chunks_workspace_idx on public.chunks (workspace_id);
create index if not exists chunks_embedding_idx
  on public.chunks using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);
create index if not exists chunks_fts_idx on public.chunks using gin (fts);
create index if not exists chunks_content_trgm_idx on public.chunks using gin (content gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- Conversations + messages
-- ---------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null default 'demo',
  title text not null default 'New conversation',
  summary text,
  summary_upto integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_workspace_idx
  on public.conversations (workspace_id, updated_at desc);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  workspace_id text not null default 'demo',
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  trace jsonb not null default '[]'::jsonb,
  claims jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  is_refusal boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_idx
  on public.messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- Long-term memory (facts the user stated about themselves)
-- ---------------------------------------------------------------------------
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null default 'demo',
  content text not null,
  category text not null default 'other'
    check (category in ('profile', 'preference', 'goal', 'constraint', 'other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists memories_workspace_idx
  on public.memories (workspace_id, updated_at desc);

-- ---------------------------------------------------------------------------
-- Hybrid retrieval: reciprocal rank fusion over vector + full-text search
-- ---------------------------------------------------------------------------
drop function if exists public.hybrid_search(vector, text, uuid[], integer, text);
drop function if exists public.hybrid_search(vector, text, uuid[], int, text);

create or replace function public.hybrid_search(
  query_embedding vector(768),
  query_text text,
  filter_document_ids uuid[] default null,
  match_count integer default 12,
  workspace text default 'demo'
)
returns table (
  chunk_id bigint,
  document_id uuid,
  document_name text,
  page integer,
  chunk_index integer,
  content text,
  section text,
  vector_score double precision,
  keyword_score double precision,
  score double precision
)
language sql
stable
security invoker
set search_path = public
as $$
with vector_hits as (
  select
    c.id,
    row_number() over (order by c.embedding <=> query_embedding) as rank
  from public.chunks c
  where c.workspace_id = workspace
    and c.embedding is not null
    and (filter_document_ids is null or c.document_id = any (filter_document_ids))
  order by c.embedding <=> query_embedding
  limit greatest(match_count * 4, 40)
),
keyword_hits as (
  select
    c.id,
    row_number() over (
      order by ts_rank_cd(c.fts, websearch_to_tsquery('english', nullif(trim(query_text), ''))) desc
    ) as rank
  from public.chunks c
  where c.workspace_id = workspace
    and (filter_document_ids is null or c.document_id = any (filter_document_ids))
    and nullif(trim(query_text), '') is not null
    and c.fts @@ websearch_to_tsquery('english', nullif(trim(query_text), ''))
  order by ts_rank_cd(c.fts, websearch_to_tsquery('english', nullif(trim(query_text), ''))) desc
  limit greatest(match_count * 4, 40)
),
fused as (
  select
    coalesce(v.id, k.id) as id,
    coalesce(1.0 / (60 + v.rank), 0) as vector_rrf,
    coalesce(1.0 / (60 + k.rank), 0) as keyword_rrf
  from vector_hits v
  full outer join keyword_hits k on k.id = v.id
)
select
  c.id as chunk_id,
  c.document_id,
  d.name as document_name,
  c.page,
  c.chunk_index,
  c.content,
  c.section,
  (1 - (c.embedding <=> query_embedding))::double precision as vector_score,
  coalesce(ts_rank_cd(c.fts, websearch_to_tsquery('english', nullif(trim(query_text), ''))), 0)::double precision as keyword_score,
  (f.vector_rrf + f.keyword_rrf)::double precision as score
from fused f
join public.chunks c on c.id = f.id
join public.documents d on d.id = c.document_id
where d.workspace_id = workspace
order by score desc, vector_score desc
limit least(greatest(match_count, 1), 50);
$$;

-- ---------------------------------------------------------------------------
-- Document library view (chunk counts without exposing raw vectors)
-- ---------------------------------------------------------------------------
create or replace view public.document_overview
with (security_invoker = true) as
select
  d.id,
  d.workspace_id,
  d.name,
  d.storage_path,
  d.public_path,
  d.size_bytes,
  d.page_count,
  d.readable_page_count,
  d.empty_pages,
  d.status,
  d.error,
  d.warning,
  d.content_hash,
  d.is_demo,
  d.created_at,
  d.indexed_at,
  coalesce(count(c.id), 0)::bigint as chunk_count
from public.documents d
left join public.chunks c on c.document_id = d.id
group by d.id;

-- ---------------------------------------------------------------------------
-- Row level security: the app talks to Postgres with the service role only.
-- RLS stays on with no permissive policies so the anon/public keys can read
-- nothing, even if they leak into a client bundle.
-- ---------------------------------------------------------------------------
alter table public.documents enable row level security;
alter table public.chunks enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.memories enable row level security;

revoke all on public.document_overview from anon, authenticated;
revoke all on function public.hybrid_search(vector, text, uuid[], integer, text) from anon, authenticated;
grant execute on function public.hybrid_search(vector, text, uuid[], integer, text) to service_role;

-- ---------------------------------------------------------------------------
-- Storage bucket for the source PDFs used by the citation viewer.
-- Creating it here keeps `supabase db reset` self-contained.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 15728640, array['application/pdf'])
on conflict (id) do nothing;
