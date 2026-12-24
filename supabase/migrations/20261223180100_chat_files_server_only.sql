-- Famora: chat files are only reachable through the server
-- =====================================================================
-- DEPLOY THE APP FIRST. Versions before the chat previews upload with the
-- member's own session, which this stops.
--
-- The server checks the conversation and then issues short-lived addresses,
-- so nobody needs direct access to {familyId}/chat/. A restrictive policy
-- keeps the folder closed whatever the permissive policies of the bucket say.
-- Other family files (drive, memories, quizzes) keep their rules.

drop policy if exists family_chat_files_server_only on storage.objects;
create policy family_chat_files_server_only on storage.objects
  as restrictive for all to anon, authenticated
  using (not (bucket_id = 'families' and coalesce((storage.foldername(name))[2], '') = 'chat'))
  with check (not (bucket_id = 'families' and coalesce((storage.foldername(name))[2], '') = 'chat'));

-- Members removed their own unsent uploads with this one; the server does now.
drop policy if exists "family_chat_uploads_delete_own_unfinalized" on storage.objects;

-- Who uploaded what is recorded and checked by the server only.
drop policy if exists chat_staging_owner_insert on public.chat_upload_staging;
drop policy if exists chat_staging_owner_read on public.chat_upload_staging;
drop policy if exists chat_staging_owner_delete on public.chat_upload_staging;
revoke all on table public.chat_upload_staging from anon, authenticated;
