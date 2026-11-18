-- PG / hostel management: schema, row level security and billing functions.

create type public.user_role as enum ('owner', 'manager', 'tenant');
create type public.invoice_status as enum ('due', 'paid');
create type public.complaint_status as enum ('open', 'in_progress', 'resolved');
create type public.payment_status as enum ('created', 'captured', 'failed');

-- ---------------------------------------------------------------- tables

create table public.pgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  pg_id uuid not null references public.pgs (id) on delete cascade,
  role public.user_role not null default 'tenant',
  full_name text not null,
  phone text,
  email text,
  created_at timestamptz not null default now()
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  number text not null,
  floor int not null default 0,
  sharing int not null default 2 check (sharing > 0),
  unique (pg_id, number)
);

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  profile_id uuid unique references public.profiles (id) on delete set null,
  full_name text not null,
  phone text,
  email text,
  monthly_rent numeric(10, 2) not null check (monthly_rent >= 0),
  deposit_amount numeric(10, 2) not null default 0 check (deposit_amount >= 0),
  deposit_status text not null default 'pending' check (deposit_status in ('pending', 'held', 'refunded')),
  move_in date not null default current_date,
  move_out date,
  status text not null default 'active' check (status in ('active', 'left')),
  created_at timestamptz not null default now()
);

create table public.beds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  label text not null,
  tenant_id uuid unique references public.tenants (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (room_id, label)
);

create table public.tenant_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  doc_type text not null,
  file_name text not null,
  storage_path text not null,
  uploaded_at timestamptz not null default now()
);

-- month is always the first day of the billing month
create table public.meter_readings (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  prev_reading numeric(12, 2) not null check (prev_reading >= 0),
  curr_reading numeric(12, 2) not null,
  rate_per_unit numeric(8, 2) not null check (rate_per_unit >= 0),
  occupants int not null default 0,
  total_amount numeric(10, 2) not null default 0,
  entered_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (curr_reading >= prev_reading),
  unique (room_id, month)
);

create table public.electricity_charges (
  id uuid primary key default gen_random_uuid(),
  reading_id uuid not null references public.meter_readings (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  units_share numeric(10, 2) not null,
  amount numeric(10, 2) not null,
  unique (reading_id, tenant_id)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  rent_amount numeric(10, 2) not null,
  electricity_amount numeric(10, 2) not null default 0,
  total numeric(10, 2) generated always as (rent_amount + electricity_amount) stored,
  due_date date not null,
  status public.invoice_status not null default 'due',
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, month)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  razorpay_order_id text not null unique,
  razorpay_payment_id text,
  amount numeric(10, 2) not null,
  status public.payment_status not null default 'created',
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  room_id uuid references public.rooms (id) on delete set null,
  category text not null,
  description text not null check (char_length(description) between 3 and 2000),
  status public.complaint_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- day_of_week: 0 = Sunday ... 6 = Saturday
create table public.food_menu (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  day_of_week int not null check (day_of_week between 0 and 6),
  breakfast text not null default '',
  lunch text not null default '',
  dinner text not null default '',
  unique (pg_id, day_of_week)
);

create index on public.profiles (pg_id);
create index on public.rooms (pg_id);
create index on public.beds (room_id);
create index on public.tenants (pg_id);
create index on public.invoices (pg_id, month);
create index on public.complaints (pg_id, status);
create index on public.payments (invoice_id);

-- ---------------------------------------------------------------- helpers
-- security definer so policies can call them without recursing into RLS

create function public.app_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create function public.app_pg() returns uuid
language sql stable security definer set search_path = public as $$
  select pg_id from public.profiles where id = auth.uid()
$$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() in ('owner', 'manager'), false)
$$;

create function public.app_tenant_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.tenants where profile_id = auth.uid() and status = 'active' limit 1
$$;

create function public.app_room_id() returns uuid
language sql stable security definer set search_path = public as $$
  select b.room_id from public.beds b where b.tenant_id = public.app_tenant_id()
$$;

-- ---------------------------------------------------------------- RLS

alter table public.pgs enable row level security;
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.tenants enable row level security;
alter table public.beds enable row level security;
alter table public.tenant_documents enable row level security;
alter table public.meter_readings enable row level security;
alter table public.electricity_charges enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
alter table public.complaints enable row level security;
alter table public.food_menu enable row level security;

create policy "members read own pg" on public.pgs
  for select to authenticated using (id = public.app_pg());

create policy "read self or staff reads pg" on public.profiles
  for select to authenticated
  using (id = auth.uid() or (public.is_staff() and pg_id = public.app_pg()));

create policy "members read rooms" on public.rooms
  for select to authenticated using (pg_id = public.app_pg());
create policy "staff write rooms" on public.rooms
  for all to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());

create policy "members read beds" on public.beds
  for select to authenticated
  using (exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()));
create policy "staff write beds" on public.beds
  for all to authenticated
  using (public.is_staff() and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()))
  with check (public.is_staff() and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()));

create policy "tenant reads self, staff reads pg" on public.tenants
  for select to authenticated
  using (profile_id = auth.uid() or (public.is_staff() and pg_id = public.app_pg()));
create policy "staff write tenants" on public.tenants
  for all to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());

create policy "staff read documents" on public.tenant_documents
  for select to authenticated
  using (public.is_staff() and exists (select 1 from public.tenants t where t.id = tenant_id and t.pg_id = public.app_pg()));

create policy "tenant reads own room, staff reads pg" on public.meter_readings
  for select to authenticated
  using (
    room_id = public.app_room_id()
    or (public.is_staff() and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()))
  );
create policy "staff write readings" on public.meter_readings
  for all to authenticated
  using (public.is_staff() and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()))
  with check (public.is_staff() and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()));

