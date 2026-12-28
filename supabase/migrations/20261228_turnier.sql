-- Turnier-Modul (Fußballhalle): ein Datensatz pro Besitzer, nur für den Besitzer sichtbar.
-- Die Stärkewerte der Spieler stehen hier drin – deshalb strikt owner = fa_me().
create table if not exists fa_cup (
  owner uuid primary key references fa_members(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table fa_cup enable row level security;
drop policy if exists fa_cup_own on fa_cup;
create policy fa_cup_own on fa_cup for all to authenticated using (owner = fa_me()) with check (owner = fa_me());
revoke all on fa_cup from anon;
grant select, insert, update on fa_cup to authenticated;

-- Startdaten für Georgi: die 15 Spieler, Stärke erstmal 3
insert into fa_cup (owner, data)
select id, jsonb_build_object('players', (
  select jsonb_agg(jsonb_build_object('id', 'p' || n, 'name', nm, 'r', 3) order by n)
  from unnest(array['Georgi','Marlon','Quinn','Niclas','Samuele','Hannes','Kuba','Maurice','David','Efe','Marlon V','Henri','Silas','Nils Junker','Alex']) with ordinality as t(nm, n)
))
from fa_members where name = 'Georgi'
on conflict (owner) do nothing;
