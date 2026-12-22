-- A clip saved from Listen → Transcribe keeps its transcription: detection
-- options, the take's timing and its (edited) notes. Null: a plain clip.
alter table clips add column if not exists transcription jsonb;
