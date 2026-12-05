-- Publicly readable assets that the user explicitly chooses to include in a game/app.
-- Private documents and chat attachments remain in a separate private bucket.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('aios-game-assets', 'aios-game-assets', true, null, null)
on conflict (id) do update
set name = excluded.name,
    public = true,
    file_size_limit = null,
    allowed_mime_types = null;

drop policy if exists "AIOS game assets list own files" on storage.objects;
drop policy if exists "AIOS game assets upload own files" on storage.objects;
drop policy if exists "AIOS game assets update own files" on storage.objects;
drop policy if exists "AIOS game assets delete own files" on storage.objects;

create policy "AIOS game assets list own files"
on storage.objects for select to authenticated
using (
  bucket_id = 'aios-game-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "AIOS game assets upload own files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'aios-game-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "AIOS game assets update own files"
on storage.objects for update to authenticated
using (
  bucket_id = 'aios-game-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'aios-game-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "AIOS game assets delete own files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'aios-game-assets'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);
