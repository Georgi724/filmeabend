-- Filmabend-Ablauf: lobby → swipe → done (Ergebnis) → confirmed (Film übernommen) | cancelled
alter table fa_sessions drop constraint if exists fa_sessions_status_check;
alter table fa_sessions add constraint fa_sessions_status_check check (status in ('lobby','swipe','done','confirmed','cancelled'));
alter table fa_sessions add column if not exists ranking jsonb;
alter table fa_sessions add column if not exists confirmed_at timestamptz;

update fa_sessions s set status = 'confirmed', confirmed_at = coalesce(finished_at, created_at)
 where status = 'done' and exists (select 1 from fa_movies m where m.id = s.result and m.status = 'watched');
update fa_sessions set status = 'cancelled' where status = 'done';

-- Immer nur ein offener Filmabend gleichzeitig
create unique index if not exists fa_sessions_one_open on fa_sessions ((true)) where status in ('lobby','swipe','done');

-- Film übernehmen: als heute geschaut eintragen und Abend abschließen (atomar)
create or replace function public.fa_confirm(p_session uuid, p_movie uuid, p_where text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare s fa_sessions;
begin
  select * into s from fa_sessions where id = p_session for update;
  if s is null or s.status <> 'done' then raise exception 'Abend ist nicht offen'; end if;
  if fa_me() is null or not (fa_me() = any(s.members)) then raise exception 'Nicht dabei'; end if;
  if not (p_movie = any(s.deck)) then raise exception 'Film gehört nicht zum Abend'; end if;
  update fa_movies set status = 'watched', watched_at = (now() at time zone 'Europe/Berlin')::date,
         watched_where = nullif(left(coalesce(p_where, ''), 60), ''), attendees = s.members
   where id = p_movie;
  update fa_sessions set status = 'confirmed', result = p_movie, confirmed_at = now() where id = p_session;
end $$;
revoke execute on function public.fa_confirm(uuid, uuid, text) from public, anon;
grant execute on function public.fa_confirm(uuid, uuid, text) to authenticated;
revoke execute on function public.fa_ready(uuid, boolean) from public, anon;
revoke execute on function public.fa_join(uuid, uuid) from public, anon;
revoke execute on function public.fa_me() from public, anon;