create policy "tenant reads own, staff reads pg" on public.electricity_charges
  for select to authenticated
  using (
    tenant_id = public.app_tenant_id()
    or (public.is_staff() and exists (select 1 from public.tenants t where t.id = tenant_id and t.pg_id = public.app_pg()))
  );

create policy "tenant reads own, staff reads pg" on public.invoices
  for select to authenticated
  using (tenant_id = public.app_tenant_id() or (public.is_staff() and pg_id = public.app_pg()));

create policy "tenant reads own, staff reads pg" on public.payments
  for select to authenticated
  using (exists (
    select 1 from public.invoices i
    where i.id = invoice_id
      and (i.tenant_id = public.app_tenant_id() or (public.is_staff() and i.pg_id = public.app_pg()))
  ));

create policy "tenant reads own, staff reads pg" on public.complaints
  for select to authenticated
  using (tenant_id = public.app_tenant_id() or (public.is_staff() and pg_id = public.app_pg()));
create policy "tenant raises complaint" on public.complaints
  for insert to authenticated
  with check (tenant_id = public.app_tenant_id() and pg_id = public.app_pg() and status = 'open');
create policy "staff update complaints" on public.complaints
  for update to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());

create policy "members read menu" on public.food_menu
  for select to authenticated using (pg_id = public.app_pg());
create policy "staff write menu" on public.food_menu
  for all to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());

-- ---------------------------------------------------------------- billing functions

-- Recompute electricity_amount on unpaid invoices of one pg for one month.
create function public.refresh_invoice_electricity(p_pg uuid, p_month date) returns void
language sql security definer set search_path = public as $$
  update public.invoices i
     set electricity_amount = coalesce((
       select sum(ec.amount)
         from public.electricity_charges ec
         join public.meter_readings mr on mr.id = ec.reading_id
        where ec.tenant_id = i.tenant_id and mr.month = i.month
     ), 0)
   where i.pg_id = p_pg and i.month = p_month and i.status = 'due';
$$;
revoke execute on function public.refresh_invoice_electricity(uuid, date) from public, anon, authenticated;

-- Split one room's meter reading equally among the room's active tenants.
-- Works in paise so the shares always add up to the exact bill:
-- the first (total mod n) tenants pay one extra paisa.
create function public.split_electricity(p_reading_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  r public.meter_readings;
  v_pg uuid;
  v_units numeric;
  v_total_paise bigint;
  v_n int;
begin
  select * into r from public.meter_readings where id = p_reading_id;
  if not found then raise exception 'reading not found'; end if;

  select pg_id into v_pg from public.rooms where id = r.room_id;
  if not public.is_staff() or v_pg is distinct from public.app_pg() then
    raise exception 'not allowed';
  end if;

  v_units := r.curr_reading - r.prev_reading;
  v_total_paise := round(v_units * r.rate_per_unit * 100);

  select count(*) into v_n
    from public.beds b join public.tenants t on t.id = b.tenant_id
   where b.room_id = r.room_id and t.status = 'active';

  delete from public.electricity_charges where reading_id = r.id;

  if v_n > 0 then
    insert into public.electricity_charges (reading_id, tenant_id, units_share, amount)
    select r.id,
           s.tenant_id,
           round(v_units / v_n, 2),
           ((v_total_paise / v_n) + case when s.rn <= (v_total_paise % v_n) then 1 else 0 end) / 100.0
      from (
        select t.id as tenant_id, row_number() over (order by b.label, t.id) as rn
          from public.beds b join public.tenants t on t.id = b.tenant_id
         where b.room_id = r.room_id and t.status = 'active'
      ) s;
  end if;

  update public.meter_readings
     set occupants = v_n, total_amount = v_total_paise / 100.0
   where id = r.id;

  perform public.refresh_invoice_electricity(v_pg, r.month);
  return v_n;
end;
$$;

-- Create this month's invoice for every active tenant. Safe to run again:
-- existing invoices are kept (unique tenant_id + month).
create function public.generate_monthly_invoices(p_month date, p_due_day int default 5) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_pg uuid := public.app_pg();
  v_month date := date_trunc('month', p_month)::date;
  v_count int;
begin
  if not public.is_staff() then raise exception 'not allowed'; end if;

  insert into public.invoices (pg_id, tenant_id, month, rent_amount, due_date)
  select t.pg_id, t.id, v_month, t.monthly_rent, v_month + (greatest(1, least(p_due_day, 28)) - 1)
    from public.tenants t
   where t.pg_id = v_pg and t.status = 'active'
  on conflict (tenant_id, month) do nothing;
  get diagnostics v_count = row_count;

  perform public.refresh_invoice_electricity(v_pg, v_month);
  return v_count;
end;
$$;

revoke execute on function public.split_electricity(uuid) from public, anon;
revoke execute on function public.generate_monthly_invoices(date, int) from public, anon;
grant execute on function public.split_electricity(uuid) to authenticated;
grant execute on function public.generate_monthly_invoices(date, int) to authenticated;

-- keep complaint timestamps honest
create function public.touch_complaint() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if new.status = 'resolved' and old.status <> 'resolved' then
    new.resolved_at := now();
  elsif new.status <> 'resolved' then
    new.resolved_at := null;
  end if;
  return new;
end;
$$;
create trigger complaints_touch before update on public.complaints
  for each row execute function public.touch_complaint();

create function public.touch_bed() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger beds_touch before update on public.beds
  for each row execute function public.touch_bed();

-- ---------------------------------------------------------------- realtime + storage

alter publication supabase_realtime add table public.beds;

-- private bucket; the app reads and writes it only from the server with the service role key
insert into storage.buckets (id, name, public)
values ('tenant-docs', 'tenant-docs', false)
on conflict (id) do nothing;
