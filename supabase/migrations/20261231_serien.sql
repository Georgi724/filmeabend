-- Modul Serien: Serien (aus TMDB) und Bewertungen – gesamt (season = 0) und je Staffel (season = 1, 2, …)
create table if not exists fa_shows (
  id uuid primary key default gen_random_uuid(),
  tmdb_id int unique,
  title text not null,
  year int,
  end_year int,
  poster text,
  seasons jsonb not null default '[]'::jsonb,  -- [{n, name, episodes, year, poster}]
  added_by uuid references fa_members(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists fa_show_ratings (
  show_id uuid not null references fa_shows(id) on delete cascade,
  member_id uuid not null references fa_members(id) on delete cascade,
  season int not null default 0,
  rating numeric(3,1) not null check (rating between 1 and 10),
  rated_at timestamptz not null default now(),
  primary key (show_id, member_id, season)
);
alter table fa_shows enable row level security;
alter table fa_show_ratings enable row level security;
create policy fa_shows_read on fa_shows for select to authenticated using (fa_me() is not null);
create policy fa_shows_insert on fa_shows for insert to authenticated with check (fa_me() is not null and (added_by is null or added_by = fa_me()));
create policy fa_shows_update on fa_shows for update to authenticated using (fa_me() is not null) with check (fa_me() is not null);
create policy fa_shows_delete on fa_shows for delete to authenticated using (added_by = fa_me() or exists (select 1 from fa_members where id = fa_me() and is_admin));
create policy fa_show_ratings_read on fa_show_ratings for select to authenticated using (fa_me() is not null);
create policy fa_show_ratings_insert on fa_show_ratings for insert to authenticated with check (member_id = fa_me());
create policy fa_show_ratings_update on fa_show_ratings for update to authenticated using (member_id = fa_me()) with check (member_id = fa_me());
create policy fa_show_ratings_delete on fa_show_ratings for delete to authenticated using (member_id = fa_me());
grant select, insert, update, delete on fa_shows, fa_show_ratings to authenticated;
alter publication supabase_realtime add table fa_shows, fa_show_ratings;
