-- Geschmack verfeinern + Lieblingsfilme: eine Tabelle für alle Antworten.
-- Die alten Tabellen fa_taste / fa_prefs (früheres „Verfeinern“) bleiben unverändert; ihre Daten werden übernommen.
-- kind: genre (Regler je Genre, key = TMDB-Genre-ID, value −2…+2), q (Fragen, key = Frage, value = Antwortindex),
--       film (Schnellbewertung, key = TMDB-ID, value = Note), skip (nicht gesehen), fav (Lieblingsfilm, value = Position)
create table if not exists fa_answers (
  member_id uuid not null references fa_members(id) on delete cascade,
  kind text not null check (kind in ('genre','q','film','skip','fav')),
  key text not null check (length(key) <= 40),
  value numeric,
  meta jsonb,
  updated_at timestamptz not null default now(),
  primary key (member_id, kind, key)
);
alter table fa_answers enable row level security;
create policy fa_answers_read on fa_answers for select to authenticated using (fa_me() is not null);
create policy fa_answers_ins on fa_answers for insert to authenticated with check (member_id = fa_me());
create policy fa_answers_upd on fa_answers for update to authenticated using (member_id = fa_me()) with check (member_id = fa_me());
create policy fa_answers_del on fa_answers for delete to authenticated using (member_id = fa_me());
grant select, insert, update, delete on fa_answers to authenticated;

insert into fa_answers (member_id, kind, key, value, meta)
select member_id, 'film', tmdb_id::text, rating, jsonb_build_object('title', title, 'year', year, 'genre_ids', coalesce(to_jsonb(genre_ids), '[]'::jsonb))
from fa_taste where tmdb_id is not null and rating is not null
on conflict do nothing;
insert into fa_answers (member_id, kind, key, value)
select member_id, 'genre', g::text, 1 from fa_prefs, unnest(likes) g where likes is not null on conflict do nothing;
insert into fa_answers (member_id, kind, key, value)
select member_id, 'genre', g::text, -1 from fa_prefs, unnest(dislikes) g where dislikes is not null on conflict do nothing;
