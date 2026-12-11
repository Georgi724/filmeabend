alter table public.fa_movies add column if not exists runtime int check (runtime between 1 and 600);
