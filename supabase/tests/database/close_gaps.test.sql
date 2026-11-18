-- Regression tests for the gaps left after the audit fixes (run: npx supabase test db).
-- Demo seed: owner ...a1, manager ...b1, tenants ...0001-...0010 (tenant10 has left) in PG 1111...
begin;
select plan(24);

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

\set manager '''00000000-0000-0000-0000-0000000000b1'''
\set t2user '''00000000-0000-0000-0000-000000000002'''
\set t10user '''00000000-0000-0000-0000-000000000010'''

-- ---------------------------------------------------------------- bed holds cannot overlap
-- room 201 (4-sharing, non-AC) has exactly two free beds
create temp table h as
select (select b.id from public.beds b join public.rooms r on r.id = b.room_id
         where r.number = '201' and b.tenant_id is null order by b.label limit 1) as bed;
insert into public.bookings (id, pg_id, sharing, ac, name, phone, bed_id, move_in_date) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 4, false, 'Hold One', '9000000001', (select bed from h), public.today() + 3),
  ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 4, false, 'Hold Two', '9000000002', (select bed from h), public.today() + 3),
  ('aaaaaaaa-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 4, false, 'Hold Three', '9000000003', null, public.today() + 3);

select is(public.hold_bed('aaaaaaaa-0000-0000-0000-000000000001', 1000, public.today() + 5), (select bed from h),
  'the first payment holds the bed that was chosen');
select isnt(public.hold_bed('aaaaaaaa-0000-0000-0000-000000000002', 1000, public.today() + 5), (select bed from h),
  'a second payment for the same bed gets a different bed');
select ok((select bed_id from public.bookings where id = 'aaaaaaaa-0000-0000-0000-000000000002') is not null,
  'the second booking still gets a free bed of that type');
select is(public.hold_bed('aaaaaaaa-0000-0000-0000-000000000003', 1000, public.today() + 5), null::uuid,
  'with no free bed left, the booking is paid but holds nothing');
select is((select count(*)::int from public.bookings where status = 'token_paid' and id::text like 'aaaaaaaa%'), 3,
  'all three bookings are marked token paid');
select is((select token_amount from public.bookings where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 1000.00::numeric,
  'the token amount is stored with the hold');
select is(public.hold_bed('aaaaaaaa-0000-0000-0000-000000000001', 1000, public.today() + 5), (select bed from h),
  'holding again for the same booking is harmless and keeps its bed');
select pg_temp.act_as(:manager);
select throws_ok($$select public.hold_bed('aaaaaaaa-0000-0000-0000-000000000003', 1, public.today())$$, '42501', null,
  'signed-in users cannot call hold_bed');
select pg_temp.act_as_admin();

-- ---------------------------------------------------------------- people who left see no house news
select pg_temp.act_as(:t10user);
select is((select count(*)::int from public.food_menu), 0, 'a tenant who left cannot read the menu');
select is((select count(*)::int from public.announcements), 0, 'a tenant who left cannot read notices');
select is((select count(*)::int from public.beds), 0, 'a tenant who left cannot read beds');
select pg_temp.act_as(:t2user);
select ok((select count(*) from public.food_menu) > 0, 'a current tenant reads the menu');
select ok((select count(*) from public.announcements) > 0, 'a current tenant reads notices');
select is((select count(*)::int from public.beds), 1, 'a current tenant reads only their own bed');
select pg_temp.act_as(:manager);
select ok((select count(*) from public.beds) > 10, 'staff read every bed');
select pg_temp.act_as_admin();

-- ---------------------------------------------------------------- a bill is paid only when covered
create temp table inv as
select (select i.id from public.invoices i join public.tenants t on t.id = i.tenant_id
         where t.email = 'tenant4@pg.test' and i.month = date '2026-11-01') as part,
       (select i.id from public.invoices i join public.tenants t on t.id = i.tenant_id
         where t.email = 'tenant5@pg.test' and i.month = date '2026-11-01') as over;
insert into public.payments (invoice_id, amount, status, method) values ((select part from inv), 100, 'captured', 'razorpay');
select is(public.settle_invoice((select part from inv)), (select total - 100 from public.invoices where id = (select part from inv)),
  'a part payment leaves the rest owed');
select is((select status::text from public.invoices where id = (select part from inv)), 'due', 'and the bill stays due');
insert into public.payments (invoice_id, amount, status, method)
values ((select over from inv), (select total + 50 from public.invoices where id = (select over from inv)), 'captured', 'razorpay');
select is(public.settle_invoice((select over from inv)), -50.00::numeric, 'an overpayment comes back as a negative balance');
select is((select status::text from public.invoices where id = (select over from inv)), 'paid', 'and the bill is paid');

-- ---------------------------------------------------------------- the settlement is checked in the database
select pg_temp.act_as(:manager);
select public.check_out((select id from public.tenants where email = 'tenant6@pg.test'), public.today());
select pg_temp.act_as_admin();
create temp table fig as
select * from public.settlement_figures((select id from public.tenants where email = 'tenant6@pg.test'), false, '[]'::jsonb);
grant select on fig to authenticated;
select pg_temp.act_as(:manager);
select throws_ok($$select public.finalise_settlement((select id from public.tenants where email = 'tenant6@pg.test'),
    (select short_notice_amount from fig), false, (select unpaid_dues from fig), (select unbilled_electricity from fig),
    (select rent_credit from fig), '[]'::jsonb, (select refund from fig) + 500)$$,
  'P0001', null, 'a refund that does not add up is refused');
select throws_ok($$select public.finalise_settlement((select id from public.tenants where email = 'tenant6@pg.test'),
    (select short_notice_amount from fig), false, (select unpaid_dues from fig), (select unbilled_electricity from fig),
    (select rent_credit from fig) + 500, '[]'::jsonb, (select refund from fig) + 500)$$,
  'P0001', null, 'a made-up rent credit is refused');
select lives_ok($$select public.finalise_settlement((select id from public.tenants where email = 'tenant6@pg.test'),
    (select short_notice_amount from fig), false, (select unpaid_dues from fig), (select unbilled_electricity from fig),
    (select rent_credit from fig), '[]'::jsonb, (select refund from fig))$$,
  'figures that match the bills are accepted');
select pg_temp.act_as_admin();
select is((select refund_amount from public.deposit_settlements ds join public.tenants t on t.id = ds.tenant_id
            where t.email = 'tenant6@pg.test'), (select refund from fig), 'the stored refund is the checked one');

-- ---------------------------------------------------------------- policies call the helpers once per query
select is((select count(*)::int from pg_policies
            where schemaname = 'public'
              and regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                    'SELECT (public\.)?(app_pg|is_staff|app_role|app_tenant_id|app_is_current)\(\)', '', 'g')
                  ~ '(app_pg|is_staff|app_role|app_tenant_id|app_is_current)\(\)'), 0,
  'every policy wraps its helper calls in a subquery');

select * from finish();
rollback;
