alter table public.fa_movies
  add column if not exists poster text,
  add column if not exists overview text,
  add column if not exists ext_id text;
