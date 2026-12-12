-- Laufender Film und gemeinsame Bewertungsrunde nach dem Film
alter table fa_sessions add column if not exists started_at timestamptz;
alter table fa_sessions add column if not exists rate_at timestamptz;
