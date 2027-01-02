-- Bisherige Filme mit Datum zählten alle als Filmabend: festschreiben, damit Abende und Anwesenheit gleich bleiben.
-- Neue Filme: automatisch nur noch, wenn sie an einem Filmabend in der App liefen.
update fa_movies set together = true where status = 'watched' and watched_at is not null and together is null and coalesce(array_length(attendees, 1), 0) = 0;
