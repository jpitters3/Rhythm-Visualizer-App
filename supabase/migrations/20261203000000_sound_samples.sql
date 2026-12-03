-- Recorded handpan sounds as entities of their own, referenced by handpans.
--
-- sound_samples: one row per recording in the private handpan-audio bucket.
--   Kept forever, even when no handpan uses it (the start of a sound library):
--   deleting a handpan or account only clears the reference to it.
-- handpan_sounds: which sound each handpan plays for each of its notes.
--   Copies and duplicates reference the same sounds; no audio is duplicated.
--
-- Playback is unchanged: note_map entries keep audio_url (the storage path).
-- A trigger keeps handpan_sounds in step with note_map, and a new storage
-- read rule grants access through these links. The old handpan_audio_recordings
-- rule stays alongside it, so no one loses access during the change.

-- A copy or duplicate remembers where it came from: { env, id, owner_name }.
alter table public.user_handpans add column if not exists copied_from jsonb;

create table if not exists public.sound_samples (
  id                  uuid primary key default gen_random_uuid(),
  storage_path        text not null unique,          -- in the handpan-audio bucket
  sha256              text,                           -- content hash (set for new uploads)
  note                text,                           -- pitch it was recorded as, e.g. 'C#'
  octave              int,
  recorded_by         uuid default auth.uid() references auth.users(id) on delete set null,
  recorded_on_handpan uuid references public.user_handpans(id) on delete set null,
  builder             text,                           -- the handpan's builder and scale when recorded,
  scale_name          text,                           -- so the library keeps them after deletions
  created_at          timestamptz not null default now()
);
create index if not exists sound_samples_sha256_idx on public.sound_samples(sha256);

create table if not exists public.handpan_sounds (
  user_handpan_id uuid not null references public.user_handpans(id) on delete cascade,
  sound_id        uuid not null references public.sound_samples(id) on delete restrict,
  note_label      text not null,                      -- 'Ding', '1', '2'… (or the pitch when unnumbered)
  primary key (user_handpan_id, note_label)
);
create index if not exists handpan_sounds_sound_id_idx on public.handpan_sounds(sound_id);

-- Who may use a sound: the person who recorded it, the owner of a handpan
-- that already plays it, or anyone when it's on a handpan shared with its sounds.
create or replace function public.can_use_sound(p_sound_id uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from sound_samples s where s.id = p_sound_id and s.recorded_by = p_user)
      or exists (
        select 1 from handpan_sounds hs join user_handpans uh on uh.id = hs.user_handpan_id
        where hs.sound_id = p_sound_id and (uh.user_id = p_user or uh.is_audio_shared)
      );
$$;

alter table public.sound_samples enable row level security;
alter table public.handpan_sounds enable row level security;

drop policy if exists "sounds: read when usable" on public.sound_samples;
create policy "sounds: read when usable"
  on public.sound_samples for select
  using (public.can_use_sound(id, auth.uid()));
drop policy if exists "sounds: record your own" on public.sound_samples;
create policy "sounds: record your own"
  on public.sound_samples for insert
  to authenticated
  with check (
    recorded_by = auth.uid()
    and (recorded_on_handpan is null
         or exists (select 1 from public.user_handpans uh where uh.id = recorded_on_handpan and uh.user_id = auth.uid()))
  );
-- No update/delete policies: sounds are kept, and only the trigger links them.

drop policy if exists "handpan sounds: read own or shared" on public.handpan_sounds;
create policy "handpan sounds: read own or shared"
  on public.handpan_sounds for select
  using (exists (
    select 1 from public.user_handpans uh
    where uh.id = user_handpan_id and (uh.user_id = auth.uid() or uh.is_audio_shared)
  ));

-- The sounds a note_map asks for: one per note label, matched by storage path.
create or replace function public.note_map_sounds(p_note_map jsonb)
returns table (note_label text, sound_id uuid)
language sql stable security definer set search_path = public
as $$
  select distinct on (l.note_label) l.note_label, s.id
  from jsonb_array_elements(coalesce(p_note_map, '[]'::jsonb)) tf
  cross join lateral (
    select coalesce(nullif(tf->>'assignedNumber', ''), concat(tf->>'note', tf->>'octave')) as note_label
  ) l
  join sound_samples s on s.storage_path = tf->>'audio_url'
  where coalesce(tf->>'audio_url', '') <> ''
  order by l.note_label;
$$;

-- Keeps handpan_sounds in step with note_map. A link that already exists is
-- kept as long as the note still uses that sound (so a copy keeps playing
-- even if the original is later unshared); a new link needs can_use_sound.
create or replace function public.sync_handpan_sounds()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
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

-- Only the trigger uses these two; clients can't call them directly.
revoke execute on function public.note_map_sounds(jsonb) from public, anon, authenticated;
revoke execute on function public.sync_handpan_sounds() from public, anon, authenticated;

drop trigger if exists user_handpans_sync_sounds on public.user_handpans;
create trigger user_handpans_sync_sounds
  after insert or update of note_map on public.user_handpans
  for each row execute function public.sync_handpan_sounds();

-- Storage: read a recording when its sound is usable (via sound_samples RLS).
-- The older "handpan-audio read: owner or shared" rule stays for now.
drop policy if exists "handpan-audio read: usable sound" on storage.objects;
create policy "handpan-audio read: usable sound"
  on storage.objects for select
  using (
    bucket_id = 'handpan-audio'
    and exists (select 1 from public.sound_samples s where s.storage_path = storage.objects.name)
  );

-- ── Backfill ────────────────────────────────────────────────────────────────

-- Every recording in the bucket becomes a sound, including ones no handpan
-- uses any more. File names start with the pitch, e.g. 'Cs4_kurd_1a2b3c4d_00001.wav'.
insert into public.sound_samples (storage_path, note, octave, recorded_by, created_at)
select o.name,
       replace((regexp_match(o.name, '^([A-G]s?)(\d)_'))[1], 's', '#'),
       ((regexp_match(o.name, '^([A-G]s?)(\d)_'))[2])::int,
       -- Storage keeps the uploader's id even after the account is deleted
       (select u.id from auth.users u where u.id = o.owner),
       o.created_at
from storage.objects o
where o.bucket_id = 'handpan-audio'
on conflict (storage_path) do nothing;

-- Which handpan each was recorded on, and its builder/scale.
update public.sound_samples s
set recorded_on_handpan = r.user_handpan_id,
    recorded_by = coalesce(s.recorded_by, r.owner),
    builder = uh.builder,
    scale_name = uh.scale_name
from public.handpan_audio_recordings r
join public.user_handpans uh on uh.id = r.user_handpan_id
where r.storage_path = s.storage_path;

-- Link every existing handpan to the sounds its note_map plays (trusted as is).
insert into public.handpan_sounds (user_handpan_id, sound_id, note_label)
select uh.id, w.sound_id, w.note_label
from public.user_handpans uh
cross join lateral public.note_map_sounds(uh.note_map) w
on conflict do nothing;
