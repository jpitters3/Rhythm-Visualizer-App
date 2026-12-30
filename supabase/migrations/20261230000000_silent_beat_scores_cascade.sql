-- Deleting an account deletes its Silent Beat scores. Without this, anyone
-- with a saved score can't be deleted.
alter table public.silent_beat_scores
  drop constraint if exists silent_beat_scores_user_id_fkey,
  add constraint silent_beat_scores_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade;
