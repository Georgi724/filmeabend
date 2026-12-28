// Start: Kacheln aller Module (Name vorne, eine kurze Zeile darunter) und das „+“-Menü mit den Aktionen der Module.
import { S } from '../core/state.js';
import { $, esc } from '../core/util.js';
import { view, action, openSheet, closeSheet, runAction } from '../core/ui.js';
import { MODULES, modIcon, modStyle } from '../core/modules.js';

const mark = m => `<svg class="tmark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${m.icon}</svg>`;
const chev = '<svg class="tchev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

function renderStart() {
  if (!S.me) return;
  $('#sdate').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  // Breite Kacheln zuerst, dann die übrigen in fester Reihenfolge
  const list = MODULES.filter(m => !m.show || m.show()).sort((a, b) => (b.wide && b.wide() ? 1 : 0) - (a.wide && a.wide() ? 1 : 0) || (a.order || 99) - (b.order || 99));
  $('#tiles').innerHTML = `<div class="tiles">${list.map(m => {
    const wide = m.wide && m.wide(), sub = m.sub ? m.sub() : '', cls = m.subClass ? m.subClass() : '';
    return `<a class="tile ${wide ? 'wide' : ''} ${m.hot && m.hot() ? 'hot' : ''}" href="#${m.id}" style="${modStyle(m)}">
      ${mark(m)}<div class="ttop">${modIcon(m)}${wide ? chev : ''}</div>
      <div class="tname"><b>${esc(m.name)}</b>${sub ? `<small class="${cls}">${esc(sub)}</small>` : ''}</div></a>`;
  }).join('')}</div>`;
}
view('start', renderStart);

// „+“: die Aktionen der Module
action('plus', () => {
  if (!S.me) return;
  const groups = MODULES.filter(m => !m.show || m.show()).map(m => ({ m, acts: m.actions ? m.actions() : [] })).filter(g => g.acts.length);
  if (!groups.length) { location.hash = '#filme'; return; } // nichts zu starten (z. B. Abend läuft schon) → direkt zum Abend
  // Eine flache Liste; die Farbe des Icons zeigt, zu welchem Modul die Aktion gehört
  openSheet(`<h3>Schnell eintragen</h3><div class="pacts" style="margin-top:16px">${groups.map(({ m, acts }) => acts.map(x => `<button class="pact" data-a="plus-run" data-run="${esc(x.a)}" style="${modStyle(m)}">${modIcon(m, 18)}<span><b>${esc(x.label)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span></button>`).join('')).join('')}</div>`, 'plus');
});
// Eine Aktion aus dem Menü ausführen: Menü schließen, dann die Aktion des Moduls aufrufen
action('plus-run', (el, e) => {
  const name = el.dataset.run;
  closeSheet();
  const fake = document.createElement('button'); fake.dataset.a = name;
  setTimeout(() => runAction(fake, e), 30);
});
