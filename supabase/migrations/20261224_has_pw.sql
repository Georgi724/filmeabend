-- Ob ein Konto ein Passwort hat (bisherige Konten: ja; per Link angelegte: nein, bis eins gesetzt wird)
alter table fa_members add column if not exists has_pw boolean not null default true;
create or replace function fa_mark_pw() returns void language sql security definer set search_path = public as $$
  update fa_members set has_pw = true where id = fa_me();
$$;
revoke all on function fa_mark_pw() from public, anon;
grant execute on function fa_mark_pw() to authenticated;
grant select (has_pw) on fa_members to authenticated;
