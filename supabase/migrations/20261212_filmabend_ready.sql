-- Lobby: jeder meldet sich „Bereit“; Swipen startet erst, wenn alle bereit sind.
alter table fa_sessions add column if not exists ready uuid[] not null default '{}';
create or replace function public.fa_ready(p_session uuid, p_on boolean) returns void
language sql security definer set search_path to 'public' as $$
  update public.fa_sessions
     set ready = case when p_on then (select array_agg(distinct x) from unnest(ready || fa_me()) x)
                      else array_remove(ready, fa_me()) end
   where id = p_session and status = 'lobby' and fa_me() is not null and fa_me() = any(members);
$$;
revoke execute on function public.fa_ready(uuid,boolean) from anon;
-- fa_members.is_admin (Georgi, Niclas)
