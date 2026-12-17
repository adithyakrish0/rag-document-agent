# Document Agent

A citation-first RAG assistant for PDFs. Ask a question across your documents and get an answer built **only** from retrieved passages, cited to the exact page, then re-checked claim by claim in a second pass. If the documents do not answer the question, it says so.

Built as a portfolio project around a real domain: **Kerala startup grants and policies** (KSUM Seed Fund, Kerala Startup Policy, KSUM Innovation Grant).

> **Demo corpus:** the PDFs in `public/demo` are condensed demo summaries written for this project. Figures are illustrative and clearly labelled as such — they are not official KSUM publications.

---

## Why this is not "another PDF chatbot"

| Most RAG demos | Document Agent |
| --- | --- |
| One embedding lookup, answer whatever is nearby | Rewrite → plan sub-questions → hybrid retrieve per sub-question → merge → rerank |
| Citations are decoration and often invented | Every citation is resolved against a retrieved chunk; unresolved markers are stripped |
| One LLM call, unverified output | A second LLM pass checks each claim against **only its own cited passage** and deletes unsupported sentences |
| Hallucinates when the answer is absent | Canonical refusal: `Not found in the uploaded documents.` plus the closest passages |
| Forgets the conversation | Rolling summary + a long-term memory table the user can inspect and edit |
| Silent failures on scanned PDFs | Per-page extraction; empty/scanned pages are flagged in the UI and never indexed as empty chunks |

---

## Screenshots

| Chat with citation chips | Cited PDF page |
| --- | --- |
| `docs/screenshot-chat.png` | `docs/screenshot-pdf.png` |

| Document library | "How I answered" trace |
| --- | --- |
| `docs/screenshot-documents.png` | `docs/screenshot-trace.png` |

_(Placeholders — add your own captures after the first run.)_

---

## Features

**Ingestion**
- Drag-and-drop, multi-file PDF upload with per-file progress (`XMLHttpRequest`, real upload progress).
- Size (15 MB) and type limits; SHA-256 de-duplication.
- Page-by-page text extraction with `unpdf`; scanned/blank pages are detected (character + printable-ratio heuristics), recorded, and surfaced in the library.
- ~500-token section/paragraph chunks with a small overlap, never crossing a page boundary — so one chunk always has one page number.
- Embeddings in `pgvector` **plus** a Postgres full-text index; document library shows pages, chunks, status and empty pages; delete and re-index per document.

**Retrieval + agent** (`lib/agent`)
1. **Memory** — saved facts that lexically overlap the question, injected as context (never as evidence).
2. **Rewrite** — follow-ups become standalone queries using the rolling history + summary.
3. **Plan** — 1–4 retrieval sub-questions, only for genuinely compound questions. A single-part question skips this step (and its model call) entirely.
4. **Hybrid retrieve** — `hybrid_search` RPC: HNSW cosine + `websearch_to_tsquery`, fused with reciprocal rank fusion; per-sub-question results merged.
5. **Rerank** — deterministic second stage: semantic score + query-term coverage + keyword score + phrase/document-name bonuses, near-duplicate removal, max 2 chunks per page.
6. **Answer** — streamed as plain text from the main model, with inline `[Document, p. N]` citations, so the first words reach the UI while the model is still writing.
7. **Verify** — every cited sentence becomes a claim and all claims are re-checked in **one** batched call, against only their own cited chunk. Unsupported sentences and factual sentences with no citation are removed and listed in the UI.

**Chat UX**
- Streaming (SSE) with a live "how I answered" trace, then the answer.
- Clickable citation chips open a side panel with the **actual PDF page** (`react-pdf`) plus the highlighted passage.
- Collapsible retrieved sources with score breakdown; warnings and removed claims are shown, not hidden.
- Conversation sidebar (create / rename / delete / resume), Markdown export with citations.
- Voice input via the Web Speech API with an editable live transcript and a graceful unsupported state; optional read-aloud for answers.
- Doc-generated starter questions, "Try the demo" seeding, light/dark, mobile layout.

