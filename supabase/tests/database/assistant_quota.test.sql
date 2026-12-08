-- Daily question limit for the data assistant (run: npx supabase test db).
begin;
select plan(6);

create or replace function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

\set owner '''00000000-0000-0000-0000-0000000000a1'''
\set manager '''00000000-0000-0000-0000-0000000000b1'''
\set t2user '''00000000-0000-0000-0000-000000000002'''

select pg_temp.act_as(:manager);
select is(public.use_assistant_quota(), 29, 'the first question leaves 29 for today');
select lives_ok($$select public.use_assistant_quota() from generate_series(1, 29)$$, 'a manager can ask 30 questions a day');
select throws_ok($$select public.use_assistant_quota()$$, 'P0001', null, 'the 31st question is refused');
select pg_temp.act_as(:owner);
select is(public.use_assistant_quota(), 29, 'each person has their own limit');
select throws_ok($$select count(*) from public.assistant_usage$$, '42501', null, 'nobody reads the counters directly');
select pg_temp.act_as(:t2user);
select throws_ok($$select public.use_assistant_quota()$$, 'P0001', 'not allowed', 'tenants cannot use the assistant');

select * from finish();
rollback;
