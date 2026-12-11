alter table public.fa_ratings add column if not exists seen boolean not null default true;
alter table public.fa_ratings alter column rating drop not null;
alter table public.fa_ratings drop constraint if exists fa_ratings_rating_check;
alter table public.fa_ratings add constraint fa_ratings_rating_check check (
  (seen and rating is not null and rating between 1 and 10 and rating * 2 = round(rating * 2)) or (not seen and rating is null));
alter table public.fa_movies add column if not exists genre_ids int[] not null default '{}';
alter table public.fa_movies add column if not exists tmdb_rating numeric(3,1);
