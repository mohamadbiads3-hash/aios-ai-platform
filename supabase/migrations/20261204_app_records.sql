-- AIOS private cloud persistence
-- Run this migration in the Supabase SQL Editor for the project's own database.
-- No service-role key is used by the browser.

create table if not exists public.app_records (
  owner_id uuid not null references auth.users (id) on delete cascade,
  collection text not null check (char_length(collection) between 1 and 120),
  record_id text not null check (char_length(record_id) between 1 and 200),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (owner_id, collection, record_id)
);

create index if not exists app_records_owner_collection_updated_idx
  on public.app_records (owner_id, collection, updated_at desc);
create index if not exists app_records_expiry_idx
  on public.app_records (expires_at) where expires_at is not null;

alter table public.app_records enable row level security;
revoke all on table public.app_records from public, anon, authenticated;
grant select, insert, update, delete on table public.app_records to authenticated;

drop policy if exists "Users read their own AIOS records" on public.app_records;
drop policy if exists "Users create their own AIOS records" on public.app_records;
drop policy if exists "Users update their own AIOS records" on public.app_records;
drop policy if exists "Users delete their own AIOS records" on public.app_records;

create policy "Users read their own AIOS records"
  on public.app_records for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "Users create their own AIOS records"
  on public.app_records for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "Users update their own AIOS records"
  on public.app_records for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "Users delete their own AIOS records"
  on public.app_records for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- Supabase Realtime is optional for basic persistence, but enables the live hooks.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'app_records'
     ) then
    alter publication supabase_realtime add table public.app_records;
  end if;
end $$;
