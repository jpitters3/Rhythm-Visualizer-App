-- 1. The free plan's one custom handpan, enforced in the database too.
--    The app checks first (js/gated-feature.js canAccess), but adding a shared
--    handpan (add_shared_handpan) or a direct insert could skip that check.
-- 2. A recording always becomes a sound when a handpan uses it, even if the
--    app's own sound_samples insert (js/note-audio.js registerSound) failed.

-- Mirrors canAccess(FEATURE.CUSTOM_SCALES): admins and active Player+/Pro
-- members have no limit; everyone else may have one.
create or replace function public.can_add_custom_handpan(p_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select
    exists (
      select 1 from auth.users u
      where u.id = p_user
        and (coalesce((u.raw_user_meta_data ->> 'is_admin')::boolean, false)
             or lower(u.email) = any (array['jpitters3@gmail.com']))  -- js/config.js ADMIN_EMAILS
    )
    or exists (
      select 1 from profiles p
      where p.user_id = p_user
        and p.subscription_tier in ('player_plus', 'pro')
        and (p.subscription_expires_at is null or p.subscription_expires_at > now())
    )
    or (select count(*) from user_handpans where user_id = p_user) < 1;  -- FREE_LIMIT.custom_scales
$$;
revoke execute on function public.can_add_custom_handpan(uuid) from public, anon;

create or replace function public.enforce_custom_handpan_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;  -- service role and scripts
  if not public.can_add_custom_handpan(new.user_id) then
    raise exception 'The free plan includes one custom handpan'
      using errcode = 'P0001', hint = 'upgrade';  -- the app shows the upgrade prompt
  end if;
  return new;
end;
$$;

drop trigger if exists user_handpans_free_limit on public.user_handpans;
create trigger user_handpans_free_limit
  before insert on public.user_handpans
  for each row execute function public.enforce_custom_handpan_limit();

-- Same as 20261203000000_sound_samples.sql, plus: a recording the handpan's
-- owner uploaded but that has no sound row yet gets one first.
create or replace function public.sync_handpan_sounds()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into sound_samples (storage_path, note, octave, recorded_by, recorded_on_handpan, builder, scale_name)
  select o.name,
         replace((regexp_match(o.name, '^([A-G]s?)(\d)_'))[1], 's', '#'),
         ((regexp_match(o.name, '^([A-G]s?)(\d)_'))[2])::int,
         new.user_id, new.id, new.builder, new.scale_name
  from jsonb_array_elements(coalesce(new.note_map, '[]'::jsonb)) tf
  join storage.objects o on o.bucket_id = 'handpan-audio' and o.name = tf->>'audio_url'
  where o.owner = new.user_id
  on conflict (storage_path) do nothing;

  delete from handpan_sounds hs
  where hs.user_handpan_id = new.id
    and not exists (
      select 1 from note_map_sounds(new.note_map) w
      where w.note_label = hs.note_label and w.sound_id = hs.sound_id
    );

  insert into handpan_sounds (user_handpan_id, sound_id, note_label)
  select new.id, w.sound_id, w.note_label
  from note_map_sounds(new.note_map) w
  where not exists (
      select 1 from handpan_sounds hs where hs.user_handpan_id = new.id and hs.note_label = w.note_label
    )
    and (
      exists (select 1 from handpan_sounds hs where hs.user_handpan_id = new.id and hs.sound_id = w.sound_id)
      or can_use_sound(w.sound_id, new.user_id)
    )
  on conflict do nothing;
  return new;
end;
$$;
revoke execute on function public.sync_handpan_sounds() from public, anon, authenticated;
