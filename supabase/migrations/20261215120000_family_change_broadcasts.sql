-- Famora — live "something changed" signals for every family workspace.
-- =====================================================================
-- Row-level AFTER triggers publish a tiny Realtime Broadcast on the private
-- topic `family:{familyId}:activity` whenever family content changes. The
-- payload only names the table and operation — never row data — so clients
-- re-fetch through the normal permission-checked server queries. This covers
-- every write path (web server actions, the mobile API, admin tools, SQL).
--
-- Tables written during page *rendering* (read receipts, activity sampling,
-- personal preferences, audit logs) are deliberately excluded: broadcasting
-- them would make each refresh trigger another refresh.

create or replace function private.famora_broadcast_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  fid text := r ->> 'familyId';
begin
  if fid is null and r ? 'conversationId' then
    select c."familyId"::text into fid from public.conversations c where c.id::text = r ->> 'conversationId';
  end if;
  if fid is null and r ? 'messageId' then
    select c."familyId"::text into fid from public.messages m
      join public.conversations c on c.id = m."conversationId" where m.id::text = r ->> 'messageId';
  end if;
  if fid is null and r ? 'eventId' then
    select e."familyId"::text into fid from public.calendar_events e where e.id::text = r ->> 'eventId';
  end if;
  if fid is null and r ? 'notebookId' then
    select n."familyId"::text into fid from public.notebooks n where n.id::text = r ->> 'notebookId';
  end if;
  if fid is null and r ? 'pageId' then
    select n."familyId"::text into fid from public.notebook_pages p
      join public.notebooks n on n.id = p."notebookId" where p.id::text = r ->> 'pageId';
  end if;
  if fid is null and r ? 'pollId' then
    select p."familyId"::text into fid from public.polls p where p.id::text = r ->> 'pollId';
  end if;
  if fid is null and r ? 'taskId' then
    select t."familyId"::text into fid from public.tasks t where t.id::text = r ->> 'taskId';
  end if;
  if fid is null and r ? 'memoryId' then
    select m."familyId"::text into fid from public.memories m where m.id::text = r ->> 'memoryId';
  end if;
  if fid is null and r ? 'recipeId' then
    select x."familyId"::text into fid from public.recipes x where x.id::text = r ->> 'recipeId';
  end if;

  if fid is not null then
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op),
      'change',
      'family:' || fid || ':activity',
      true
    );
  end if;
  return null;
exception when others then
  -- A missed live signal must never fail the user's write.
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'albums', 'announcements', 'announcement_reads',
    'calendar_events', 'calendar_event_attachments', 'calendar_event_checklist_items',
    'calendar_event_comments', 'calendar_event_participants', 'calendar_event_reminders',
    'calendars', 'event_attendees', 'event_categories', 'event_reminders',
    'conversations', 'messages', 'message_attachments', 'message_edits',
    'message_reactions', 'pinned_messages',
    'family_contacts', 'family_features', 'family_grants', 'family_members',
    'family_settings', 'family_whitelist',
    'files', 'folders', 'memories', 'memory_assets', 'memory_comments', 'memory_reactions',
    'notebooks', 'notebook_pages', 'shared_page_grants', 'page_tags',
    'notifications', 'polls', 'poll_options', 'poll_votes',
    'recipes', 'recipe_comments',
    'tasks', 'task_assignments', 'task_comments'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists famora_broadcast_change on public.%I', t);
      execute format(
        'create trigger famora_broadcast_change after insert or update or delete on public.%I
           for each row execute function private.famora_broadcast_change()', t);
    end if;
  end loop;
end $$;

-- Only ACTIVE members of the family may receive its activity signals.
-- Nobody may publish on it from a client (no INSERT policy).
drop policy if exists family_activity_broadcast_receive on realtime.messages;
create policy family_activity_broadcast_receive on realtime.messages for select to authenticated using (
  extension = 'broadcast' and case when realtime.topic() ~ '^family:[0-9a-fA-F-]{36}:activity$'
    then private.famora_is_active_member(split_part(realtime.topic(), ':', 2)::uuid) else false end
);
