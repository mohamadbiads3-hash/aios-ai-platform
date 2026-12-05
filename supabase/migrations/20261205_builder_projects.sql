-- AI App Builder: normalized project storage (additive; does not touch
-- app_records or any existing table). Run in the Supabase SQL Editor for
-- the AIOS Original project. Every row is owned by auth.uid() and RLS
-- denies all access to anon/other users.

create table if not exists public.builder_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'مشروع بدون عنوان',
  description text not null default '',
  platform text not null default 'web' check (platform in ('web', 'android')),
  framework text not null default 'vanilla',
  status text not null default 'draft' check (status in ('draft', 'ready', 'published', 'archived')),
  published_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.builder_project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.builder_projects (id) on delete cascade,
  file_path text not null check (char_length(file_path) between 1 and 300),
  content text not null default '',
  updated_at timestamptz not null default now(),
  unique (project_id, file_path)
);

create table if not exists public.builder_project_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.builder_projects (id) on delete cascade,
  version_number integer not null check (version_number >= 1),
  files_snapshot jsonb not null default '[]'::jsonb,
  description text not null default '',
  created_at timestamptz not null default now(),
  unique (project_id, version_number)
);

create table if not exists public.builder_chat_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.builder_projects (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists builder_projects_owner_updated_idx
  on public.builder_projects (user_id, updated_at desc);
create index if not exists builder_project_files_project_idx
  on public.builder_project_files (project_id);
create index if not exists builder_project_versions_project_number_idx
  on public.builder_project_versions (project_id, version_number desc);
create index if not exists builder_chat_messages_project_created_idx
  on public.builder_chat_messages (project_id, created_at);

-- Keep updated_at current on edits.
create or replace function public.set_builder_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists builder_projects_set_updated_at on public.builder_projects;
create trigger builder_projects_set_updated_at
  before update on public.builder_projects
  for each row execute function public.set_builder_updated_at();

drop trigger if exists builder_project_files_set_updated_at on public.builder_project_files;
create trigger builder_project_files_set_updated_at
  before update on public.builder_project_files
  for each row execute function public.set_builder_updated_at();

alter table public.builder_projects enable row level security;
alter table public.builder_project_files enable row level security;
alter table public.builder_project_versions enable row level security;
alter table public.builder_chat_messages enable row level security;

revoke all on public.builder_projects, public.builder_project_files, public.builder_project_versions, public.builder_chat_messages from public, anon;
grant select, insert, update, delete on public.builder_projects, public.builder_project_files, public.builder_project_versions, public.builder_chat_messages to authenticated;

drop policy if exists "Builder projects are private to their owner" on public.builder_projects;
create policy "Builder projects are private to their owner"
  on public.builder_projects for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Builder files follow project ownership" on public.builder_project_files;
create policy "Builder files follow project ownership"
  on public.builder_project_files for all to authenticated
  using (exists (select 1 from public.builder_projects p where p.id = project_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from public.builder_projects p where p.id = project_id and p.user_id = (select auth.uid())));

drop policy if exists "Builder versions follow project ownership" on public.builder_project_versions;
create policy "Builder versions follow project ownership"
  on public.builder_project_versions for all to authenticated
  using (exists (select 1 from public.builder_projects p where p.id = project_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from public.builder_projects p where p.id = project_id and p.user_id = (select auth.uid())));

drop policy if exists "Builder messages follow project ownership" on public.builder_chat_messages;
create policy "Builder messages follow project ownership"
  on public.builder_chat_messages for all to authenticated
  using (exists (select 1 from public.builder_projects p where p.id = project_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from public.builder_projects p where p.id = project_id and p.user_id = (select auth.uid())));
