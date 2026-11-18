-- Regression tests for the security and billing audit fixes (run: npx supabase test db).
-- Uses the demo seed: owner ...a1, manager ...b1, tenants ...0001-...0010 in PG 1111...
begin;
select plan(36);

-- act as a signed-in user for the rest of the transaction (or until the next call)
create or replace function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.act_as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

\set owner '''00000000-0000-0000-0000-0000000000a1'''
\set manager '''00000000-0000-0000-0000-0000000000b1'''
\set t2user '''00000000-0000-0000-0000-000000000002'''

-- ids we need, looked up as admin
create temp table ids as
select
  (select id from public.tenants where email = 'tenant2@pg.test') as t2,
  (select id from public.tenants where email = 'tenant4@pg.test') as t4,
  (select id from public.tenants where email = 'tenant7@pg.test') as t7,
  (select id from public.tenants where email = 'tenant9@pg.test') as t9,
  (select i.id from public.invoices i join public.tenants t on t.id = i.tenant_id where t.email = 'tenant4@pg.test' and i.month = date '2026-11-01') as inv4,
  (select i.id from public.invoices i join public.tenants t on t.id = i.tenant_id where t.email = 'tenant2@pg.test' and i.month = date '2026-11-01') as inv2;
grant select on ids to authenticated;

-- a second PG with a room, bed and tenant, to test cross-PG links
insert into public.pgs (id, name) values ('22222222-2222-2222-2222-222222222222', 'Other PG');
insert into public.rooms (id, pg_id, number, sharing) values ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', '901', 1);
insert into public.beds (id, room_id, label) values ('44444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333', 'A');
insert into public.tenants (id, pg_id, full_name, monthly_rent)
values ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'Other Tenant', 7000);

-- ---------------------------------------------------------------- new PGs get the default price list
select is((select count(*)::int from public.rate_card where pg_id = '22222222-2222-2222-2222-222222222222'), 10,
  'a new PG gets the 10-row default price list');

-- ---------------------------------------------------------------- cross-PG links are rejected
select throws_ok($$update public.tenants set room_id = '33333333-3333-3333-3333-333333333333' where id = (select t2 from ids)$$,
  'P0001', null, 'a tenant cannot be linked to another PG''s room');
select throws_ok($$update public.beds set tenant_id = '55555555-5555-5555-5555-555555555555'
                   where id = (select id from public.beds where tenant_id is null and room_id in (select id from public.rooms where pg_id = '11111111-1111-1111-1111-111111111111') limit 1)$$,
  'P0001', null, 'a bed cannot be given to another PG''s tenant');
select throws_ok($$update public.bookings set bed_id = '44444444-4444-4444-4444-444444444444' where name = 'Naveen Raj'$$,
  'P0001', null, 'a booking cannot hold another PG''s bed');
select throws_ok($$update public.complaints set tenant_id = '55555555-5555-5555-5555-555555555555' where id = (select id from public.complaints limit 1)$$,
  'P0001', null, 'a complaint cannot point at another PG''s tenant');
select throws_ok($$update public.meter_readings set photo_path = '../tenant-docs/x/y.jpg' where id = (select id from public.meter_readings limit 1)$$,
  'P0001', null, 'a meter photo path must stay inside its PG and room');
select throws_ok($$insert into public.expenses (pg_id, category, amount, receipt_path) values ('11111111-1111-1111-1111-111111111111', 'other', 10, '../tenant-docs/x.jpg')$$,
  '23514', null, 'an expense receipt path must stay inside its PG');

-- ---------------------------------------------------------------- manager write limits
select pg_temp.act_as(:manager);
select throws_ok($$delete from public.tenants where id = (select t2 from ids)$$, '42501', null, 'managers cannot delete tenants');
select throws_ok($$update public.tenants set monthly_rent = 1 where id = (select t2 from ids)$$, '42501', null, 'managers cannot change rent directly');
select lives_ok($$update public.tenants set deposit_status = 'held' where id = (select t2 from ids)$$, 'managers can mark a deposit received');
select throws_ok($$insert into public.rooms (pg_id, number, sharing) values ('11111111-1111-1111-1111-111111111111', '999', 1)$$,
  '42501', null, 'managers cannot add rooms');
select throws_ok($$update public.deposit_settlements set refund_amount = 0$$, '42501', null, 'managers cannot rewrite settlement figures');
select throws_ok($$update public.bookings set bed_id = null where name = 'Naveen Raj'$$, '42501', null, 'managers cannot move a held bed');
select throws_ok($$update public.complaints set tenant_id = (select t2 from ids)$$, '42501', null, 'managers cannot reassign a complaint');
select lives_ok($$update public.complaints set status = 'resolved' where id = (select id from public.complaints limit 1)$$, 'managers can resolve complaints');
select pg_temp.act_as_admin();

select pg_temp.act_as(:owner);
select lives_ok($$insert into public.rooms (pg_id, number, sharing) values ('11111111-1111-1111-1111-111111111111', '999', 1)$$, 'the owner can add rooms');
select pg_temp.act_as_admin();

