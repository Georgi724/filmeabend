// „Geschaut“: alle gesehenen Filme, neueste zuerst; Filmreihen gebündelt; eigene Note rechts.
import { S, watched, isTogether } from '../core/state.js';
import { sb, save, getDetails } from '../core/data.js';
import { $, esc, av, posterHtml, fmt, fmt1, avg, dateDe, rateColor, LS, TOGETHER } from '../core/util.js';
import { view, toast, action } from '../core/ui.js';
import { seriesOf } from './series.js';
import { setupSearch, movieRow, sameMovie, blankMovie } from './search.js';
import { openRate } from './rating.js';

// Sortierung (pro Gerät gemerkt); Filme einer Reihe stehen als Gruppe untereinander

function rowHtml(m, me, inGroup) {
  const r = m.ratings, vals = Object.values(r), mine = r[me], unseen = m.unseen[me], ser = seriesOf(m.tmdb_id);
  const chips = S.members.filter(x => r[x.id] && x.id !== me).sort((a, b) => r[b.id] - r[a.id])
    .map(x => `<span title="${esc(x.name)}">${av(x)}${fmt(r[x.id])}</span>`).join('');
  const sub = [m.year, dateDe(m.watched_at), m.watched_where, vals.length ? `Ø ${fmt1(avg(vals))}` : '',
    m.comments.length ? `${m.comments.length} ${m.comments.length === 1 ? 'Kommentar' : 'Kommentare'}` : ''].filter(Boolean).map(esc).join(' · ');
  const tag = ser ? `<span class="stag">${inGroup ? `Teil ${ser.no}` : `${esc(ser.name)} · Teil ${ser.no}`}</span>` : '';
  return `<div class="row" data-open="${esc(m.id)}" role="link" tabindex="0">${posterHtml(m)}
    <div class="t">${tag}<b>${esc(m.title)}</b><small>${isTogether(m) ? TOGETHER : ''}${sub}</small>${chips ? `<div class="rs">${chips}</div>` : ''}</div>
    <button class="myrate ${mine ? '' : unseen ? 'unseen' : 'empty'}" data-a="rate" data-id="${esc(m.id)}" aria-label="${mine ? 'Deine Bewertung ändern' : 'Bewerten'}" ${mine ? `style="color:${rateColor(mine)}"` : ''}>${mine ? fmt1(mine) : unseen ? 'nicht<br>gesehen' : ''}</button></div>`;
}

function renderWatched() {
  const me = S.me && S.me.id;
  let W = watched();
  const all = W.length;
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
  const bar = '<div style="height:14px"></div>';
  $('#watched').innerHTML = !all ? '<div class="empty"><h3>Noch keine Filme eingetragen</h3></div>'
    : bar + (items.length ? `<div class="wl">${items.join('')}</div>` : '');
}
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
