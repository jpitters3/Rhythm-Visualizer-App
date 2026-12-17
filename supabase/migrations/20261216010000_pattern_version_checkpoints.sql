-- Save checkpoints: a manual Save always keeps the phrase as saved, labelled
-- "Saved" in version history. Auto-save still keeps the version before an
-- editing session (keep_pattern_version, at most once every 10 minutes).

alter table public.pattern_versions
  add column kind text not null default 'auto' check (kind in ('auto', 'saved'));

-- Keeps the phrase as it is now as a "Saved" version. If the newest version
-- already has these notes, it becomes the checkpoint instead of a duplicate.
create function public.keep_pattern_checkpoint(p_pattern_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  p patterns;
  newest pattern_versions;
begin
  select * into p from patterns where id = p_pattern_id and user_id = auth.uid();
  if not found then
    raise exception 'Phrase not found';
  end if;

  select * into newest from pattern_versions
  where pattern_id = p.id
  order by created_at desc
  limit 1;

  if found and newest.data is not distinct from p.data then
    update pattern_versions set kind = 'saved', saved_at = p.updated_at where id = newest.id;
  else
    insert into pattern_versions (pattern_id, user_id, name, data, saved_at, kind)
    values (p.id, p.user_id, p.name, p.data, p.updated_at, 'saved');
  end if;
end $$;

revoke execute on function public.keep_pattern_checkpoint(uuid) from public, anon;
grant execute on function public.keep_pattern_checkpoint(uuid) to authenticated;
