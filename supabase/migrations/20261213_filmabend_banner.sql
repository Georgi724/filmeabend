-- Profilbanner: Szene aus einem Film (TMDB-Backdrop), vertikaler Ausschnitt, Filmtitel
alter table fa_members add column if not exists banner text;
alter table fa_members add column if not exists banner_pos smallint;
alter table fa_members add column if not exists banner_title text;
grant select (banner, banner_pos, banner_title) on fa_members to anon, authenticated;

create or replace function public.fa_set_banner(p_url text, p_pos int default 50, p_title text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if fa_me() is null then raise exception 'Nicht angemeldet'; end if;
  if p_url is not null and p_url !~ '^https://image\.tmdb\.org/t/p/(w[0-9]+|original)/[A-Za-z0-9_-]+\.(jpg|png)$' then raise exception 'Ungültiges Bild'; end if;
  update fa_members set banner = p_url,
         banner_pos = case when p_url is null then null else greatest(0, least(100, coalesce(p_pos, 50))) end,
         banner_title = case when p_url is null then null else nullif(left(coalesce(p_title, ''), 80), '') end
   where id = fa_me();
end $$;
revoke execute on function public.fa_set_banner(text, int, text) from public, anon;
grant execute on function public.fa_set_banner(text, int, text) to authenticated;
