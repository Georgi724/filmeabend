-- Bereits angewendet im Supabase-Projekt "studium" (dzmwhyzqtonyaznwehzv).
create table public.fa_members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 30),
  created_at timestamptz not null default now()
);
create unique index fa_members_name_key on public.fa_members (lower(trim(name)));

create table public.fa_movies (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 120),
  year int check (year between 1880 and 2100),
  genre text,
  tmdb_id int,
  status text not null default 'pool' check (status in ('pool','watched')),
  added_by uuid references public.fa_members(id) on delete set null,
  added_at timestamptz not null default now(),
  watched_at date,
  attendees uuid[] not null default '{}'
);
create index fa_movies_status_idx on public.fa_movies(status);

create table public.fa_signals (
  movie_id uuid not null references public.fa_movies(id) on delete cascade,
  member_id uuid not null references public.fa_members(id) on delete cascade,
  value text not null check (value in ('up','meh','down')),
  updated_at timestamptz not null default now(),
  primary key (movie_id, member_id)
);

create table public.fa_ratings (
  movie_id uuid not null references public.fa_movies(id) on delete cascade,
  member_id uuid not null references public.fa_members(id) on delete cascade,
  rating int not null check (rating between 1 and 10),
  rated_at timestamptz not null default now(),
  primary key (movie_id, member_id)
);

alter table public.fa_members enable row level security;
alter table public.fa_movies enable row level security;
alter table public.fa_signals enable row level security;
alter table public.fa_ratings enable row level security;

-- Offene Gruppen-App ohne Auth: jeder mit dem Link darf lesen/schreiben.
create policy fa_members_read on public.fa_members for select to anon, authenticated using (true);
create policy fa_members_insert on public.fa_members for insert to anon, authenticated with check (true);

create policy fa_movies_read on public.fa_movies for select to anon, authenticated using (true);
create policy fa_movies_insert on public.fa_movies for insert to anon, authenticated with check (true);
create policy fa_movies_update on public.fa_movies for update to anon, authenticated using (true) with check (true);
create policy fa_movies_delete on public.fa_movies for delete to anon, authenticated using (true);

create policy fa_signals_read on public.fa_signals for select to anon, authenticated using (true);
create policy fa_signals_insert on public.fa_signals for insert to anon, authenticated with check (true);
create policy fa_signals_update on public.fa_signals for update to anon, authenticated using (true) with check (true);
create policy fa_signals_delete on public.fa_signals for delete to anon, authenticated using (true);

create policy fa_ratings_read on public.fa_ratings for select to anon, authenticated using (true);
create policy fa_ratings_insert on public.fa_ratings for insert to anon, authenticated with check (true);
create policy fa_ratings_update on public.fa_ratings for update to anon, authenticated using (true) with check (true);
create policy fa_ratings_delete on public.fa_ratings for delete to anon, authenticated using (true);

alter publication supabase_realtime add table public.fa_members, public.fa_movies, public.fa_signals, public.fa_ratings;
