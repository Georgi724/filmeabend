// Swipe-Stapel für einen Filmabend: eigene Vorschläge + Systemvorschläge.
// Systemvorschläge: 60 % beste Gruppenvorhersage, 25 % andere Genres, 15 % Überraschung.
import { S, watched, pool, suggesters } from '../core/state.js';
import { sb } from '../core/data.js';
import { avg, shuffle, safeUrl, GENRES } from '../core/util.js';
import { profile, groupScore, topGenres } from '../core/recommend.js';
import { seriesState } from '../views/series.js';
import { blankMovie } from '../views/search.js';

const avgOf = (m, ids) => { const r = ids.map(p => m.ratings[p]).filter(x => typeof x === 'number'); return { a: avg(r), n: r.length }; };
// Sperre nur für deutlich abgelehnte Systemvorschläge: In den letzten 30 Tagen haben mindestens 2 der
// Anwesenden und mindestens zwei Drittel derer, die ihn geswipt haben, Nein gesagt. Eigene Vorschläge nie.
const RECENT = 30 * 864e5;
export const cooldown = (m, P) => {
  if (m.added_by) return false;
  const recent = P.filter(p => m.signals[p] && Date.now() - new Date(m.sigAt[p] || 0).getTime() < RECENT);
  const no = recent.filter(p => m.signals[p] === 'down').length;
  return no >= 2 && no >= recent.length * 2 / 3;
};

// Lieblingsfilme der Anwesenden als Ausgangspunkt für TMDB-Empfehlungen
function seeds(P) {
  const W = watched().filter(m => m.tmdb_id);
  const need = Math.min(2, P.length);
  const group = W.map(m => ({ m, ...avgOf(m, P) })).filter(x => x.n >= need).sort((a, b) => b.a - a.a).slice(0, 8).map(x => x.m);
  const each = P.flatMap(p => W.filter(m => typeof m.ratings[p] === 'number').sort((a, b) => b.ratings[p] - a.ratings[p]).slice(0, 2));
  let list = [...new Map([...group, ...each].map(m => [m.tmdb_id, m])).values()];
  if (list.length < 4) list = [...list, ...shuffle(W.filter(m => !list.includes(m))).slice(0, 8 - list.length)];
  const franchise = W.filter(m => { const x = avgOf(m, P); return x.n ? x.a >= 7 : true; }).map(m => m.tmdb_id);
  return { seeds: list.map(m => ({ tmdb_id: m.tmdb_id, title: m.title })), franchise };
}

