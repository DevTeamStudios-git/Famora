-- Famora — notifications on phones.
-- The outbox and the phones' addresses are for the server only. Every minute
-- the database looks whether something still waits, and only then asks the app
-- to send it. The address of the app and the shared secret come from Vault
-- (`famora_app_url`, `famora_cron_secret`); without them nothing is called.

alter table public.push_outbox enable row level security;
revoke all on table public.push_outbox from anon, authenticated;
grant all on table public.push_outbox to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function private.famora_push_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  app_url text;
  secret text;
begin
  if not exists (select 1 from public.push_outbox where "nextAttemptAt" <= now()) then
    return;
  end if;
  select decrypted_secret into app_url from vault.decrypted_secrets where name = 'famora_app_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'famora_cron_secret';
  if app_url is null or secret is null or app_url not like 'https://%' then
    return;
  end if;
  perform net.http_post(
    url := rtrim(app_url, '/') || '/api/jobs/push',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;
revoke all on function private.famora_push_tick() from public;

select cron.schedule('famora-push', '* * * * *', 'select private.famora_push_tick()');
