-- Saved Quizora avatars follow the other Famora Play tables: no direct
-- client access. The server reads and writes them after its own checks
-- (a member only ever reads or saves their own avatar).
alter table public.player_avatars enable row level security;
revoke all on table public.player_avatars from anon, authenticated;
grant all on table public.player_avatars to service_role;
