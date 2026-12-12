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
import './night/view.js';
import './night/swiper.js';
import './night/reveal.js';
import './night/tonight.js';
import './night/plans.js';

// ---------- Navigation (Hash) ----------
const TABS = ['heute', 'geschaut', 'stats', 'profil'];
let backTo = 'heute';
function route() {
  let t = location.hash.slice(1);
  S.filmId = t.startsWith('film-') ? t.slice(5) : null;
  const other = t.startsWith('profil-');
  if (S.filmId) t = 'film'; else if (other) t = 'profil'; else if (!TABS.includes(t)) t = 'heute';
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 's-' + t));
  const m = S.filmId && findMovie(S.filmId);
  const nav = S.filmId ? (m && m.status === 'watched' ? 'geschaut' : 'heute') : other ? '' : t;
  document.querySelectorAll('nav a').forEach(a => a.dataset.t === nav ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  render('film', 'profile', 'stats');
  window.scrollTo({ top: 0 });
}
window.addEventListener('hashchange', e => { const old = new URL(e.oldURL).hash.slice(1); if (!old.startsWith('film-') && !old.startsWith('profil-')) backTo = old || 'heute'; closeSheet(); route(); });
action('back', () => { location.hash = backTo; });

// ---------- Klicks: data-a → Aktion, sonst data-open → Filmseite ----------
document.addEventListener('click', e => {
  const a = e.target.closest('[data-a]');
  if (a && !a.disabled && runAction(a, e)) return;
  // Auf ein Profilbild tippen → Profil der Person
  const p = e.target.closest('.av[data-m]');
  if (p && !p.closest('#sheet,#swiper,#reveal,#ratenight,#picker,header')) { location.hash = p.dataset.m === (S.me && S.me.id) ? 'profil' : 'profil-' + p.dataset.m; return; }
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
  route();
  showPicker();
  const inv = inviteFromUrl();
  try { await load(); } catch (err) { $('#pick-sub').textContent = 'Daten konnten nicht geladen werden: ' + err.message; return; }
  const { data } = await sb.auth.getSession();
  if (inv && S.members.some(x => x.id === inv.id && !x.claimed)) {
    if (data.session) await sb.auth.signOut(); // Einladung auf einem fremden Gerät geöffnet
    openInvite(inv);
    return;
  }
  if (data.session) await enter(); else renderAll();
})();
