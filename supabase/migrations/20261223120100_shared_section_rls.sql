-- Famora: security for the Shared section (/shared)
-- =====================================================================
-- Apply after prisma/migrations/20261223120000_shared_section (DDL).
--
-- 1. RLS on every table with NO client policies and no client grants. Posts
--    are only reachable through permission- and audience-checked server code.
-- 2. A private `shared` bucket. Clients never touch it directly: the server
--    issues short-lived signed URLs. A restrictive policy keeps it closed even
--    if a broad permissive policy is added to storage.objects later.
-- 3. Permission registry rows and the default role matrix for shared.*.
-- 4. The `shared` feature flag for existing families (enabled).
-- 5. The family "something changed" signal, for whole-family posts only.

-- ---------------------------------------------------------------------------
-- 1. Row-level security: deny direct client access
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'shared_posts', 'shared_post_audience', 'shared_post_versions', 'shared_drafts'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Private bucket (10 MB). Uploads are stored as plain bytes or PDF, so
--    Storage never serves HTML, CSS or JS as a web page. Images are the link
--    previews the server saves.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shared', 'shared', false, 10485760,
  array['application/octet-stream','application/pdf','image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists shared_bucket_server_only on storage.objects;
create policy shared_bucket_server_only on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'shared')
  with check (bucket_id <> 'shared');

-- ---------------------------------------------------------------------------
-- 3. Permissions (mirrors src/lib/authorization/permissions.ts)
-- ---------------------------------------------------------------------------
insert into public.permissions (key, "group", description) values
  ('shared.read',       'Shared', 'View shared posts'),
  ('shared.post',       'Shared', 'Share documents, code files and links'),
  ('shared.delete_any', 'Shared', 'Delete and restore any shared post you can see'),
  ('shared.pin',        'Shared', 'Pin shared posts')
on conflict (key) do update set "group" = excluded."group", description = excluded.description;

with role_sets(role, permissions) as (
  values
    ('MEMBER'::internal_role, array['shared.read','shared.post']::text[]),
    ('CO_FAMILY_CHIEF'::internal_role, array['shared.read','shared.post','shared.delete_any','shared.pin']::text[]),
    ('FAMILY_CHIEF'::internal_role, array['shared.read','shared.post','shared.delete_any','shared.pin']::text[]),
    ('HIDDEN_ADMIN'::internal_role, array['shared.read','shared.post','shared.delete_any','shared.pin']::text[])
)
insert into public.role_permissions (id, role, permission)
select gen_random_uuid(), rs.role, p
from role_sets rs
cross join lateral unnest(rs.permissions) as p
on conflict (role, permission) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Feature flag for existing families
-- ---------------------------------------------------------------------------
insert into public.family_features (id, "familyId", key, enabled)
select gen_random_uuid(), f.id, 'shared', true
from public.families f
on conflict ("familyId", key) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Live refresh. The family topic reaches every member, so a post that is
--    (and was) limited to chosen members sends nothing at all.
-- ---------------------------------------------------------------------------
drop trigger if exists famora_broadcast_insert on public.shared_posts;
create trigger famora_broadcast_insert after insert on public.shared_posts
  for each row when (new.audience = 'FAMILY')
  execute function private.famora_broadcast_change();

drop trigger if exists famora_broadcast_update on public.shared_posts;
create trigger famora_broadcast_update after update on public.shared_posts
  for each row when (old.audience = 'FAMILY' or new.audience = 'FAMILY')
  execute function private.famora_broadcast_change();
