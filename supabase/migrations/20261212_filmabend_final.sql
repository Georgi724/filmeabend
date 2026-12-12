-- Finalrunde: nach dem Swipen sortiert jeder die Top-Filme (bis zu 5) nach Priorität.
-- lobby → swipe → final → done → confirmed | cancelled
alter table fa_sessions drop constraint if exists fa_sessions_status_check;
alter table fa_sessions add constraint fa_sessions_status_check check (status in ('lobby','swipe','final','done','confirmed','cancelled'));
alter table fa_sessions add column if not exists finalists uuid[];
alter table fa_sessions add column if not exists final jsonb not null default '{}'::jsonb;

drop index if exists fa_sessions_one_open;
create unique index fa_sessions_one_open on fa_sessions ((true)) where status in ('lobby','swipe','final','done');

-- Eigene Reihenfolge abgeben (atomar, nur eigene Stimme, nur Finalfilme)
create or replace function public.fa_final_vote(p_session uuid, p_order uuid[]) returns void
language plpgsql security definer set search_path to 'public' as $$
declare s fa_sessions; me uuid := fa_me();
begin
  select * into s from fa_sessions where id = p_session for update;
  if s is null or s.status <> 'final' then raise exception 'Finale ist nicht offen'; end if;
  if me is null or not (me = any(s.members)) then raise exception 'Nicht dabei'; end if;
  if p_order is null or cardinality(p_order) <> cardinality(s.finalists)
     or not (p_order @> s.finalists and s.finalists @> p_order) then raise exception 'Ungültige Reihenfolge'; end if;
  update fa_sessions set final = coalesce(final, '{}'::jsonb) || jsonb_build_object(me::text, to_jsonb(p_order)) where id = p_session;
end $$;
revoke execute on function public.fa_final_vote(uuid, uuid[]) from public, anon;
grant execute on function public.fa_final_vote(uuid, uuid[]) to authenticated;
