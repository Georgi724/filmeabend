-- Profilbild als Filmfigur: Ausschnitt ("x,y,zoom") und Rollenname
alter table fa_members add column if not exists avatar_pos text;
alter table fa_members add column if not exists avatar_label text;
grant select (avatar_pos, avatar_label) on fa_members to anon, authenticated;
drop function if exists public.fa_set_avatar(text);
create or replace function public.fa_set_avatar(p_url text, p_pos text default null, p_label text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if fa_me() is null then raise exception 'Nicht angemeldet'; end if;
  if p_url is not null and p_url !~ '^https://image\.tmdb\.org/t/p/(w[0-9]+|original)/[A-Za-z0-9_-]+\.(jpg|png)$' then raise exception 'Ungültiges Bild'; end if;
  if p_pos is not null and p_pos !~ '^[0-9]{1,3}(\.[0-9]+)?,[0-9]{1,3}(\.[0-9]+)?,[0-9](\.[0-9]+)?$' then raise exception 'Ungültiger Ausschnitt'; end if;
  update fa_members set avatar = p_url, avatar_pos = case when p_url is null then null else p_pos end,
         avatar_label = case when p_url is null then null else nullif(left(coalesce(p_label, ''), 60), '') end
   where id = fa_me();
end $$;
revoke execute on function public.fa_set_avatar(text, text, text) from public, anon;
grant execute on function public.fa_set_avatar(text, text, text) to authenticated;
