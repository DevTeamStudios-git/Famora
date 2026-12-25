-- Famora — what members keep in their personal tools is read and written by the
-- server only: it numbers the changes, and a direct write would break the count.
alter table public.tool_records enable row level security;
revoke all on table public.tool_records from anon, authenticated;
grant all on table public.tool_records to service_role;
