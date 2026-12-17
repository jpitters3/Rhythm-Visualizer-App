-- Version history for phrases (patterns).
-- A trigger keeps the phrase as it was before a save, at most once every 10
-- minutes of editing, so auto-save's frequent saves don't flood the history.
-- Everyone keeps the last 50; the app shows free members the last 3 and
-- Panafide+ members all of them.

create table public.pattern_versions (
  id uuid primary key default gen_random_uuid(),
  pattern_id uuid not null references public.patterns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  data jsonb not null,
  -- When this version was saved (the phrase's updated_at at the time)
  saved_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index pattern_versions_pattern_created on public.pattern_versions (pattern_id, created_at desc);

alter table public.pattern_versions enable row level security;

-- Read-only to the owner: versions are written by the trigger and the restore function
create policy "pattern_versions_select_own" on public.pattern_versions
  for select to authenticated using (user_id = auth.uid());

-- Keep the 50 newest per phrase
create function public.prune_pattern_versions()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from pattern_versions
  where id in (
    select id from pattern_versions
    where pattern_id = new.pattern_id
    order by created_at desc
    offset 50
  );
  return null;
end $$;

create trigger pattern_versions_prune
  after insert on public.pattern_versions
  for each row execute function public.prune_pattern_versions();

-- Before a phrase's notes change, keep the old notes as a version if the last
-- version is over 10 minutes old (or there's none) and differs from them
create function public.keep_pattern_version()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  last_version record;
begin
  if new.data is not distinct from old.data then
    return new;
  end if;

  select data, created_at into last_version
  from pattern_versions
  where pattern_id = old.id
  order by created_at desc
  limit 1;

  if last_version is null
     or (last_version.created_at < now() - interval '10 minutes'
         and last_version.data is distinct from old.data) then
    insert into pattern_versions (pattern_id, user_id, name, data, saved_at)
    values (old.id, old.user_id, old.name, old.data, old.updated_at);
  end if;
  return new;
end $$;

create trigger patterns_keep_version
  before update of data on public.patterns
  for each row execute function public.keep_pattern_version();

-- Puts a version back. The phrase as it is now is kept as a version first,
-- so restoring never loses anything. Returns the phrase row.
create function public.restore_pattern_version(p_version_id uuid)
returns setof public.patterns
language plpgsql security definer set search_path = public as $$
declare
  v pattern_versions;
begin
  select * into v from pattern_versions
  where id = p_version_id and user_id = auth.uid();
  if not found then
    raise exception 'Version not found';
  end if;

  insert into pattern_versions (pattern_id, user_id, name, data, saved_at)
  select p.id, p.user_id, p.name, p.data, p.updated_at
  from patterns p
  where p.id = v.pattern_id and p.user_id = auth.uid() and p.data is distinct from v.data;

  return query
  update patterns set data = v.data, updated_at = now()
  where id = v.pattern_id and user_id = auth.uid()
  returning *;
end $$;

revoke execute on function public.restore_pattern_version(uuid) from public, anon;
grant execute on function public.restore_pattern_version(uuid) to authenticated;
