-- Recorded on production as 20260908025336_agenda_calendars_rls (applied directly, not from this repo).
-- Copied verbatim from supabase_migrations.schema_migrations so local history matches.

-- Agenda RLS: the calendars/calendar_events/calendar_preferences/
-- calendar_event_participants tables were created directly against this
-- database (not via a migration file in this repo) with RLS left disabled.
-- This migration enables RLS and adds the privacy floor described in the
-- Agenda spec (section 6): a PERSONAL calendar is only ever visible to its owner.
--
-- Scope: only the tables Phase 1 (Day view, read + visibility toggle) reads
-- or writes. calendar_event_reminders / calendar_event_comments /
-- calendar_event_checklist_items / calendar_event_attachments are still
-- RLS-disabled and need their own pass before Phase 5/6 exposes them to any
-- direct (non-Prisma) client.

create or replace function private.famora_current_member_id("pFamilyId" uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select fm.id from public.family_members fm
  where fm."userId" = private.famora_auth_uid()
    and fm."familyId" = "pFamilyId"
    and fm.status = 'ACTIVE';
$$;

create or replace function private.famora_can_see_calendar("pCalendarId" uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.calendars c
    where c.id = "pCalendarId"
      and private.famora_is_active_member(c."familyId")
      and (
        c.kind <> 'PERSONAL'
        or c."ownerId" = private.famora_current_member_id(c."familyId")
      )
  );
$$;

create or replace function private.famora_can_see_calendar_event("pFamilyId" uuid, "pCalendarId" uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select private.famora_is_active_member("pFamilyId")
    and ("pCalendarId" is null or private.famora_can_see_calendar("pCalendarId"));
$$;

alter table public.calendars enable row level security;
alter table public.calendar_preferences enable row level security;
alter table public.calendar_events enable row level security;
alter table public.calendar_event_participants enable row level security;

drop policy if exists "calendars_select" on public.calendars;
create policy "calendars_select" on public.calendars
  for select using (
    private.famora_is_active_member(public.calendars."familyId")
    and (
      public.calendars.kind <> 'PERSONAL'
      or public.calendars."ownerId" = private.famora_current_member_id(public.calendars."familyId")
    )
  );

drop policy if exists "calendars_insert" on public.calendars;
create policy "calendars_insert" on public.calendars
  for insert with check (private.famora_is_active_member(public.calendars."familyId"));

drop policy if exists "calendars_update" on public.calendars;
create policy "calendars_update" on public.calendars
  for update using (
    private.famora_is_active_member(public.calendars."familyId")
    and (
      public.calendars.kind <> 'PERSONAL'
      or public.calendars."ownerId" = private.famora_current_member_id(public.calendars."familyId")
    )
  )
  with check (private.famora_is_active_member(public.calendars."familyId"));

drop policy if exists "calendars_delete" on public.calendars;
create policy "calendars_delete" on public.calendars
  for delete using (
    public.calendars."isSystem" = false
    and (
      public.calendars.kind <> 'PERSONAL'
      or public.calendars."ownerId" = private.famora_current_member_id(public.calendars."familyId")
    )
  );

drop policy if exists "calendar_preferences_all" on public.calendar_preferences;
create policy "calendar_preferences_all" on public.calendar_preferences
  for all using (
    public.calendar_preferences."memberId" = (
      select fm.id from public.family_members fm where fm."userId" = private.famora_auth_uid()
    )
    and private.famora_can_see_calendar(public.calendar_preferences."calendarId")
  )
  with check (
    public.calendar_preferences."memberId" = (
      select fm.id from public.family_members fm where fm."userId" = private.famora_auth_uid()
    )
    and private.famora_can_see_calendar(public.calendar_preferences."calendarId")
  );

drop policy if exists "calendar_events_select" on public.calendar_events;
create policy "calendar_events_select" on public.calendar_events
  for select using (
    private.famora_can_see_calendar_event(public.calendar_events."familyId", public.calendar_events."calendarId")
    and public.calendar_events."deletedAt" is null
  );

drop policy if exists "calendar_events_insert" on public.calendar_events;
create policy "calendar_events_insert" on public.calendar_events
  for insert with check (private.famora_can_see_calendar_event(public.calendar_events."familyId", public.calendar_events."calendarId"));

drop policy if exists "calendar_events_update" on public.calendar_events;
create policy "calendar_events_update" on public.calendar_events
  for update using (private.famora_can_see_calendar_event(public.calendar_events."familyId", public.calendar_events."calendarId"))
  with check (private.famora_can_see_calendar_event(public.calendar_events."familyId", public.calendar_events."calendarId"));

drop policy if exists "calendar_events_delete" on public.calendar_events;
create policy "calendar_events_delete" on public.calendar_events
  for delete using (private.famora_can_see_calendar_event(public.calendar_events."familyId", public.calendar_events."calendarId"));

drop policy if exists "calendar_event_participants_select" on public.calendar_event_participants;
create policy "calendar_event_participants_select" on public.calendar_event_participants
  for select using (
    exists (
      select 1 from public.calendar_events ce
      where ce.id = public.calendar_event_participants."eventId"
        and private.famora_can_see_calendar_event(ce."familyId", ce."calendarId")
    )
  );

drop policy if exists "calendar_event_participants_write" on public.calendar_event_participants;
create policy "calendar_event_participants_write" on public.calendar_event_participants
  for all using (
    exists (
      select 1 from public.calendar_events ce
      where ce.id = public.calendar_event_participants."eventId"
        and private.famora_can_see_calendar_event(ce."familyId", ce."calendarId")
    )
  )
  with check (
    exists (
      select 1 from public.calendar_events ce
      where ce.id = public.calendar_event_participants."eventId"
        and private.famora_can_see_calendar_event(ce."familyId", ce."calendarId")
    )
  );

do $$
begin
  alter publication supabase_realtime add table public.calendars;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.calendar_events;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.calendar_preferences;
exception when duplicate_object then null;
end $$;
