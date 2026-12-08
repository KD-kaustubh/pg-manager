-- Demo data for local development (`npx supabase db reset`).
-- Every demo account uses the password: password123
-- The story is set around 10 November 2026.

-- ---------------------------------------------------------------- users
create or replace function pg_temp.make_user(p_id uuid, p_email text) returns void language plpgsql as $$
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', p_email,
    extensions.crypt('password123', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), p_id, p_id::text,
          jsonb_build_object('sub', p_id::text, 'email', p_email, 'email_verified', true),
          'email', now(), now(), now());
end $$;

create or replace function pg_temp.tenant_uid(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

select pg_temp.make_user('00000000-0000-0000-0000-0000000000a1', 'owner@pg.test');
select pg_temp.make_user('00000000-0000-0000-0000-0000000000b1', 'manager@pg.test');
select pg_temp.make_user(pg_temp.tenant_uid(n), 'tenant' || n || '@pg.test') from generate_series(1, 10) n;

-- ---------------------------------------------------------------- pg and settings
insert into public.pgs (
  id, name, address, city, phone, slug, listing_enabled, gender, description, amenities,
  deposit_amount, maintenance_fee, notice_days, due_day, token_amount
) values (
  '11111111-1111-1111-1111-111111111111', 'Sunrise Men''s PG',
  '14, 3rd Cross Street, Vijaya Nagar, Velachery', 'Chennai', '9840012345',
  'sunrise-pg-velachery', true, 'men',
  'Clean, well-run men''s PG five minutes from Velachery MRTS and Phoenix Marketcity. Three home-cooked meals a day are included in every room.',
  array['3 meals a day', 'Wi-Fi', 'Washing machine', 'RO drinking water', 'Power backup', 'Daily housekeeping', 'CCTV', 'Two-wheeler parking'],
  5000, 1000, 30, 5, 1000
);

-- Price per person per month, food included (typical Chennai rates, 2026)
insert into public.rate_card (pg_id, sharing, ac, monthly_rent) values
  ('11111111-1111-1111-1111-111111111111', 1, false, 13000), ('11111111-1111-1111-1111-111111111111', 1, true, 16500),
  ('11111111-1111-1111-1111-111111111111', 2, false,  9000), ('11111111-1111-1111-1111-111111111111', 2, true, 11000),
  ('11111111-1111-1111-1111-111111111111', 3, false,  7800), ('11111111-1111-1111-1111-111111111111', 3, true,  9500),
  ('11111111-1111-1111-1111-111111111111', 4, false,  7000), ('11111111-1111-1111-1111-111111111111', 4, true,  8500),
  ('11111111-1111-1111-1111-111111111111', 5, false,  6200), ('11111111-1111-1111-1111-111111111111', 5, true,  7500)
on conflict (pg_id, sharing, ac) do update set monthly_rent = excluded.monthly_rent;

insert into public.profiles (id, pg_id, role, full_name, phone, email) values
  ('00000000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111', 'owner',   'Rakesh Sharma', '9840012345', 'owner@pg.test'),
  ('00000000-0000-0000-0000-0000000000b1', '11111111-1111-1111-1111-111111111111', 'manager', 'Sunil Kumar',   '9840054321', 'manager@pg.test');

-- ---------------------------------------------------------------- rooms and beds
insert into public.rooms (pg_id, number, floor, sharing, ac) values
  ('11111111-1111-1111-1111-111111111111', '101', 1, 2, false),
  ('11111111-1111-1111-1111-111111111111', '102', 1, 3, false),
  ('11111111-1111-1111-1111-111111111111', '103', 1, 2, true),
  ('11111111-1111-1111-1111-111111111111', '104', 1, 1, true),
  ('11111111-1111-1111-1111-111111111111', '201', 2, 4, false),
  ('11111111-1111-1111-1111-111111111111', '202', 2, 3, true),
  ('11111111-1111-1111-1111-111111111111', '203', 2, 5, false);

insert into public.beds (room_id, label)
select r.id, chr(64 + g)  -- A, B, C...
  from public.rooms r, generate_series(1, r.sharing) g;

-- ---------------------------------------------------------------- tenants
-- Rent comes from the price list for the tenant's room type.
create temp table seed_tenants (n int, name text, phone text, room text, bed text, move_in date);
insert into seed_tenants values
  (1,  'Aarav Mehta',    '9811111111', '101', 'A', '2026-06-10'),
  (2,  'Rohan Iyer',     '9822222222', '101', 'B', '2026-06-19'),
  (3,  'Pranav Nair',    '9833333333', '102', 'A', '2026-06-28'),
  (4,  'Suresh Reddy',   '9844444444', '102', 'B', '2026-07-07'),
  (5,  'Karan Singh',    '9855555555', '102', 'C', '2026-07-16'),
  (6,  'Anand Das',      '9866666666', '103', 'A', '2026-07-25'),
  (7,  'Vikram Joshi',   '9877777777', '201', 'A', '2026-08-03'),
  (8,  'Ishaan Gupta',   '9888888888', '201', 'B', '2026-08-12'),
  (9,  'Arjun Pillai',   '9899999991', '104', 'A', '2026-08-15'),  -- has given notice
  (10, 'Manoj Krishnan', '9899999992', '202', 'A', '2026-07-01');  -- already left

insert into public.profiles (id, pg_id, role, full_name, phone, email)
select pg_temp.tenant_uid(n), '11111111-1111-1111-1111-111111111111', 'tenant', name, phone, 'tenant' || n || '@pg.test'
  from seed_tenants;

insert into public.tenants (
  pg_id, profile_id, full_name, phone, email, monthly_rent,
  deposit_amount, maintenance_fee, deposit_status, move_in, room_id
)
select '11111111-1111-1111-1111-111111111111', pg_temp.tenant_uid(s.n), s.name, s.phone, 'tenant' || s.n || '@pg.test',
       rc.monthly_rent, 5000, 1000, case when s.n = 8 then 'pending' else 'held' end, s.move_in, r.id
  from seed_tenants s
  join public.rooms r on r.number = s.room
  join public.rate_card rc on rc.pg_id = r.pg_id and rc.sharing = r.sharing and rc.ac = r.ac;

-- everyone except Manoj (who has left) is in their bed
update public.beds b
   set tenant_id = tn.id
  from seed_tenants s
  join public.tenants tn on tn.email = 'tenant' || s.n || '@pg.test'
  join public.rooms r on r.number = s.room
 where b.room_id = r.id and b.label = s.bed and s.n <> 10;

-- Arjun gave 30 days' notice on 8 Nov
update public.tenants set notice_given_on = '2026-11-08', last_day = '2026-12-08' where email = 'tenant9@pg.test';

-- Manoj told us on 12 Oct and left on 6 Nov: 25 days' notice, 5 days short
update public.tenants
   set status = 'left', notice_given_on = '2026-10-12', last_day = '2026-11-06', move_out = '2026-11-06'
 where email = 'tenant10@pg.test';

-- ---------------------------------------------------------------- food menu (food is included for everyone)
insert into public.food_menu (pg_id, day_of_week, breakfast, lunch, dinner) values
  ('11111111-1111-1111-1111-111111111111', 0, 'Poori, potato masala',      'Veg biryani, raita, appalam',        'Parotta, veg kurma'),
  ('11111111-1111-1111-1111-111111111111', 1, 'Idli, sambar, chutney',      'Rice, sambar, poriyal, rasam, curd', 'Chapati, dal, rice'),
  ('11111111-1111-1111-1111-111111111111', 2, 'Pongal, vada',               'Rice, kara kuzhambu, kootu, curd',   'Dosa, sambar, chutney'),
  ('11111111-1111-1111-1111-111111111111', 3, 'Dosa, sambar, chutney',      'Lemon rice, curd rice, pickle',      'Egg curry / paneer, chapati'),
  ('11111111-1111-1111-1111-111111111111', 4, 'Upma, kesari',               'Rice, sambar, poriyal, rasam, curd', 'Idiyappam, veg stew'),
  ('11111111-1111-1111-1111-111111111111', 5, 'Idli, vada, sambar',         'Tomato rice, potato fry, curd',      'Chapati, chana masala'),
  ('11111111-1111-1111-1111-111111111111', 6, 'Bread omelette / poha, tea', 'Chicken curry / paneer, rice',       'Veg fried rice, gobi manchurian');

-- ---------------------------------------------------------------- billing (run as the manager)
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', false);

-- July to September: the months before, billed and paid the same way. This history is what the
-- electricity anomaly check compares new readings against (room 104 and 201 stood empty in July).
select public.generate_monthly_invoices(date '2026-07-01');
insert into public.meter_readings (room_id, month, prev_reading, curr_reading, rate_per_unit, entered_by)
select r.id, date '2026-07-01', v.prev, v.curr, 9, '00000000-0000-0000-0000-0000000000b1'
  from public.rooms r
  join (values ('101', 810, 942), ('102', 1730, 1895), ('103', 600, 615), ('104', 355, 360), ('201', 1310, 1320), ('202', 0, 115)) v(num, prev, curr)
    on v.num = r.number;
select public.split_electricity(id) from public.meter_readings where month = date '2026-07-01';

select public.generate_monthly_invoices(date '2026-08-01');
insert into public.meter_readings (room_id, month, prev_reading, curr_reading, rate_per_unit, entered_by)
select r.id, date '2026-08-01', v.prev, v.curr, 9, '00000000-0000-0000-0000-0000000000b1'
  from public.rooms r
  join (values ('101', 942, 1068), ('102', 1895, 2100), ('103', 615, 800), ('104', 360, 452), ('201', 1320, 1390), ('202', 115, 260)) v(num, prev, curr)
    on v.num = r.number;
select public.split_electricity(id) from public.meter_readings where month = date '2026-08-01';

select public.generate_monthly_invoices(date '2026-09-01');
insert into public.meter_readings (room_id, month, prev_reading, curr_reading, rate_per_unit, entered_by)
select r.id, date '2026-09-01', v.prev, v.curr, 9, '00000000-0000-0000-0000-0000000000b1'
  from public.rooms r
  join (values ('101', 1068, 1200), ('102', 2100, 2310), ('103', 800, 980), ('104', 452, 640), ('201', 1390, 1500), ('202', 260, 410)) v(num, prev, curr)
    on v.num = r.number;
select public.split_electricity(id) from public.meter_readings where month = date '2026-09-01';

-- October: bills for everyone, a reading for every occupied room, all paid
select public.generate_monthly_invoices(date '2026-10-01');
insert into public.meter_readings (room_id, month, prev_reading, curr_reading, rate_per_unit, entered_by)
select r.id, date '2026-10-01', v.prev, v.curr, 9, '00000000-0000-0000-0000-0000000000b1'
  from public.rooms r
  join (values ('101', 1200, 1342), ('102', 2310, 2525), ('103', 980, 1168),
               ('104', 640, 838), ('201', 1500, 1618), ('202', 410, 566)) v(num, prev, curr)
    on v.num = r.number;
select public.split_electricity(id) from public.meter_readings where month = date '2026-10-01';

-- November: bills created (Manoj pays for 6 days only), readings in for two rooms so far
select public.generate_monthly_invoices(date '2026-11-01');
insert into public.meter_readings (room_id, month, prev_reading, curr_reading, rate_per_unit, entered_by)
select r.id, date '2026-11-01', v.prev, v.curr, 9, '00000000-0000-0000-0000-0000000000b1'
  from public.rooms r
  join (values ('101', 1342, 1471), ('102', 2525, 2731)) v(num, prev, curr)
    on v.num = r.number;
select public.split_electricity(id) from public.meter_readings where month = date '2026-11-01';

select set_config('request.jwt.claims', '', false);

-- payments: everything up to October; for November, five tenants so far (including Manoj's last bill)
with paid as (
  select i.id, i.total, i.month
    from public.invoices i join public.tenants t on t.id = i.tenant_id
   where i.month < date '2026-11-01'
      or (i.month = date '2026-11-01'
          and t.email in ('tenant1@pg.test', 'tenant3@pg.test', 'tenant6@pg.test', 'tenant7@pg.test', 'tenant10@pg.test'))
), pay as (
  insert into public.payments (invoice_id, razorpay_order_id, razorpay_payment_id, amount, status, paid_at)
  select id, 'order_seed_' || substr(id::text, 1, 8), 'pay_seed_' || substr(id::text, 1, 8), total, 'captured',
         month + interval '3 days'
    from paid
  returning invoice_id, paid_at
)
update public.invoices i set status = 'paid', paid_at = pay.paid_at
  from pay where pay.invoice_id = i.id;

-- Manoj's deposit settlement is waiting for room 202's November meter reading
insert into public.deposit_settlements (
  pg_id, tenant_id, deposit, maintenance_fee, monthly_rent,
  notice_days_required, notice_days_given, short_notice_days, created_at
)
select pg_id, id, 5000, 1000, monthly_rent, 30, 25, 5, timestamptz '2026-11-06 11:00+05:30'
  from public.tenants where email = 'tenant10@pg.test';

-- ---------------------------------------------------------------- complaints
insert into public.complaints (pg_id, tenant_id, room_id, category, description, status, created_at)
select t.pg_id, t.id, t.room_id, c.category, c.description, c.status::public.complaint_status, now() - c.age
  from (values
    ('tenant2@pg.test', 'Plumbing',    'Bathroom tap is leaking since yesterday.',         'open',        interval '5 hours'),
    ('tenant4@pg.test', 'Wi-Fi',       'Wi-Fi drops every evening around 9 pm.',           'in_progress', interval '2 days'),
    ('tenant7@pg.test', 'Electrical',  'Tube light in room 201 is flickering.',            'resolved',    interval '6 days')
  ) c(email, category, description, status, age)
  join public.tenants t on t.email = c.email;

update public.complaints set resolved_at = created_at + interval '1 day' where status = 'resolved';

-- ---------------------------------------------------------------- notices
insert into public.announcements (pg_id, title, body, pinned, expires_at, created_by, created_at) values
  ('11111111-1111-1111-1111-111111111111', 'Water tank cleaning on Sunday',
   'No water from 10 am to 12 noon this Sunday. Please fill your buckets before 10.', true,
   now() + interval '6 days', '00000000-0000-0000-0000-0000000000b1', now() - interval '3 hours'),
  ('11111111-1111-1111-1111-111111111111', 'Diwali special dinner was a hit',
   'Thanks to everyone who joined. Suggestions for the menu are always welcome.', false,
   null, '00000000-0000-0000-0000-0000000000a1', now() - interval '9 days');

-- ---------------------------------------------------------------- expenses (October and November)
insert into public.expenses (pg_id, spent_on, category, amount, paid_to, note, created_by) values
  ('11111111-1111-1111-1111-111111111111', '2026-10-01', 'building_rent',     45000, 'Mr. Venkatesan',     'October building rent',        '00000000-0000-0000-0000-0000000000a1'),
  ('11111111-1111-1111-1111-111111111111', '2026-10-03', 'groceries',         14200, 'Sri Murugan Stores', 'Rice, dal, oil, vegetables',   '00000000-0000-0000-0000-0000000000b1'),
  ('11111111-1111-1111-1111-111111111111', '2026-10-05', 'salary',            12000, 'Lakshmi (cook)',     'October salary',               '00000000-0000-0000-0000-0000000000a1'),
  ('11111111-1111-1111-1111-111111111111', '2026-10-05', 'salary',             7000, 'Ravi (housekeeping)', 'October salary',              '00000000-0000-0000-0000-0000000000a1'),
  ('11111111-1111-1111-1111-111111111111', '2026-10-12', 'gas',                6400, 'Indane',             '2 commercial cylinders',       '00000000-0000-0000-0000-0000000000b1'),
  ('11111111-1111-1111-1111-111111111111', '2026-10-17', 'groceries',         11800, 'Sri Murugan Stores', 'Mid-month top-up',             '00000000-0000-0000-0000-0000000000b1'),
  ('11111111-1111-1111-1111-111111111111', '2026-10-20', 'internet',           1499, 'ACT Fibernet',       null,                           '00000000-0000-0000-0000-0000000000b1'),
  ('11111111-1111-1111-1111-111111111111', '2026-10-28', 'electricity_board',  9950, 'TANGEDCO',           'Whole building, Sep-Oct',      '00000000-0000-0000-0000-0000000000a1'),
  ('11111111-1111-1111-1111-111111111111', '2026-11-01', 'building_rent',     45000, 'Mr. Venkatesan',     'November building rent',       '00000000-0000-0000-0000-0000000000a1'),
  ('11111111-1111-1111-1111-111111111111', '2026-11-02', 'groceries',         13600, 'Sri Murugan Stores', 'Rice, dal, oil, vegetables',   '00000000-0000-0000-0000-0000000000b1'),
  ('11111111-1111-1111-1111-111111111111', '2026-11-05', 'salary',            12000, 'Lakshmi (cook)',     'November salary',              '00000000-0000-0000-0000-0000000000a1'),
  ('11111111-1111-1111-1111-111111111111', '2026-11-05', 'salary',             7000, 'Ravi (housekeeping)', 'November salary',             '00000000-0000-0000-0000-0000000000a1'),
  ('11111111-1111-1111-1111-111111111111', '2026-11-07', 'repairs',            1850, 'Kumar Plumbing',     'Room 101 tap and washer',      '00000000-0000-0000-0000-0000000000b1'),
  ('11111111-1111-1111-1111-111111111111', '2026-11-09', 'gas',                3200, 'Indane',             '1 commercial cylinder',        '00000000-0000-0000-0000-0000000000b1');

-- ---------------------------------------------------------------- bookings from the public page
insert into public.bookings (pg_id, sharing, ac, name, phone, email, visit_at, move_in_date, message, status, created_at) values
  ('11111111-1111-1111-1111-111111111111', 5, false, 'Dinesh Kumar', '9790011223', 'dinesh.k@example.com',
   now() + interval '1 day', '2026-11-20', 'Joining TCS Siruseri on the 23rd. Can I see the room tomorrow evening?', 'new', now() - interval '2 hours'),
  ('11111111-1111-1111-1111-111111111111', 2, true, 'Sathish Babu', '9884455667', null,
   now() - interval '1 day', '2026-12-01', 'Looking for an AC room near the MRTS station.', 'visited', now() - interval '3 days');

-- Naveen paid the token online, which holds bed B in room 103 for him
insert into public.bookings (pg_id, sharing, ac, bed_id, name, phone, email, move_in_date, status, token_amount, token_paid_at, held_until, created_at)
select r.pg_id, 2, true, b.id, 'Naveen Raj', '9003344556', 'naveen.raj@example.com', '2026-11-15',
       'token_paid', 1000, now() - interval '1 day', date '2026-11-17', now() - interval '1 day'
  from public.rooms r join public.beds b on b.room_id = r.id
 where r.number = '103' and b.label = 'B';

insert into public.payments (booking_id, razorpay_order_id, razorpay_payment_id, amount, status, paid_at)
select id, 'order_seed_token', 'pay_seed_token', 1000, 'captured', token_paid_at from public.bookings where name = 'Naveen Raj';
