// Modul Turnier (Fußballhalle): Spieler mit Stärke 1–5, faire Teams, Spielplan mit Hin- und Rückspiel,
// Live-Spiel mit Timer und Ergebnis, Tabelle. Bis zu zwei Turniere mit unterschiedlichen Teams.
// Sichtbar nur, wer einen Datensatz in fa_cup lesen darf (Datenbank-Regel: nur der Besitzer) – also erstmal nur Georgi.
import { S } from '../core/state.js';
import { sb, onLoaded } from '../core/data.js';
import { $, esc, av } from '../core/util.js';
import { view, action, render, openSheet, closeSheet, toast, confirmTap } from '../core/ui.js';
import { module, modHero, MODULES } from '../core/modules.js';

const ICON = '<circle cx="12" cy="12" r="9"/><path d="m12 7 4 3-1.5 4.5h-5L8 10z"/><path d="M12 3v4M21 10.5l-5 -.5M17.5 19.5 14.5 14.5M6.5 19.5l3-5M3 10.5l5-.5"/>';
const TEAMS = [
  { name: 'Rot', c: '#f43f5e' },
  { name: 'Blau', c: '#3b82f6' },
  { name: 'Gelb', c: '#facc15' },
];
// Reihenfolge für 3 Teams: niemand spielt mehr als zweimal am Stück, jeder pausiert regelmäßig
const ORDER = [[0, 1], [2, 0], [1, 2], [1, 0], [0, 2], [2, 1]];
const C = { row: null, data: null, loaded: false, tab: null, swap: null };
const CFG = { start: '19:30', min: 8, gap: 1, slot: 60, legs: 2 };

const D = () => C.data;
const cfg = () => ({ ...CFG, ...(D().cfg || {}) });
const P = id => D().players.find(p => p.id === id) || { id, name: '?', r: 0 };
const strength = team => team.reduce((s, id) => s + (P(id).r || 0), 0);

// ---------- Laden / Speichern ----------
async function loadCup() {
  if (!S.me) return;
  const { data, error } = await sb.from('fa_cup').select('owner,data').maybeSingle();
  C.loaded = true;
  if (error || !data) { C.row = null; C.data = null; render('start', 'turnier'); return; }
  C.row = data; C.data = { players: [], cups: [], ...data.data };
  render('start', 'turnier');
}
onLoaded(() => { if (!C.loaded) loadCup(); });
let saveT = null;
function save(now = false) {
  clearTimeout(saveT);
  const go = async () => {
    const { error } = await sb.from('fa_cup').update({ data: C.data, updated_at: new Date().toISOString() }).eq('owner', C.row.owner);
    if (error) toast('Speichern ging nicht: ' + error.message);
  };
  if (now) go(); else saveT = setTimeout(go, 500);
}
window.addEventListener('pagehide', () => { if (saveT) { clearTimeout(saveT); save(true); } });

// ---------- Faire Teams ----------
// Ziel: Stärkesummen möglichst gleich; im 2. Turnier zusätzlich möglichst neue Mitspieler.
// Viele zufällige Starts + Tauschen, bis nichts mehr besser wird → jedes „Neu mischen“ gibt eine andere, gleich faire Aufteilung.
function sizes(n) { const b = Math.floor(n / 3), r = n % 3; return [0, 1, 2].map(i => b + (i < r ? 1 : 0)); }
function cost(teams, other) {
  const s = teams.map(strength), spread = Math.max(...s) - Math.min(...s);
  // Top-Spieler (Stärke 5/4) gleichmäßig verteilen, damit nicht ein Team alle Stars hat
  const tops = teams.map(t => t.filter(id => P(id).r >= 4).length), topSpread = Math.max(...tops) - Math.min(...tops);
  let same = 0;
  if (other) for (const t of teams) for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) if (other.some(o => o.includes(t[i]) && o.includes(t[j]))) same++;
  return spread * 100 + topSpread * 12 + same * 3;
}
function makeTeams(ids, other) {
  const sz = sizes(ids.length);
  let best = null, bestC = Infinity;
  for (let run = 0; run < 160; run++) {
    const sh = ids.slice().sort(() => Math.random() - .5);
    const t = [sh.slice(0, sz[0]), sh.slice(sz[0], sz[0] + sz[1]), sh.slice(sz[0] + sz[1])];
    let c = cost(t, other), better = true;
    while (better) {
      better = false;
      for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) for (let i = 0; i < t[a].length; i++) for (let j = 0; j < t[b].length; j++) {
        [t[a][i], t[b][j]] = [t[b][j], t[a][i]];
        const n = cost(t, other);
        if (n < c) { c = n; better = true; } else [t[a][i], t[b][j]] = [t[b][j], t[a][i]];
      }
    }
    if (c < bestC || (c === bestC && Math.random() < .3)) { bestC = c; best = t.map(x => x.slice()); }
  }
  return best;
}

