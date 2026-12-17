-- keep_pattern_checkpoint now says whether Save kept a new version (true) or
-- the notes matched the newest version (false), so the app can say "No change"

drop function public.keep_pattern_checkpoint(uuid);

create function public.keep_pattern_checkpoint(p_pattern_id uuid)
returns boolean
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
    return false;
  end if;

  insert into pattern_versions (pattern_id, user_id, name, data, saved_at, kind)
  values (p.id, p.user_id, p.name, p.data, p.updated_at, 'saved');
  return true;
end $$;

revoke execute on function public.keep_pattern_checkpoint(uuid) from public, anon;
grant execute on function public.keep_pattern_checkpoint(uuid) to authenticated;
