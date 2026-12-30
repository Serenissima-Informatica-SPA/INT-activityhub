create table if not exists public.assisted_planning_settings (
  job_no text primary key,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.assisted_planning_settings enable row level security;
revoke all on public.assisted_planning_settings from anon;
grant select, insert, update, delete on public.assisted_planning_settings to authenticated;
create policy assisted_planning_owner on public.assisted_planning_settings
  for all to authenticated
  using (lower(coalesce(auth.jwt()->>'email', '')) = 'giorgia.lotta@serinf.it')
  with check (lower(coalesce(auth.jwt()->>'email', '')) = 'giorgia.lotta@serinf.it');
