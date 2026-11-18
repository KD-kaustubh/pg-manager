-- Room types (AC / non-AC, 1-5 sharing), a price list per PG, and PG-level settings.

-- ---------------------------------------------------------------- rooms
alter table public.rooms add column ac boolean not null default false;
alter table public.rooms drop constraint rooms_sharing_check;
alter table public.rooms add constraint rooms_sharing_check check (sharing between 1 and 5);

-- ---------------------------------------------------------------- pg settings
alter table public.pgs
  add column city text,
  add column phone text,
  add column slug text unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add column listing_enabled boolean not null default false,
  add column gender text not null default 'coed' check (gender in ('men', 'women', 'coed')),
  add column description text,
  add column amenities text[] not null default '{}',
  add column photos text[] not null default '{}',
  add column deposit_amount numeric(10, 2) not null default 5000 check (deposit_amount >= 0),
  add column maintenance_fee numeric(10, 2) not null default 1000 check (maintenance_fee >= 0),
  add column notice_days int not null default 30 check (notice_days between 0 and 90),
  add column due_day int not null default 5 check (due_day between 1 and 28),
  add column token_amount numeric(10, 2) not null default 1000 check (token_amount >= 0),
  add constraint pgs_maintenance_within_deposit check (maintenance_fee <= deposit_amount);

create policy "owner updates own pg" on public.pgs
  for update to authenticated
  using (id = public.app_pg() and public.app_role() = 'owner')
  with check (id = public.app_pg() and public.app_role() = 'owner');

-- ---------------------------------------------------------------- price list
-- Monthly rent per person, food included, for each room type.
create table public.rate_card (
  pg_id uuid not null references public.pgs (id) on delete cascade,
  sharing int not null check (sharing between 1 and 5),
  ac boolean not null,
  monthly_rent numeric(10, 2) not null check (monthly_rent >= 0),
  primary key (pg_id, sharing, ac)
);
alter table public.rate_card enable row level security;

create policy "members read rate card" on public.rate_card
  for select to authenticated using (pg_id = public.app_pg());
create policy "owner writes rate card" on public.rate_card
  for all to authenticated
  using (pg_id = public.app_pg() and public.app_role() = 'owner')
  with check (pg_id = public.app_pg() and public.app_role() = 'owner');

-- ---------------------------------------------------------------- tenants
-- Copies taken at check-in, so later changes to settings or beds don't rewrite history.
alter table public.tenants
  add column maintenance_fee numeric(10, 2) not null default 0 check (maintenance_fee >= 0),
  add column room_id uuid references public.rooms (id) on delete set null;

update public.tenants t
   set room_id = b.room_id
  from public.beds b
 where b.tenant_id = t.id;

create index on public.tenants (room_id);

-- Remember the tenant's room when they are given a bed (kept after they leave).
create function public.set_tenant_room() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tenant_id is not null then
    update public.tenants set room_id = new.room_id where id = new.tenant_id and room_id is distinct from new.room_id;
  end if;
  return null;
end;
$$;

create trigger beds_set_tenant_room
  after insert or update of tenant_id on public.beds
  for each row execute function public.set_tenant_room();

-- ---------------------------------------------------------------- storage
-- Listing photos are public by design (they appear on the public listing page).
insert into storage.buckets (id, name, public)
values ('pg-photos', 'pg-photos', true)
on conflict (id) do nothing;
