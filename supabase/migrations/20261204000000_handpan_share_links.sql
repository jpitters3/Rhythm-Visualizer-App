-- Share a custom handpan by link (same environment). Adding one makes a copy
-- in your account; its recorded sounds are linked, not copied (see
-- 20261203000000_sound_samples.sql). Cross-environment import is admin-only
-- and comes later (edge functions).

alter table public.user_handpans
  add column if not exists share_token text unique,   -- the ?handpan= link; null = not shared
  add column if not exists shared_at timestamptz,
  add column if not exists add_count int not null default 0;  -- people who added it

-- A handpan is readable by others only through its link now (get_shared_handpan),
-- not by id. Sounds are read through sound_samples, so playback doesn't need this.
drop policy if exists "shared handpans: public read" on public.user_handpans;

-- The note map as others get it: without recordings unless they're shared.
create or replace function public.shared_note_map(p_note_map jsonb, p_with_sounds boolean)
returns jsonb
language sql immutable
as $$
  select coalesce(jsonb_agg(case when p_with_sounds then tf else tf - 'audio_url' end), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_note_map, '[]'::jsonb)) tf;
$$;

-- First name, else username: never the full name or email.
create or replace function public.handpan_owner_name(p_user uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select coalesce(nullif(trim(p.first_name), ''), nullif(trim(p.username), ''))
     from profiles p where p.user_id = p_user limit 1),
    'A Panafide player');
$$;
revoke execute on function public.handpan_owner_name(uuid) from public, anon, authenticated;

-- The preview behind a share link. Anyone with the link, signed in or not.
create or replace function public.get_shared_handpan(p_token text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', uh.id,
    'name', uh.name,
    'builder', uh.builder,
    'scale_name', uh.scale_name,
    'top_image_url', uh.top_image_url,
    'bottom_image_url', uh.bottom_image_url,
    'image_rotation', uh.image_rotation,
    'bottom_image_rotation', uh.bottom_image_rotation,
    'note_map', public.shared_note_map(uh.note_map, uh.is_audio_shared),
    'includes_sounds', uh.is_audio_shared,
    'owner_name', public.handpan_owner_name(uh.user_id),
    'is_own', uh.user_id = auth.uid()
  )
  from user_handpans uh
  where uh.share_token = p_token and p_token is not null;
$$;
grant execute on function public.get_shared_handpan(text) to anon, authenticated;

-- Add a shared handpan to your account: a copy you own. Returns the new row.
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
    me, src.name, src.builder, src.scale_name, src.top_image_url, src.bottom_image_url,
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
revoke execute on function public.add_shared_handpan(text) from public, anon;
grant execute on function public.add_shared_handpan(text) to authenticated;

-- Players who said "share" during setup, before sharing existed: invite them
-- once to make a link. Nothing is shared until they choose.
insert into public.notifications (user_id, type, title, body, data)
select uh.user_id,
       'handpan_share_invite',
       'You can now share your handpan',
       format('When you set up %s you said you''d like to share it. Sharing is here: '
              'make a link anyone can use to add it to their own handpans.', uh.name),
       jsonb_build_object('handpanId', uh.id)
from public.user_handpans uh
where (uh.is_scale_shared or uh.is_audio_shared)
  and uh.share_token is null
  and not exists (
    select 1 from public.notifications n
    where n.type = 'handpan_share_invite' and n.data->>'handpanId' = uh.id::text
  );
