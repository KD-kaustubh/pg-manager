-- Keep the photo a meter reading was taken from, as proof if a tenant disputes the bill.

alter table public.meter_readings add column photo_path text;

-- private bucket; read and written only by the server with the service role key
insert into storage.buckets (id, name, public)
values ('meter-photos', 'meter-photos', false)
on conflict (id) do nothing;
