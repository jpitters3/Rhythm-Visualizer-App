-- Whole-silence and re-entry runs measure different things, so each score says
-- which it was. Null: saved before styles were recorded (left out of history).
alter table public.silent_beat_scores
  add column if not exists style text check (style in ('silence', 'reentry'));
