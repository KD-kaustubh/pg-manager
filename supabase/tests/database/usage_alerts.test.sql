-- Electricity usage view and anomaly alerts (run: npx supabase test db).
begin;
select plan(12);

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

-- a second PG with a room and an alert, to check nobody sees across PGs
insert into public.pgs (id, name) values ('22222222-2222-2222-2222-222222222222', 'Other PG');
insert into public.rooms (id, pg_id, number, sharing) values ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', '901', 1);
insert into public.usage_alerts (room_id, month, units, expected_units, score)
values ('33333333-3333-3333-3333-333333333333', date '2026-10-01', 400, 180, 9.9);
-- and one in our own PG
insert into public.usage_alerts (room_id, month, units, expected_units, score)
select id, date '2026-11-01', 392, 180, 7.1 from public.rooms where number = '103' and pg_id = '11111111-1111-1111-1111-111111111111';

-- ---------------------------------------------------------------- the usage view
select is((select units from public.room_usage r join public.rooms rm on rm.id = r.room_id
            where rm.number = '101' and r.month = date '2026-10-01'), 142.00::numeric,
  'room_usage gives the units used in a month');
select ok((select occupant_days from public.room_usage r join public.rooms rm on rm.id = r.room_id
            where rm.number = '101' and r.month = date '2026-10-01') = 62,
  'room_usage counts the days each person stayed (2 people x 31 days)');

-- ---------------------------------------------------------------- who sees and changes alerts
select pg_temp.act_as(:manager);
select is((select count(*)::int from public.usage_alerts), 1, 'staff see only their own PG''s alerts');
select ok((select count(*) from public.room_usage) > 0, 'staff can read their PG''s usage');
select lives_ok($$update public.usage_alerts set status = 'real'$$, 'staff can mark an alert as a real problem');
select pg_temp.act_as_admin();
select is((select feedback_by from public.usage_alerts where status = 'real'), '00000000-0000-0000-0000-0000000000b1'::uuid,
  'the reviewer is recorded automatically');
select ok((select feedback_at from public.usage_alerts where status = 'real') is not null, 'and when they reviewed it');
select pg_temp.act_as(:manager);
select throws_ok($$update public.usage_alerts set score = 0$$, '42501', null, 'staff cannot change the score');
select throws_ok($$delete from public.usage_alerts$$, '42501', null, 'nobody deletes alerts through the API');
select throws_ok($$insert into public.usage_alerts (room_id, month, units, expected_units, score)
                   select id, date '2026-09-01', 1, 1, 1 from public.rooms limit 1$$, '42501', null, 'alerts are written by the server only');
select throws_ok($$update public.usage_alerts set status = 'maybe'$$, '23514', null, 'status must be open, real or expected');
select pg_temp.act_as(:t2user);
select is((select count(*)::int from public.usage_alerts), 0, 'tenants see no alerts');
select pg_temp.act_as_admin();

select * from finish();
rollback;
