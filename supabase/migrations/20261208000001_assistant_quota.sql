-- A daily limit on questions to the data assistant, so a shared demo login (or a stuck browser)
-- cannot run up the AI bill. Only staff may ask; the count is per person per day.
create table public.assistant_usage (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  questions int not null default 0,
  primary key (profile_id, day)
);
alter table public.assistant_usage enable row level security;
-- no policies and no grants: only the function below reads or writes it
revoke all on public.assistant_usage from anon, authenticated;

-- Counts one question for the caller and returns how many are left today; refuses past the limit.
-- The limit lives here, not in an argument, so a caller cannot raise it.
create function public.use_assistant_quota() returns int
language plpgsql security definer set search_path = public as $$
declare
  daily_limit constant int := 30;
  asked int;
begin
  if not public.is_staff() then raise exception 'not allowed'; end if;
  insert into public.assistant_usage (profile_id, day, questions) values (auth.uid(), public.today(), 1)
  on conflict (profile_id, day) do update set questions = public.assistant_usage.questions + 1
  returning questions into asked;
  if asked > daily_limit then
    raise exception 'You have asked % questions today. The limit resets tomorrow.', daily_limit;
  end if;
  return daily_limit - asked;
end;
$$;
revoke execute on function public.use_assistant_quota() from public, anon;
grant execute on function public.use_assistant_quota() to authenticated;
