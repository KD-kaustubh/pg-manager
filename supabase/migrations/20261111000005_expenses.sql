-- What the PG spends, so the owner can see profit and not just rent collected.

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  spent_on date not null default public.today(),
  category text not null check (category in (
    'groceries', 'gas', 'salary', 'electricity_board', 'water', 'internet', 'repairs', 'building_rent', 'other'
  )),
  amount numeric(10, 2) not null check (amount > 0),
  paid_to text,
  note text,
  receipt_path text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.expenses (pg_id, spent_on desc);
alter table public.expenses enable row level security;

create policy "staff manage expenses" on public.expenses
  for all to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());

-- private bucket for receipt photos; the server reads and writes it with the service role key
insert into storage.buckets (id, name, public)
values ('expense-receipts', 'expense-receipts', false)
on conflict (id) do nothing;
