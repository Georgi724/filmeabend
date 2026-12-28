// Module: Jedes Modul meldet sich hier an und sagt dem Kern, wo es auftaucht.
// Der Kern baut daraus die Kacheln auf Start, das „+“-Menü und den Kopf der Modulseite.
//
// module({
//   id: 'geld',                 // Route #geld (Unterseiten: #geld-…)
//   name: 'Geld',
//   order: 20,                  // Reihenfolge auf Start
//   show: () => true,           // optional: Modul nur zeigen, wenn … (z. B. Daten lesbar)
//   wide: () => false,          // breite Kachel (z. B. wenn gerade etwas läuft)
//   color: ['#4ade80', '#16a34a', '#0f4a2a', '#0c2417'],  // Icon hell/dunkel, Verlauf hell/dunkel
//   icon: '<path …/>',          // SVG-Inhalt, 24×24, Strich
//   sub: () => 'Nebenzeile auf der Kachel',
//   subClass: () => 'pos' | 'neg' | '',
//   actions: () => [{ a: 'aktion', label: 'Titel', sub: 'Erklärung', data: {} }],
// })
export const MODULES = [];
export const module = def => { MODULES.push(def); MODULES.sort((a, b) => (a.order || 99) - (b.order || 99)); };
export const moduleOf = hash => MODULES.find(m => hash === m.id || hash.startsWith(m.id + '-'));

const svg = (paths, size, stroke, sw = 2) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const modIcon = (m, size = 22) => `<span class="micon" style="--c1:${m.color[0]};--c2:${m.color[1]}">${svg(m.icon, size, '#fff')}</span>`;
export const modStyle = m => `--c1:${m.color[0]};--c2:${m.color[1]};--g1:${m.color[2]};--g2:${m.color[3]}`;

// Kopf einer Modulseite: Zurück (Standard: Start), Icon, Titel (Standard: Modulname), optional Inhalt darunter
export function modHero(m, inner = '', back = { href: '#start', label: 'Start' }, title = m.name) {
  return `<div class="mhero" style="${modStyle(m)}">
    <span class="mmark">${svg(m.icon, 210, 'currentColor', 1.1)}</span>
    <a class="mback" href="${back.href}">${svg('<path d="m15 6-6 6 6 6"/>', 16, 'currentColor', 2.2)}${back.label}</a>
    <div class="mtitle">${modIcon(m)}<h1>${title}</h1></div>
    ${inner}
  </div>`;
}
