// Geschmacksprofile pro Person und Bewertung für die Gruppe.
// Merkmale eines Films: Genres (TMDB-IDs), Jahrzehnt, Länge.

const decade = y => (y ? 'd:' + Math.floor(y / 10) * 10 : null);
const lenBucket = r => (!r ? null : r < 100 ? 'l:kurz' : r <= 140 ? 'l:mittel' : 'l:lang');
export const features = m => [...(m.genre_ids || []).map(g => 'g:' + g), decade(m.year), lenBucket(m.runtime)].filter(Boolean);

// Persönlicher Notenschnitt (jeder bewertet anders streng)
export function meanRating(movies, id) {
  const r = movies.map(m => m.ratings && m.ratings[id]).filter(x => typeof x === 'number');
  return r.length >= 3 ? r.reduce((a, b) => a + b, 0) / r.length : 6.5;
}

// Wie sehr mochte eine Person einen Film – relativ zu ihrem eigenen Schnitt (-1.5 … +1.5)
export function label(m, id, mean = 6.5) {
  const r = m.ratings && m.ratings[id];
  if (typeof r === 'number') return Math.max(-1.5, Math.min(1.5, (r - mean) / 2));
  const s = m.signals && m.signals[id];
  return s === 'up' ? 0.5 : s === 'down' ? -0.8 : s === 'meh' ? 0 : null;
}

// ---------- Antworten aus „Geschmack verfeinern“ ----------
// Werden von data.js gesetzt: pro Person Zusatzfilme (Schnellbewertung, Lieblingsfilme) und Vorannahmen je Merkmal.
const EXTRA = {};
const OLD = ['d:1920', 'd:1930', 'd:1940', 'd:1950', 'd:1960', 'd:1970', 'd:1980'];
// Fragen: Antwortindex → Vorannahmen je Merkmal (−1 … +1)
export const QUESTIONS = [
  { key: 'len', q: 'Wie lang darf ein Film sein?', a: ['Kurz und knackig, unter 1:40', 'Normal, bis etwa 2:20', 'Egal', 'Gern episch, über 2:20'],
    p: [{ 'l:kurz': 0.8, 'l:lang': -0.8 }, { 'l:mittel': 0.4, 'l:lang': -0.4 }, {}, { 'l:lang': 0.8, 'l:kurz': -0.3 }] },
  { key: 'old', q: 'Und ältere Filme, vor 1990?', a: ['Lieber nicht', 'Nur echte Klassiker', 'Egal', 'Gern, auch Unbekannte'],
    p: [Object.fromEntries(OLD.map(f => [f, -0.8])), Object.fromEntries(OLD.map(f => [f, -0.3])), {}, Object.fromEntries(OLD.map(f => [f, 0.6]))] },
  { key: 'new', q: 'Wie wichtig ist dir, dass ein Film neu ist?', a: ['Unwichtig', 'Etwas', 'Am liebsten aktuelle Filme'],
    p: [{}, { 'd:2010': 0.2, 'd:2020': 0.3 }, { 'd:2010': 0.4, 'd:2020': 0.8 }] },
  { key: 'mood', q: 'Wonach ist dir bei einem Filmabend meistens?', a: ['Leichte Unterhaltung', 'Beides', 'Schwere Kost, die nachwirkt'],
    p: [{ 'g:35': 0.5, 'g:16': 0.3, 'g:10751': 0.3, 'g:18': -0.3, 'g:10752': -0.4, 'g:36': -0.3 }, {}, { 'g:18': 0.5, 'g:10752': 0.3, 'g:36': 0.3, 'g:35': -0.3, 'g:10751': -0.4 }] },
  { key: 'critics', q: 'Wie viel geben dir gute Kritiken?', a: ['Wenig, ich mag auch Trash', 'Etwas', 'Viel, ich will Top-Filme'], tmdb: [0.2, 0.5, 0.8] },
];
export const GENRE_LEVELS = ['Nein', 'Eher nicht', 'Egal', 'Gern', 'Liebe ich'];
export function setAnswers(rows) {
  for (const k of Object.keys(EXTRA)) delete EXTRA[k];
  for (const r of rows || []) {
    const e = EXTRA[r.member_id] || (EXTRA[r.member_id] = { films: [], prior: {}, tmdb: null });
    const v = Number(r.value), meta = r.meta || {};
    if (r.kind === 'genre') e.prior['g:' + r.key] = (e.prior['g:' + r.key] || 0) + v * 0.5;
    else if (r.kind === 'q') {
      const q = QUESTIONS.find(x => x.key === r.key); if (!q) continue;
      if (q.tmdb) e.tmdb = q.tmdb[v] ?? null;
      else for (const [f, x] of Object.entries(q.p[v] || {})) e.prior[f] = (e.prior[f] || 0) + x;
    } else if (r.kind === 'film' || r.kind === 'fav') {
      e.films.push({ tmdb_id: Number(r.key), genre_ids: meta.genre_ids || [], year: meta.year || null, runtime: meta.runtime || null, rating: r.kind === 'fav' ? 10 : v, fav: r.kind === 'fav' });
    }
  }
}

