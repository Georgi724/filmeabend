-- „Zusammen geschaut“: null = automatisch (die App leitet es ab), true/false = von Hand festgelegt
alter table fa_movies add column if not exists together boolean;
alter table fa_shows add column if not exists together boolean;
-- Ein bestätigter Filmabend setzt auf automatisch zurück (die Runde steht dann in attendees)
create or replace function public.fa_confirm(p_session uuid, p_movie uuid, p_where text)
 returns void language plpgsql security definer set search_path to 'public' as $function$
declare s fa_sessions;
begin
  select * into s from fa_sessions where id = p_session for update;
  if s is null or s.status <> 'done' then raise exception 'Abend ist nicht offen'; end if;
  if fa_me() is null or not (fa_me() = any(s.members)) then raise exception 'Nicht dabei'; end if;
  if not (p_movie = any(s.deck)) then raise exception 'Film gehört nicht zum Abend'; end if;
  update fa_movies set status = 'watched', watched_at = ((now() at time zone 'Europe/Berlin') - interval '6 hours')::date,
         watched_where = nullif(left(coalesce(p_where, ''), 60), ''), attendees = s.members, together = null
   where id = p_movie;
  update fa_sessions set status = 'confirmed', result = p_movie, confirmed_at = now() where id = p_session;
end $function$;
