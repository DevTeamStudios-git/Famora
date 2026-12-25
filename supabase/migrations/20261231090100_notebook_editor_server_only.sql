-- Famora — folders, comments, pictures and presence of the notebook are read
-- and written through the server only, like the notes themselves.
alter table public.notebook_groups enable row level security;
alter table public.notebook_comments enable row level security;
alter table public.notebook_media enable row level security;
alter table public.notebook_presence enable row level security;
revoke all on table public.notebook_groups, public.notebook_comments, public.notebook_media, public.notebook_presence
  from anon, authenticated;
grant all on table public.notebook_groups, public.notebook_comments, public.notebook_media, public.notebook_presence
  to service_role;
