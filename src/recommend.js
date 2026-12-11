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

// Profil: Gewicht je Merkmal, mit Dämpfung bei wenigen Daten
export function profile(movies, id) {
  const sum = {}, n = {}, mean = meanRating(movies, id);
  for (const m of movies) {
    const l = label(m, id, mean);
    if (l === null) continue;
    for (const f of features(m)) { sum[f] = (sum[f] || 0) + l; n[f] = (n[f] || 0) + 1; }
  }
  const w = { _mean: mean };
  for (const f in sum) w[f] = sum[f] / (n[f] + 3);
  return w;
}

// Geschätzte Note (1–10) einer Person für einen Film
export function predict(m, id, prof = {}) {
  let p = (prof._mean || 6.5) + (m.tmdb_rating ? (m.tmdb_rating - 7) * 0.5 : 0);
  const ws = features(m).map(f => prof[f] || 0);
  if (ws.length) p += 2.2 * ws.reduce((a, b) => a + b, 0) / Math.sqrt(ws.length);
  const s = m.signals && m.signals[id];
  if (s === 'up') p += 1.5;
  if (s === 'down') p -= 3;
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
  // Swipes: Ja-Anteil je Genre (nur Filme ohne Note)
  const sw = {};
  for (const m of movies) {
    const s = m.signals && m.signals[id];
    if ((s !== 'up' && s !== 'down') || (m.ratings && typeof m.ratings[id] === 'number')) continue;
    for (const f of features(m)) if (f.startsWith('g:')) { sw[f] = sw[f] || { y: 0, n: 0 }; sw[f].n++; if (s === 'up') sw[f].y++; }
  }
  return { mean, n: rated.length, stats, swipes: sw };
}

// Ähnlichkeit zweier Personen über gemeinsam bewertete Filme (0–100 %)
export function similarity(movies, a, b) {
  const pairs = movies.filter(m => typeof m.ratings[a] === 'number' && typeof m.ratings[b] === 'number').map(m => [m.ratings[a], m.ratings[b]]);
  if (pairs.length < 3) return null;
  const diff = pairs.reduce((s, [x, y]) => s + Math.abs(x - y), 0) / pairs.length;
  return { pct: Math.round(Math.max(0, 100 - diff * 15)), n: pairs.length };
}
