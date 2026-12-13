// Filmreihen (TMDB-Collections): Fortschritt und nächster fehlender Teil.
import { sb, onLoaded } from '../core/data.js';
import { watched } from '../core/state.js';
import { LS } from '../core/util.js';
import { render } from '../core/ui.js';

let series = (LS.get('fa_series', null) || {}).data || [];
const cleanName = n => String(n || '').replace(/\s*[-–]?\s*(Filmreihe|Collection|Reihe)$/i, '').trim();

// Wird nach jedem Laden geprüft; fragt TMDB nur, wenn neue Filme dazukamen oder alle 3 Tage.
async function refresh() {
  const ids = [...new Set(watched().filter(m => m.tmdb_id).map(m => m.tmdb_id))].sort((a, b) => a - b);
  if (!ids.length) return;
  const key = ids.join(','), c = LS.get('fa_series', null);
  if (c && c.key === key && Date.now() - c.at < 3 * 864e5) return;
  const { data, error } = await sb.functions.invoke('fa-series', { body: { ids } });
  if (error || !data || !data.results) return;
  series = data.results;
  LS.set('fa_series', { key, at: Date.now(), data: series });
  render('home', 'stats', 'watched');
}
onLoaded(refresh);

// Stand jeder angefangenen Reihe: gesehen / erschienen, nächster fehlender Teil
export function seriesState() {
  const seen = new Set(watched().filter(m => m.tmdb_id).map(m => m.tmdb_id));
  return series.map(c => {
    const out = c.parts.filter(p => p.released);
    const n = out.filter(p => seen.has(p.tmdb_id)).length;
    const nextI = out.findIndex(p => !seen.has(p.tmdb_id));
    return { id: c.id, name: cleanName(c.name), n, total: out.length, next: nextI >= 0 ? out[nextI] : null, nextNo: nextI + 1 };
  }).filter(x => x.n > 0 && x.total >= 2);
}

// Zu welcher Reihe gehört ein Film? → { id, name, no (Teil-Nr.), total (erschienene Teile) }
export function seriesOf(tmdbId) {
  if (!tmdbId) return null;
  for (const c of series) {
    const out = c.parts.filter(p => p.released), i = out.findIndex(p => p.tmdb_id === tmdbId);
    if (i >= 0 && out.length >= 2) return { id: c.id, name: cleanName(c.name), no: i + 1, total: out.length };
  }
  return null;
}
