# Filmabend

Kleine Web-App für Filmabende mit Freunden: gemeinsamer Film-Pool, automatischer Filmvorschlag für den Abend und Bewertungen.

- **Stack:** statisches HTML + Vanilla JS (ES-Module, kein Build), Supabase (Postgres + Realtime), Hosting auf Vercel
- **Login:** Vollbild-Namensauswahl beim Öffnen (kein Passwort)
- **Anwesenheit:** Supabase Presence erkennt, wer die App gerade offen hat → zählt automatisch als „heute dabei“ (manuell an-/abwählbar)
- **Filmsuche:** Edge Function `fa-search` – TMDB, sobald das Secret `TMDB_API_KEY` gesetzt ist, sonst Wikipedia (mit Postern, deutschen Titeln)

## Struktur

| Datei | Inhalt |
|---|---|
| `index.html` | Markup + Styles |
| `src/main.js` | Daten laden (Supabase), Realtime, Rendering, Aktionen |
| `src/recommend.js` | Geschmacksprofile, Vorhersage pro Person, Gruppenwert |
| `src/config.js` | Supabase-URL + Publishable Key |
| `supabase/migrations/` | Datenbankschema (Tabellen mit Präfix `fa_`) |
| `supabase/functions/fa-search/` | Filmsuche (Proxy zu TMDB bzw. Wikipedia) |

## Auswahl-Logik

Für alle Anwesenden:
- „Nein“ von einer anwesenden Person → Film fällt raus
- „Ja“ = +2, „Egal“ = 0, keine Angabe = −0,5
- +bis zu 1 für Filme, die lange im Pool liegen (30 Tage)
- +0,25 pro geschautem Film seit dem letzten Vorschlag derselben Person (max. +1)

## Datenmodell (für spätere Vorhersagen)

- `fa_members` – Personen
- `fa_movies` – Filme (`status` = `pool` | `watched`, `watched_at`, `attendees`, `tmdb_id` für später)
- `fa_signals` – Ja/Egal/Nein pro Person und Film
- `fa_ratings` – Note 1–10 pro Person und Film

## Lokal starten

```bash
npx serve .
```

## Deploy

Repo in Vercel importieren → Framework Preset „Other“, kein Build-Command, Output-Verzeichnis `.` → Deploy.

## Datenquellen

- Filmdaten & Poster: [TMDB](https://www.themoviedb.org) – *This product uses the TMDB API but is not endorsed or certified by TMDB.*
- Streaming-Verfügbarkeit: JustWatch (über TMDB)
- Fallback ohne Key: Wikipedia

Der TMDB-Token liegt als Edge-Function-Secret `TMDB_API_KEY` in Supabase (nicht im Repo).
