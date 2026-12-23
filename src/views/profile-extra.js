// Profil-Bausteine: Lieblingsfilme, Geschmacks-Radar, Notenverteilung, Anwesenheit, Trophäen
// Der Lieblingsfilm steht in fa_answers und fließt über recommend.js in die Filmauswahl ein.
import { S, watched, memberOf } from '../core/state.js';
import { sb } from '../core/data.js';
import { $, esc, posterHtml, fmt, fmt1, avg, hue, colorOf, safeUrl, GENRES, plural } from '../core/util.js';
import { action, openSheet, closeSheet, toast, render } from '../core/ui.js';
import { profile, setAnswers } from '../core/recommend.js';
import { setupSearch } from './search.js';

const mine = (id, kind) => S.answers.filter(a => a.member_id === id && (!kind || a.kind === kind));
async function saveAnswer(kind, key, value, meta = null) {
  const row = { member_id: S.me.id, kind, key: String(key), value, meta, updated_at: new Date().toISOString() };
  const { error } = await sb.from('fa_answers').upsert(row);
  if (error) { toast('Ging nicht: ' + error.message); return false; }
  S.answers = [...S.answers.filter(a => !(a.member_id === S.me.id && a.kind === kind && a.key === String(key))), row];
  setAnswers(S.answers);
  render('profile');
  return true;
}
async function dropAnswer(kind, key) {
  const { error } = await sb.from('fa_answers').delete().eq('member_id', S.me.id).eq('kind', kind).eq('key', String(key));
  if (error) { toast('Ging nicht: ' + error.message); return false; }
  S.answers = S.answers.filter(a => !(a.member_id === S.me.id && a.kind === kind && a.key === String(key)));
  setAnswers(S.answers);
  render('profile');
  return true;
}
const fa = async (fn, body) => { const { data, error } = await sb.functions.invoke(fn, { body }); return error ? null : data; };

// ---------- Lieblingsfilm (einer, selbst gewählt) ----------
export function favsHtml(id, own) {
  const f = mine(id, 'fav').sort((a, b) => a.value - b.value)[0];
  if (!f) return own ? `<button class="favone add" data-a="fav-add" data-pos="1"><span class="fp">+</span><div><b>Lieblingsfilm wählen</b><small>Egal ob ihr ihn zusammen geschaut habt</small></div></button>` : '';
  const m = f.meta || {}, inApp = S.movies.find(x => x.tmdb_id === Number(f.key));
  // Eigenes Profil: Antippen = ändern. Fremdes: Antippen = Film öffnen (wenn in der App)
  const act = own ? 'data-a="fav-add" data-pos="1"' : inApp ? `data-open="${esc(inApp.id)}"` : '';
  const meta = [m.year, (m.genre_ids || []).slice(0, 2).map(g => GENRES[g]).filter(Boolean).join(', ')].filter(Boolean).map(esc).join(' · ');
  return `<${own ? 'button' : 'div'} class="favone" ${act}>${safeUrl(m.poster) ? `<img src="${esc(m.poster)}" alt="" loading="lazy">` : '<span class="fp"></span>'}
    <div><small class="fl1">Lieblingsfilm</small><b>${esc(m.title || '')}</b>${meta ? `<small>${meta}</small>` : ''}</div>
    ${own ? '<span class="fedit" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg></span>' : ''}</${own ? 'button' : 'div'}>`;
}
let favPos = 1;
function openFavPicker(pos) {
  favPos = pos;
  const cur = mine(S.me.id, 'fav')[0];
  const s = openSheet(`<h3>Lieblingsfilm</h3><div class="mut">Such einen Film, egal ob ihr ihn zusammen geschaut habt.</div>
    <div class="search" id="sr-fav" style="margin:16px 0 0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" placeholder="Film suchen…" autocomplete="off" aria-label="Film suchen"><div class="res" hidden></div></div>
    ${cur ? `<div class="sbtn" style="margin-top:16px"><button class="b2" data-a="fav-del" data-key="${esc(cur.key)}">„${esc(cur.meta && cur.meta.title || '')}“ entfernen</button></div>` : ''}`, 'fav', { full: matchMedia('(max-width:699px)').matches });
  setupSearch(s.querySelector('#sr-fav'), async x => {
    if (!x.tmdb_id) { toast('Nur Filme aus TMDB möglich.'); return false; }
    const d = await fa('fa-search', { action: 'details', tmdb_id: x.tmdb_id }) || {};
    const meta = { title: x.title, year: x.year || d.year || null, poster: safeUrl(d.poster || x.poster), genre_ids: d.genre_ids || [], runtime: d.runtime || null };
    for (const old of mine(S.me.id, 'fav')) if (old.key !== String(x.tmdb_id)) await dropAnswer('fav', old.key);
    if (await saveAnswer('fav', x.tmdb_id, favPos, meta)) { closeSheet(); render('profile'); }
    return true;
  });
  setTimeout(() => s.querySelector('#sr-fav input').focus(), 60);
}
action('fav-add', el => openFavPicker(Number(el.dataset.pos)));
action('fav-del', async el => { if (await dropAnswer('fav', el.dataset.key)) { closeSheet(); render('profile'); } });

