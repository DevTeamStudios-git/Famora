-- Famora Play (Quizora) — security foundation
-- =====================================================================
-- Apply after prisma/migrations/20261218120000_famora_play (DDL).
--
-- 1. RLS on every game table, with NO client policies: quizzes, answer keys,
--    scores and identity mappings are only reachable through authenticated,
--    permission-checked server actions (web + mobile bearer API). This is the
--    same deny-by-default pattern documented in docs/architecture.md.
-- 2. Permission registry rows + default role matrix for games.*.
-- 3. The `games` feature flag for existing families (enabled).
-- 4. Private Realtime topic `quiz:{sessionId}`: only ACTIVE members of the
--    session's family who are its host or a registered (not LEFT)
--    participant may receive. Nobody may publish from a client; the server
--    publishes payload-light notifications through private.famora_quiz_notify.
-- 5. Library refresh: `quizzes` joins the existing family activity signal.

-- ---------------------------------------------------------------------------
-- 1. Row-level security — deny direct client access
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'quiz_categories', 'quizzes', 'quiz_questions', 'quiz_question_options',
    'quiz_sessions', 'quiz_session_questions', 'quiz_session_question_options',
    'quiz_participants', 'quiz_answers', 'quiz_answer_selections'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Permissions (mirrors src/lib/authorization/permissions.ts)
-- ---------------------------------------------------------------------------
insert into public.permissions (key, "group", description) values
  ('games.read',     'Games', 'Browse quizzes and game history'),
  ('games.create',   'Games', 'Create and edit your own quizzes'),
  ('games.play',     'Games', 'Join and play live games'),
  ('games.host',     'Games', 'Host live games'),
  ('games.moderate', 'Games', 'Moderate quizzes and live games')
on conflict (key) do update set "group" = excluded."group", description = excluded.description;

with role_sets(role, permissions) as (
  values
    ('MEMBER'::internal_role,
      array['games.read','games.create','games.play','games.host']::text[]),
    ('CO_FAMILY_CHIEF'::internal_role,
      array['games.read','games.create','games.play','games.host','games.moderate']::text[]),
    ('FAMILY_CHIEF'::internal_role,
      array['games.read','games.create','games.play','games.host','games.moderate']::text[]),
    ('HIDDEN_ADMIN'::internal_role,
      array['games.read','games.create','games.play','games.host','games.moderate']::text[])
)
insert into public.role_permissions (id, role, permission)
select gen_random_uuid(), rs.role, p
from role_sets rs
cross join lateral unnest(rs.permissions) as p
on conflict (role, permission) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Feature flag for existing families
-- ---------------------------------------------------------------------------
insert into public.family_features (id, "familyId", key, enabled)
select gen_random_uuid(), f.id, 'games', true
from public.families f
on conflict ("familyId", key) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Private realtime topic quiz:{sessionId}
-- ---------------------------------------------------------------------------
create or replace function private.famora_can_receive_quiz("pSessionId" uuid) returns boolean
 language sql stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1
    from public.quiz_sessions s
    join public.family_members fm
      on fm."familyId" = s."familyId"
     and fm."userId" = private.famora_auth_uid()
     and fm.status = 'ACTIVE'
    where s.id = "pSessionId"
      and (
        s."hostMemberId" = fm.id
        or exists (
          select 1 from public.quiz_participants qp
          where qp."sessionId" = s.id
            and qp."memberId" = fm.id
            and qp.status <> 'LEFT'
        )
      )
  );
$function$;

revoke all on function private.famora_can_receive_quiz(uuid) from public;
grant execute on function private.famora_can_receive_quiz(uuid) to authenticated;

drop policy if exists quiz_session_broadcast_receive on realtime.messages;
create policy quiz_session_broadcast_receive on realtime.messages for select to authenticated using (
  extension = 'broadcast' and case when realtime.topic() ~ '^quiz:[0-9a-fA-F-]{36}$'
    then private.famora_can_receive_quiz(split_part(realtime.topic(), ':', 2)::uuid) else false end
);
-- Intentionally no INSERT policy for quiz:* topics: clients never publish.

-- Server-side publisher. The payload only names the event and the session's
-- state version; clients re-fetch their role-specific projection.
create or replace function private.famora_quiz_notify("pSessionId" uuid, "pEvent" text, "pVersion" integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('event', "pEvent", 'stateVersion', "pVersion"),
    "pEvent",
    'quiz:' || "pSessionId"::text,
    true
  );
exception when others then
  -- A missed live signal must never fail the game write; clients also resync
  -- on reconnect, visibility change and countdown end.
  return;
end;
$$;

revoke all on function private.famora_quiz_notify(uuid, text, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Quiz library refresh via the existing family activity signal
-- ---------------------------------------------------------------------------
drop trigger if exists famora_broadcast_change on public.quizzes;
create trigger famora_broadcast_change after insert or update or delete on public.quizzes
  for each row execute function private.famora_broadcast_change();
