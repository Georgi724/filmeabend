# Filmabend

Web-App für Filmabende mit Freunden: Vorschläge sammeln, gemeinsam swipen, Film übernehmen, bewerten.

- **Stack:** statisches HTML + Vanilla JS (ES-Module, kein Build), Supabase (Postgres, Auth, Realtime, Edge Functions), Hosting auf Vercel
- **Konten:** Name + Passwort. Beim ersten Login Einladungscode (Admins erstellen Links im Profil).
- **Filmdaten:** TMDB über die Edge Function `fa-search` (Secret `TMDB_API_KEY`), Streamingdaten von JustWatch über TMDB

## Ablauf eines Filmabends

0. **Planen (optional)** – Termin, Uhrzeit und Ort anlegen (Orte aus eurem Verlauf), alle sagen zu oder ab. Es gibt immer nur einen Filmabend (geplant oder laufend). Am Tag selbst startet man den Abend direkt aus der Karte; alle Zusagen sind dann in der Runde, der geplante Ort ist beim Übernehmen vorausgewählt.

1. **Lobby** – jemand startet, alle Online-Mitglieder sind dabei. Jeder trägt bis zu 3 Vorschläge ein und drückt „Bereit“.
2. **Swipen** – erst wenn alle bereit sind. Eigene Vorschläge + Systemvorschläge, anonym. Schnelles Swipen geht; wer 4× in Folge in unter 1,2 s wischt, wird pro Karte 3 s gebremst, bis er wieder liest.
3. **Finale** – die bis zu 5 besten Filme (setzen sich 2–4 um ≥ 4 Punkte ab, nur die). Jeder zieht sie in seine Reihenfolge. Platz 1 = n Punkte, Platz 2 = n−1 … Gleichstand: mehr erste Plätze, dann Swipe-Ergebnis.
4. **Auflösung** – sobald alle sortiert haben: Trommelwirbel, die Poster des Abends rattern immer langsamer durch, dann der Gewinner (jetzt mit Namen, wer ihn vorgeschlagen hat).
5. **Übernehmen** – „Den schauen wir“ trägt den Film als heute geschaut ein (Ort, Teilnehmer). Danach zeigt die Startseite „Heute Abend“.
6. **Film starten** – Karte zeigt „Läuft gerade“ mit Restlaufzeit.
7. **Gemeinsam bewerten** – „Film vorbei – jetzt bewerten“ öffnet auf allen Handys der Runde gleichzeitig den Bewertungs-Bildschirm. Jeder bewertet für sich, die Noten der anderen erscheinen erst, wenn alle fertig sind.

Es gibt immer nur einen offenen Abend (eindeutiger Index in der Datenbank). Liegengebliebene Abende (älter als 12 Std.) werden beim nächsten Start geschlossen.

## Struktur

| Pfad | Inhalt |
|---|---|
| `index.html` | Markup |
| `css/` | Styles nach Bereich (`base`, `components`, `home`, `night`, `reveal`, `swiper`, …) |
| `src/main.js` | Einstieg: Navigation, Klick-Verteilung (`data-a="…"`), Start |
| `src/core/` | `state` (Zustand + Abfragen), `data` (Supabase, Laden, Live), `ui` (Render-Registry, Aktionen, Sheet, Toast), `util`, `recommend` (Geschmacksprofile), `config` |
| `src/views/` | Seiten: `auth`, `home`, `watched`, `film`, `rating`, `profile`, `stats`, `series`, `search` |
| `src/night/` | Filmabend: `session` (Ablauf), `deck` (Swipe-Stapel), `view` (Anzeige), `swiper`, `reveal`, `tonight` (laufender Film + gemeinsame Bewertung), `plans` (geplante Abende) |
| `supabase/migrations/` | Datenbankschema (Tabellen mit Präfix `fa_`) |
| `supabase/functions/` | `fa-search` (Suche, Details, Kandidaten), `fa-series` (Filmreihen), `fa-auth` (Konten, Einladungen), `fa-media` (Filmfiguren fürs Profilbild: Besetzung, markierte Szenen) |

Module melden Ansichten mit `view(name, fn)` und Aktionen mit `action(name, fn)` an (`src/core/ui.js`). Nach jedem Laden zeichnet `renderAll()` alles neu.

## Vorschläge

- **Geschmacksprofil** pro Person: Genres, Jahrzehnt, Länge – jeweils relativ zum eigenen Notenschnitt.
- **Gruppenwert:** Durchschnitt der Vorhersagen mit Abzug, wenn jemand den Film wahrscheinlich schlecht findet.
- **Systemvorschläge:** TMDB-Empfehlungen zu euren Lieblingsfilmen, nächster Teil angefangener Reihen, Top-Filme eurer Genres. Mischung 60 % beste, 25 % andere Genres, 15 % Überraschung.
- **Sperre:** Nur deutlich abgelehnte Systemvorschläge (mind. 2 Nein und zwei Drittel Nein unter den Anwesenden, letzte 30 Tage) werden nicht erneut vorgeschlagen.
- **Ergebnis:** Ja = +2, Nein = −2,5, bei Gleichstand entscheidet die Vorhersage.

## Lokal starten

```bash
npx serve .
```

## Profil
- Banner (Filmszene), Profilbild als Filmfigur, bis zu 4 selbst gewählte Lieblingsfilme.
- Geschmacks-Radar (10 Genres, im fremden Profil mit dir zum Vergleich), Notenverteilung, Anwesenheit (Abende, Serien, Stunden), Trophäen in Bronze/Silber/Gold.
- **Geschmack verfeinern**: Genres einschätzen, 5 Fragen (Länge, alte/neue Filme, Stimmung, Kritiken), bekannte Filme schnell bewerten (TMDB, nach Stimmenzahl). Gespeichert in `fa_answers`.
  Im Empfehlungsmodell zählen gemeinsam geschaute Filme voll, Schnellbewertungen 0,7, Lieblingsfilme 1, Antworten wie zwei Beobachtungen – mit mehr echten Daten werden sie automatisch unwichtiger.

## Module
Die App besteht aus einem Kern (Konten, Gruppe, Profile, Leiste **Start · + · Gruppe**, Live-Daten) und Modulen.
Ein Modul meldet sich in `src/core/modules.js` an (`module({...})`) und bekommt dafür automatisch:
eine Kachel auf **Start** (Name + eine Zeile, `wide` für breite Kachel), Aktionen im **„+“-Menü** und den Kopf seiner Seite (`modHero`).

- **Filme** (`src/modules/film.js` + `night/*`, `views/home|watched|stats|film|rating.js`): Seite `#filme` mit Abend/Plan oben und Umschalter Geschaut (`#filme`), Pool (`#filme-pool`), Statistik (`#filme-stats`).
- **Geld** (`src/modules/geld.js`, Tabellen `fa_expenses`, `fa_settlements`): Ausgabe eintragen (gleichmäßig aufgeteilt, Voreinstellung = Runde des laufenden/heutigen Filmabends), Stand pro Person, wenigste nötige Überweisungen, „Erhalten“ bestätigt nur der Empfänger.

Neues Modul: Datei unter `src/modules/`, `module({...})` aufrufen, eine `<section id="s-<id>">` in `index.html`, Route in `PAGES` in `main.js`.
