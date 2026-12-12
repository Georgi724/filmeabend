-- Filme löschen nur noch durch Admins (eigene Vorschläge laufen über fa_unsuggest)
drop policy if exists fa_movies_delete on fa_movies;
create policy fa_movies_delete on fa_movies for delete to authenticated
  using (exists (select 1 from fa_members where id = fa_me() and is_admin));
