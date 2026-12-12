// Startseite: Begrüßung, heutiger Film, Start-Button, eigene Vorschläge, Filmreihen.
import { S, myIdeas, MAX_IDEAS, toRate } from '../core/state.js';
import { sb, save, getDetails, reload } from '../core/data.js';
import { $, esc, av, posterHtml, listDe, GENRES } from '../core/util.js';
import { view, render, action, toast } from '../core/ui.js';
import { setupSearch, movieRow, sameMovie, blankMovie } from './search.js';
import { seriesState } from './series.js';
import { tonightHtml } from '../night/view.js';

const openSession = () => S.session && ['lobby', 'swipe', 'done'].includes(S.session.status);

// ---------- Eigene Vorschläge (max. 3, jederzeit änderbar) ----------
const lockedIdea = id => S.session && S.session.status !== 'lobby' && (S.session.deck || []).includes(id);
export const ideasHtml = (editable = true) => {
  const l = myIdeas();
  return l.length ? `<div class="ideas">${l.map(m => `<div class="idea">${posterHtml(m)}${editable && !lockedIdea(m.id) ? `<button class="x" data-a="idea-del" data-id="${esc(m.id)}" aria-label="${esc(m.title)} entfernen">✕</button>` : ''}<b>${esc(m.title)}</b><small>${esc(m.year || '')}</small></div>`).join('')}</div>` : '';
};
export async function addIdea(x) {
  if (!S.me) return false;
  if (myIdeas().length >= MAX_IDEAS) { toast(`Maximal ${MAX_IDEAS} Vorschläge. Entferne erst einen.`); return false; }
  const dup = S.movies.find(a => sameMovie(a, x));
  if (dup && dup.status === 'watched') { toast('Den habt ihr schon geschaut.'); return true; }
  if (dup && dup.status === 'pool' && dup.added_by) { toast(dup.added_by === S.me.id ? 'Hast du schon vorgeschlagen.' : 'Ist schon vorgeschlagen.'); return true; }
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
  S.movies = S.movies.filter(m => m.id !== id);
  render('home', 'session');
  await save(sb.from('fa_movies').delete().eq('id', id).eq('added_by', S.me.id));
});
action('series-add', async el => {
  const x = seriesState().find(c => String(c.id) === el.dataset.id); if (!x || !x.next) return;
  el.disabled = true;
  if (await addIdea({ ...x.next, genre: GENRES[(x.next.genre_ids || [])[0]] || null })) toast(`${x.next.title} vorgeschlagen.`);
});
setupSearch($('#sr-idea'), addIdea);

// ---------- Ansicht ----------
function renderHome() {
  const box = $('#nosess'); box.hidden = !!openSession();
  if (box.hidden || !S.me) return;
  const on = S.members.filter(m => S.online.has(m.id) || m.id === S.me.id);
  const others = on.filter(m => m.id !== S.me.id).map(m => m.name);
  $('#today').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#hello').textContent = `Hallo ${S.me.name}`;

  // Heute schon ein Film übernommen? Dann statt „Starten“ der Film des Abends.
  const t = S.tonight;
  $('#tonight').innerHTML = t && t.movie ? tonightHtml(t) : '';
  $('#startsess').hidden = !!(t && t.movie);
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

  const ss = seriesState().filter(x => x.next).sort((a, b) => b.n / b.total - a.n / a.total || b.n - a.n).slice(0, 4);
  const full = n >= MAX_IDEAS;
  $('#series').innerHTML = ss.length ? `<div class="label">Weiter in euren Reihen</div><div class="slist">${ss.map(x => {
    const inPool = S.movies.some(m => m.tmdb_id === x.next.tmdb_id && m.status === 'pool' && m.added_by);
    return `<div class="srow ser">${posterHtml(x.next)}<div class="t"><b>${esc(x.next.title)}</b><small>${esc(x.name)} · Teil ${x.nextNo} von ${x.total} · ${x.n} gesehen</small></div>
      ${inPool ? '<span class="mut sertag">Vorgeschlagen</span>' : full ? '' : `<button class="b2 sm" data-a="series-add" data-id="${x.id}">Vorschlagen</button>`}</div>`;
  }).join('')}</div>` : '';
}
view('home', renderHome);

function renderHeader() {
  $('#me').innerHTML = S.me ? av(S.me) : '';
  const n = toRate().length, el = $('#nrate');
  el.textContent = n || ''; el.classList.toggle('hot', !!n);
}
view('header', renderHeader);
action('profile', () => { location.hash = 'profil'; });
