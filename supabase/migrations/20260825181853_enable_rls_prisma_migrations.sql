-- Recorded on production as 20260825181853_enable_rls_prisma_migrations (applied directly, not from this repo).
-- Copied verbatim from supabase_migrations.schema_migrations so local history matches.

-- public._prisma_migrations had RLS disabled entirely, fully exposed to
-- anon and authenticated via the RLS-aware (PostgREST) client -- flagged by
-- Supabase's own security advisor. This table is Prisma's own migration
-- history bookkeeping; the application never needs to read or write it
-- through the anon/authenticated client, only through Prisma's direct/
-- privileged connection (which bypasses RLS regardless of this setting).
-- Enabling RLS with zero policies is default-deny for anon/authenticated,
-- consistent with how every other table in this app is protected, and
-- doesn't affect Prisma's own tooling.
alter table public._prisma_migrations enable row level security;
