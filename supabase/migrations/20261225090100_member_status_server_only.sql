-- Famora — member status is read and written by the server only. It leaves out
-- members who must not be seen, which a database rule for clients could not do
-- without giving away that someone was left out.
alter table public.member_statuses enable row level security;
revoke all on table public.member_statuses from anon, authenticated;
grant all on table public.member_statuses to service_role;

-- Already closed to clients; stated again now that it records activity.
alter table public.user_devices enable row level security;
revoke all on table public.user_devices from anon, authenticated;
