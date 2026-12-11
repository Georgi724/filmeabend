alter table public.fa_ratings drop constraint if exists fa_ratings_rating_check;
alter table public.fa_ratings alter column rating type numeric(3,1) using rating::numeric(3,1);
alter table public.fa_ratings add constraint fa_ratings_rating_check check (rating between 1 and 10 and rating * 2 = round(rating * 2));
