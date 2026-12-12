// „Geschaut“: alle gesehenen Filme als Zeitleiste, eigene Note rechts.
import { S, watched } from '../core/state.js';
import { sb, save, getDetails } from '../core/data.js';
import { $, esc, av, posterHtml, fmt, fmt1, avg, dateDe, rateColor } from '../core/util.js';
import { view, toast } from '../core/ui.js';
import { setupSearch, movieRow, sameMovie, blankMovie } from './search.js';
import { openRate } from './rating.js';

function renderWatched() {
  const W = watched(), me = S.me && S.me.id;
  $('#watched').innerHTML = W.length ? '<div class="wl">' + W.map(m => {
    const r = m.ratings, vals = Object.values(r), mine = r[me], unseen = m.unseen[me];
    const chips = S.members.filter(x => r[x.id] && x.id !== me).sort((a, b) => r[b.id] - r[a.id])
      .map(x => `<span title="${esc(x.name)}">${av(x)}${fmt(r[x.id])}</span>`).join('');
    const sub = [m.year, dateDe(m.watched_at), m.watched_where, vals.length ? `Ø ${fmt1(avg(vals))}` : '',
      m.comments.length ? `${m.comments.length} ${m.comments.length === 1 ? 'Kommentar' : 'Kommentare'}` : ''].filter(Boolean).map(esc).join(' · ');
    return `<div class="row" data-open="${esc(m.id)}" role="link" tabindex="0">${posterHtml(m)}
      <div class="t"><b>${esc(m.title)}</b><small>${sub}</small>${chips ? `<div class="rs">${chips}</div>` : ''}</div>
      <button class="myrate ${mine ? '' : unseen ? 'unseen' : 'empty'}" data-a="rate" data-id="${esc(m.id)}" aria-label="${mine ? 'Deine Bewertung ändern' : 'Bewerten'}" ${mine ? `style="color:${rateColor(mine)}"` : ''}>${mine ? fmt1(mine) : unseen ? 'nicht<br>gesehen' : ''}</button></div>`;
  }).join('') + '</div>' : '<div class="empty"><h3>Noch keine Filme eingetragen</h3></div>';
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
