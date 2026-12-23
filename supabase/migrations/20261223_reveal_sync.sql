-- Auflösung synchron: Zeitpunkt des Ergebnisses kommt von der Datenbank-Uhr, nicht vom Handy
create or replace function fa_sessions_finished_at() returns trigger language plpgsql as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' then new.finished_at := now(); end if;
  return new;
end $$;
drop trigger if exists fa_sessions_finished_at on fa_sessions;
create trigger fa_sessions_finished_at before update on fa_sessions for each row execute function fa_sessions_finished_at();