-- ---------------------------------------------------------------- notifications: users may only mark read
select pg_temp.act_as(:t2user);
select throws_ok($$update public.notifications set title = 'x'$$, '42501', null, 'users cannot rewrite notification text');
select lives_ok($$update public.notifications set read_at = now()$$, 'users can mark notifications read');
select pg_temp.act_as_admin();

-- ---------------------------------------------------------------- notice no longer re-prices bills
select pg_temp.act_as(:t2user);
select lives_ok($$select public.give_notice(public.today() + 3)$$, 'tenant can give notice');
select pg_temp.act_as_admin();
select is((select rent_amount from public.invoices where id = (select inv2 from ids)), 9000.00::numeric,
  'giving notice leaves the current bill at full rent');
select pg_temp.act_as(:t2user);
select lives_ok($$select public.cancel_notice()$$, 'tenant can cancel notice');
select pg_temp.act_as_admin();
select is((select rent_amount from public.invoices where id = (select inv2 from ids)), 9000.00::numeric,
  'cancelling notice leaves the bill unchanged');

-- a tenant whose last day has passed but who was never checked out is still billed
update public.tenants set last_day = date '2026-11-01', notice_given_on = date '2026-10-01' where id = (select t9 from ids);
select pg_temp.act_as(:manager);
select public.generate_monthly_invoices(date '2026-12-01');
select pg_temp.act_as_admin();
select is((select rent_amount from public.invoices where tenant_id = (select t9 from ids) and month = date '2026-12-01'), 16500.00::numeric,
  'a tenant still staying after their notice is billed in full');

-- ---------------------------------------------------------------- check-out bills the final month by days
delete from public.invoices where tenant_id = (select t7 from ids) and month = date '2026-11-01';
-- November's reading is entered before the (backdated) check-out: 100 units shared by two people
select pg_temp.act_as(:manager);
insert into public.meter_readings (room_id, month, prev_reading, curr_reading, rate_per_unit)
values ((select room_id from public.tenants where id = (select t7 from ids)), date '2026-11-01', 1000, 1100, 10);
select public.split_electricity((select id from public.meter_readings where month = date '2026-11-01'
  and room_id = (select room_id from public.tenants where id = (select t7 from ids))));
select lives_ok($$select public.check_out((select t7 from ids), date '2026-11-10')$$, 'manager checks a tenant out, backdated');
select pg_temp.act_as_admin();
select is((select rent_amount from public.invoices where tenant_id = (select t7 from ids) and month = date '2026-11-01'),
  round(7000 * public.stay_days(date '2026-11-01', (select move_in from public.tenants where id = (select t7 from ids)), date '2026-11-10') / 30.0, 2),
  'check-out creates the missing final bill, charged by days stayed');
select is((select ec.units_share from public.electricity_charges ec join public.meter_readings mr on mr.id = ec.reading_id
            where ec.tenant_id = (select t7 from ids) and mr.month = date '2026-11-01'), 25.00::numeric,
  'a backdated check-out re-splits that month''s electricity by days stayed (10 of 40 person-days)');
select is((select count(*)::int from public.invoices where tenant_id = (select t7 from ids) and month = date '2026-12-01'), 0,
  'no bill is left for the month after check-out');

-- ---------------------------------------------------------------- recording cash and partial payments
select pg_temp.act_as(:t2user);
select throws_ok($$select public.record_payment((select inv4 from ids), 100, 'cash', null)$$, 'P0001', null, 'tenants cannot record payments');
select pg_temp.act_as(:manager);
select lives_ok($$select public.record_payment((select inv4 from ids), 5000, 'cash', 'receipt 12')$$, 'manager records a part payment in cash');
select pg_temp.act_as_admin();
select is((select status::text from public.invoices where id = (select inv4 from ids)), 'due', 'a part payment leaves the bill due');
select is(public.invoice_outstanding((select inv4 from ids)), 3418.00::numeric, 'outstanding is the total minus what was paid');
select pg_temp.act_as(:manager);
select throws_ok($$select public.record_payment((select inv4 from ids), 5000, 'cash', null)$$, 'P0001', null, 'cannot record more than is outstanding');
select lives_ok($$select public.record_payment((select inv4 from ids), 3418, 'upi', 'UPI ref 99')$$, 'manager records the rest by UPI');
select pg_temp.act_as_admin();
select is((select status::text from public.invoices where id = (select inv4 from ids)), 'paid', 'the bill is paid once fully covered');

-- meter readings cannot be deleted through the API (that would erase electricity charges)
select pg_temp.act_as(:manager);
select throws_ok($$delete from public.meter_readings$$, '42501', null, 'managers cannot delete meter readings');
select pg_temp.act_as(:owner);
select throws_ok($$delete from public.meter_readings$$, '42501', null, 'owners cannot delete meter readings either');
select pg_temp.act_as_admin();

select * from finish();
rollback;
