-- Keep rooms.sharing equal to the number of beds in the room,
-- so adding or removing a bed from the Rooms screen updates it automatically.

create function public.sync_room_sharing() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_room uuid := coalesce(new.room_id, old.room_id);
begin
  update public.rooms r
     set sharing = greatest(1, (select count(*) from public.beds b where b.room_id = r.id))
   where r.id = v_room;
  return null;
end;
$$;

create trigger beds_sync_sharing
  after insert or delete on public.beds
  for each row execute function public.sync_room_sharing();
