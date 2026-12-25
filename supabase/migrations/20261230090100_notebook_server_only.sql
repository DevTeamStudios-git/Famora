-- Famora — notes are read and written through the server only, which knows each
-- member's role and permissions. No client reads these tables directly.
drop policy if exists "notebook_pages_select_members" on public.notebook_pages;
alter table public.notebook_pages enable row level security;
alter table public.notebook_page_versions enable row level security;
alter table public.shared_page_grants enable row level security;
alter table public.page_tags enable row level security;
revoke all on table public.notebook_pages, public.notebook_page_versions, public.shared_page_grants, public.page_tags
  from anon, authenticated;
grant all on table public.notebook_pages, public.notebook_page_versions, public.shared_page_grants, public.page_tags
  to service_role;
revoke all on function public.notebook_page_next_rev() from public, anon, authenticated;
