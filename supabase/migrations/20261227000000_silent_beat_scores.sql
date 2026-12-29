-- Silent Beat challenge scores: one row per completed level, so players can
-- watch their timing drift shrink over time.
create table public.silent_beat_scores (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users not null,
  level integer not null,
  avg_drift_ms float not null,
  rounds jsonb not null default '[]'::jsonb, -- per-round { deviationMs, strikes }
  created_at timestamptz default now()
);

alter table public.silent_beat_scores enable row level security;

create policy "Users can insert their own silent beat scores"
  on public.silent_beat_scores for insert
  with check (auth.uid() = user_id);

create policy "Users can view their own silent beat scores"
  on public.silent_beat_scores for select
  using (auth.uid() = user_id);

create index silent_beat_scores_user_id_idx on public.silent_beat_scores (user_id);
