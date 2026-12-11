alter table public.fa_movies add column if not exists watched_where text check (char_length(watched_where) <= 60);

create table public.fa_comments (
  id uuid primary key default gen_random_uuid(),
  movie_id uuid not null references public.fa_movies(id) on delete cascade,
  member_id uuid not null references public.fa_members(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index fa_comments_movie_idx on public.fa_comments(movie_id, created_at);
alter table public.fa_comments enable row level security;
create policy fa_comments_read on public.fa_comments for select to anon, authenticated using (true);
create policy fa_comments_insert on public.fa_comments for insert to anon, authenticated with check (true);
create policy fa_comments_delete on public.fa_comments for delete to anon, authenticated using (true);
alter publication supabase_realtime add table public.fa_comments;