**Safety and quality**
- PDF text is treated as untrusted data; prompts fence it and explicitly refuse in-document instructions.
- Zod on every API input and every LLM output (with one schema-repair retry).
- In-memory per-IP rate limiting, upload limits, service-role keys server-only.
- RLS enabled on every table with **no** permissive policies; the browser never talks to Postgres.

---

## Architecture

```mermaid
flowchart LR
  U[Browser] -->|multipart| UP[/api/documents/]
  U -->|SSE| CH[/api/chat/]
  UP --> EX[unpdf page extraction]
  EX --> CK[chunker]
  CK --> EM[Gemini embeddings]
  EM --> DB[(Supabase Postgres + pgvector)]

  CH --> MEM[memory lookup]
  MEM --> RW[rewrite]
  RW --> PL[plan sub-questions]
  PL --> RT[hybrid_search RPC]
  RT --> RK[deterministic rerank]
  RK --> AN[Gemini answer JSON]
  AN --> VF[Gemini verifier]
  VF --> DB
  CH -->|trace, sources, delta, final| U
U -->|/api/pdf/:id| ST[(Storage signed URL)]
```

**Request path for one question**

```
question ──► memory ──► rewrite (follow-ups only) ──► plan (compound only) ──► retrieve (n queries) ──► rerank (6)
        ──► answer (streamed text) ──► drop unresolved citations ──► drop uncited sentences
        ──► verify (one batched call) ──► remove unsupported sentences ──► final
```

Everything model-facing runs in Node route handlers; the browser sees only JSON/SSE.

### Data model

```
documents (id, name, pages, empty_pages, status, content_hash, public_path/storage_path)
   └── chunks (page, chunk_index, section, content, embedding vector(768), fts tsvector)
conversations (summary, summary_upto)
   └── messages (citations, sources, trace, claims, warnings, is_refusal)
memories (content, category)
```

See `db/migrations/0001_init.sql` for the tables, the `hybrid_search` function, the `document_overview` view and the storage bucket.

---

## Stack

- **Next.js 14** App Router + TypeScript (strict, `noUncheckedIndexedAccess`, no `any`)
- **Tailwind CSS** with shadcn/ui-style components on Radix primitives
- **Supabase** Postgres + pgvector + Storage
- **Gemini** `gemini-2.5-flash` for the answer, `gemini-2.5-flash-lite` for rewrite and plan, and for the claim check with a fall back to `gemini-2.5-flash`, plus `gemini-embedding-001` (768 dims) for embeddings
- `unpdf` for server-side extraction, `react-pdf` for the citation viewer
- Vitest for unit tests, Zod for validation

---

## Quick start

### 1. Install

```bash
npm install
```

### 2. Create the database

Create a Supabase project, then open **SQL Editor** and run the contents of [`db/migrations/0001_init.sql`](db/migrations/0001_init.sql). It enables `vector`/`pg_trgm`, creates the tables, the HNSW + FTS indexes, the `hybrid_search` function, the `document_overview` view, RLS policies, and the private `documents` storage bucket.

### 3. Configure

```bash
cp .env.example .env.local
```

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **Server only.** Bypasses RLS; never expose it |
| `GEMINI_API_KEY` | yes | Google AI Studio; free tier is enough |
| `GEMINI_CHAT_MODEL` | no | default `gemini-2.5-flash` (writes the answer) |
| `GEMINI_FAST_MODEL` | no | default `gemini-2.5-flash-lite` (rewrite and plan; the claim check tries it first and falls back to the chat model) |
| `GEMINI_EMBEDDING_MODEL` | no | default `gemini-embedding-001` |
| `EMBEDDING_DIM` | no | default `768`, must match `vector(n)` |
| `SUPABASE_DOCUMENTS_BUCKET` | no | default `documents` |
| `WORKSPACE_ID` | no | default `demo` (single-workspace) |
| `UPLOAD_MAX_MB` | no | default `15` |
| `RATE_LIMIT_PER_MINUTE` | no | default `20` |