// Profil: Gewicht je Merkmal, mit Dämpfung bei wenigen Daten.
// Gemeinsam geschaute Filme zählen voll, Schnellbewertungen und Lieblingsfilme etwas weniger,
// Antworten auf die Fragen wie zwei Beobachtungen (werden mit mehr echten Daten immer unwichtiger).
export function profile(movies, id) {
  const sum = {}, n = {}, mean = meanRating(movies, id), e = EXTRA[id];
  const add = (f, l, w) => { sum[f] = (sum[f] || 0) + l * w; n[f] = (n[f] || 0) + w; };
  const seen = new Set();
  for (const m of movies) {
    const l = label(m, id, mean);
    if (l === null) continue;
    if (m.tmdb_id && typeof (m.ratings || {})[id] === 'number') seen.add(m.tmdb_id);
    for (const f of features(m)) add(f, l, 1);
  }
  if (e) {
    for (const x of e.films) {
      if (seen.has(x.tmdb_id)) continue;
      const l = Math.max(-1.5, Math.min(1.5, (x.rating - mean) / 2));
      for (const f of features(x)) add(f, l, x.fav ? 1 : 0.7);
    }
    for (const [f, p] of Object.entries(e.prior)) add(f, Math.max(-1.2, Math.min(1.2, p)), 2);
  }
  const w = { _mean: mean, _tmdb: e && e.tmdb != null ? e.tmdb : 0.5 };
  for (const f in sum) w[f] = sum[f] / (n[f] + 3);
  return w;
}

// Geschätzte Note (1–10) einer Person für einen Film
export function predict(m, id, prof = {}) {
  let p = (prof._mean || 6.5) + (m.tmdb_rating ? (m.tmdb_rating - 7) * (prof._tmdb ?? 0.5) : 0);
  const ws = features(m).map(f => prof[f] || 0);
  if (ws.length) p += 2.2 * ws.reduce((a, b) => a + b, 0) / Math.sqrt(ws.length);
  // Einzelnes Swipe-Urteil zählt mit, aber nicht übermäßig
  const s = m.signals && m.signals[id];
  if (s === 'up') p += 1;
  if (s === 'down') p -= 1.5;
  return Math.max(1, Math.min(10, p));
}

// Gruppenwert: Durchschnitt mit Abzug, wenn jemand den Film wahrscheinlich schlecht findet
export function groupScore(m, ids, profs) {
  if (!ids.length) return 0;
  const ps = ids.map(id => predict(m, id, profs[id]));
  const mean = ps.reduce((a, b) => a + b, 0) / ps.length;
  return mean - 0.8 * Math.max(0, 6 - Math.min(...ps));
}

// Stärkste Genres der Gruppe (für die Genre-Suche)
export function topGenres(ids, profs, movies) {
  const g = {};
  for (const id of ids) for (const [f, w] of Object.entries(profs[id] || {})) if (f.startsWith('g:')) g[f] = (g[f] || 0) + w;
  let list = Object.entries(g).filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).map(([f]) => Number(f.slice(2)));
  if (!list.length) { // noch keine Bewertungen: häufigste Genres eurer geschauten Filme
    const c = {};
    for (const m of movies) for (const id of m.genre_ids || []) c[id] = (c[id] || 0) + 1;
    list = Object.entries(c).sort((a, b) => b[1] - a[1]).map(([id]) => Number(id));
  }
  return list.slice(0, 3);
}

// Für die Ansicht „Dein Geschmack“: dein Schnitt je Merkmal im Vergleich zu deinem Gesamtschnitt
export function tasteStats(movies, id) {
  const rated = movies.filter(m => m.ratings && typeof m.ratings[id] === 'number');
  const mean = rated.length ? rated.reduce((a, m) => a + m.ratings[id], 0) / rated.length : null;
  const by = {};
  for (const m of rated) for (const f of features(m)) (by[f] = by[f] || []).push(m.ratings[id]);
  const stats = Object.entries(by).map(([f, r]) => {
    const avg = r.reduce((a, b) => a + b, 0) / r.length;
    return { f, n: r.length, avg, diff: avg - mean };
  });
  return { mean, n: rated.length, stats };
}
