-- Famora — who a host blocked is read and written by the server only.
-- Apply after prisma/migrations/20261226090000_game_names_and_blocks (DDL).
alter table public.game_blocks enable row level security;
revoke all on table public.game_blocks from anon, authenticated;
grant all on table public.game_blocks to service_role;
