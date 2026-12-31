// Modul Turnier (Fußballhalle)
// Ablauf: Spieler (Stärken einmalig, versteckt) → Teams auslosen (Show, bei allen gleichzeitig) → Turnier starten → live.
// Besitzer (Georgi) steuert alles in der App. Alle anderen schauen per Link zu – ohne Konto, nur dieser Bereich.
// Zwei Datenstände in fa_cup: data (privat, mit Stärken; nur Besitzer per Datenbank-Regel) und pub (öffentlich, ohne Stärken),
// den Zuschauer über fa_cup_view(token) lesen. Alle Zeitpunkte sind Server-Zeit (ms), damit Uhren auf allen Handys gleich laufen.
import { S } from '../core/state.js';
import { sb, onLoaded } from '../core/data.js';
import { $, esc, av } from '../core/util.js';
import { view, action, render, openSheet, closeSheet, toast, confirmTap } from '../core/ui.js';
import { module, modHero, MODULES } from '../core/modules.js';

const ICON = '<circle cx="12" cy="12" r="9"/><path d="m12 7 4 3-1.5 4.5h-5L8 10z"/><path d="M12 3v4M21 10.5l-5-.5M17.5 19.5 14.5 14.5M6.5 19.5l3-5M3 10.5l5-.5"/>';
// Teams heißen 1, 2, 3 – die Farbe ist nur Erkennungszeichen
const TEAMS = [{ name: 'Team 1', c: '#f43f5e' }, { name: 'Team 2', c: '#3b82f6' }, { name: 'Team 3', c: '#facc15' }];
// 3 Teams, Hin- und Rückspiel: niemand spielt mehr als zweimal am Stück
const ORDER = [[0, 1], [2, 0], [1, 2], [1, 0], [0, 2], [2, 1]];
const CFG = { start: '19:30', min: 8, gap: 1, slot: 60, legs: 2, date: '' };
// Datum hübsch: „Fr, 29. Jan.“
const dayDe = d => d ? new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
const INTRO = 2200, PICK = 1100; // Auslosung: Vorspann, dann je Spieler

const C = { row: null, data: null, loaded: false, off: 0, swap: null };      // Besitzer
const V = { token: null, pub: null, off: 0, ev: null, draw: null, err: '', kiosk: false, view: null }; // Zuschauer / iPad
const isKiosk = () => V.kiosk;
let lastLocal = 0; // Zeitpunkt der letzten eigenen Änderung – so lange keine fremden Stände drüberschreiben
const isViewer = () => !!V.token;
const srvNow = () => Date.now() - (isViewer() ? V.off : C.off);

// ---------- Gemeinsames Modell (Besitzer: aus data, Zuschauer: aus pub) ----------
const D = () => C.data;
const cfgOf = M => ({ ...CFG, ...((M && M.cfg) || {}) });
function ownerModel() {
  const d = D(); if (!d) return null;
  const names = isKiosk() ? (V.pub && V.pub.names) || {} : Object.fromEntries(d.players.map(p => [p.id, p.name]));
  return { cfg: d.cfg || {}, names, cups: d.cups || [], draw: d.draw || null, ev: d.ev || null };
}
const model = () => isKiosk() ? ownerModel() : isViewer() ? V.pub : ownerModel();
const nm = (M, id) => (M.names && M.names[id]) || '?';
const P = id => D().players.find(p => p.id === id) || { id, name: '?', r: 0 };
const strength = team => team.reduce((s, id) => s + (P(id).r || 0), 0);

