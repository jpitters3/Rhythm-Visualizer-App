-- Tell students who unlocked a course about newly published lessons.
-- A lesson is "new" while it sits in a published section and announced_at is
-- null; the course editor offers to announce (or skip) after each save.

alter table public.lessons add column if not exists announced_at timestamptz;

-- Everything published so far predates this feature: nothing to announce
update public.lessons set announced_at = coalesce(created_at, now()) where announced_at is null;

-- The course's owner, or an admin
create or replace function public.can_manage_course(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from courses where id = p_course_id and owner_id = auth.uid())
      or exists (select 1 from profiles where user_id = auth.uid() and role = 'admin');
$$;

-- Students to tell: unlocked the course, haven't archived it, aren't the author
create or replace function public.course_update_recipients(p_course_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select distinct uc.user_id
  from user_courses uc
  join courses c on c.id = uc.course_id
  where uc.course_id = p_course_id
    and not coalesce(uc.is_archived, false)
    and uc.user_id <> c.owner_id
    and uc.user_id <> auth.uid();
$$;

-- What the editor shows: unannounced published lessons, and how many students would hear
create or replace function public.course_update_pending(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not can_manage_course(p_course_id) then
    raise exception 'Not allowed to manage this course';
  end if;

  return jsonb_build_object(
    'lessons', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title) order by s.order_index, l.order_index)
      from lessons l join sections s on s.id = l.section_id
      where s.course_id = p_course_id and s.is_published and l.announced_at is null
    ), '[]'::jsonb),
    'students', (select count(*) from course_update_recipients(p_course_id))
  );
end;
$$;

-- Marks the pending lessons announced; with p_notify, notifies the students.
-- Returns the notified students' ids so the client can email them.
create or replace function public.announce_course_update(p_course_id uuid, p_note text default null, p_notify boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_course   text;
  v_lessons  jsonb;
  v_count    int;
  v_titles   text;
  v_title    text;
  v_body     text;
  v_students uuid[] := '{}';
begin
  if not can_manage_course(p_course_id) then
    raise exception 'Not allowed to manage this course';
  end if;

  with announced as (
    update lessons l set announced_at = now()
    from sections s
    where s.id = l.section_id and s.course_id = p_course_id and s.is_published and l.announced_at is null
    returning l.id, l.title, s.order_index as s_idx, l.order_index as l_idx
  )
  select jsonb_agg(jsonb_build_object('id', id, 'title', title) order by s_idx, l_idx), count(*)
  into v_lessons, v_count
  from announced;

  if v_count = 0 or not p_notify then
    return jsonb_build_object('lessons', coalesce(v_lessons, '[]'::jsonb), 'student_ids', '[]'::jsonb);
  end if;

  select title into v_course from courses where id = p_course_id;
  select string_agg(t, ', ') into v_titles
  from (select e->>'title' as t from jsonb_array_elements(v_lessons) e limit 3) x;
  if v_count > 3 then v_titles := v_titles || ' and ' || (v_count - 3) || ' more'; end if;

  v_title := case when v_count = 1 then 'New lesson' else v_count || ' new lessons' end
             || ' in ' || coalesce(v_course, 'your course');
  v_body := coalesce(nullif(trim(p_note), '') || E'\n\n', '') || v_titles;

  select coalesce(array_agg(r), '{}') into v_students from course_update_recipients(p_course_id) r;

  insert into notifications (user_id, type, title, body, data)
  select uid, 'course_update', v_title, v_body,
         jsonb_build_object('course_id', p_course_id, 'lesson_ids', (select jsonb_agg(e->'id') from jsonb_array_elements(v_lessons) e))
  from unnest(v_students) uid;

  return jsonb_build_object('lessons', v_lessons, 'student_ids', to_jsonb(v_students), 'title', v_title, 'body', v_body);
end;
$$;

-- Helpers only: the recipient list would reveal who is enrolled in any course
revoke all on function public.can_manage_course(uuid) from public, anon, authenticated;
revoke all on function public.course_update_recipients(uuid) from public, anon, authenticated;
revoke all on function public.course_update_pending(uuid) from public, anon;
revoke all on function public.announce_course_update(uuid, text, boolean) from public, anon;
grant execute on function public.course_update_pending(uuid) to authenticated;
grant execute on function public.announce_course_update(uuid, text, boolean) to authenticated;
