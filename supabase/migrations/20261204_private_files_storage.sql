-- Private file storage for AIOS Original.
-- Objects are scoped to the authenticated user's UUID in the first path segment.
-- The bucket has no project-level file-size/MIME restriction; Supabase plan limits still apply.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('aios-user-files', 'aios-user-files', false, null, null)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = null,
    allowed_mime_types = null;

drop policy if exists "AIOS users read own files" on storage.objects;
drop policy if exists "AIOS users upload own files" on storage.objects;
drop policy if exists "AIOS users update own files" on storage.objects;
drop policy if exists "AIOS users delete own files" on storage.objects;

create policy "AIOS users read own files"
on storage.objects for select to authenticated
using (
  bucket_id = 'aios-user-files'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "AIOS users upload own files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'aios-user-files'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "AIOS users update own files"
on storage.objects for update to authenticated
using (
  bucket_id = 'aios-user-files'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'aios-user-files'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "AIOS users delete own files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'aios-user-files'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);