// Zeiten
const hm = t => { const [h, m] = String(t || '19:30').split(':').map(Number); return h * 60 + (m || 0); };
const fmt = min => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const cupStart = (M, ci) => hm(cfgOf(M).start) + ci * cfgOf(M).slot;
const planned = (M, ci, gi) => cupStart(M, ci) + gi * (cfgOf(M).min + cfgOf(M).gap);
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
const leftMs = g => g.run ? g.left - (srvNow() - g.run) : g.left;
const clock = ms => { const neg = ms < 0, s = Math.ceil(Math.abs(ms) / 1000); return `${neg ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const current = cup => { const r = cup.games.findIndex(g => g.run); return r >= 0 ? r : cup.games.findIndex(g => !g.done); };
const activeCup = M => { const cups = M.cups || []; const i = cups.findIndex(c => c.state !== 'done'); return i >= 0 ? i : cups.length - 1; };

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

// ---------- Besitzer: Laden / Speichern / Veröffentlichen ----------
async function syncClock() {
  const t0 = Date.now(), { data } = await sb.rpc('fa_time');
  if (typeof data === 'number') C.off = Math.round((t0 + Date.now()) / 2 - data);
}
async function loadCup() {
  if (!S.me || isViewer()) return;
  const [{ data, error }] = await Promise.all([sb.from('fa_cup').select('owner,data,token,ctl').maybeSingle(), syncClock()]);
  C.loaded = true;
  if (error || !data) { C.row = null; C.data = null; render('start', 'turnier'); return; }
  C.row = data; C.data = { players: [], cups: [], ...data.data };
  render('start', 'turnier');
  // Vorab-Plan fürs iPad fehlt oder ist veraltet → einmal berechnen und speichern
  const pl = C.data.plan, t0 = C.data.cups[0] && C.data.cups[0].teams;
  if (!pl || pl.sig !== JSON.stringify(C.data.players.map(p => [p.id, p.r])) || (t0 && JSON.stringify(pl.curBase) !== JSON.stringify(t0))) setTimeout(() => save(true), 800);
}
onLoaded(() => { if (!C.loaded) loadCup(); });
// Änderungen vom iPad übernehmen: alle 3 s nachsehen, solange die Seite offen ist und man selbst gerade nichts ändert
setInterval(async () => {
  if (isViewer() || !C.data || document.hidden || saveT || Date.now() - lastLocal < 2500) return;
  if (!['#turnier', '#start', ''].includes(location.hash)) return;
  const { data } = await sb.from('fa_cup').select('data,ctl').maybeSingle();
  if (!data || saveT || Date.now() - lastLocal < 2500) return;
  C.row.ctl = data.ctl;
  const nd = data.data.draw;
  if (nd && (!C.data.draw || C.data.draw.at !== nd.at)) {
    C.data.draw = nd; C.data.cups = data.data.cups || []; if (data.data.plan) C.data.plan = data.data.plan;
    render('turnier', 'start');
    if (location.hash === '#turnier' && srvNow() - nd.at < INTRO + 20 * PICK) playDraw(ownerModel(), nd.ci, nd.at);
    return;
  }
  const a = JSON.stringify([C.data.cups, C.data.ev]), b = JSON.stringify([data.data.cups || [], data.data.ev || null]);
  if (a === b) return;
  C.data.cups = data.data.cups || []; C.data.ev = data.data.ev || null;
  render('turnier', 'start');
  if (open && !$('#sheet').hidden && $('#sheet').dataset.id === 'cup-live') gameSheet();
}, 3000);
setInterval(() => { if (C.data) syncClock(); }, 60e3);

// Öffentlicher Stand: nur Namen, Teams, Spiele, Zeitplan – keine Stärken
function pubOf() {
  const m = ownerModel();
  return { cfg: m.cfg, names: m.names, cups: m.cups.map(c => ({ teams: c.teams, games: c.games, state: c.state })), draw: m.draw, ev: m.ev, upd: srvNow() };
}
let saveT = null;
function save(now = false) {
  clearTimeout(saveT);
  lastLocal = Date.now();
  const go = async () => {
    saveT = null;
    updatePlan();
    if (isKiosk()) {
      const { data, error } = await sb.rpc('fa_cup_ctl', { c: V.token, p: { cups: C.data.cups, ev: C.data.ev || null } });
      if (error || data === false) toast(error ? 'Speichern ging nicht: ' + error.message : 'Steuer-Link gilt nicht mehr.');
      lastLocal = Date.now();
      return;
    }
    const { error } = await sb.from('fa_cup').update({ data: C.data, pub: pubOf(), updated_at: new Date().toISOString() }).eq('owner', C.row.owner);
    if (error) toast('Speichern ging nicht: ' + error.message);
  };
  if (now) return go();
  saveT = setTimeout(go, 400);
}
window.addEventListener('pagehide', () => { if (saveT) save(true); });

// ---------- Faire Teams ----------
// Stärkesummen möglichst gleich, Top-Spieler verteilt, im 2. Turnier möglichst neue Mitspieler.
function sizes(n) { const b = Math.floor(n / 3), r = n % 3; return [0, 1, 2].map(i => b + (i < r ? 1 : 0)); }
function cost(teams, other) {
  const s = teams.map(strength), spread = Math.max(...s) - Math.min(...s);
  const tops = teams.map(t => t.filter(id => P(id).r >= 4).length), topSpread = Math.max(...tops) - Math.min(...tops);
  let same = 0;
  if (other) for (const t of teams) for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) if (other.some(o => o.includes(t[i]) && o.includes(t[j]))) same++;
  return spread * 100 + topSpread * 12 + same * 3;
}
function makeTeams(ids, other, runs = 160) {
  const sz = sizes(ids.length);
  let best = null, bestC = Infinity;
  for (let run = 0; run < runs; run++) {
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
  // Reihenfolge in jedem Team mischen, damit die Auslosung nichts über die Stärke verrät
  return best.map(t => t.sort(() => Math.random() - .5));
}
function newCup(teams) {
  const k = cfgOf(ownerModel());
  const g = ORDER.slice(0, k.legs === 1 ? 3 : 6).map(([a, b]) => ({ a, b, ga: 0, gb: 0, done: false, left: k.min * 60e3, run: 0, st: 0 }));
  return { teams, games: g, state: 'drawn' };
}

// Vorab-Plan fürs iPad: mehrere faire Aufteilungen, damit dort ohne Stärken ausgelost werden kann.
// Neu berechnet nur, wenn sich Spieler/Stärken oder die Teams von Turnier 1 ändern.
function updatePlan() {
  const d = D(); if (!d || isKiosk() || d.players.length < 3) return;
  if (!$('#sheet').hidden && $('#sheet').dataset.id === 'cup-rates') return; // während des Einstellens nicht rechnen (erst bei „Fertig“)
  const ids = d.players.map(p => p.id), sig = JSON.stringify(d.players.map(p => [p.id, p.r]));
  let pl = d.plan || {};
  if (pl.sig !== sig) {
    const c0 = Array.from({ length: 6 }, () => makeTeams(ids, null, 50));
    pl = { sig, c0, c1: c0.map(t => Array.from({ length: 3 }, () => makeTeams(ids, t, 50))), used0: 0 };
  }
  const t0 = d.cups && d.cups[0] && d.cups[0].teams;
  if (t0 && JSON.stringify(pl.curBase) !== JSON.stringify(t0)) { pl.curBase = t0; pl.cur = Array.from({ length: 4 }, () => makeTeams(ids, t0, 50)); }
  d.plan = pl;
}

// ---------- Modul ----------
module({
  id: 'turnier', name: 'Turnier', order: 15,
  show: () => !!C.data,
  color: ['#34d399', '#059669', '#0b3d2c', '#06201a'], icon: ICON,
  wide: () => !!(C.data && (C.data.cups || []).some(c => c.state === 'live')),
  hot: () => !!(C.data && (C.data.cups || []).some(c => c.games.some(g => g.run))),
  sub: () => {
    const M = C.data && ownerModel(); if (!M) return '';
    const ci = activeCup(M), cup = M.cups[ci];
    if (!cup) return `${C.data.players.length} Spieler`;
    if (cup.state === 'live') { const g = cup.games[current(cup)]; return g ? `Turnier ${ci + 1} läuft · ${TEAMS[g.a].name} ${g.ga}:${g.gb} ${TEAMS[g.b].name}` : `Turnier ${ci + 1} läuft`; }
    if (cup.state === 'done') return `Turnier ${ci + 1}: ${TEAMS[table(cup)[0].i].name} gewinnt`;
    return `Turnier ${ci + 1} · Teams stehen`;
  },
});

// ---------- Bausteine ----------
const memberFor = name => (S.members || []).find(m => m.name.toLowerCase() === String(name).toLowerCase());
const face = name => { const m = !isViewer() && memberFor(name); return m ? av(m) : `<span class="av cav">${esc(String(name).slice(0, 1).toUpperCase())}</span>`; };
const chip = i => `<span class="cteam" style="--tc:${TEAMS[i].c}">${TEAMS[i].name}</span>`;

function teamCards(M, ci, edit) {
  const cup = M.cups[ci];
  return `<div class="cteams">${cup.teams.map((t, ti) => `<div class="ctcard" style="--tc:${TEAMS[ti].c}"><div class="ctn">${TEAMS[ti].name}</div>
    ${t.map(id => { const sel = edit && C.swap && C.swap.c === ci && C.swap.id === id; return `<${edit ? 'button' : 'div'} class="ctp ${sel ? 'sel' : ''}" ${edit ? `data-a="cup-swap" data-c="${ci}" data-id="${esc(id)}"` : ''}>${face(nm(M, id))}<span>${esc(nm(M, id))}</span></${edit ? 'button' : 'div'}>`; }).join('')}</div>`).join('')}</div>`;
}
function tableHtml(cup) {
  const tb = table(cup);
  return `<div class="ctable"><div class="ctr th"><span></span><span>Team</span><span>Sp</span><span>S-U-N</span><span>Tore</span><span>Pkt</span></div>
    ${tb.map((r, i) => `<div class="ctr ${i === 0 && r.sp ? 'lead' : ''}"><span>${i + 1}</span><span>${chip(r.i)}</span><span>${r.sp}</span><span>${r.s}-${r.u}-${r.n}</span><span>${r.tf}:${r.tg}</span><b>${r.pk}</b></div>`).join('')}</div>`;
}
function planHtml(M, ci, owner) {
  const cup = M.cups[ci], cur = current(cup);
  return `<div class="cplan">${cup.games.map((g, gi) => {
    const st = g.run ? 'live' : g.done ? 'done' : gi === cur ? 'next' : '';
    const rest = [0, 1, 2].find(x => x !== g.a && x !== g.b);
    return `<${owner ? 'button' : 'div'} class="cgame ${st}" ${owner ? `data-a="cup-game" data-c="${ci}" data-g="${gi}"` : ''}>
      <span class="ctime">${fmt(planned(M, ci, gi))}</span>
      <span class="cm">${chip(g.a)}<b>${g.done || g.run || g.st || g.ga || g.gb ? `${g.ga} : ${g.gb}` : '–'}</b>${chip(g.b)}</span>
      <span class="cst">${g.run ? '<span class="clive">● live</span>' : g.done ? '✓' : `<small>Pause: ${TEAMS[rest].name}</small>`}</span></${owner ? 'button' : 'div'}>`;
  }).join('')}</div>`;
}

// Live-Ansicht – dieselbe für Besitzer und Zuschauer (Besitzer kann antippen und steuern)
function liveHtml(M, ci, owner) {
  const cup = M.cups[ci], gi = current(cup), k = cfgOf(M);
  if (gi < 0) return `${tableHtml(cup)}${planHtml(M, ci, owner)}`;
  const g = cup.games[gi], rest = [0, 1, 2].find(x => x !== g.a && x !== g.b), nx = cup.games[gi + 1];
  const late = Math.round(nowMin() - planned(M, ci, gi));
  const ms = leftMs(g);
  const status = g.run ? (ms > 0 ? 'Läuft' : 'Zeit ist um') : g.st ? 'Unterbrochen' : 'Gleich geht’s los';
  const side = (i, goals) => `<div class="lside" style="--tc:${TEAMS[i].c}"><b class="lname">${TEAMS[i].name}</b><span class="lgoals">${goals}</span><small>${cup.teams[i].map(id => esc(nm(M, id))).join(' · ')}</small></div>`;
  return `<${owner ? 'button' : 'div'} class="lcard ${g.run ? 'run' : ''}" ${owner ? `data-a="cup-game" data-c="${ci}" data-g="${gi}"` : ''}>
      <div class="lhead"><span>Turnier ${ci + 1} · Spiel ${gi + 1} von ${cup.games.length}</span><span class="lstat ${g.run ? 'on' : ''}">${g.run ? '● ' : ''}${status}</span></div>
      <div class="ltime ctick ${ms <= 0 && g.run ? 'over' : ''}">${clock(ms)}</div>
      <div class="lscore">${side(g.a, g.ga)}<span class="lcolon">:</span>${side(g.b, g.gb)}</div>
      <div class="lfoot"><span>Pause: <b style="color:${TEAMS[rest].c}">${TEAMS[rest].name}</b></span>${!g.run && !g.st && late > 0 ? `<span class="neg">${late} min hinter Plan</span>` : `<span>geplant ${fmt(planned(M, ci, gi))}</span>`}</div>
      ${owner ? '<span class="lctl">Tippen zum Steuern · Timer und Tore</span>' : ''}
    </${owner ? 'button' : 'div'}>
    ${nx ? `<div class="lnext">Danach ${chip(nx.a)} – ${chip(nx.b)} <span class="mut">· ca. ${fmt(planned(M, ci, gi + 1) + Math.max(0, late))}</span></div>` : `<div class="lnext">Letztes Spiel von Turnier ${ci + 1}</div>`}
    <div class="sh"><h4 class="fh">Tabelle</h4></div>${tableHtml(cup)}
    <div class="sh"><h4 class="fh">Spielplan</h4><span class="mut small">${k.min} min pro Spiel</span></div>${planHtml(M, ci, owner)}`;
}
function doneHtml(M, ci, owner) {
  const cup = M.cups[ci], w = table(cup)[0];
  return `<div class="cwin" style="--tc:${TEAMS[w.i].c}"><span class="cw1">🏆</span><b>${TEAMS[w.i].name}</b><small>gewinnt Turnier ${ci + 1}</small><div class="cwho">${cup.teams[w.i].map(id => esc(nm(M, id))).join(' · ')}</div></div>
    <div class="sh"><h4 class="fh">Tabelle</h4></div>${tableHtml(cup)}
    <div class="sh"><h4 class="fh">Ergebnisse</h4></div>${planHtml(M, ci, owner)}`;
}

// ---------- Besitzer-Seite ----------
function renderTurnier() {
  if (isViewer() || location.hash !== '#turnier') return;
  if (!C.data) { if (C.loaded) location.hash = '#start'; return; }
  const m = MODULES.find(x => x.id === 'turnier'), M = ownerModel(), d = D();
  const ci = activeCup(M), cup = M.cups[ci];
  let body = '';
  if (!cup || (cup.state === 'done' && M.cups.length < 2)) {
    const num = cup ? ci + 2 : 1;
    if (cup) body += doneHtml(M, ci, true);
    body += `<div class="sh"><h4 class="fh">${d.players.length} Spieler</h4><button class="tlink" data-a="cup-rates">${d.rated ? 'Stärken ✓' : 'Stärken festlegen'}</button></div>
      <div class="cnames">${d.players.map(p => `<span class="cname2">${esc(p.name)}<button data-a="cup-del" data-id="${esc(p.id)}" aria-label="${esc(p.name)} entfernen">✕</button></span>`).join('')}</div>
      <form class="cadd" id="cup-add"><input name="n" maxlength="24" placeholder="Spieler hinzufügen" autocomplete="off" aria-label="Name"><button class="b2">+</button></form>
      ${d.rated ? '' : '<p class="mut small chint">Leg vorher einmal fest, wie stark jeder ist. Das sieht nur du – daraus werden faire Teams.</p>'}
      <button class="b1 wide cbig" data-a="cup-draw" data-c="${num - 1}">🎲 Teams für Turnier ${num} auslosen</button>`;
  } else if (cup.state === 'drawn') {
    body += `<div class="sh"><h4 class="fh">Turnier ${ci + 1} · Teams</h4><span class="mut small">ausgeglichen ✓</span></div>${teamCards(M, ci, true)}
      <p class="mut small chint">Zwei Spieler nacheinander antippen = tauschen.</p>
      <button class="b1 wide cbig" data-a="cup-start" data-c="${ci}">▶ Turnier ${ci + 1} starten</button>
      <button class="b2 wide" data-a="cup-draw" data-c="${ci}" style="margin-top:8px">Neu auslosen</button>`;
  } else if (cup.state === 'live') {
    if (cup.games.every(g => g.done)) body += `<button class="b1 wide cbig" data-a="cup-finish" data-c="${ci}" style="margin-bottom:16px">🏆 Turnier ${ci + 1} beenden</button>`;
    body += liveHtml(M, ci, true);
  } else body += doneHtml(M, ci, true);

  M.cups.forEach((c, i) => { if (i !== ci && c.state === 'done') body += `<details class="cpast"><summary>Turnier ${i + 1} · ${TEAMS[table(c)[0].i].name} hat gewonnen</summary>${tableHtml(c)}${planHtml(M, i, true)}</details>`; });

  const link = C.row.token ? `${location.origin}/?turnier=${C.row.token}` : '';
  body += `<div class="sh" style="margin-top:28px"><h4 class="fh">Für alle</h4></div>
    <div class="clink">${link ? `<div><b>Live-Link</b><small>Alle sehen Auslosung, Teams, Spielstand und Timer – ohne Konto, ohne Stärken.</small></div>
      <div class="clacts"><button class="b1 sm" data-a="cup-share">Teilen</button><button class="b2 sm" data-a="cup-newlink">Neuer Link</button></div>`
      : `<div><b>Live-Link erstellen</b><small>Für alle ohne Filmabend-Konto. Zeigt nur das Turnier.</small></div><div class="clacts"><button class="b1 sm" data-a="cup-newlink">Erstellen</button></div>`}</div>
    <div class="clink challe">${C.row.ctl ? `<div id="o-qr" class="qrbox"></div><div><b>Hallen-Modus (iPad)</b><small>Mit der iPad-Kamera scannen. Dort lässt sich alles eintragen – ohne dein Konto, ohne Stärken.</small>
        <div class="clacts" style="margin-top:8px"><button class="b2 sm" data-a="cup-ctl-copy">Link kopieren</button><a class="b2 sm" href="/?halle=${esc(C.row.ctl)}" target="_blank" rel="noopener">Hier öffnen</a><button class="b2 sm" data-a="cup-ctl">Neu</button></div></div>`
      : `<div><b>Hallen-Modus (iPad)</b><small>Großer Bildschirm zum Eintragen, mit QR-Code für die Handys.</small></div><div class="clacts"><button class="b1 sm" data-a="cup-ctl">Einrichten</button></div>`}</div>
    <div class="cmore"><button class="tlink" data-a="cup-cfg">Zeitplan: ${cfgOf(M).date ? esc(dayDe(cfgOf(M).date)) + ', ' : ''}ab ${esc(cfgOf(M).start)}, ${cfgOf(M).min} min pro Spiel</button>
    ${M.cups.length ? '<button class="tlink" data-a="cup-reset-all">Alles zurücksetzen</button>' : ''}</div>`;

  $('#turnier').innerHTML = modHero(m) + `<div class="cbody">${body}</div>`;
  if (C.row.ctl) qrInto($('#o-qr'), `${location.origin}/?halle=${C.row.ctl}`);
  const f = $('#cup-add');
  if (f) f.addEventListener('submit', e => {
    e.preventDefault(); const n = f.n.value.trim(); if (!n) return;
    if (d.players.some(p => p.name.toLowerCase() === n.toLowerCase())) { toast('Den Namen gibt es schon.'); return; }
    d.players.push({ id: 'p' + Date.now().toString(36), name: n, r: 3 }); save(); render('turnier');
    setTimeout(() => $('#cup-add') && $('#cup-add').n.focus(), 30);
  });
}
view('turnier', renderTurnier);

// ---------- Besitzer: Aktionen ----------
action('cup-del', el => { if (!confirmTap(el, '?')) return; D().players = D().players.filter(p => p.id !== el.dataset.id); save(); render('turnier'); });
// Stärken: einmalig, im eigenen Fenster
action('cup-rates', () => {
  openSheet(`<h3>Stärken</h3><div class="mut">1 = schwach, 5 = stark. Sieht nur du – auch der Live-Link zeigt das nie.</div>
    <div class="ccard" style="margin-top:14px">${D().players.map(p => `<div class="cprow"><span class="cpn">${esc(p.name)}</span><span class="cdots">${[1, 2, 3, 4, 5].map(n => `<button class="${n <= p.r ? 'on' : ''}" data-a="cup-rate" data-id="${esc(p.id)}" data-r="${n}" aria-label="${esc(p.name)}: ${n}"></button>`).join('')}</span></div>`).join('')}</div>
    <button class="b1 wide" data-a="cup-rates-ok" style="margin-top:12px">Fertig</button>`, 'cup-rates', { full: true });
});
action('cup-rate', el => {
  const p = P(el.dataset.id); p.r = +el.dataset.r; save();
  el.parentElement.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i < p.r));
});
action('cup-rates-ok', () => { D().rated = true; closeSheet(); save(true); render('turnier'); });

action('cup-draw', async el => {
  const ci = +el.dataset.c, cups = D().cups || (D().cups = []);
  if (D().players.length < 3) { toast('Mindestens 3 Spieler.'); return; }
  if (!D().rated && !confirmTap(el, 'Stärken fehlen noch – trotzdem?')) return;
  const other = ci > 0 && cups[ci - 1] ? cups[ci - 1].teams : null;
  cups[ci] = newCup(makeTeams(D().players.map(p => p.id), other));
  cups.length = ci + 1;
  C.swap = null;
  D().draw = { ci, at: srvNow() + 2500 }; // kurzer Vorlauf, damit es bei allen Zuschauern angekommen ist
  await save(true);
  render('turnier', 'start');
  playDraw(ownerModel(), ci, D().draw.at);
});
action('cup-swap', el => {
  const ci = +el.dataset.c, id = el.dataset.id;
  if (!C.swap || C.swap.c !== ci) { C.swap = { c: ci, id }; render('turnier'); return; }
  if (C.swap.id === id) { C.swap = null; render('turnier'); return; }
  const t = D().cups[ci].teams, ai = t.findIndex(x => x.includes(C.swap.id)), bi = t.findIndex(x => x.includes(id));
  if (ai !== bi) { const a = t[ai].indexOf(C.swap.id), b = t[bi].indexOf(id); [t[ai][a], t[bi][b]] = [t[bi][b], t[ai][a]]; save(); }
  C.swap = null; render('turnier');
});
action('cup-start', el => { D().cups[+el.dataset.c].state = 'live'; save(true); render('turnier', 'start'); if (isKiosk()) renderViewer(); });
action('cup-finish', el => { const c = D().cups[+el.dataset.c]; c.state = 'done'; for (const g of c.games) g.run = 0; save(true); if (!isKiosk()) closeSheet(); render('turnier', 'start'); if (isKiosk()) renderViewer(); });
action('cup-reset-all', el => { if (!confirmTap(el, 'Wirklich? Teams und Ergebnisse weg')) return; D().cups = []; D().draw = null; D().ev = null; save(true); render('turnier', 'start'); });

// Link für alle
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
action('cup-newlink', async el => {
  if (C.row.token && !confirmTap(el, 'Alter Link geht dann nicht mehr')) return;
  const t = newToken();
  const { error } = await sb.from('fa_cup').update({ token: t, pub: pubOf() }).eq('owner', C.row.owner);
  if (error) { toast('Ging nicht: ' + error.message); return; }
  C.row.token = t; render('turnier');
});
action('cup-share', async () => {
  const url = `${location.origin}/?turnier=${C.row.token}`, text = 'Live: Auslosung, Teams, Spielstand und Timer vom Turnier';
  try { if (navigator.share) { await navigator.share({ title: 'Turnier', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link kopiert.'); } catch (e) { prompt('Link:', url); }
});

// Zeitplan
action('cup-cfg', () => {
  const k = cfgOf(ownerModel());
  openSheet(`<h3>Zeitplan</h3>
    <div class="ccfg" style="margin-top:14px">
      <label>Tag<input type="date" value="${esc(k.date || '')}" data-k="date"></label>
      <label>Beginn Turnier 1<input type="time" value="${esc(k.start)}" data-k="start"></label>
      <label>Spieldauer<span><input type="number" min="3" max="30" value="${k.min}" data-k="min"> min</span></label>
      <label>Wechsel<span><input type="number" min="0" max="10" value="${k.gap}" data-k="gap"> min</span></label>
      <label>Abstand der Turniere<span><input type="number" min="20" max="120" value="${k.slot}" data-k="slot"> min</span></label>
    </div><p class="mut small chint" id="cfg-sum"></p>`, 'cup-cfg');
  const sum = () => { const k2 = cfgOf(ownerModel()), n = k2.legs === 1 ? 3 : 6, t = n * (k2.min + k2.gap) - k2.gap; $('#cfg-sum').textContent = `${n} Spiele pro Turnier = ${t} min · Puffer: ${k2.slot - t} min`; };
  sum();
  document.querySelectorAll('#sheet .ccfg input').forEach(i => i.addEventListener('change', () => {
    const key = i.dataset.k, v = key === 'start' || key === 'date' ? i.value : Math.max(+i.min, Math.min(+i.max, Math.round(+i.value || 0)));
    D().cfg = { ...cfgOf(ownerModel()), [key]: v };
    if (key === 'min') for (const c of D().cups || []) for (const g of c.games) if (!g.run && !g.st && !g.done) g.left = v * 60e3;
    save(); sum(); render('turnier');
  }));
});

// ---------- Spiel steuern (Vollbild): Timer + Tore ----------
let open = null;
const G = () => open && D() && D().cups[open.c] && D().cups[open.c].games[open.g];
// Bedienteil eines Spiels: Timer, Tore, Abpfiff, Weiter – im Handy-Vollbild und auf dem iPad direkt
const IC = {
  play: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>',
  reset: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};
function controlsHtml(big) {
  const g = G(); if (!g) return '';
  const ci = open.c, gi = open.g, cup = D().cups[ci], M = ownerModel();
  const ms = leftMs(g), rest = [0, 1, 2].find(x => x !== g.a && x !== g.b), nx = cup.games[gi + 1];
  const side = (i, goals, k) => `<div class="gs" style="--tc:${TEAMS[i].c}">
      <div class="gsh"><b>${TEAMS[i].name}</b><button class="gminus" data-a="cup-goal" data-k="${k}" data-d="-1" aria-label="Tor ${TEAMS[i].name} zurücknehmen">−1</button></div>
      <button class="gbig" data-a="cup-goal" data-k="${k}" data-d="1" aria-label="Tor ${TEAMS[i].name}">${goals}</button>
      <small>${cup.teams[i].map(id => esc(nm(M, id))).join(' · ')}</small></div>`;
  return `<div class="gtop"><span>Spiel ${gi + 1}/${cup.games.length}</span><span>Pause: ${TEAMS[rest].name}</span></div>
    <div id="cup-clock" class="cclock ${g.run ? 'run' : ''} ${ms <= 0 ? 'over' : ''}">${clock(ms)}</div>
    <div class="gtimer">
      <button class="gt-main ${g.run ? 'on' : ''}" data-a="cup-run">${g.run ? IC.pause + 'Pause' : IC.play + (g.st ? 'Weiter' : 'Anpfiff')}</button>
      <button class="gt-sec" data-a="cup-plus">+1:00</button>
      <button class="gt-sec" data-a="cup-reset" aria-label="Timer zurücksetzen">${IC.reset}</button>
    </div>
    <div class="gscore">${side(g.a, g.ga, 'ga')}${side(g.b, g.gb, 'gb')}</div>
    <div class="gend">${g.done ? '<button class="ge-sec" data-a="cup-reopen">Ergebnis ändern</button>' : '<button class="ge-main" data-a="cup-done">Abpfiff</button>'}
      ${nx ? `<button class="ge-sec" data-a="cup-next"><span>Nächstes: ${TEAMS[nx.a].name} – ${TEAMS[nx.b].name}</span>${IC.next}</button>` : (cup.games.every(x => x.done) ? `<button class="ge-main gold" data-a="cup-finish" data-c="${ci}">🏆 Turnier ${ci + 1} beenden</button>` : '')}</div>`;
}
function gameSheet() {
  if (isKiosk()) { renderViewer(); return; }
  if (!G()) return;
  openSheet(controlsHtml(false), 'cup-live', { full: true });
}
const goLive = () => { const c = D().cups[open.c]; if (c && c.state === 'drawn') c.state = 'live'; };
action('cup-game', el => { open = { c: +el.dataset.c, g: +el.dataset.g }; gameSheet(); });
action('cup-goal', el => {
  const g = G(); if (!g) return;
  const d = +el.dataset.d; g[el.dataset.k] = Math.max(0, g[el.dataset.k] + d);
  if (d > 0) { D().ev = { id: Date.now().toString(36), c: open.c, g: open.g, team: el.dataset.k === 'ga' ? g.a : g.b, at: srvNow() }; try { navigator.vibrate && navigator.vibrate(40); } catch (e) { /* egal */ } }
  goLive(); save(true); gameSheet(); render('turnier', 'start');
});
action('cup-run', () => {
  const g = G(); if (!g) return;
  if (g.run) { g.left = leftMs(g); g.run = 0; }
  else {
    for (const c of D().cups) for (const x of c.games) if (x.run && x !== g) { x.left = leftMs(x); x.run = 0; }
    g.run = srvNow(); if (!g.st) g.st = g.run; beeped = false; unlockAudio();
  }
  goLive(); save(true); gameSheet(); render('turnier', 'start');
});
action('cup-plus', () => { const g = G(); if (!g) return; g.left += 60e3; beeped = leftMs(g) <= 0; save(true); gameSheet(); });
action('cup-reset', el => { const g = G(); if (!g) return; if (!confirmTap(el, 'Zurück?')) return; g.left = cfgOf(ownerModel()).min * 60e3; g.run = 0; g.st = 0; save(true); gameSheet(); render('turnier'); });
action('cup-done', () => { const g = G(); if (!g) return; if (g.run) { g.left = leftMs(g); g.run = 0; } g.done = true; goLive(); save(true); gameSheet(); render('turnier', 'start'); });
action('cup-reopen', () => { const g = G(); if (!g) return; g.done = false; save(true); gameSheet(); render('turnier'); });
action('cup-next', () => {
  const g = G(); if (!g) return;
  if (g.run) { g.left = leftMs(g); g.run = 0; }
  if (!g.done && (g.st || g.ga || g.gb)) g.done = true;
  open = { c: open.c, g: open.g + 1 }; save(true); gameSheet(); render('turnier', 'start');
});

// ---------- Auslosung: Show, bei allen gleichzeitig (Startzeit = Server-Zeit) ----------
// Vorspann, dann für jeden Spieler: Namen rattern durch, werden langsamer, Treffer → fliegt ins Team.
let drawRaf = 0;
function playDraw(M, ci, at) {
  const cup = M.cups[ci]; if (!cup) return;
  const picks = [];
  for (let r = 0; r < Math.max(...cup.teams.map(t => t.length)); r++) for (let t = 0; t < 3; t++) if (cup.teams[t][r]) picks.push({ t, id: cup.teams[t][r] });
  const all = picks.map(p => p.id), end = INTRO + picks.length * PICK;
  const el = $('#cupdraw');
  el.innerHTML = `<div class="dbg"></div>
    <div class="dtitle"><small>Turnier ${ci + 1}</small><h2>Auslosung</h2></div>
    <div class="dslot"><div class="dcard" id="d-card"><span id="d-name">${picks.length} Spieler · 3 Teams</span></div><div class="dto" id="d-to"></div></div>
    <div class="dcols">${TEAMS.map((t, i) => `<div class="dcol" style="--tc:${t.c}"><b>${t.name}</b><div id="d-col${i}"></div></div>`).join('')}</div>
    <div class="dconf">${Array.from({ length: 50 }, (_, i) => `<i style="--x:${Math.round(Math.random() * 100)}vw;--d:${(Math.random() * .6).toFixed(2)}s;--c:${['#f43f5e', '#3b82f6', '#facc15', '#34d399', '#fff'][i % 5]};--r:${Math.round(Math.random() * 720)}deg"></i>`).join('')}</div>
    <button class="b1 dclose" data-a="cup-draw-close">Weiter</button>`;
  el.hidden = false; el.className = ''; document.body.style.overflow = 'hidden';
  let shown = -1, lastSpin = 0;
  cancelAnimationFrame(drawRaf);
  const step = () => {
    const t = srvNow() - at;
    if (t < 0) { drawRaf = requestAnimationFrame(step); return; }
    el.classList.add('go');
    const landed = t < INTRO ? 0 : Math.min(picks.length, Math.floor((t - INTRO) / PICK + .22));
    if (landed !== shown) {
      for (let i = 0; i < 3; i++) $('#d-col' + i).innerHTML = picks.slice(0, landed).filter(p => p.t === i).map(p => `<div class="dp ${p === picks[landed - 1] && shown >= 0 ? 'new' : ''}">${esc(nm(M, p.id))}</div>`).join('');
      if (landed > 0 && shown >= 0) {
        const p = picks[landed - 1];
        $('#d-name').textContent = nm(M, p.id);
        $('#d-card').style.setProperty('--tc', TEAMS[p.t].c); $('#d-card').classList.add('hit');
        $('#d-to').innerHTML = `→ <b style="color:${TEAMS[p.t].c}">${TEAMS[p.t].name}</b>`;
        try { navigator.vibrate && navigator.vibrate(25); } catch (e) { /* egal */ }
      }
      shown = landed;
    }
    if (t >= end) {
      el.classList.add('fin');
      $('#d-name').textContent = 'Die Teams stehen!'; $('#d-card').style.setProperty('--tc', '#34d399'); $('#d-card').classList.add('hit'); $('#d-to').textContent = '';
      return;
    }
    // Walze: Namen der noch Offenen rattern durch, kurz vor dem Treffer langsamer
    const into = t < INTRO ? -1 : (t - INTRO + PICK * .22) % PICK; // 0 = gerade gelandet
    if (t >= INTRO && into > PICK * .3) {
      const speed = into < PICK * .65 ? 55 : into < PICK * .85 ? 110 : 200;
      if (performance.now() - lastSpin > speed) {
        lastSpin = performance.now();
        const left = all.slice(landed);
        $('#d-name').textContent = nm(M, left[Math.floor(Math.random() * left.length)] || all[0]);
        $('#d-card').classList.remove('hit'); $('#d-card').style.removeProperty('--tc'); $('#d-to').textContent = '';
      }
    }
    drawRaf = requestAnimationFrame(step);
  };
  step();
}
action('cup-draw-close', () => { cancelAnimationFrame(drawRaf); $('#cupdraw').hidden = true; document.body.style.overflow = ''; if (isViewer()) renderViewer(); else render('turnier'); });

// ---------- Uhr: Anzeige jede Viertelsekunde, Pfiff bei 0 (nur Besitzer) ----------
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
  const M = model(); if (!M || !M.cups) return;
  let liveG = null;
  for (const c of M.cups) for (const g of c.games) if (g.run) liveG = g;
  if (!liveG) return;
  const ms = leftMs(liveG);
  if ((!isViewer() || isKiosk()) && ms <= 0 && !beeped) { beeped = true; whistle(); }
  const el = $('#cup-clock');
  if (el && (!isViewer() || isKiosk()) && G() === liveG) { el.textContent = clock(ms); el.classList.toggle('over', ms <= 0); }
  document.querySelectorAll('.ctick').forEach(t => { t.textContent = clock(ms); t.classList.toggle('over', ms <= 0); });
}, 250);

// ---------- Zuschauer (per Link, ohne Konto) ----------
export async function startViewer(token) {
  V.token = token;
  keepAwake();
  document.body.classList.add('cuponly');
  $('#cupview').hidden = false;
  renderViewer();
  await poll();
  setInterval(poll, 2000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
}
async function poll() {
  const t0 = Date.now();
  const { data, error } = await sb.rpc('fa_cup_view', { t: V.token });
  if (error) { V.err = 'Keine Verbindung – versuche es weiter …'; renderViewer(); return; }
  if (!data) { V.err = 'Dieser Link gilt nicht mehr. Lass dir den neuen schicken.'; V.pub = null; renderViewer(); return; }
  V.err = '';
  V.off = Math.round((t0 + Date.now()) / 2 - data.now);
  if (data.ctl) {
    // iPad (Steuer-Link): eigener Arbeitsstand; Server-Stand nur übernehmen, wenn hier gerade nichts geändert wird
    V.kiosk = true; V.view = data.view;
    document.body.classList.add('kiosk');
    const p = data.pub || {};
    if (!C.data) C.data = { players: [], cups: p.cups || [], cfg: p.cfg || {}, ev: p.ev || null };
    else if (!saveT && Date.now() - lastLocal > 2500) { C.data.cups = p.cups || []; C.data.ev = p.ev || null; C.data.cfg = p.cfg || {}; }
  }
  const prev = V.pub ? JSON.stringify(V.pub) : '';
  V.pub = { cups: [], names: {}, ...data.pub };
  // Neue Auslosung → Show (wer später reinkommt, steigt mittendrin ein; ältere Auslosungen nicht nochmal)
  const d = V.pub.draw;
  if (d && (!V.draw || V.draw.at !== d.at)) { if (srvNow() - d.at < INTRO + 20 * PICK) playDraw(V.pub, d.ci, d.at); V.draw = d; }
  // Tor-Einblendung (nur für neue Tore, nicht beim ersten Laden)
  const ev = V.pub.ev;
  if (ev && V.ev && ev.id !== V.ev.id && srvNow() - ev.at < 15e3) goalFlash(ev.team);
  V.ev = ev || V.ev || { id: '' };
  if (JSON.stringify(V.pub) !== prev) renderViewer();
}
function goalFlash(team) {
  const el = $('#cupgoal');
  el.innerHTML = `<div style="--tc:${TEAMS[team].c}"><small>Tor für</small><b>${TEAMS[team].name}</b></div>`;
  el.hidden = false; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  try { navigator.vibrate && navigator.vibrate([60, 40, 60]); } catch (e) { /* egal */ }
  clearTimeout(goalFlash.t); goalFlash.t = setTimeout(() => { el.hidden = true; }, 2600);
}
function renderViewer() {
  const box = $('#cupview'); if (!box) return;
  if (isKiosk()) { renderKiosk(box); return; }
  const M = V.pub;
  let body = '';
  if (!M) body = `<p class="mut pempty">${esc(V.err || 'Lade …')}</p>`;
  else {
    const ci = activeCup(M), cup = M.cups[ci];
    if (!cup) body = `<div class="vwait"><span>🎲</span><b>Gleich werden die Teams ausgelost</b><small>${cfgOf(M).date ? `${esc(dayDe(cfgOf(M).date))} · ab ${esc(cfgOf(M).start)}<br>` : ''}Lass die Seite offen – die Auslosung startet hier von selbst.</small></div>`;
    else if (cup.state === 'drawn') body = `<div class="sh"><h4 class="fh">Turnier ${ci + 1} · Teams</h4></div>${teamCards(M, ci, false)}<div class="vwait sm"><b>Gleich geht’s los</b><small>Beginn ca. ${fmt(cupStart(M, ci))}</small></div>`;
    else if (cup.state === 'live') body = liveHtml(M, ci, false) + `<div class="sh"><h4 class="fh">Teams</h4></div>${teamCards(M, ci, false)}`;
    else body = doneHtml(M, ci, false) + (M.cups.length < 2 ? '<div class="vwait sm"><b>Turnier 2 kommt gleich</b><small>Die neuen Teams werden hier ausgelost.</small></div>' : '');
    M.cups.forEach((c, i) => { if (i !== ci && c.state === 'done') body += `<details class="cpast"><summary>Turnier ${i + 1} · ${TEAMS[table(c)[0].i].name} hat gewonnen</summary>${tableHtml(c)}</details>`; });
    if (V.err) body = `<p class="neg small">${esc(V.err)}</p>` + body;
  }
  box.innerHTML = `<div class="vwrap"><div class="vhead"><span class="micon" style="--c1:#34d399;--c2:#059669"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON}</svg></span><div><h1>Turnier</h1><small>Live · aktualisiert sich von selbst</small></div></div><div class="cbody">${body}</div></div>`;
}

// ---------- iPad / Hallen-Modus: alles auf einen Blick, direkt bedienbar, QR für die Handys ----------
const viewUrl = () => V.view ? `${location.origin}/?turnier=${V.view}` : '';
function renderKiosk(box) {
  const M = ownerModel(); if (!M) { box.innerHTML = `<div class="vwrap"><p class="mut pempty">${esc(V.err || 'Lade …')}</p></div>`; return; }
  const ci = activeCup(M), cup = M.cups[ci];
  if (cup && cup.state === 'live') {
    const cur = current(cup);
    if (!open || open.c !== ci || !cup.games[open.g]) open = { c: ci, g: Math.max(0, cur) };
  }
  let main = '';
  const drawBtn = n => `<button class="b1 wide cbig kdraw" data-a="cup-kdraw" data-c="${n}"><span>🎲</span>Teams für Turnier ${n + 1} auslosen</button>`;
  const k = cfgOf(M), ids = Object.keys(M.names || {}), n = ids.length, sz = sizes(n);
  const ready = num => `<div class="kready"><small class="kk">Bereit für die Auslosung</small><h2>Turnier ${num + 1}</h2>
      <p>${k.date ? esc(dayDe(k.date)) + ' · ' : ''}ab ${fmt(cupStart(M, num))} · ${n} Spieler · 3 Teams à ${[...new Set(sz)].join('/')}</p>
      <div class="knames">${ids.map((id, i) => `<span style="--i:${i}">${esc(nm(M, id))}</span>`).join('')}</div>
      <div class="kfair">⚖️ Fair nach Stärke ausgelost – die Werte sieht hier niemand.${num ? ' Möglichst neue Mitspieler als in Turnier 1.' : ''}</div>
      ${drawBtn(num)}</div>`;
  if (!cup) main = ready(0);
  else if (cup.state === 'drawn') main = `<div class="kready kteams"><small class="kk">Die Teams stehen</small><h2>Turnier ${ci + 1}</h2><p>Anpfiff ca. ${fmt(cupStart(M, ci))} · ${cup.games.length} Spiele à ${k.min} min</p>
      <div class="kt3">${cup.teams.map((t, ti) => `<div class="kt" style="--tc:${TEAMS[ti].c}"><b>${TEAMS[ti].name}</b>${t.map((id, j) => `<span style="--i:${j + ti * 5}">${esc(nm(M, id))}</span>`).join('')}</div>`).join('')}</div>
      <div class="kbtns"><button class="b1 wide cbig kdraw kgo" data-a="cup-start" data-c="${ci}"><span>▶</span>Turnier ${ci + 1} starten</button><button class="b2" data-a="cup-kdraw" data-c="${ci}">Neu auslosen</button></div></div>`;
  else if (cup.state === 'live') main = `<div class="kctl">${controlsHtml(true)}</div>`;
  else {
    // Fertig: Sieger kompakt oben, darunter gleich die Auslosung für Turnier 2 (oder nur der Sieger, wenn alles vorbei ist)
    const w = table(cup)[0];
    const win = `<div class="kwin" style="--tc:${TEAMS[w.i].c}"><span>🏆</span><div><small>Turnier ${ci + 1}</small><b>${TEAMS[w.i].name} gewinnt</b><em>${cup.teams[w.i].map(id => esc(nm(M, id))).join(' · ')}</em></div></div>`;
    main = win + (M.cups.length < 2 ? ready(1) : '<div class="kready kend"><small class="kk">Das war’s</small><h2>Danke fürs Mitspielen!</h2><p>Alle Ergebnisse stehen rechts.</p></div>');
  }
  const side = cup ? `<div class="sh"><h4 class="fh">Tabelle · Turnier ${ci + 1}</h4></div>${tableHtml(cup)}<div class="sh"><h4 class="fh">Spielplan</h4></div>${planHtml(M, ci, true)}` : '';
  const phase = !cup ? 'k-ready' : cup.state === 'drawn' ? 'k-drawn' : cup.state === 'live' ? 'k-live' : 'k-done';
  box.innerHTML = `<div class="kwrap ${phase}">
    <div class="khead"><span class="micon" style="--c1:#34d399;--c2:#059669"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON}</svg></span><h1>Turnier</h1>${V.err ? `<span class="neg small">${esc(V.err)}</span>` : ''}<span class="kclock" id="k-now"></span></div>
    <div class="kgrid"><div class="kmain">${main}</div>
      <div class="kside">${viewUrl() ? `<div class="kqr"><div id="k-qr" class="qrbox"></div><div><b>Live aufs Handy</b><small>Kamera drauf halten – Auslosung, Spielstand, Timer und Tabelle auf dem eigenen Handy.</small></div></div>` : ''}
        ${cup ? side : `<div class="sh"><h4 class="fh">Ablauf</h4></div><div class="kplan">${[0, 1].map(i => `<div><b>Turnier ${i + 1}</b><span>${fmt(cupStart(M, i))} – ${fmt(planned(M, i, (k.legs === 1 ? 3 : 6) - 1) + k.min)}</span><small>${k.legs === 1 ? 3 : 6} Spiele à ${k.min} min · jeder gegen jeden${k.legs === 1 ? '' : ', Hin und Rück'}</small></div>`).join('')}</div>`}</div></div></div>`;
  if (viewUrl()) qrInto($('#k-qr'), viewUrl());
  tickNow();
}
const tickNow = () => { const el = $('#k-now'); if (el) el.textContent = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); };
setInterval(tickNow, 10e3);
// Bildschirm anlassen (iPad/Handy), nach Rückkehr in den Tab erneut anfordern
let lock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !document.hidden) lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && V.token) keepAwake(); });

// QR-Code (Bibliothek erst bei Bedarf laden)
let qrLib = null;
async function qrInto(el, url) {
  if (!el) return;
  try {
    qrLib = qrLib || (await import('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm')).default;
    const q = qrLib(0, 'M'); q.addData(url); q.make();
    el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch (e) { el.innerHTML = `<small class="mut">${esc(url)}</small>`; }
}

// Handy: Hallen-Modus einrichten (Steuer-Link fürs iPad)
action('cup-ctl', async el => {
  if (C.row.ctl && !confirmTap(el, 'iPad-Link wird ungültig')) return;
  const t = newToken() + newToken().slice(0, 6);
  const { error } = await sb.from('fa_cup').update({ ctl: t }).eq('owner', C.row.owner);
  if (error) { toast('Ging nicht: ' + error.message); return; }
  C.row.ctl = t; render('turnier');
});
action('cup-ctl-copy', async () => {
  const url = `${location.origin}/?halle=${C.row.ctl}`;
  try { await navigator.clipboard.writeText(url); toast('iPad-Link kopiert.'); } catch (e) { prompt('iPad-Link:', url); }
});

// iPad: Auslosung über die Datenbank (zieht eine der vom Handy vorbereiteten fairen Aufteilungen)
action('cup-kdraw', async el => {
  const ci = +el.dataset.c;
  if (D().cups && D().cups[ci] && !confirmTap(el, 'Wirklich neu auslosen?')) return;
  el.disabled = true;
  const { data, error } = await sb.rpc('fa_cup_draw', { c: V.token, ci, v: Math.floor(Math.random() * 1e6) });
  el.disabled = false;
  if (error || data === false) { toast(error ? 'Ging nicht: ' + error.message : 'Auslosung noch nicht bereit – öffne einmal das Turnier in der App auf dem Handy.'); return; }
  lastLocal = 0; await poll();
});
