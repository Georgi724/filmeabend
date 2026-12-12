-- Mehrere können denselben Film vorschlagen: added_by = erster, also_by = weitere
alter table fa_movies add column if not exists also_by uuid[] not null default '{}';
create or replace function public.fa_cosuggest(p_movie uuid) returns void
language sql security definer set search_path to 'public' as $$
  update fa_movies set also_by = (select array_agg(distinct x) from unnest(also_by || fa_me()) x)
   where id = p_movie and status = 'pool' and added_by is not null and added_by <> fa_me() and fa_me() is not null;
$$;
create or replace function public.fa_unsuggest(p_movie uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare m fa_movies; me uuid := fa_me();
begin
  select * into m from fa_movies where id = p_movie for update;
  if m is null or me is null then return; end if;
  if m.added_by = me then
    if cardinality(m.also_by) > 0 then update fa_movies set added_by = m.also_by[1], also_by = m.also_by[2:] where id = p_movie;
    else delete from fa_movies where id = p_movie; end if;
  elsif me = any(m.also_by) then
    update fa_movies set also_by = array_remove(m.also_by, me) where id = p_movie;
  end if;
end $$;
revoke execute on function public.fa_cosuggest(uuid), public.fa_unsuggest(uuid) from public, anon;
grant execute on function public.fa_cosuggest(uuid), public.fa_unsuggest(uuid) to authenticated;
