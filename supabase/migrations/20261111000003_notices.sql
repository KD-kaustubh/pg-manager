-- Notice board, in-app notifications and a log of rent reminders already sent.

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  body text not null default '' check (char_length(body) <= 2000),
  pinned boolean not null default false,
  expires_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.announcements (pg_id, created_at desc);
alter table public.announcements enable row level security;

create policy "members read announcements" on public.announcements
  for select to authenticated using (pg_id = public.app_pg());
create policy "staff write announcements" on public.announcements
  for all to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());

-- One row per person per event. Written only by the server (service role).
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (profile_id, created_at desc);
alter table public.notifications enable row level security;

create policy "read own notifications" on public.notifications
  for select to authenticated using (profile_id = auth.uid());
create policy "mark own notifications read" on public.notifications
  for update to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

-- Each reminder kind is sent at most once per bill. Service role only (no policies).
create table public.reminder_log (
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  kind text not null,
  sent_at timestamptz not null default now(),
  primary key (invoice_id, kind)
);
alter table public.reminder_log enable row level security;

alter publication supabase_realtime add table public.notifications;
