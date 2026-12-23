// Startseite: Begrüßung, heutiger Film, Start-Button, eigene Vorschläge.
import { S, myIdeas, MAX_IDEAS, toRate, suggesters, watched } from '../core/state.js';
import { sb, save, getDetails, reload } from '../core/data.js';
import { $, esc, av, posterHtml, listDe, today, avg, fmt1, safeUrl, bigPoster } from '../core/util.js';
import { view, render, action, toast } from '../core/ui.js';
import { setupSearch, movieRow, sameMovie, blankMovie } from './search.js';
import { tonightHtml } from '../night/tonight.js';
import { plansHtml, openPlans } from '../night/plans.js';

const openSession = () => S.session && ['lobby', 'swipe', 'final', 'done'].includes(S.session.status);

// ---------- Eigene Vorschläge (max. 3, jederzeit änderbar) ----------
const lockedIdea = id => S.session && S.session.status !== 'lobby' && (S.session.deck || []).includes(id);
export const ideasHtml = (editable = true) => {
  const l = myIdeas();
  return l.length ? `<div class="ideas">${l.map(m => `<div class="idea">${posterHtml(m)}${editable && !lockedIdea(m.id) ? `<button class="x" data-a="idea-del" data-id="${esc(m.id)}" aria-label="${esc(m.title)} entfernen">✕</button>` : ''}<b>${esc(m.title)}</b><small>${esc(m.year || '')}</small></div>`).join('')}</div>` : '';
};
export async function addIdea(x) {
  if (!S.me) return false;
  if (myIdeas().length >= MAX_IDEAS) { toast(`Maximal ${MAX_IDEAS} Vorschläge. Entferne erst einen.`); return false; }
  // Gibt es den Film mehrfach, zählt der „wichtigste“ Eintrag: geschaut > Pool > Systemvorschlag
  const rank = { watched: 0, pool: 1, suggested: 2 };
  const dup = S.movies.filter(a => sameMovie(a, x) || (x.tmdb_id && a.tmdb_id === x.tmdb_id)).sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3))[0];
  if (dup && dup.status === 'watched') { toast('Den habt ihr schon geschaut.'); return true; }
  if (dup && dup.status === 'pool' && dup.added_by) {
    if (suggesters(dup).includes(S.me.id)) { toast('Hast du schon vorgeschlagen.'); return true; }
    // Schon von jemand anderem vorgeschlagen: mit vorschlagen, zählt beim Ergebnis stärker
    dup.also_by = [...(dup.also_by || []), S.me.id];
    render('home', 'session'); likeOwn(dup.id);
    const { error } = await sb.rpc('fa_cosuggest', { p_movie: dup.id });
    if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
    reload(); return true;
  }
  if (dup) {
    Object.assign(dup, { status: 'pool', added_by: S.me.id, added_at: new Date().toISOString() });
    render('home', 'session');
    likeOwn(dup.id);
    return save(sb.from('fa_movies').update({ status: 'pool', added_by: S.me.id, added_at: dup.added_at }).eq('id', dup.id));
  }
  const { data, error } = await sb.from('fa_movies').insert({ ...movieRow(x), status: 'pool' }).select('*').single();
  if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
  const m = blankMovie(data);
  S.movies.push(m); getDetails(m);
  likeOwn(m.id);
  render('home', 'session'); reload();
  return true;
}
// Eigener Vorschlag zählt fürs Geschmacksprofil wie ein „Ja“
const likeOwn = id => sb.from('fa_signals').upsert({ movie_id: id, member_id: S.me.id, value: 'up', updated_at: new Date().toISOString() }).then(() => {});
action('idea-del', async el => {
  const id = el.dataset.id;
  const m = S.movies.find(x => x.id === id);
  if (m && (m.also_by || []).length && m.added_by === S.me.id) Object.assign(m, { added_by: m.also_by[0], also_by: m.also_by.slice(1) });
  else if (m && (m.also_by || []).includes(S.me.id)) m.also_by = m.also_by.filter(x => x !== S.me.id);
  else S.movies = S.movies.filter(x => x.id !== id);
  render('home', 'session');
  await save(sb.rpc('fa_unsuggest', { p_movie: id }));
});
setupSearch($('#sr-idea'), addIdea);

function statusHtml() {
  // Zwischen den Abenden: nur Starten/Planen (ohne Karte zum letzten Abend). Abends ist Starten vorne.
  const h = new Date().getHours(), evening = h >= 17 || h < 4;
  return `<div class="st-acts solo">${evening
    ? '<button class="b1" data-a="night-start">Filmabend starten</button><button class="b2" data-a="plan-new">Planen</button>'
    : '<button class="b1" data-a="plan-new">Filmabend planen</button><button class="b2" data-a="night-start">Jetzt starten</button>'}</div>`;
}

// ---------- Ansicht ----------
function renderHome() {
  const box = $('#nosess'); box.hidden = !!openSession();
  if (box.hidden || !S.me) return;
  const on = S.members.filter(m => S.online.has(m.id) || m.id === S.me.id);
  const others = on.filter(m => m.id !== S.me.id).map(m => m.name);

  // Heute schon ein Film übernommen? Dann statt „Starten“ der Film des Abends.
  const t = S.tonight;
  $('#tonight').innerHTML = t && t.movie ? tonightHtml(t) : '';
  $('#plans').innerHTML = plansHtml();
  // Immer nur ein Filmabend: Gibt es einen geplanten, startet man über dessen Karte; planen nur, wenn nichts ansteht
  const planned = openPlans().length > 0;
  $('#status').innerHTML = t && t.movie || planned ? '' : statusHtml();
  if (t && t.movie && !t.detailsAsked) { t.detailsAsked = true; getDetails(t.movie).then(() => render('home')); }

  $('#online').innerHTML = `<span class="stack">${on.map(m => av(m, '', '<i class="on"></i>')).join('')}</span><span>${others.length ? esc(listDe(others)) + (others.length === 1 ? ' ist' : ' sind') + ' auch online.' : 'Gerade ist nur du online.'}</span>`;

  const tr = toRate();
  $('#nudge').innerHTML = tr.length ? `<button class="nudge" data-a="ratemode">
      <span class="pst">${tr.slice(0, 3).map(m => posterHtml(m)).join('')}</span>
      <span class="nt"><b>${tr.length} ${tr.length === 1 ? 'Film wartet' : 'Filme warten'} auf deine Bewertung</b><span>Je mehr ihr bewertet, desto besser die Vorschläge.</span></span>
      <span class="chev">›</span></button>` : '';

  const n = myIdeas().length;
  $('#ideas-l').textContent = `Deine Vorschläge für den nächsten Filmabend · ${n}/${MAX_IDEAS}`;
  $('#ideas').innerHTML = ideasHtml();
  $('#sr-idea').hidden = n >= MAX_IDEAS;

}
view('home', renderHome);

function renderHeader() {
  $('#me').innerHTML = S.me ? av(S.me) : '';
  render('filme', 'start'); // Zähler „zu bewerten“ steht im Filme-Umschalter
}
view('header', renderHeader);
action('profile', () => { location.hash = 'profil'; });
