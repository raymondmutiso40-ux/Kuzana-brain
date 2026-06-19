-- Run this once in your Supabase SQL editor
-- Enable the pgvector extension
create extension if not exists vector;

-- Documents table — tracks every ingested file
create table documents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  source_type text not null,  -- 'pdf', 'whatsapp', 'gdoc', 'transcript'
  created_at timestamptz default now()
);

-- Chunks table — stores text chunks + their embeddings
create table chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid references documents(id) on delete cascade,
  document_name text not null,       -- denormalised for fast citation
  chunk_index integer not null,
  content text not null,
  embedding vector(1536),            -- OpenAI text-embedding-3-small dimension
  created_at timestamptz default now()
);

-- Index for fast similarity search
create index on chunks using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

-- Function: semantic search
-- Returns the top k most relevant chunks for a query embedding
create or replace function match_chunks(
  query_embedding vector(1536),
  match_count int default 5
)
returns table (
  id uuid,
  document_name text,
  content text,
  similarity float
)
language sql stable
as $$
  select
    id,
    document_name,
    content,
    1 - (embedding <=> query_embedding) as similarity
  from chunks
  order by embedding <=> query_embedding
  limit match_count;
$$;
