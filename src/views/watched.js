// „Geschaut“: alle gesehenen Filme, sortier- und filterbar; Filmreihen gebündelt; eigene Note rechts.
import { S, watched } from '../core/state.js';
import { sb, save, getDetails } from '../core/data.js';
import { $, esc, av, posterHtml, fmt, fmt1, avg, dateDe, rateColor, LS } from '../core/util.js';
import { view, toast, action } from '../core/ui.js';
import { seriesOf } from './series.js';
import { setupSearch, movieRow, sameMovie, blankMovie } from './search.js';
import { openRate } from './rating.js';

// Sortierung und Filter (pro Gerät gemerkt); Filme einer Reihe stehen als Gruppe untereinander
let sort = LS.get('fa_wsort', 'neu'), filter = LS.get('fa_wfilter', 'alle');
const SORTS = [['neu', 'Neueste'], ['gruppe', 'Gruppe Ø'], ['meine', 'Meine Note'], ['az', 'A–Z']];
const FILTERS = [['alle', 'Alle'], ['offen', 'Nicht bewertet'], ['reihen', 'Filmreihen']];

function rowHtml(m, me, inGroup) {
  const r = m.ratings, vals = Object.values(r), mine = r[me], unseen = m.unseen[me], ser = seriesOf(m.tmdb_id);
  const chips = S.members.filter(x => r[x.id] && x.id !== me).sort((a, b) => r[b.id] - r[a.id])
    .map(x => `<span title="${esc(x.name)}">${av(x)}${fmt(r[x.id])}</span>`).join('');
  const sub = [m.year, dateDe(m.watched_at), m.watched_where, vals.length ? `Ø ${fmt1(avg(vals))}` : '',
    m.comments.length ? `${m.comments.length} ${m.comments.length === 1 ? 'Kommentar' : 'Kommentare'}` : ''].filter(Boolean).map(esc).join(' · ');
  const tag = ser ? `<span class="stag">${inGroup ? `Teil ${ser.no}` : `${esc(ser.name)} · Teil ${ser.no}`}</span>` : '';
  return `<div class="row" data-open="${esc(m.id)}" role="link" tabindex="0">${posterHtml(m)}
    <div class="t">${tag}<b>${esc(m.title)}</b><small>${sub}</small>${chips ? `<div class="rs">${chips}</div>` : ''}</div>
    <button class="myrate ${mine ? '' : unseen ? 'unseen' : 'empty'}" data-a="rate" data-id="${esc(m.id)}" aria-label="${mine ? 'Deine Bewertung ändern' : 'Bewerten'}" ${mine ? `style="color:${rateColor(mine)}"` : ''}>${mine ? fmt1(mine) : unseen ? 'nicht<br>gesehen' : ''}</button></div>`;
}

function renderWatched() {
  const me = S.me && S.me.id;
  let W = watched();
  const all = W.length;
  if (filter === 'offen') W = W.filter(m => m.ratings[me] === undefined && !m.unseen[me]);
  if (filter === 'reihen') W = W.filter(m => seriesOf(m.tmdb_id));
  const g = m => { const v = Object.values(m.ratings); return v.length ? avg(v) : -1; };
  if (sort === 'gruppe') W = W.slice().sort((a, b) => g(b) - g(a));
  if (sort === 'meine') W = W.slice().sort((a, b) => (b.ratings[me] ?? -1) - (a.ratings[me] ?? -1));
  if (sort === 'az') W = W.slice().sort((a, b) => a.title.localeCompare(b.title, 'de'));
  // Reihen bündeln: an der Stelle des ersten Treffers alle Teile der Reihe (nach Teil-Nr.)
  const items = [], done = new Set();
  for (const m of W) {
    const ser = seriesOf(m.tmdb_id);
    if (ser && done.has(ser.id)) continue;
    const parts = ser ? W.filter(x => { const t = seriesOf(x.tmdb_id); return t && t.id === ser.id; }) : [];
    if (ser && parts.length >= 2) {
      done.add(ser.id);
      parts.sort((a, b) => seriesOf(a.tmdb_id).no - seriesOf(b.tmdb_id).no);
      const seen = watched().filter(x => { const t = seriesOf(x.tmdb_id); return t && t.id === ser.id; }).length;
      items.push(`<div class="wgroup"><div class="wg-h"><b>${esc(ser.name)}</b><span>${seen} von ${ser.total} gesehen</span></div>${parts.map(x => rowHtml(x, me, true)).join('')}</div>`);
    } else items.push(rowHtml(m, me, false));
  }
  const bar = `<div class="wbar"><div class="seg">${SORTS.map(([v, l]) => `<button data-a="w-sort" data-v="${v}" class="${sort === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="wf">${FILTERS.map(([v, l]) => `<button data-a="w-filter" data-v="${v}" class="${filter === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  $('#watched').innerHTML = !all ? '<div class="empty"><h3>Noch keine Filme eingetragen</h3></div>'
    : bar + (items.length ? `<div class="wl">${items.join('')}</div>` : `<p class="mut pempty">${filter === 'offen' ? 'Alles bewertet.' : 'Keine Filme aus Reihen.'}</p>`);
}
action('w-sort', el => { sort = el.dataset.v; LS.set('fa_wsort', sort); renderWatched(); });
action('w-filter', el => { filter = el.dataset.v; LS.set('fa_wfilter', filter); renderWatched(); });
view('watched', renderWatched);

// Schon gesehenen Film nachtragen
setupSearch($('#sr-old'), async x => {
  if (!S.me) return false;
  const dup = S.movies.find(a => sameMovie(a, x));
  if (dup && dup.status === 'watched') { openRate(dup.id); return true; }
  let id;
  if (dup) {
    if (!await save(sb.from('fa_movies').update({ status: 'watched' }).eq('id', dup.id))) return false;
    dup.status = 'watched'; id = dup.id;
  } else {
    const { data, error } = await sb.from('fa_movies').insert({ ...movieRow(x), status: 'watched' }).select('*').single();
    if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
    const m = blankMovie(data); S.movies.push(m); getDetails(m); id = m.id;
  }
  renderWatched();
  openRate(id);
  return true;
});