// ---------- Spielplan ----------
function newCup(teams) {
  const g = ORDER.slice(0, cfg().legs === 1 ? 3 : 6).map(([a, b]) => ({ a, b, ga: 0, gb: 0, done: false, left: cfg().min * 60e3, run: 0, st: 0 }));
  return { teams, games: g };
}
const hm = t => { const [h, m] = String(t || '19:30').split(':').map(Number); return h * 60 + (m || 0); };
const fmt = min => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const cupStart = ci => hm(cfg().start) + ci * cfg().slot;
const planned = (ci, gi) => cupStart(ci) + gi * (cfg().min + cfg().gap);
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
const leftMs = g => g.run ? g.left - (Date.now() - g.run) : g.left;
const clock = ms => { const neg = ms < 0, s = Math.ceil(Math.abs(ms) / 1000); return `${neg ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function table(cup) {
  const t = cup.teams.map((_, i) => ({ i, sp: 0, s: 0, u: 0, n: 0, tf: 0, tg: 0, pk: 0 }));
  for (const g of cup.games) {
    if (!g.done) continue;
    const A = t[g.a], B = t[g.b];
    A.sp++; B.sp++; A.tf += g.ga; A.tg += g.gb; B.tf += g.gb; B.tg += g.ga;
    if (g.ga > g.gb) { A.s++; B.n++; A.pk += 3; } else if (g.ga < g.gb) { B.s++; A.n++; B.pk += 3; } else { A.u++; B.u++; A.pk++; B.pk++; }
  }
  return t.sort((x, y) => y.pk - x.pk || (y.tf - y.tg) - (x.tf - x.tg) || y.tf - x.tf);
}
// Aktuelles Spiel: läuft eins → das; sonst das erste nicht fertige
const current = cup => cup.games.findIndex(g => g.run) >= 0 ? cup.games.findIndex(g => g.run) : cup.games.findIndex(g => !g.done);

// ---------- Modul ----------
module({
  id: 'turnier', name: 'Turnier', order: 15,
  show: () => !!C.data,
  color: ['#34d399', '#059669', '#0b3d2c', '#06201a'], icon: ICON,
  wide: () => !!(C.data && C.data.cups && C.data.cups.some(c => c.games.some(g => g.run))),
  sub: () => {
    if (!C.data) return '';
    const cups = C.data.cups || [];
    for (let ci = 0; ci < cups.length; ci++) {
      const i = cups[ci].games.findIndex(g => g.run);
      if (i >= 0) { const g = cups[ci].games[i]; return `Läuft · ${TEAMS[g.a].name} ${g.ga}:${g.gb} ${TEAMS[g.b].name}`; }
    }
    return cups.length ? `${cups.length} ${cups.length === 1 ? 'Turnier' : 'Turniere'} geplant` : `${C.data.players.length} Spieler`;
  },
  hot: () => !!(C.data && (C.data.cups || []).some(c => c.games.some(g => g.run))),
});

// ---------- Seite ----------
const dots = (r, id) => `<span class="cdots" role="radiogroup" aria-label="Stärke">${[1, 2, 3, 4, 5].map(n => `<button class="${n <= r ? 'on' : ''}" data-a="cup-rate" data-id="${esc(id)}" data-r="${n}" aria-label="Stärke ${n}" aria-checked="${n === r}" role="radio"></button>`).join('')}</span>`;
const memberFor = name => S.members.find(m => m.name.toLowerCase() === name.toLowerCase());
const face = p => { const m = memberFor(p.name); return m ? av(m) : `<span class="av cav">${esc(p.name.slice(0, 1).toUpperCase())}</span>`; };
const chip = i => `<span class="cteam" style="--tc:${TEAMS[i].c}">${TEAMS[i].name}</span>`;

function tabs() {
  const cups = D().cups || [];
  const list = [['spieler', 'Spieler'], ['teams', 'Teams'], ...cups.map((_, i) => ['t' + i, `Turnier ${i + 1}`])];
  if (!C.tab || !list.some(([k]) => k === C.tab)) C.tab = cups.length ? 't0' : 'spieler';
  return `<div class="ctabs">${list.map(([k, l]) => `<button class="${C.tab === k ? 'on' : ''}" data-a="cup-tab" data-t="${k}">${l}</button>`).join('')}</div>`;
}

function liveCard() {
  const cups = D().cups || [];
  for (let ci = 0; ci < cups.length; ci++) {
    const gi = current(cups[ci]); if (gi < 0) continue;
    const g = cups[ci].games[gi], late = Math.round(nowMin() - planned(ci, gi));
    const status = g.run ? `<b class="clive">● Läuft</b> · noch <span class="ctick" data-c="${ci}" data-g="${gi}">${clock(leftMs(g))}</span>` : `Als Nächstes · geplant ${fmt(planned(ci, gi))}${late > 0 ? ` · <span class="neg">${late} min drüber</span>` : ''}`;
    return `<button class="mcard clivecard" data-a="cup-game" data-c="${ci}" data-g="${gi}">
      <small class="mlab">Turnier ${ci + 1} · Spiel ${gi + 1} von ${cups[ci].games.length}</small>
      <div class="cvs">${chip(g.a)}<b>${g.ga} : ${g.gb}</b>${chip(g.b)}</div>
      <small class="mmut">${status}</small></button>`;
  }
  return '';
}

function renderPlayers() {
  const ps = D().players, sum = ps.reduce((s, p) => s + p.r, 0);
  return `<div class="sh"><h4 class="fh">${ps.length} Spieler</h4><span class="mut small">Ø ${(sum / (ps.length || 1)).toFixed(1).replace('.', ',')} · nur du siehst das</span></div>
    <div class="ccard">${ps.map(p => `<div class="cprow">${face(p)}<span class="cpn">${esc(p.name)}</span>${dots(p.r, p.id)}<button class="cx" data-a="cup-del" data-id="${esc(p.id)}" aria-label="${esc(p.name)} entfernen">✕</button></div>`).join('')}</div>
    <form class="cadd" id="cup-add"><input name="n" maxlength="24" placeholder="Spieler hinzufügen" autocomplete="off" aria-label="Name"><button class="b2">Hinzufügen</button></form>
    <p class="mut small chint">1 = schwach, 5 = stark. Daraus werden die Teams so gebildet, dass alle etwa gleich stark sind.</p>`;
}

function teamCards(ci) {
  const cup = D().cups[ci];
  const s = cup.teams.map(strength);
  return `<div class="sh"><h4 class="fh">Turnier ${ci + 1}</h4><span class="mut small">Stärke ${s.join(' · ')}</span></div>
    <div class="cteams">${cup.teams.map((t, ti) => `<div class="ctcard" style="--tc:${TEAMS[ti].c}"><div class="ctn">${TEAMS[ti].name}<small>${strength(t)}</small></div>
      ${t.map(id => { const p = P(id), sel = C.swap && C.swap.c === ci && C.swap.id === id; return `<button class="ctp ${sel ? 'sel' : ''}" data-a="cup-swap" data-c="${ci}" data-id="${esc(id)}">${face(p)}<span>${esc(p.name)}</span><i>${p.r}</i></button>`; }).join('')}</div>`).join('')}</div>`;
}
function renderTeams() {
  const cups = D().cups || [], n = D().players.length;
  const started = ci => cups[ci] && cups[ci].games.some(g => g.done || g.run || g.ga || g.gb);
  return `${cups.map((_, ci) => teamCards(ci)).join('')}
    ${cups.length ? `<p class="mut small chint">Zwei Spieler nacheinander antippen = tauschen.${cups.length > 1 ? ' Im 2. Turnier mischt die App so, dass möglichst viele neue Mitspieler zusammenkommen.' : ''}</p>` : `<p class="mut pempty">Noch keine Teams. ${n} Spieler → 3 Teams à ${sizes(n).join('/')}.</p>`}
    <div class="cacts">
      ${cups.map((_, ci) => `<button class="b2" data-a="cup-mix" data-c="${ci}">${started(ci) ? '⚠ ' : ''}Turnier ${ci + 1} neu mischen</button>`).join('')}
      ${cups.length < 2 ? `<button class="b1" data-a="cup-mix" data-c="${cups.length}">${cups.length ? 'Teams für Turnier 2 bilden' : 'Teams bilden'}</button>` : ''}
    </div>`;
}

function renderCup(ci) {
  const cup = D().cups[ci], cur = current(cup), k = cfg();
  const end = planned(ci, cup.games.length - 1) + k.min;
  const rows = cup.games.map((g, gi) => {
    const st = g.run ? 'live' : g.done ? 'done' : gi === cur ? 'next' : '';
    const rest = [0, 1, 2].find(x => x !== g.a && x !== g.b);
    return `<button class="cgame ${st}" data-a="cup-game" data-c="${ci}" data-g="${gi}">
      <span class="ctime">${fmt(planned(ci, gi))}</span>
      <span class="cm">${chip(g.a)}<b>${g.done || g.run || g.ga || g.gb ? `${g.ga} : ${g.gb}` : '–'}</b>${chip(g.b)}</span>
      <span class="cst">${g.run ? '<span class="clive">● live</span>' : g.done ? '✓' : `<small>Pause: ${TEAMS[rest].name}</small>`}</span></button>`;
  }).join('');
  const tb = table(cup);
  return `<div class="sh"><h4 class="fh">Spielplan</h4><span class="mut small">${fmt(cupStart(ci))}–${fmt(end)} · ${cup.games.length} × ${k.min} min</span></div>
    <div class="cplan">${rows}</div>
    <div class="sh"><h4 class="fh">Tabelle</h4></div>
    <div class="ctable"><div class="ctr th"><span></span><span>Team</span><span>Sp</span><span>S-U-N</span><span>Tore</span><span>Pkt</span></div>
      ${tb.map((r, i) => `<div class="ctr ${i === 0 && r.sp ? 'lead' : ''}"><span>${i + 1}</span><span>${chip(r.i)}</span><span>${r.sp}</span><span>${r.s}-${r.u}-${r.n}</span><span>${r.tf}:${r.tg}</span><b>${r.pk}</b></div>`).join('')}</div>
    ${cup.games.every(g => g.done) ? `<div class="cwin" style="--tc:${TEAMS[tb[0].i].c}">🏆 Team ${TEAMS[tb[0].i].name} gewinnt Turnier ${ci + 1}</div>` : ''}
    <div class="sh"><h4 class="fh">Zeit</h4></div>
    <div class="ccfg">
      <label>Beginn Turnier 1<input type="time" value="${esc(k.start)}" data-k="start"></label>
      <label>Spieldauer<span><input type="number" min="3" max="30" value="${k.min}" data-k="min"> min</span></label>
      <label>Wechsel<span><input type="number" min="0" max="10" value="${k.gap}" data-k="gap"> min</span></label>
      <label>Abstand Turniere<span><input type="number" min="20" max="120" value="${k.slot}" data-k="slot"> min</span></label>
    </div>
    <p class="mut small chint">${cup.games.length} Spiele × (${k.min} + ${k.gap} min Wechsel) = ${cup.games.length * (k.min + k.gap) - k.gap} min · Puffer bis zum nächsten Block: ${k.slot - (cup.games.length * (k.min + k.gap) - k.gap)} min</p>`;
}

function renderTurnier() {
  if (location.hash !== '#turnier') return;
  if (!C.data) { if (C.loaded) location.hash = '#start'; return; }
  const m = MODULES.find(x => x.id === 'turnier');
  const t = tabs(); // setzt auch C.tab
  $('#turnier').innerHTML = modHero(m, liveCard()) + t + `<div class="cbody">${C.tab === 'spieler' ? renderPlayers() : C.tab === 'teams' ? renderTeams() : renderCup(+C.tab.slice(1))}</div>`;
  const f = $('#cup-add');
  if (f) f.addEventListener('submit', e => {
    e.preventDefault(); const n = f.n.value.trim(); if (!n) return;
    if (D().players.some(p => p.name.toLowerCase() === n.toLowerCase())) { toast('Den Namen gibt es schon.'); return; }
    D().players.push({ id: 'p' + Date.now().toString(36), name: n, r: 3 }); save(); render('turnier');
    setTimeout(() => $('#cup-add') && $('#cup-add').n.focus(), 30);
  });
  document.querySelectorAll('.ccfg input').forEach(i => i.addEventListener('change', () => {
    const k = i.dataset.k, v = k === 'start' ? i.value : Math.max(+i.min, Math.min(+i.max, Math.round(+i.value || 0)));
    D().cfg = { ...cfg(), [k]: v };
    // Neue Spieldauer gilt für Spiele, die noch nicht angepfiffen sind
    if (k === 'min') for (const c of D().cups) for (const g of c.games) if (!g.run && !g.st && !g.done) g.left = v * 60e3;
    save(); render('turnier');
  }));
}
view('turnier', renderTurnier);

// ---------- Aktionen ----------
action('cup-tab', el => { C.tab = el.dataset.t; C.swap = null; render('turnier'); });
action('cup-rate', el => { const p = P(el.dataset.id); p.r = +el.dataset.r; save(); render('turnier'); });
action('cup-del', el => { if (!confirmTap(el, 'Weg?')) return; const id = el.dataset.id; D().players = D().players.filter(p => p.id !== id); save(); render('turnier'); });
action('cup-mix', el => {
  const ci = +el.dataset.c, cups = D().cups || (D().cups = []);
  const busy = cups[ci] && cups[ci].games.some(g => g.done || g.run || g.ga || g.gb);
  if (busy && !confirmTap(el, 'Ergebnisse gehen verloren – sicher?')) return;
  if (D().players.length < 3) { toast('Mindestens 3 Spieler.'); return; }
  const other = cups[1 - ci] ? cups[1 - ci].teams : null;
  cups[ci] = newCup(makeTeams(D().players.map(p => p.id), other));
  C.swap = null; save(); render('turnier', 'start');
});
action('cup-swap', el => {
  const ci = +el.dataset.c, id = el.dataset.id;
  if (!C.swap || C.swap.c !== ci) { C.swap = { c: ci, id }; render('turnier'); return; }
  if (C.swap.id === id) { C.swap = null; render('turnier'); return; }
  const t = D().cups[ci].teams, ai = t.findIndex(x => x.includes(C.swap.id)), bi = t.findIndex(x => x.includes(id));
  if (ai !== bi) { const a = t[ai].indexOf(C.swap.id), b = t[bi].indexOf(id); [t[ai][a], t[bi][b]] = [t[bi][b], t[ai][a]]; save(); }
  C.swap = null; render('turnier');
});

// ---------- Live-Spiel (Vollbild): Timer + Tore ----------
let open = null; // { c, g }
const G = () => open && D().cups[open.c] && D().cups[open.c].games[open.g];
function gameSheet() {
  const g = G(); if (!g) return;
  const ci = open.c, gi = open.g, cup = D().cups[ci];
  const side = (i, goals, k) => `<div class="cside" style="--tc:${TEAMS[i].c}"><div class="cname">${TEAMS[i].name}</div>
      <button class="cgoal" data-a="cup-goal" data-k="${k}" data-d="1" aria-label="Tor ${TEAMS[i].name}">${goals}</button>
      <button class="cminus" data-a="cup-goal" data-k="${k}" data-d="-1" aria-label="Tor zurücknehmen">−</button>
      <div class="cwho">${cup.teams[i].map(id => esc(P(id).name)).join(' · ')}</div></div>`;
  const ms = leftMs(g), over = ms <= 0;
  openSheet(`<div class="clivehead"><small>Turnier ${ci + 1} · Spiel ${gi + 1} von ${cup.games.length} · geplant ${fmt(planned(ci, gi))}</small></div>
    <div id="cup-clock" class="cclock ${g.run ? 'run' : ''} ${over ? 'over' : ''}">${clock(ms)}</div>
    <div class="ctimer">
      <button class="b1" data-a="cup-run">${g.run ? 'Pause' : g.st ? 'Weiter' : 'Anpfiff'}</button>
      <button class="b2" data-a="cup-plus">+1 min</button>
      <button class="b2" data-a="cup-reset" aria-label="Timer zurücksetzen">↺</button>
    </div>
    <div class="cscore">${side(g.a, g.ga, 'ga')}<span class="ccolon">:</span>${side(g.b, g.gb, 'gb')}</div>
    <div class="cend">${g.done ? `<button class="b2 wide" data-a="cup-reopen">Ergebnis ändern</button>` : `<button class="b1 wide" data-a="cup-done">Abpfiff · Ergebnis speichern</button>`}
      ${gi + 1 < cup.games.length ? `<button class="b2 wide" data-a="cup-next">Nächstes Spiel: ${TEAMS[cup.games[gi + 1].a].name} – ${TEAMS[cup.games[gi + 1].b].name}</button>` : ''}</div>`, 'cup-live', { full: true });
}
function refreshSheet() { if (open && !$('#sheet').hidden && $('#sheet').dataset.id === 'cup-live') gameSheet(); }
action('cup-game', el => { open = { c: +el.dataset.c, g: +el.dataset.g }; gameSheet(); });
action('cup-goal', el => {
  const g = G(); if (!g) return;
  g[el.dataset.k] = Math.max(0, g[el.dataset.k] + +el.dataset.d);
  if (+el.dataset.d > 0) try { navigator.vibrate && navigator.vibrate(40); } catch (e) { /* egal */ }
  save(); gameSheet(); render('turnier', 'start');
});
action('cup-run', () => {
  const g = G(); if (!g) return;
  if (g.run) { g.left = leftMs(g); g.run = 0; }
  else {
    // Nur ein Spiel gleichzeitig: ein anderes laufendes wird angehalten
    for (const c of D().cups) for (const x of c.games) if (x.run && x !== g) { x.left = leftMs(x); x.run = 0; }
    g.run = Date.now(); if (!g.st) g.st = Date.now(); beeped = false; unlockAudio();
  }
  save(true); gameSheet(); render('turnier', 'start');
});
action('cup-plus', () => { const g = G(); if (!g) return; g.left += 60e3; beeped = leftMs(g) <= 0; save(); gameSheet(); });
action('cup-reset', el => { const g = G(); if (!g) return; if (!confirmTap(el, 'Zurück?')) return; g.left = cfg().min * 60e3; g.run = 0; g.st = 0; save(); gameSheet(); render('turnier'); });
action('cup-done', () => { const g = G(); if (!g) return; if (g.run) { g.left = leftMs(g); g.run = 0; } g.done = true; save(true); gameSheet(); render('turnier', 'start'); });
action('cup-reopen', () => { const g = G(); if (!g) return; g.done = false; save(); gameSheet(); render('turnier'); });
action('cup-next', () => {
  const g = G(); if (!g) return;
  if (g.run) { g.left = leftMs(g); g.run = 0; }
  if (!g.done && (g.st || g.ga || g.gb)) g.done = true; // gespieltes Spiel beim Weitergehen abschließen
  open = { c: open.c, g: open.g + 1 }; save(true); gameSheet(); render('turnier', 'start');
});

// ---------- Uhr: jede Sekunde Anzeige aktualisieren, bei 0 Signal ----------
let beeped = false, actx = null;
function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) { actx = null; } }
function whistle() {
  try { navigator.vibrate && navigator.vibrate([400, 150, 400, 150, 800]); } catch (e) { /* egal */ }
  if (!actx) return;
  [0, .45, .9].forEach((t, i) => {
    const o = actx.createOscillator(), v = actx.createGain();
    o.type = 'square'; o.frequency.value = i === 2 ? 1400 : 1100;
    v.gain.setValueAtTime(.0001, actx.currentTime + t);
    v.gain.exponentialRampToValueAtTime(.25, actx.currentTime + t + .02);
    v.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + t + (i === 2 ? .8 : .35));
    o.connect(v).connect(actx.destination); o.start(actx.currentTime + t); o.stop(actx.currentTime + t + .9);
  });
}
setInterval(() => {
  if (!C.data || !C.data.cups) return;
  let live = null;
  for (const c of C.data.cups) for (const g of c.games) if (g.run) live = g;
  if (!live) return;
  const ms = leftMs(live);
  if (ms <= 0 && !beeped) { beeped = true; whistle(); }
  const el = $('#cup-clock');
  if (el && G() === live) { el.textContent = clock(ms); el.classList.toggle('over', ms <= 0); }
  document.querySelectorAll('.ctick').forEach(t => { t.textContent = clock(ms); });
}, 250);
