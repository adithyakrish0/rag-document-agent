/** Minimal Supabase table typings so all queries are typed without `any`. */

export type DocumentRow = {
  id: string;
  workspace_id: string;
  name: string;
  storage_path: string | null;
  public_path: string | null;
  size_bytes: number;
  page_count: number;
  readable_page_count: number;
  empty_pages: number[];
  status: string;
  error: string | null;
  warning: string | null;
  content_hash: string | null;
  is_demo: boolean;
  created_at: string;
  indexed_at: string | null;
};

export type DocumentOverviewRow = DocumentRow & { chunk_count: number };

export type ChunkRow = {
  id: number;
  document_id: string;
  workspace_id: string;
  page: number;
  chunk_index: number;
  section: string | null;
  content: string;
  token_estimate: number;
  embedding: string | number[] | null;
  created_at: string;
};

export type ConversationRow = {
  id: string;
  workspace_id: string;
  title: string;
  summary: string | null;
  summary_upto: number;
  created_at: string;
  updated_at: string;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  workspace_id: string;
  role: string;
  content: string;
  citations: unknown;
  sources: unknown;
  trace: unknown;
  claims: unknown;
  warnings: unknown;
  is_refusal: boolean;
  created_at: string;
};

export type MemoryRow = {
  id: string;
  workspace_id: string;
  content: string;
  category: string;
  created_at: string;
  updated_at: string;
};

export type HybridSearchRow = {
  chunk_id: number;
  document_id: string;
  document_name: string;
  page: number;
  chunk_index: number;
  content: string;
  section: string | null;
  vector_score: number;
  keyword_score: number;
  score: number;
};

type TableDefinition<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      documents: TableDefinition<
        DocumentRow,
        {
          id?: string;
          workspace_id?: string;
          name: string;
          storage_path?: string | null;
          public_path?: string | null;
          size_bytes?: number;
          page_count?: number;
          readable_page_count?: number;
          empty_pages?: number[];
          status?: string;
          error?: string | null;
          warning?: string | null;
          content_hash?: string | null;
          is_demo?: boolean;
          indexed_at?: string | null;
        },
        Partial<DocumentRow>
      >;
      chunks: TableDefinition<
        ChunkRow,
        {
          document_id: string;
          workspace_id?: string;
          page: number;
          chunk_index: number;
          section?: string | null;
          content: string;
          token_estimate?: number;
          embedding: string | number[];
        },
        Partial<ChunkRow>
      >;
      conversations: TableDefinition<
        ConversationRow,
        {
          id?: string;
          workspace_id?: string;
          title?: string;
          summary?: string | null;
          summary_upto?: number;
          updated_at?: string;
        },
        Partial<ConversationRow>
      >;
      messages: TableDefinition<
        MessageRow,
        {
          id?: string;
          conversation_id: string;
          workspace_id?: string;
          role: string;
          content: string;
          citations?: unknown;
          sources?: unknown;
          trace?: unknown;
          claims?: unknown;
          warnings?: unknown;
          is_refusal?: boolean;
        },
        Partial<MessageRow>
      >;
      memories: TableDefinition<
        MemoryRow,
        {
          id?: string;
          workspace_id?: string;
          content: string;
          category?: string;
        },
        Partial<MemoryRow>
      >;
    };
    Views: {
      document_overview: {
        Row: DocumentOverviewRow;
        Relationships: [];
      };
    };
    Functions: {
      hybrid_search: {
        Args: {
          query_embedding: string;
          query_text: string;
          filter_document_ids: string[] | null;
          match_count: number;
          workspace: string;
        };
        Returns: HybridSearchRow[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