The app renders a friendly setup state instead of crashing when these are missing.

### 4. Demo corpus (recommended)

```bash
npm run demo:pdfs   # generates public/demo/*.pdf (already committed)
npm run seed:demo   # extracts, chunks, embeds and indexes them
```

Or click **Try the demo** in the empty chat state.

### 5. Run

```bash
npm run dev
# http://localhost:3000
```

---

## Using it

1. **Upload** — Documents → drag in PDFs (limit 15 MB each). Watch per-file progress; status becomes `Ready`, `Needs review` (some pages had no text) or `Failed` (with the reason).
2. **Ask** — select a document in the header to scope retrieval, or leave *All documents*.
3. **Inspect** — open *Retrieved sources* and *How I answered*; click any `[Document, p. N]` chip to see that page.
4. **Remember** — tell it something durable ("we are a pre-revenue agri-tech startup in Kochi"); it appears in Memory and is used when relevant. Edit or delete anything there.
5. **Export** — download the conversation as Markdown with citations and removed claims.

---

## Evaluation

```bash
npm run eval              # all 20 cases
npm run eval -- --limit 5  # smoke test
```

`scripts/eval.ts` runs 20 hand-written cases against the demo corpus and checks:

- **answer correctness** — the expected fact appears in the answer,
- **citation accuracy** — at least one citation resolves to the expected document **and page**,
- **refusal** — 4 out-of-scope questions must be refused rather than answered from general knowledge.

It prints a pass-rate table, a per-category breakdown, the failures, and writes `eval-results.json`. Set `EVAL_GAP_MS` to change the pause between cases (default 2.5s, so the free tier does not answer with `429`).

```bash
npm run profile -- "What is the maximum funding under the KSUM Seed Fund?"
```

`scripts/profile-agent.ts` runs one question on the live path and prints the time of every step, so a slow part is visible without guessing.

Run on 2026-12-10 against the seeded demo corpus on the Gemini free tier, before and after the latency work. Times are end-to-end per question, measured by the harness (the gap between cases is not counted).

| | Pass rate | Median | Mean | Slowest |
| --- | --- | --- | --- | --- |
| Before (JSON answer + per-claim check) | 19/20 (95%) | 8.3s | 11.2s | 38.6s |
| After (streamed answer + one batched check) | **20/20 (100%)** | **7.2s** | **7.1s** | **16.5s** |
| After + lite-first claim check with fallback (2026-12-17) | **20/20 (100%)** | **3.8s** | **4.1s** | **9.2s** |

| Category | Expected | Before | After |
| --- | --- | --- | --- |
| Seed Fund | 6/6 | 6/6 | 6/6 |
| Innovation Grant | 4/4 | 4/4 | 4/4 |
| Startup Policy | 4/4 | 3/4 | 4/4 |
| Comparison | 2/2 | 2/2 | 2/2 |
| Out of scope | 4/4 | 4/4 | 4/4 |

Where the time went, measured on the live path before the change: plan 0.6s, retrieve 0.7–1.1s, draft 8.3s, claim check 1.6s, and one 43.5s question where the draft took 15.5s and the check took 21.4s. The draft dominated because it returned a JSON object that repeated every sentence in a `claims[]` array, and the check grew with each claim's full excerpt.

What changed: a single-part question skips the plan call; the answer streams as plain text (no duplicated claim list); claims are read from the cited sentences in that text; the claim check is one batched call with the full cited chunk; the retrieved context is 8 passages of 1,300 characters; and the scratch steps use `gemini-2.5-flash-lite` when its quota allows. Two misses in earlier after-runs were upstream `503`/`429` errors and a verifier fed a 700-character excerpt; the excerpt is now the full chunk, and the final run scored 20/20 with verification active on every case.

