-- Famora — notifications tell only the member they belong to.
-- Who wrote to whom is private: until now every notification sent a signal to
-- the whole family. Each change now sends one empty signal on the private topic
-- `user:{userId}:notifications`, and that member's apps read the list again.

drop trigger if exists famora_broadcast_change on public.notifications;

create or replace function private.famora_notification_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  for uid in select distinct "userId" from changed loop
    perform realtime.send('{}'::jsonb, 'change', 'user:' || uid || ':notifications', true);
  end loop;
  return null;
exception when others then
  -- A missed live signal must never fail the user's write.
  return null;
end;
$$;
revoke all on function private.famora_notification_signal() from public;

drop trigger if exists famora_notification_added on public.notifications;
create trigger famora_notification_added after insert on public.notifications
  referencing new table as changed for each statement
  execute function private.famora_notification_signal();
drop trigger if exists famora_notification_changed on public.notifications;
create trigger famora_notification_changed after update on public.notifications
  referencing new table as changed for each statement
  execute function private.famora_notification_signal();
drop trigger if exists famora_notification_removed on public.notifications;
create trigger famora_notification_removed after delete on public.notifications
  referencing old table as changed for each statement
  execute function private.famora_notification_signal();

-- Only its owner may listen. Nobody may publish on it from a client.
drop policy if exists user_notifications_receive on realtime.messages;
create policy user_notifications_receive on realtime.messages for select to authenticated using (
  extension = 'broadcast'
  and realtime.topic() = 'user:' || (select private.famora_auth_uid())::text || ':notifications'
);

-- The server reads and writes mentions; clients get them with each message.
alter table public.message_mentions enable row level security;
revoke all on table public.message_mentions from anon, authenticated;
grant all on table public.message_mentions to service_role;