// ---------- Geschmacks-Radar ----------
// Achsen: wichtigste Genres. Wert = Gewicht im Geschmacksprofil (Noten relativ zum eigenen Schnitt,
// dazu Schnellbewertungen, Lieblingsfilme und Antworten). Mitte des Rings = eigener Schnitt.
const AXES = [28, 12, 16, 35, 80, 18, 27, 10749, 878, 53];
const hasData = id => watched().some(m => typeof m.ratings[id] === 'number') || mine(id).some(a => a.kind !== 'skip');
export function radarHtml(id, own) {
  if (!hasData(id)) return '';
  const N = AXES.length, C = 160, R = 108;
  const val = p => AXES.map(g => Math.max(0.1, Math.min(1, 0.5 + (p['g:' + g] || 0) * 0.75)));
  const pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; return [C + Math.cos(a) * R * r, C + Math.sin(a) * R * r]; };
  const poly = vs => vs.map((r, i) => pt(i, r).map(x => x.toFixed(1)).join(',')).join(' ');
  const who = own ? S.me : memberOf(id), cmp = !own && hasData(S.me.id);
  const a = val(profile(S.movies, id)), b = cmp ? val(profile(S.movies, S.me.id)) : null;
  const grid = [0.25, 0.5, 0.75, 1].map(r => `<polygon points="${poly(Array(N).fill(r))}" class="${r === 0.5 ? 'mid' : ''}"/>`).join('');
  const spokes = AXES.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${C}" y1="${C}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join('');
  const labels = AXES.map((g, i) => { const [x, y] = pt(i, 1.2); const anchor = Math.abs(x - C) < 8 ? 'middle' : x > C ? 'start' : 'end'; return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${anchor}">${esc(GENRES[g])}</text>`; }).join('');
  return `<h4 class="fh">Geschmacks-Radar</h4>
    <div class="radar">
      <svg viewBox="-40 0 400 320" role="img" aria-label="Geschmacks-Radar">
        <g class="rdr-g">${grid}${spokes}</g>
        ${b ? `<polygon class="rdr-b" points="${poly(b)}"/>` : ''}
        <polygon class="rdr-a" style="--c:${colorOf(who.name)}" points="${poly(a)}"/>
        ${a.map((r, i) => { const [x, y] = pt(i, r); return `<circle class="rdr-d" style="--c:${colorOf(who.name)}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5"><title>${esc(GENRES[AXES[i]])}</title></circle>`; }).join('')}
        <g class="rdr-l">${labels}</g>
      </svg>
      ${cmp ? `<div class="rleg"><span><i style="--c:${colorOf(who.name)}"></i>${esc(who.name)}</span><span><i class="dash"></i>Du</span></div>` : ''}
    </div>`;
}

// ---------- Notenverteilung ----------
export function histHtml(id, own, name) {
  const W = watched(), vals = W.map(m => m.ratings[id]).filter(v => typeof v === 'number');
  if (vals.length < 3) return '';
  const steps = Array.from({ length: 19 }, (_, i) => 1 + i / 2);
  const bins = steps.map(st => vals.filter(v => Math.min(10, Math.max(1, Math.round(v * 2) / 2)) === st).length);
  const max = Math.max(1, ...bins), mean = avg(vals);
  // Vergleich mit den anderen bei denselben Filmen
  const d = avg(W.filter(m => typeof m.ratings[id] === 'number').map(m => { const o = Object.entries(m.ratings).filter(([k]) => k !== id).map(e => e[1]); return o.length ? m.ratings[id] - avg(o) : null; }).filter(x => x != null));
  const verdict = d == null ? '' : Math.abs(d) < 0.3 ? 'bewertet wie die Gruppe' : d < 0 ? `bewertet ${fmt1(-d)} strenger als die anderen` : `bewertet ${fmt1(d)} großzügiger als die anderen`;
  const fav = steps[bins.indexOf(Math.max(...bins))];
  return `<h4 class="fh">Notenverteilung</h4>
    <div class="hist phist">${bins.map((n, i) => `<div class="hb${steps[i] % 1 ? ' half' : ''}" title="Note ${fmt(steps[i])}: ${n}×"><span class="hbt">${n ? `<i style="height:${Math.max(4, n / max * 100)}%;--h:${hue(steps[i])}"><span class="hn">${n}</span></i>` : ''}</span><small>${steps[i] % 1 ? '&nbsp;' : steps[i]}</small></div>`).join('')}</div>
`;
}

// ---------- Anwesenheit ----------
// Ein Abend = ein Datum mit mindestens einem geschauten Film. Dabei = eingetragen oder einen Film des Abends bewertet.
// Gezählt wird ab dem ersten Abend der Person (wer später dazukam, hat keine Lücken davor).
export function attendance(id) {
  const by = new Map();
  for (const m of watched()) if (m.watched_at) (by.get(m.watched_at) || by.set(m.watched_at, []).get(m.watched_at)).push(m);
  const nights = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, films]) => ({ date, films, in: films.some(f => (f.attendees || []).includes(id) || typeof f.ratings[id] === 'number') }));
  const first = nights.findIndex(n => n.in);
  const rel = first < 0 ? [] : nights.slice(first);
  let cur = 0, best = 0, run = 0;
  for (const n of rel) { run = n.in ? run + 1 : 0; best = Math.max(best, run); }
  for (let i = rel.length - 1; i >= 0 && rel[i].in; i--) cur++;
  return { nights, rel, n: rel.filter(x => x.in).length, cur, best, hours: Math.round(rel.filter(x => x.in).flatMap(x => x.films).reduce((a, f) => a + (f.runtime || 0), 0) / 60) };
}
export function attendanceHtml(id, own) {
  const A = attendance(id);
  if (!A.nights.length) return '';
  if (!A.n) return `<h4 class="fh">Anwesenheit</h4><p class="mut pempty">${own ? 'Du warst' : 'War'} noch bei keinem Abend dabei.</p>`;
  const pct = Math.round(A.n / A.rel.length * 100), C = 2 * Math.PI * 34;
  const last = A.nights.slice(-24), firstDate = A.rel[0].date;
  const mon = d => new Date(d + 'T12:00').toLocaleDateString('de-DE', { month: 'short' }).replace('.', '');
  return `<h4 class="fh">Anwesenheit</h4>
    <div class="att2">
      <div class="att-top">
        <div class="ring"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="rbg"/><circle cx="40" cy="40" r="34" class="rfg" style="stroke-dasharray:${(C * pct / 100).toFixed(1)} ${C.toFixed(1)}"/></svg><b>${pct}<small>%</small></b></div>
        <div class="att-s"><div><b>${A.n}<small> / ${A.rel.length}</small></b><span>Abende</span></div><div><b>${A.cur}</b><span>in Folge</span></div><div><b>${A.best}</b><span>Rekord</span></div></div>
      </div>
      <div class="strip">${last.map((n, i) => { const nm = i === 0 || n.date.slice(0, 7) !== last[i - 1].date.slice(0, 7);
        return `<span class="sn ${n.date < firstDate ? 'pre' : n.in ? 'on' : ''}" title="${esc(new Date(n.date + 'T12:00').toLocaleDateString('de-DE'))}: ${esc(n.films.map(f => f.title).join(', '))}">${nm ? `<small>${esc(mon(n.date))}</small>` : ''}</span>`; }).join('')}</div>
      <div class="strip-l"><span>${last.length < A.nights.length ? `Letzte ${last.length} Abende` : 'Alle Abende'}</span><span><i class="on"></i>dabei <i></i>nicht dabei</span></div>
    </div>`;
}

