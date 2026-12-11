-- Konten: fa_members.user_id ↔ auth.users, Einladungscode (Hash), RLS nur für eingeloggte Mitglieder.
-- (Inhalt wie per MCP angewendet: filmabend_accounts + filmabend_join_auth; Codes werden nicht im Repo gespeichert.)
alter table fa_members add column if not exists user_id uuid unique references auth.users(id) on delete set null;
alter table fa_members add column if not exists invite_hash text;
alter table fa_members add column if not exists claimed boolean generated always as (user_id is not null) stored;
alter table fa_members add column if not exists invited boolean generated always as (invite_hash is not null) stored;
create or replace function public.fa_me() returns uuid language sql stable security definer set search_path = public as $$
  select id from fa_members where user_id = auth.uid() and auth.uid() is not null limit 1 $$;
revoke all on fa_members from anon, authenticated;
grant select (id, name, created_at, claimed, invited) on fa_members to anon, authenticated;
-- Policies: fa_members lesbar für alle; gemeinsame Tabellen (movies, sessions) für fa_me() is not null;
-- persönliche Tabellen (ratings, signals, votes, taste, prefs, comments) schreiben nur member_id = fa_me().
-- fa_join prüft p_member = fa_me().
