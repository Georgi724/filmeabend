-- Profilbild (Bild-URL von TMDB), setzen nur über fa_set_avatar
alter table fa_members add column if not exists avatar text;
grant select (avatar) on fa_members to anon, authenticated;
create or replace function public.fa_set_avatar(p_url text) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if fa_me() is null then raise exception 'Nicht angemeldet'; end if;
  if p_url is not null and p_url !~ '^https://image\.tmdb\.org/t/p/w[0-9]+/[A-Za-z0-9_-]+\.(jpg|png)$' then raise exception 'Ungültiges Bild'; end if;
  update fa_members set avatar = p_url where id = fa_me();
end $$;
revoke execute on function public.fa_set_avatar(text) from public, anon;
grant execute on function public.fa_set_avatar(text) to authenticated;