// ---------- Trophäen ----------
let confirmedWins = null;
async function loadWins() {
  if (confirmedWins) return;
  confirmedWins = [];
  const { data } = await sb.from('fa_sessions').select('result').eq('status', 'confirmed');
  confirmedWins = (data || []).map(x => x.result).filter(Boolean);
  render('profile', 'stats', 'gruppe');
}
const TIERS = ['Bronze', 'Silber', 'Gold'];
function trophyList(id) {
  const W = watched(), who = memberOf(id) || {};
  const rated = W.filter(m => typeof m.ratings[id] === 'number');
  const devs = rated.map(m => { const o = Object.entries(m.ratings).filter(([k]) => k !== id).map(e => e[1]); return o.length ? m.ratings[id] - avg(o) : null; }).filter(x => x != null);
  const sugg = m => m.added_by === id || (m.also_by || []).includes(id);
  const A = attendance(id);
  const genres = new Set(rated.flatMap(m => m.genre_ids || []));
  const decs = new Set(rated.filter(m => m.year).map(m => Math.floor(m.year / 10)));
  const wins = (confirmedWins || []).filter(r => { const m = W.find(f => f.id === r); return m && sugg(m); }).length;
  const T = [
    ['◷', 'Stammgast', A.n, [3, 10, 25], n => `${plural(n, 'Abend', 'Abende')} dabei`],
    ['⟳', 'Dauerkarte', A.best, [3, 6, 10], n => `${n} Abende am Stück`],
    ['✓', 'Bewerter', rated.length, [10, 30, 60], n => `${plural(n, 'Film', 'Filme')} bewertet`],
    ['❝', 'Wortführer', W.reduce((a, m) => a + m.comments.filter(c => c.member_id === id).length, 0), [3, 15, 40], n => `${plural(n, 'Kommentar', 'Kommentare')}`],
    ['★', 'Treffsicher', W.filter(m => sugg(m) && Object.keys(m.ratings).length >= 3 && avg(Object.values(m.ratings)) >= 8).length, [1, 3, 6], n => `${plural(n, 'Vorschlag', 'Vorschläge')} mit Gruppenschnitt ab 8`],
    ['♥', 'Begeisterungsfähig', rated.filter(m => m.ratings[id] >= 9.5).length, [2, 5, 10], n => `${n}× 9,5 oder 10 vergeben`],
    ['✕', 'Verriss', rated.filter(m => m.ratings[id] <= 4).length, [2, 5, 10], n => `${n}× 4 oder weniger vergeben`],
    ['▦', 'Allesgucker', genres.size, [6, 10, 14], n => `${n} Genres bewertet`],
    ['⌛', 'Zeitreisender', decs.size, [3, 5, 7], n => `Filme aus ${n} Jahrzehnten bewertet`],
  ];
  return T.map(([sym, name, v, th, txt]) => {
    const tier = th.filter(t => v >= t).length, next = th[tier];
    return { sym, name, v, tier, next, txt: txt(v), prog: next ? Math.min(1, v / next) : 1 };
  }).sort((a, b) => b.tier - a.tier || b.prog - a.prog);
}
// Vitrine im Profil: nur erreichte Trophäen als Medaillen; Details und offene im Fenster
export function trophiesHtml(id, own) {
  if (confirmedWins === null) loadWins();
  const L = trophyList(id), got = L.filter(t => t.tier);
  const medal = t => `<button class="medal t${t.tier}" data-a="tro-info" data-id="${esc(id)}" data-k="${esc(t.name)}"><span>${t.sym}</span><div><b>${esc(t.name)}</b><small>${TIERS[t.tier - 1]}</small></div></button>`;
  return `<div class="sh"><h4 class="fh">Trophäen</h4><button class="lnk" data-a="tro-all" data-id="${esc(id)}">Alle ${L.length} ›</button></div>
    ${got.length ? `<div class="medals">${got.map(medal).join('')}</div>` : `<p class="mut pempty">${own ? 'Noch keine Trophäe. Die erste gibt es nach 3 Abenden.' : 'Noch keine Trophäe.'}</p>`}`;
}
const troRow = t => `<div class="tro t${t.tier}"><span class="ti">${t.sym}</span><div class="tt"><b>${esc(t.name)}</b><small>${t.tier ? TIERS[t.tier - 1] : 'Noch offen'} · ${t.txt}</small>
  ${t.next ? `<span class="tp"><i style="width:${Math.round(t.prog * 100)}%"></i></span><small class="tn">Noch ${fmt(t.next - t.v)} bis ${TIERS[t.tier]}</small>` : '<small class="tn">Höchste Stufe</small>'}</div></div>`;
