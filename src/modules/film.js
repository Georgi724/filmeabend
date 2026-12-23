// Modul Filme: meldet sich beim Kern an (Kachel, „+“-Aktionen) und baut den Rahmen der Modulseite.
// Der Inhalt selbst kommt wie bisher aus views/home.js (Abend, Plan, Vorschläge), views/watched.js,
// views/stats.js und night/* – hier wird nur Kopf, Umschalter und welcher Bereich sichtbar ist geregelt.
import { S, watched, toRate } from '../core/state.js';
import { $, esc } from '../core/util.js';
import { view, action, render } from '../core/ui.js';
import { module, modHero, MODULES } from '../core/modules.js';
import { openPlans } from '../night/plans.js';

const ICON = '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M8 4v5M16 4v5"/>';
const dt = iso => new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\.(?=,|\s|$)/g, '');
const tm = iso => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const PHASE = { lobby: 'Lobby offen', swipe: 'Es wird geswipt', final: 'Finale läuft', done: 'Ergebnis steht' };

export const filmTab = () => { const h = location.hash.slice(1); return h === 'filme-pool' ? 'pool' : h === 'filme-stats' ? 'stats' : 'geschaut'; };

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

function renderFilme() {
  if (!S.me || !location.hash.startsWith('#filme')) return;
  const m = MODULES.find(x => x.id === 'filme'), tab = filmTab(), tr = toRate().length;
  $('#filme-hero').innerHTML = modHero(m);
  const tabs = [['geschaut', 'Geschaut' + (tr ? ` <span class="n hot">${tr}</span>` : ''), '#filme'], ['pool', 'Pool', '#filme-pool'], ['stats', 'Statistik', '#filme-stats']];
  $('#fseg').innerHTML = `<div class="seg fs">${tabs.map(([k, l, h]) => `<a href="${h}" class="${tab === k ? 'on' : ''}" ${tab === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>`;
  for (const k of ['geschaut', 'pool', 'stats']) $('#fp-' + k).hidden = k !== tab;
}
view('filme', renderFilme);

// Aktionen aus dem „+“-Menü
action('film-suggest', () => {
  location.hash = 'filme-pool';
  setTimeout(() => { const i = $('#sr-idea input'); if (i && !$('#sr-idea').hidden) i.focus(); }, 80);
});
action('film-add-watched', () => {
  location.hash = 'filme';
  setTimeout(() => { const i = $('#sr-old input'); if (i) i.focus(); }, 80);
});
