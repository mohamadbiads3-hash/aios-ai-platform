-- Private RAG memory for the Cloud Model Foundry.
-- Additive migration: leaves existing app_records and user data untouched.
-- Embeddings are generated in the user's browser; no service-role key is used.

create extension if not exists vector with schema extensions;

create table if not exists public.aios_foundry_chunks (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  workspace_id text not null check (char_length(workspace_id) between 1 and 120),
  source_id text not null check (char_length(source_id) between 1 and 200),
  chunk_index integer not null check (chunk_index >= 0),
  source_label text not null default '' check (char_length(source_label) <= 240),
  source_url text not null default '' check (char_length(source_url) <= 2048),
  content text not null check (char_length(content) between 1 and 6000),
  embedding_model text not null check (char_length(embedding_model) between 1 and 160),
  embedding extensions.vector(384) not null,
  created_at timestamptz not null default now(),
  unique (owner_id, workspace_id, source_id, chunk_index, embedding_model)
);

create index if not exists aios_foundry_chunks_owner_workspace_model_idx
  on public.aios_foundry_chunks (owner_id, workspace_id, embedding_model);

create index if not exists aios_foundry_chunks_embedding_hnsw_idx
  on public.aios_foundry_chunks using hnsw (embedding extensions.vector_cosine_ops);

alter table public.aios_foundry_chunks enable row level security;
revoke all on table public.aios_foundry_chunks from public, anon, authenticated;
grant select, insert, update, delete on table public.aios_foundry_chunks to authenticated;

drop policy if exists "Foundry users read only their chunks" on public.aios_foundry_chunks;
drop policy if exists "Foundry users insert only their chunks" on public.aios_foundry_chunks;
drop policy if exists "Foundry users update only their chunks" on public.aios_foundry_chunks;
drop policy if exists "Foundry users delete only their chunks" on public.aios_foundry_chunks;

create policy "Foundry users read only their chunks"
  on public.aios_foundry_chunks for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "Foundry users insert only their chunks"
  on public.aios_foundry_chunks for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "Foundry users update only their chunks"
  on public.aios_foundry_chunks for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "Foundry users delete only their chunks"
  on public.aios_foundry_chunks for delete to authenticated
  using ((select auth.uid()) = owner_id);

create or replace function public.search_aios_foundry_chunks(
  query_embedding extensions.vector(384),
  target_workspace text,
  target_model text,
  max_results integer default 5
)
returns table (
  id bigint,
  source_id text,
  chunk_index integer,
  source_label text,
  source_url text,
  content text,
  similarity double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    chunks.id,
    chunks.source_id,
    chunks.chunk_index,
    chunks.source_label,
    chunks.source_url,
    chunks.content,
    (1 - (chunks.embedding OPERATOR(extensions.<=>) query_embedding))::double precision as similarity
  from public.aios_foundry_chunks as chunks
  where chunks.workspace_id = target_workspace
    and chunks.embedding_model = target_model
  order by chunks.embedding OPERATOR(extensions.<=>) query_embedding
  limit greatest(1, least(coalesce(max_results, 5), 20));
$$;

revoke all on function public.search_aios_foundry_chunks(extensions.vector, text, text, integer) from public, anon;
grant execute on function public.search_aios_foundry_chunks(extensions.vector, text, text, integer) to authenticated;

comment on table public.aios_foundry_chunks is
  'Private per-user RAG chunks for AIOS Model Foundry; vectors are generated locally in the browser.';
comment on function public.search_aios_foundry_chunks(extensions.vector, text, text, integer) is
  'Cosine semantic search; SECURITY INVOKER plus table RLS restricts results to the authenticated owner.';
