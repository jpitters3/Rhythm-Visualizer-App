-- A copy of a shared handpan whose name the player already uses gets
-- "Name (2)", "Name (3)"… instead of failing unique_user_handpan_name.

-- The caller's first free name, starting from p_name. Used by
-- add_shared_handpan and the cross-environment import (js/handpan-import.js).
create or replace function public.free_handpan_name(p_name text)
returns text
language sql stable security invoker set search_path = public
as $$
  select candidate
  from (
    select p_name as candidate, 1 as n
    union all
    select format('%s (%s)', p_name, n), n from generate_series(2, 1000) n
  ) c
  where not exists (select 1 from user_handpans where user_id = auth.uid() and name = c.candidate)
  order by n
  limit 1;
$$;
revoke execute on function public.free_handpan_name(text) from public, anon;
grant execute on function public.free_handpan_name(text) to authenticated;

-- Same as 20261204000000_handpan_share_links.sql, but with a free name
create or replace function public.add_shared_handpan(p_token text)
returns public.user_handpans
language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  src user_handpans;
  added_before boolean;
  new_copy user_handpans;
begin
  if me is null then
    raise exception 'Sign in to add a handpan' using errcode = '28000';
  end if;
  select * into src from user_handpans where share_token = p_token and p_token is not null;
  if not found then
    raise exception 'This handpan is no longer shared' using errcode = 'P0002';
  end if;

  added_before := exists (
    select 1 from user_handpans where user_id = me and copied_from->>'id' = src.id::text
  );

  insert into user_handpans (
    user_id, name, builder, scale_name, top_image_url, bottom_image_url,
    image_rotation, bottom_image_rotation, note_map, sort_order, is_active, copied_from
  ) values (
    me, public.free_handpan_name(src.name), src.builder, src.scale_name, src.top_image_url, src.bottom_image_url,
    coalesce(src.image_rotation, 0), coalesce(src.bottom_image_rotation, 0),
    public.shared_note_map(src.note_map, src.is_audio_shared),
    (select coalesce(max(sort_order) + 1, 0) from user_handpans where user_id = me),
    true,
    jsonb_build_object('env', 'same', 'id', src.id, 'owner_name', public.handpan_owner_name(src.user_id))
  ) returning * into new_copy;  -- the sound trigger links the shared recordings

  if src.user_id <> me and not added_before then
    update user_handpans set add_count = add_count + 1 where id = src.id;
  end if;
  return new_copy;
end;
$$;
