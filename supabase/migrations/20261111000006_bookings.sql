-- Public listing page, visit requests and token advances that hold a bed.

create type public.booking_status as enum ('new', 'contacted', 'visited', 'token_paid', 'converted', 'cancelled');

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  sharing int not null check (sharing between 1 and 5),
  ac boolean not null,
  bed_id uuid references public.beds (id) on delete set null,   -- the bed being held, once a token is paid
  name text not null check (char_length(name) between 2 and 100),
  phone text not null,
  email text,
  visit_at timestamptz,
  move_in_date date,
  message text check (message is null or char_length(message) <= 500),
  status public.booking_status not null default 'new',
  token_amount numeric(10, 2) not null default 0,
  token_paid_at timestamptz,
  held_until date,
  tenant_id uuid references public.tenants (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.bookings (pg_id, status, created_at desc);
create index on public.bookings (phone, created_at desc);
alter table public.bookings enable row level security;

-- Visitors never touch this table directly: the server inserts for them.
create policy "staff read bookings" on public.bookings
  for select to authenticated using (public.is_staff() and pg_id = public.app_pg());
create policy "staff update bookings" on public.bookings
  for update to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());

-- a payment is now for a rent bill or for a booking token, never both
alter table public.payments
  alter column invoice_id drop not null,
  add column booking_id uuid references public.bookings (id) on delete cascade,
  add constraint payments_one_target check ((invoice_id is null) <> (booking_id is null));
create index on public.payments (booking_id);

drop policy "tenant reads own, staff reads pg" on public.payments;
create policy "tenant reads own, staff reads pg" on public.payments
  for select to authenticated
  using (
    exists (
      select 1 from public.invoices i
       where i.id = invoice_id
         and (i.tenant_id = public.app_tenant_id() or (public.is_staff() and i.pg_id = public.app_pg()))
    )
    or exists (
      select 1 from public.bookings b
       where b.id = booking_id and public.is_staff() and b.pg_id = public.app_pg()
    )
  );

-- A bed is held while a paid token on it has not run out.
create function public.bed_is_held(p_bed uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.bookings
     where bed_id = p_bed and status = 'token_paid' and held_until >= public.today()
  )
$$;

-- First free, unheld bed of a room type (lowest room number first).
create function public.free_bed_of_type(p_pg uuid, p_sharing int, p_ac boolean) returns uuid
language sql stable security definer set search_path = public as $$
  select b.id
    from public.beds b
    join public.rooms r on r.id = b.room_id
   where r.pg_id = p_pg and r.sharing = p_sharing and r.ac = p_ac
     and b.tenant_id is null and not public.bed_is_held(b.id)
   order by r.number, b.label
   limit 1
$$;
revoke execute on function public.free_bed_of_type(uuid, int, boolean) from public, anon, authenticated;

-- Everything the public page shows, and nothing else: no tenant names, phones or bills.
create function public.public_listing(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id,
    'name', p.name,
    'address', p.address,
    'city', p.city,
    'phone', p.phone,
    'gender', p.gender,
    'description', p.description,
    'amenities', p.amenities,
    'photos', p.photos,
    'deposit_amount', p.deposit_amount,
    'maintenance_fee', p.maintenance_fee,
    'notice_days', p.notice_days,
    'token_amount', p.token_amount,
    'types', coalesce((
      select jsonb_agg(t order by t.sharing, t.ac)
        from (
          select r.sharing,
                 r.ac,
                 (select rc.monthly_rent from public.rate_card rc
                   where rc.pg_id = p.id and rc.sharing = r.sharing and rc.ac = r.ac) as monthly_rent,
                 count(b.id) as total_beds,
                 count(b.id) filter (where b.tenant_id is null and not public.bed_is_held(b.id)) as vacant_now,
                 min(tn.last_day + 1) filter (where tn.last_day is not null and tn.last_day >= public.today()) as next_free
            from public.rooms r
            join public.beds b on b.room_id = r.id
            left join public.tenants tn on tn.id = b.tenant_id
           where r.pg_id = p.id
           group by r.sharing, r.ac
        ) t
    ), '[]'::jsonb),
    'menu', coalesce((
      select jsonb_agg(jsonb_build_object(
               'day_of_week', m.day_of_week, 'breakfast', m.breakfast, 'lunch', m.lunch, 'dinner', m.dinner)
             order by m.day_of_week)
        from public.food_menu m where m.pg_id = p.id
    ), '[]'::jsonb)
  )
  from public.pgs p
  where p.slug = p_slug and p.listing_enabled
$$;

revoke execute on function public.public_listing(text) from public;
grant execute on function public.public_listing(text) to anon, authenticated;
revoke execute on function public.bed_is_held(uuid) from public, anon;
grant execute on function public.bed_is_held(uuid) to authenticated;