> **Free-tier note:** `gemini-2.5-flash-lite` allows 20 requests per day on the free tier. The claim check tries lite first and falls back to `gemini-2.5-flash` on any error, so verification is never skipped when the lite quota runs out. Lite is also used for rewrite and plan, which fall back to a single query when it is unavailable.

On 2026-12-17 the profiler showed both paths on one question: run 1, verify on lite (1.9s, total 4.7s); run 2, lite quota used up, verify fell back to flash (3.5s, total 7.3s). The answer was the same and verified in both runs.

---

## Tests

```bash
npm test        # vitest: chunking + citation parsing/resolution/verification
npm run typecheck
npm run lint
npm run build
```

`tests/chunk.test.ts` covers page-boundary safety, overlap and token budget, index monotonicity, section metadata and blank pages. `tests/citation.test.ts` covers parsing variants, fuzzy name resolution, unresolved-marker stripping, sentence removal and citation dedupe.

---

## Project structure

```
app/
  (app)/                 chat, documents, memory pages + shell layout
  api/chat/              SSE agent endpoint
  api/documents/         upload, list, delete, re-index
  api/conversations/     CRUD + Markdown export
  api/pdf/[id]/          signed URL for the citation viewer
  api/memory/            long-term memory CRUD
  api/suggestions/       starter questions
  api/demo/              idempotent demo seeding
components/
  chat/                  workspace, answer renderer, evidence panel, PDF viewer, composer
  documents/ memory/     library + memory panels
  ui/                    button, dialog, menu, tabs, … (Radix-based)
lib/
  agent/                 rewrite, plan, retrieve, rerank, answer, verify, pipeline, citation
  ingest/                pdf extraction, chunking, ingestion pipeline
  supabase/              typed admin client + storage helpers
db/migrations/           schema, hybrid_search, RLS
scripts/                 demo PDFs, seeding, eval, pdf.js worker
tests/                   vitest suites
```

---

## Design decisions

- **Page-scoped chunks.** Citations point at pages, so chunking never merges pages. This costs a little context quality and makes page numbers always provable.
- **Hybrid retrieval + deterministic rerank.** Vector search alone misses exact scheme names and rupee amounts; keyword search alone misses paraphrase. Reranking is code, not a model call, so it is fast, free and explainable in the trace.
- **Verification is a real gate.** A claim with no citation, or a citation that does not support it, is deleted from the answer and listed as removed. If nothing survives, the answer is withheld entirely.
- **Refusal is a first-class state.** `Not found in the uploaded documents.` is a constant shared by the pipeline, the API and the tests.
- **Single workspace, service role only.** Keeps the demo simple; RLS is enabled with no permissive policies so anon keys read nothing. Multi-tenant auth is the obvious next step.
- **No `any`.** Every DB row, API payload and LLM response is typed; model output is validated with Zod and retried once.

---

## Known limitations

- **Scanned PDFs are not OCR'd.** They are detected and flagged; their pages are excluded from search.
- **Single workspace.** No auth or per-user isolation yet (see RLS notes in the migration).
- **In-memory rate limiting** resets on redeploy and is per-instance; use Redis/Upstash for real traffic.
- **Free-tier latency.** A typical first question makes 2 Gemini calls (streamed answer, claim check), plus one rewrite for a follow-up and one plan call for a compound question. `429`/`5xx` responses are retried twice with backoff; a model whose daily quota is gone fails fast. If a call still fails, the request returns an error rather than a fake "not found" refusal.
- **Verification is model-based**, not a formal entailment check. It catches most unsupported sentences but is not a proof.
- **Deleting a document** keeps old answers' text/citations; the page viewer no longer opens for that document.
- **Embedding dimension is fixed at 768** in the migration. Changing `EMBEDDING_DIM` requires a matching `vector(n)` change and a re-index.

---

## License

MIT — demo content is illustrative and not affiliated with Kerala Startup Mission.
