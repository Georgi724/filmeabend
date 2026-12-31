// Filmabend – Einstieg: Module laden, Navigation, Klicks verteilen, Anmeldung starten.
import { S, findMovie } from './core/state.js';
import { sb, load } from './core/data.js';
import { $ } from './core/util.js';
import { render, renderAll, runAction, action, closeSheet } from './core/ui.js';
import { showPicker, enter, inviteFromUrl, openInvite } from './views/auth.js';
import './views/home.js';
import './views/watched.js';
import './views/film.js';
import './views/rating.js';
import './views/profile.js';
import './views/stats.js';
import './views/start.js';
import './views/gruppe.js';
import './modules/film.js';
import './modules/shows.js';
import { startViewer } from './modules/cup.js';
// Geld ist vorerst aus: Modul nicht laden (Daten und Code bleiben, Import wieder rein = wieder da)
// import './modules/geld.js';
import './night/view.js';
import './night/swiper.js';
import './night/reveal.js';
import './night/tonight.js';
import './night/plans.js';

// ---------- Navigation (Hash) ----------
// Leiste: Start · + · Gruppe. Module haben eigene Seiten (#filme, #filme-geschaut, #filme-stats, #geld …), Profil und Filmseite liegen darüber.
const PAGES = ['start', 'filme', 'serien', 'turnier', 'gruppe', 'profil'];
const OLD = { geld: 'start', heute: 'start', geschaut: 'filme-geschaut', stats: 'gruppe', 'filme-pool': 'filme' };   // alte Links weiter gültig
let backTo = 'start', lastPage = '';
function route() {
  let t = location.hash.slice(1);
  if (OLD[t]) { history.replaceState(null, '', '#' + OLD[t]); t = OLD[t]; }
  S.filmId = t.startsWith('film-') ? t.slice(5) : null;
  const other = t.startsWith('profil-');
  if (S.filmId) t = 'film'; else if (other) t = 'profil'; else if (t.startsWith('filme-')) t = 'filme'; else if (t.startsWith('serien-')) t = 'serien'; else if (!PAGES.includes(t)) t = 'start';
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 's-' + t));
  const nav = t === 'gruppe' || other ? 'gruppe' : t === 'profil' ? '' : 'start';
  document.querySelectorAll('nav a').forEach(a => a.dataset.t === nav ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  document.body.dataset.page = t;
  render('film', 'profile', 'stats', 'start', 'filme', 'serien', 'turnier', 'gruppe');
  if (location.hash !== lastPage) window.scrollTo({ top: 0 });
  lastPage = location.hash;
}
window.addEventListener('hashchange', e => { const old = new URL(e.oldURL).hash.slice(1); if (!old.startsWith('film-') && !old.startsWith('profil-')) backTo = old || 'start'; closeSheet(); route(); });
action('back', () => { location.hash = backTo; });

// ---------- Klicks: data-a → Aktion, sonst data-open → Filmseite ----------
document.addEventListener('click', e => {
  const a = e.target.closest('[data-a]');
  if (a && !a.disabled && runAction(a, e)) return;
  // Auf ein Profilbild tippen → Profil der Person
  const p = e.target.closest('.av[data-m]');
  if (p && !p.closest('#sheet,#swiper,#reveal,#ratenight,#picker,header,#sess')) { location.hash = p.dataset.m === (S.me && S.me.id) ? 'profil' : 'profil-' + p.dataset.m; return; }
  const o = e.target.closest('[data-open]');
  if (o) location.hash = 'film-' + o.dataset.open;
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
  if (e.key === 'Enter' && e.target.matches('.row[data-open]')) location.hash = 'film-' + e.target.dataset.open;
});
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

// ---------- Start ----------
(async () => {
  // Turnier-Link (?turnier=…): nur der Fußballbereich, ohne Konto und ohne Anmeldung
  const qs = new URLSearchParams(location.search), cupT = qs.get('halle') || qs.get('turnier');
  if (cupT) { $('#picker').style.display = 'none'; startViewer(cupT); return; }
  route();
  // Erst die gespeicherte Anmeldung prüfen (lokal, sofort), damit Angemeldete nie kurz die Namensauswahl sehen
  const inv = inviteFromUrl();
  const { data } = await sb.auth.getSession();
  if (!data.session || inv) showPicker();
  try { await load(); } catch (err) { showPicker(); $('#pick-sub').textContent = 'Daten konnten nicht geladen werden: ' + err.message; return; }
  if (inv && S.members.some(x => x.id === inv.id && (!x.claimed || !data.session))) {
    if (data.session) await sb.auth.signOut(); // Einladung auf einem fremden Gerät geöffnet
    showPicker();
    openInvite(inv);
    return;
  }
  if (data.session) { if (!await enter()) renderAll(); } else { showPicker(); renderAll(); }
})();