export async function buildDeck(P) {
  const profs = Object.fromEntries(P.map(p => [p, profile(S.movies, p)]));
  const own = pool().filter(m => suggesters(m).some(id => P.includes(id)));
  const poolLeft = pool().filter(m => !own.includes(m) && !cooldown(m, P))
    .map(m => ({ m, s: groupScore(m, P, profs) })).sort((a, b) => b.s - a.s).slice(0, 4).map(x => x.m);

  const { seeds: sd, franchise } = seeds(P);
  const exclude = S.movies.filter(m => m.tmdb_id).map(m => m.tmdb_id);
  const watchedIds = watched().filter(m => m.tmdb_id).map(m => m.tmdb_id);
  const { data } = await sb.functions.invoke('fa-search', { body: { action: 'candidates', seeds: sd, franchise, genres: topGenres(P, profs, watched()), exclude, watched: watchedIds } });

  const known = new Map(S.movies.filter(m => m.tmdb_id).map(m => [m.tmdb_id, m]));
  const cands = [];
  const consider = (c, extra) => {
    const k = known.get(c.tmdb_id);
    if (!k) { if (!cands.some(o => o.tmdb_id === c.tmdb_id)) cands.push({ ...c, ...extra, signals: {}, ratings: {}, isNew: true }); }
    else if (k.status === 'suggested' && !cooldown(k, P) && !cands.includes(k)) cands.push(Object.assign(k, { source: extra.source || c.source, hits: c.hits || 1 }));
  };
  for (const c of (data && data.results) || []) consider(c, {});
  // Nächster Teil jeder angefangenen Reihe ist immer Kandidat
  for (const x of seriesState()) {
    if (!x.next || cands.some(c => c.tmdb_id === x.next.tmdb_id)) continue;
    consider(x.next, { genre: GENRES[(x.next.genre_ids || [])[0]] || null, reason: `Nächster Teil: ${x.name} (${x.n} von ${x.total} gesehen)`, source: 'franchise', hits: 1 });
  }
  const older = S.movies.filter(m => m.status === 'suggested' && !cooldown(m, P) && !P.some(p => m.signals[p]) && !cands.includes(m) && !(m.tmdb_id && cands.some(c => c.tmdb_id === m.tmdb_id)));
  const ranked = [...cands, ...older]
    .map(m => ({ m, s: groupScore(m, P, profs) + (m.source === 'franchise' ? 0.6 : 0) + (m.hits > 1 ? 0.2 * (m.hits - 1) : 0) }))
    .sort((a, b) => b.s - a.s);

  const nSys = Math.max(6, Math.min(12, 18 - own.length - poolLeft.length));
  const pick = [], g0 = m => (m.genre_ids || [])[0];
  const take = x => { pick.push(x.m); ranked.splice(ranked.indexOf(x), 1); };
  for (const x of ranked.slice(0, Math.ceil(nSys * 0.6))) take(x);
  const used = new Set(pick.map(g0));
  for (const x of ranked.slice()) { if (pick.length >= Math.ceil(nSys * 0.85)) break; if (!used.has(g0(x.m))) { used.add(g0(x.m)); take(x); } }
  for (const x of shuffle(ranked.slice(0, 40))) { if (pick.length >= nSys) break; take(x); }

  // Neue Systemvorschläge speichern
  const news = pick.filter(m => m.isNew), ids = {};
  if (news.length) {
    const rows = news.map(r => ({ title: String(r.title).slice(0, 120), year: r.year || null, genre: r.genre || null, genre_ids: r.genre_ids || [], tmdb_rating: r.tmdb_rating || null, poster: safeUrl(r.poster), overview: r.overview ? String(r.overview).slice(0, 1000) : null, ext_id: r.ext_id, tmdb_id: r.tmdb_id, status: 'suggested', added_by: null, reason: String(r.reason || '').slice(0, 200) }));
    const ins = await sb.from('fa_movies').insert(rows).select('*');
    if (!ins.error) for (const x of ins.data) { ids[x.tmdb_id] = x.id; S.movies.push(blankMovie({ ...x, tmdb_rating: x.tmdb_rating == null ? null : Number(x.tmdb_rating) })); }
  }
  const sys = pick.map(m => m.isNew ? ids[m.tmdb_id] : m.id).filter(Boolean);
  const mine = shuffle([...own, ...poolLeft].map(m => m.id));
  // Mischen: System, Gruppe, System, … (mind. 6 Systemfilme, alle eigenen Vorschläge – auch wenn es mehr als 18 Karten werden)
  const deck = [];
  while (sys.length || mine.length) {
    if (sys.length) deck.push(sys.shift());
    if (mine.length) deck.push(mine.shift());
    if (sys.length) deck.push(sys.shift());
  }
  // Kein Film doppelt – auch nicht, wenn er in der Datenbank mehrfach steht (gleiche TMDB-ID oder gleicher Titel+Jahr).
  // Eigene Vorschläge haben Vorrang, weil sie in „mine“ vor den Systemfilmen geprüft werden.
  const byId = id => S.movies.find(m => m.id === id);
  const keyOf = m => m ? (m.tmdb_id ? 't' + m.tmdb_id : 'n' + String(m.title).toLowerCase() + '|' + (m.year || '')) : null;
  const seen = new Set(), out = [];
  const ownIds = new Set([...own, ...poolLeft].map(m => m.id)), ownKeys = new Set([...own, ...poolLeft].map(keyOf));
  for (const id of deck) {
    const m = byId(id), k = keyOf(m);
    if (!m || seen.has(k)) continue;
    if (!ownIds.has(id) && ownKeys.has(k)) continue; // Systemkopie eines eigenen Vorschlags
    seen.add(k); out.push(id);
  }
  return out;
}