action('tro-info', el => {
  const t = trophyList(el.dataset.id).find(x => x.name === el.dataset.k); if (!t) return;
  openSheet(`<div class="troone">${troRow(t)}</div>`, 'trophy');
});
action('tro-all', el => {
  const id = el.dataset.id, L = trophyList(id), who = memberOf(id) || {};
  openSheet(`<h3>Trophäen${id === S.me.id ? '' : ' · ' + esc(who.name)}</h3><div class="mut">${L.filter(t => t.tier).length} von ${L.length} erreicht. Jede hat drei Stufen: Bronze, Silber, Gold.</div>
    <div class="trophies">${L.map(troRow).join('')}</div>`, 'trophies', { full: matchMedia('(max-width:699px)').matches });
});

// ---------- Gruppentitel: jeder Titel gehört immer nur einer Person ----------
const ICON = {
  critic: '<path d="M10.5 3a7.5 7.5 0 0 1 5.9 12.1l4.3 4.3-1.4 1.4-4.3-4.3A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z"/>',
  fan: '<path d="M12 21s-7.5-4.6-9.4-9.2C1.2 8.4 3.3 5 6.8 5c2 0 3.4 1.1 5.2 3 1.8-1.9 3.2-3 5.2-3 3.5 0 5.6 3.4 4.2 6.8C19.5 16.4 12 21 12 21Z"/>',
  rebel: '<path d="M13.5 2 4 13.5h6.5L9.5 22 20 9.5h-6.6L13.5 2Z"/>',
  voice: '<path d="M8 11a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Zm8 0a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7ZM1.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5h-13Zm14.4 0c0-2.1-.7-4-1.9-5.6.6-.6 1.3-.9 2-.9 3.6 0 6.5 2.9 6.5 6.5h-6.6Z"/>',
  nose: '<path d="M12 2l2.4 6.3L21 9l-5 4.4L17.5 20 12 16.6 6.5 20 8 13.4 3 9l6.6-.7L12 2Z"/>',
  host: '<path d="M12 3 2 11.5l1.3 1.5L5 11.6V21h5.5v-6h3v6H19v-9.4l1.7 1.4 1.3-1.5L12 3Z"/>',
};
const TITLES = {
  critic: { name: 'Strengster Kritiker', c1: '#ff5f6d', c2: '#7a1027', why: p => `bewertet im Schnitt ${fmt1(-p.dev)} Punkte unter den anderen` },
  fan: { name: 'Größter Fan', c1: '#ff8fd0', c2: '#8a1f6a', why: p => `bewertet im Schnitt ${fmt1(p.dev)} Punkte über den anderen` },
  rebel: { name: 'Querdenker', c1: '#b18cff', c2: '#3d1f8a', why: p => `liegt im Schnitt ${fmt1(p.spread)} Punkte neben der Gruppe – weiter als alle anderen` },
  voice: { name: 'Stimme der Gruppe', c1: '#4fe3c1', c2: '#0f5c55', why: p => `liegt im Schnitt nur ${fmt1(p.spread)} Punkte neben der Gruppe – näher als alle anderen` },
  nose: { name: 'Bester Riecher', c1: '#ffd65a', c2: '#8a5a00', why: p => `${plural(p.wins, 'Vorschlag hat', 'Vorschläge haben')} einen Filmabend gewonnen – mehr als bei allen anderen` },
  host: { name: 'Gastgeber', c1: '#7ee36b', c2: '#1f6b1a', why: p => `${plural(p.host, 'Film', 'Filme')} bei sich geschaut – mehr als bei allen anderen` },
};
function titleData() {
  const W = watched();
  const ppl = S.members.map(x => {
    const rated = W.filter(m => typeof m.ratings[x.id] === 'number');
    const devs = rated.map(m => { const o = Object.entries(m.ratings).filter(([k]) => k !== x.id).map(e => e[1]); return o.length ? m.ratings[x.id] - avg(o) : null; }).filter(d => d != null);
    const sugg = m => m.added_by === x.id || (m.also_by || []).includes(x.id);
    return { id: x.id, n: rated.length, dev: avg(devs), spread: avg(devs.map(Math.abs)), wins: (confirmedWins || []).filter(r => { const m = W.find(f => f.id === r); return m && sugg(m); }).length,
      host: W.filter(m => m.watched_where === 'Bei ' + x.name).length };
  }).filter(p => p.n >= 5);
  const rank = (key, list, f) => ({ key, list: list.slice().sort((a, b) => f(b) - f(a)) });
  return [
    rank('critic', ppl.filter(p => p.dev != null && p.dev <= -0.3), p => -p.dev),
    rank('fan', ppl.filter(p => p.dev != null && p.dev >= 0.3), p => p.dev),
    rank('rebel', ppl.filter(p => p.spread != null), p => p.spread),
    rank('voice', ppl.filter(p => p.spread != null), p => -p.spread),
    rank('nose', ppl.filter(p => p.wins >= 1), p => p.wins),
    rank('host', ppl.filter(p => p.host >= 2), p => p.host),
  ].filter(t => t.list.length);
}
// Für die Gruppe-Übersicht: Titel einer Person (nur Icon + Name) und Geschmacks-Match zu dir
export function titleChips(id) {
  if (confirmedWins === null) loadWins();
  return titleData().filter(t => t.list[0].id === id).map(t => { const d = TITLES[t.key]; return `<span class="ptl sm" style="--c1:${d.c1};--c2:${d.c2}"><span class="pti"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[t.key]}</svg></span>${esc(d.name)}</span>`; }).join('');
}
export function matchPct(id) {
  const both = watched().filter(m => typeof m.ratings[id] === 'number' && typeof m.ratings[S.me.id] === 'number');
  if (both.length < 3) return null;
  const diff = both.reduce((a, m) => a + Math.abs(m.ratings[id] - m.ratings[S.me.id]), 0) / both.length;
  return Math.max(0, Math.min(100, Math.round(100 - diff * 22)));
}
export function titlesHtml(id) {
  if (confirmedWins === null) loadWins();
  const mineT = titleData().filter(t => t.list[0].id === id);
  if (!mineT.length) return '';
  return `<div class="ptitles">${mineT.map(t => { const d = TITLES[t.key]; return `<button class="ptl" data-a="title-info" data-k="${t.key}" style="--c1:${d.c1};--c2:${d.c2}"><span class="pti"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[t.key]}</svg></span>${esc(d.name)}</button>`; }).join('')}</div>`;
}
action('title-info', el => {
  const t = titleData().find(x => x.key === el.dataset.k); if (!t) return;
  const d = TITLES[t.key], p = t.list[0], who = memberOf(p.id), next = t.list[1];
  openSheet(`<div class="tlone" style="--c1:${d.c1};--c2:${d.c2}">
      <span class="tlbig"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[t.key]}</svg></span>
      <small>Titel der Gruppe</small><h3>${esc(d.name)}</h3>
      <p><b>${esc(who.name)}</b> ${d.why(p)}.</p>
      <p class="mut small">${next ? `Dicht dahinter: ${esc(memberOf(next.id).name)}. Den Titel gibt es nur einmal – wer vorbeizieht, übernimmt ihn.` : 'Den Titel gibt es nur einmal – wer vorbeizieht, übernimmt ihn.'}</p></div>`, 'title');
});
