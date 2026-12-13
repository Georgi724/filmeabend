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
  return l.length ? `<div class="ideas">${l.map(m => `<div class="idea">${posterHtml(m)}${editable && !lockedIdea(m.id) ? `<button class="x" data-a="idea-del" data-id="${esc(m.id)}" aria-label="${esc(m.title)} entfernen">✕</button>` : ''}<b>${esc(m.title)}</b><small>${esc(m.year || '')}${suggesters(m).length > 1 ? ` · ${suggesters(m).length}× vorgeschlagen` : ''}</small></div>`).join('')}</div>` : '';
};
export async function addIdea(x) {
  if (!S.me) return false;
  if (myIdeas().length >= MAX_IDEAS) { toast(`Maximal ${MAX_IDEAS} Vorschläge. Entferne erst einen.`); return false; }
  const dup = S.movies.find(a => sameMovie(a, x));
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

// ---------- Statuskarte: letzter Filmabend + ein Hauptknopf ----------
// Abends (17–4 Uhr) ist „Jetzt starten“ vorne, sonst „Planen“; der andere Weg bleibt als kleiner Knopf.
function statusHtml() {
  const W = watched().filter(m => m.watched_at).sort((a, b) => b.watched_at.localeCompare(a.watched_at));
  const h = new Date().getHours(), evening = h >= 17 || h < 4;
  const btns = evening
    ? '<button class="b1" data-a="night-start">Filmabend starten</button><button class="b2" data-a="plan-new">Planen</button>'
    : '<button class="b1" data-a="plan-new">Filmabend planen</button><button class="b2" data-a="night-start">Jetzt starten</button>';
  if (!W.length) return `<div class="status"><div class="st-in"><small class="st-lab">Filmabend</small><b class="st-t">Noch kein Filmabend</b><div class="st-acts">${btns}</div></div></div>`;
  const date = W[0].watched_at, films = W.filter(m => m.watched_at === date), m = films[0];
  const days = Math.round((new Date(today() + 'T12:00') - new Date(date + 'T12:00')) / 864e5);
  const when = days <= 0 ? 'Heute' : days === 1 ? 'Gestern' : days < 7 ? `Vor ${days} Tagen` : new Date(date + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  const rs = films.flatMap(f => Object.values(f.ratings)), a = avg(rs);
  const who = new Set(films.flatMap(f => [...(f.attendees || []), ...Object.keys(f.ratings)])).size;
  const sub = [a != null ? `Ø ${fmt1(a)}` : null, m.watched_where, who ? `${who} dabei` : null].filter(Boolean).map(esc).join(' · ');
  return `<div class="status">${safeUrl(m.poster) ? `<div class="st-bg" style="background-image:url(&quot;${esc(bigPoster(m.poster))}&quot;)"></div>` : ''}
    <div class="st-in"><small class="st-lab">Letzter Filmabend · ${esc(when)}</small>
      <div class="st-film" data-open="${esc(m.id)}">${posterHtml(m)}<div><b class="st-t">${esc(films.map(f => f.title).join(' + '))}</b><small>${sub}</small></div></div>
      <div class="st-acts">${btns}</div></div></div>`;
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
  const n = toRate().length, el = $('#nrate');
  el.textContent = n || ''; el.classList.toggle('hot', !!n);
}
view('header', renderHeader);
action('profile', () => { location.hash = 'profil'; });
