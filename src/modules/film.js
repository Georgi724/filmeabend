// Modul Filme: meldet sich beim Kern an (Kachel, „+“-Aktionen) und baut den Rahmen der Modulseite.
// Der Inhalt selbst kommt wie bisher aus views/home.js (Abend, Plan, Vorschläge), views/watched.js,
// views/stats.js und night/* – hier wird nur Kopf, Umschalter und welcher Bereich sichtbar ist geregelt.
import { S, watched, toRate } from '../core/state.js';
import { avg, fmt1 } from '../core/util.js';
import { $, esc } from '../core/util.js';
import { view, action, render } from '../core/ui.js';
import { module, modHero, MODULES, modStyle } from '../core/modules.js';
import { openPlans } from '../night/plans.js';
import { statusHtml } from '../views/home.js';

const ICON = '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M8 4v5M16 4v5"/>';
const dt = iso => new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\.(?=,|\s|$)/g, '');
const tm = iso => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const PHASE = { lobby: 'Lobby offen', swipe: 'Es wird geswipt', final: 'Finale läuft', done: 'Ergebnis steht' };

// Filme: Hauptseite (#filme) = Abend/Plan oben, darunter direkt der Pool und zwei Kacheln zu den Unterseiten
// Geschaut (#filme-geschaut) und Statistik (#filme-stats).
export const filmTab = () => { const h = location.hash.slice(1); return h === 'filme-geschaut' ? 'geschaut' : h === 'filme-stats' ? 'stats' : 'main'; };

module({
  id: 'filme', name: 'Filme', order: 10,
  color: ['#fb7185', '#e11d48', '#5b1426', '#2a0b14'], icon: ICON,
  wide: () => true,
  sub: () => {
    if (S.session && PHASE[S.session.status]) return `Filmabend läuft · ${PHASE[S.session.status]}`;
    if (S.tonight && S.tonight.movie) return `Heute: ${S.tonight.movie.title}`;
    const p = openPlans()[0];
    if (p) return `Nächster Abend · ${dt(p.starts_at)}, ${tm(p.starts_at)}`;
    const last = watched().find(m => m.watched_at);
    return last ? `Zuletzt: ${last.title}` : 'Noch kein Filmabend';
  },
  hot: () => !!(S.session && PHASE[S.session.status]),
  actions: () => {
    const busy = !!(S.session || (S.tonight && S.tonight.movie) || openPlans().length);
    return [
      ...(busy ? [] : [{ a: 'night-start', label: 'Filmabend starten', sub: 'Lobby öffnen, gleich swipen' }, { a: 'plan-new', label: 'Filmabend planen', sub: 'Termin, Ort, Zusagen' }]),
      { a: 'film-suggest', label: 'Film vorschlagen', sub: 'Für den nächsten Abend' },
      { a: 'film-add-watched', label: 'Geschauten Film eintragen', sub: 'Und gleich bewerten' },
    ];
  },
});

const STAR = '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>';
const CHART = '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>';
const subTile = (m, href, icon, name, sub, badge) => `<a class="tile sub" href="${href}" style="${modStyle(m)}">
  <svg class="tmark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>
  <div class="ttop"><span class="micon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg></span>${badge ? `<span class="tbadge">${badge}</span>` : ''}</div>
  <div class="tname"><b>${name}</b><small>${sub}</small></div></a>`;

function renderFilme() {
  if (!S.me || !location.hash.startsWith('#filme')) return;
  const m = MODULES.find(x => x.id === 'filme'), tab = filmTab();
  document.body.dataset.fsub = tab === 'main' ? '' : tab;
  if (tab === 'main') {
    // Zwischen den Abenden steht der letzte Abend samt Start/Planen direkt im Kopf – so passt alles auf einen Bildschirm
    const idle = !S.session && !(S.tonight && S.tonight.movie) && !openPlans().length;
    $('#filme-hero').innerHTML = modHero(m, idle ? statusHtml() : '');
    const W = watched(), tr = toRate().length, rs = W.flatMap(x => Object.values(x.ratings));
    const nights = new Set(W.filter(x => x.watched_at).map(x => x.watched_at)).size;
    $('#fseg').innerHTML = `<div class="tiles ftiles">
      ${subTile(m, '#filme-geschaut', STAR, 'Geschaut', `${W.length} ${W.length === 1 ? 'Film' : 'Filme'}`, tr ? `${tr} bewerten` : '')}
      ${subTile(m, '#filme-stats', CHART, 'Statistik', nights ? `${nights} Abende${rs.length ? ' · Ø ' + fmt1(avg(rs)) : ''}` : 'Noch keine Daten')}
    </div>`;
  } else {
    $('#filme-hero').innerHTML = modHero(m, '', { href: '#filme', label: 'Filme' }, tab === 'geschaut' ? 'Geschaut' : 'Statistik');
    $('#fseg').innerHTML = '';
  }
  $('#fp-pool').hidden = tab !== 'main';
  $('#fp-geschaut').hidden = tab !== 'geschaut';
  $('#fp-stats').hidden = tab !== 'stats';
}
view('filme', renderFilme);

// Aktionen aus dem „+“-Menü
action('film-suggest', () => {
  location.hash = 'filme';
  setTimeout(() => { const i = $('#sr-idea input'); if (i && !$('#sr-idea').hidden) i.focus(); }, 80);
});
action('film-add-watched', () => {
  location.hash = 'filme-geschaut';
  setTimeout(() => { const i = $('#sr-old input'); if (i) i.focus(); }, 80);
});
