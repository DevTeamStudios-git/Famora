-- Private realtime broadcasts (typing indicators) for DM and group
-- conversations on topic `dm:{conversationId}`. Only active participants
-- of that conversation may join or send.

create or replace function private.famora_is_conversation_participant("pConversationId" uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.conversation_members cm
    join public.family_members fm on fm.id = cm."memberId"
    join public.conversations c on c.id = cm."conversationId"
    where cm."conversationId" = "pConversationId"
      and c.type = 'DM'
      and fm."userId" = private.famora_auth_uid()
      and fm.status = 'ACTIVE'
  );
$$;

revoke all on function private.famora_is_conversation_participant(uuid) from public;
grant execute on function private.famora_is_conversation_participant(uuid) to authenticated;

drop policy if exists dm_broadcast_receive on realtime.messages;
create policy dm_broadcast_receive on realtime.messages
  for select to authenticated
  using (
    extension = 'broadcast'
    and case
      when realtime.topic() ~ '^dm:[0-9a-fA-F-]{36}$'
        then private.famora_is_conversation_participant(split_part(realtime.topic(), ':', 2)::uuid)
      else false
    end
  );

drop policy if exists dm_broadcast_send on realtime.messages;
create policy dm_broadcast_send on realtime.messages
  for insert to authenticated
  with check (
    extension = 'broadcast'
    and case
      when realtime.topic() ~ '^dm:[0-9a-fA-F-]{36}$'
        then private.famora_is_conversation_participant(split_part(realtime.topic(), ':', 2)::uuid)
      else false
    end
  );
