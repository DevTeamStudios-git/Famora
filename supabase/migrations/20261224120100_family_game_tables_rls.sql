-- Playroom tables — security
-- =====================================================================
-- Apply after prisma/migrations/20261224120000_family_game_tables (DDL).
--
-- 1. RLS on every table, with NO client policies: tables, hands and moves are
--    only reachable through permission-checked server code. `game_states`
--    holds other players' cards and the deck order.
-- 2. Private Realtime topic `game:{tableId}`: ACTIVE members of the family who
--    are seated or invited may receive, and any other ACTIVE member while the
--    table allows spectators. Clients never publish. The payload only says
--    that something changed, so listening reveals nothing about the game.

-- ---------------------------------------------------------------------------
-- 1. Row-level security — deny direct client access
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'game_tables', 'game_seats', 'game_invitations', 'game_moves', 'game_states'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Private realtime topic game:{tableId}
-- ---------------------------------------------------------------------------
create or replace function private.famora_can_receive_game("pTableId" uuid) returns boolean
 language sql stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1
    from public.game_tables g
    join public.family_members fm
      on fm."familyId" = g."familyId"
     and fm."userId" = private.famora_auth_uid()
     and fm.status = 'ACTIVE'
    where g.id = "pTableId"
      and (
        g."allowSpectators"
        or exists (
          select 1 from public.game_seats s
          where s."tableId" = g.id and s."memberId" = fm.id and s.status = 'SEATED'
        )
        or exists (
          select 1 from public.game_invitations i
          where i."tableId" = g.id and i."memberId" = fm.id and i.status = 'PENDING'
        )
      )
  );
$function$;

revoke all on function private.famora_can_receive_game(uuid) from public;
grant execute on function private.famora_can_receive_game(uuid) to authenticated;

drop policy if exists game_table_broadcast_receive on realtime.messages;
create policy game_table_broadcast_receive on realtime.messages for select to authenticated using (
  extension = 'broadcast' and case when realtime.topic() ~ '^game:[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
    then private.famora_can_receive_game(split_part(realtime.topic(), ':', 2)::uuid) else false end
);
-- Intentionally no INSERT policy for game:* topics: clients never publish.

create or replace function private.famora_game_notify("pTableId" uuid, "pVersion" integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('event', 'CHANGED', 'stateVersion', "pVersion"),
    'CHANGED',
    'game:' || "pTableId"::text,
    true
  );
exception when others then
  -- A missed live signal must never fail the move; clients also resync on
  -- reconnect, when they come back to the screen and on a timer.
  return;
end;
$$;

revoke all on function private.famora_game_notify(uuid, integer) from public, anon, authenticated;
