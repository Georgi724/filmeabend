create table public.fa_taste (
  member_id uuid not null references public.fa_members(id) on delete cascade,
  tmdb_id int not null,
  title text,
  year int,
  rating numeric(3,1) not null check (rating between 1 and 10),
  genre_ids int[] not null default '{}',
  source text not null default 'letterboxd',
  created_at timestamptz not null default now(),
  primary key (member_id, tmdb_id)
);
alter table public.fa_taste enable row level security;
create policy fa_taste_read on public.fa_taste for select to anon, authenticated using (true);
create policy fa_taste_insert on public.fa_taste for insert to anon, authenticated with check (true);
create policy fa_taste_update on public.fa_taste for update to anon, authenticated using (true) with check (true);
create policy fa_taste_delete on public.fa_taste for delete to anon, authenticated using (true);
