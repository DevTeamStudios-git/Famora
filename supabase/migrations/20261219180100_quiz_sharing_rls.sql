-- Quiz sharing tables follow the other Famora Play tables: no direct client
-- access. The server reads and writes them after its own permission checks.
do $$
declare
  t text;
begin
  foreach t in array array['quiz_shares', 'quiz_share_members'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;
