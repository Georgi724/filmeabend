import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { rank } from './scoring.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ---------- Helfer ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const SIG = { up: 'Ja', meh: 'Egal', down: 'Nein' };
const COLORS = ['#f43f5e', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899', '#0ea5e9', '#84cc16'];
const colorOf = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const initial = n => String(n || '?').trim().charAt(0).toUpperCase();
const av = (m, cls = '', extra = '') => `<span class="av ${cls}" style="--c:${colorOf(m.name)}">${esc(initial(m.name))}${extra}</span>`;
const safeUrl = u => (typeof u === 'string' && u.startsWith('https://')) ? u : null;
const posterHtml = (m, cls = '') => safeUrl(m.poster)
  ? `<img class="${cls}" src="${esc(m.poster)}" alt="" loading="lazy">`
  : `<div class="ph ${cls}" style="--c:${colorOf(m.title)}">${esc(m.title)}</div>`;
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const fmt = n => Number.isInteger(n) ? String(n) : Number(n).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt1 = n => Number(n).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const hue = r => Math.round((Math.max(1, Math.min(10, r)) - 1) / 9 * 120);
const LABEL = r => r >= 9.5 ? 'Meisterwerk' : r >= 8.5 ? 'Sehr gut' : r >= 7 ? 'Gut' : r >= 5.5 ? 'Okay' : r >= 4 ? 'Mittelmäßig' : r >= 2.5 ? 'Schlecht' : 'Sehr schlecht';
const dateDe = (d, long) => d ? new Date(d + 'T12:00').toLocaleDateString('de-DE', long ? { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const ago = t => { const m = (Date.now() - new Date(t)) / 6e4; return m < 1 ? 'gerade eben' : m < 60 ? `vor ${Math.floor(m)} Min.` : m < 1440 ? `vor ${Math.floor(m / 60)} Std.` : new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }); };
const rateColor = v => `color-mix(in srgb,hsl(${hue(v)} 75% 45%) 80%,var(--ink))`;
const badge = vals => vals.length
  ? `<div class="score-badge" style="--h:${hue(avg(vals))}"><b>${fmt1(avg(vals))}</b><small>Ø · ${vals.length}</small></div>`
  : '<div class="score-badge none"><b>–</b><small>Ø</small></div>';

// ---------- Zustand ----------
let me = null;
let members = [], movies = [], skip = 0, loaded = false;
let online = new Set(), presCh = null, filmId = null;
const ovr = (() => { const o = LS.get('fa_ovr', null); return o && o.d === today() ? o.m : {}; })();
const saveOvr = () => LS.set('fa_ovr', { d: today(), m: ovr });

// ---------- Daten ----------
async function load() {
  const [m, v, s, r, c0] = await Promise.all([
    sb.from('fa_members').select('id,name').order('created_at'),
    sb.from('fa_movies').select('*'),
    sb.from('fa_signals').select('movie_id,member_id,value'),
    sb.from('fa_ratings').select('movie_id,member_id,rating'),
    sb.from('fa_comments').select('id,movie_id,member_id,body,created_at').order('created_at'),
  ]);
  const err = m.error || v.error || s.error || r.error;
  if (err) { $('#pick-sub').textContent = 'Daten konnten nicht geladen werden: ' + err.message; return; }
  members = m.data;
  const byId = {};
  movies = v.data.map(x => (byId[x.id] = { ...x, signals: {}, ratings: {}, comments: [] }));
  for (const x of (c0.data || [])) if (byId[x.movie_id]) byId[x.movie_id].comments.push(x);
  for (const x of s.data) if (byId[x.movie_id]) byId[x.movie_id].signals[x.member_id] = x.value;
  for (const x of r.data) if (byId[x.movie_id]) byId[x.movie_id].ratings[x.member_id] = Number(x.rating);
  if (me && !members.some(x => x.id === me.id)) { me = null; showPicker(); }
  loaded = true;
  render();
}
let reloadT;
const reload = () => { clearTimeout(reloadT); reloadT = setTimeout(load, 120); };

sb.channel('filmabend')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_members' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_movies' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_signals' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_ratings' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_comments' }, reload)
  .subscribe();
document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });

// Wer hat die App gerade offen? (Supabase Presence)
function joinPresence() {
  if (presCh) { sb.removeChannel(presCh); presCh = null; }
  online = new Set();
  if (!me) return;
  presCh = sb.channel('fa-presence', { config: { presence: { key: me.id } } });
  presCh.on('presence', { event: 'sync' }, () => {
    online = new Set(Object.keys(presCh.presenceState()));
    renderHome();
  }).subscribe(async st => { if (st === 'SUBSCRIBED') await presCh.track({ at: Date.now() }); });
}

function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 3500); }
async function w(q) {
  const { error } = await q;
  if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
  reload();
  return true;
}

const nameOf = id => (members.find(m => m.id === id) || {}).name || '–';
const memberOf = id => members.find(m => m.id === id) || { name: '?' };
const pool = () => movies.filter(m => m.status === 'pool');
const watched = () => movies.filter(m => m.status === 'watched')
  .sort((a, b) => String(b.watched_at || '').localeCompare(String(a.watched_at || '')) || new Date(b.added_at) - new Date(a.added_at));
const isPresent = id => ovr[id] === false ? false : ovr[id] === true || online.has(id) || (me && id === me.id);
const presentIds = () => members.map(m => m.id).filter(isPresent);
const dur = n => n ? (n >= 60 ? `${Math.floor(n / 60)} Std. ${n % 60 ? (n % 60) + ' Min.' : ''}`.trim() : `${n} Min.`) : '';
const meta = m => [m.year, m.genre, dur(m.runtime)].filter(Boolean).map(esc).join(' · ');

// ---------- TMDB-Details & Streaming (über Edge Function) ----------
const det = {}, detLoading = {};
async function getDetails(m) {
  if (det[m.id] !== undefined) return det[m.id];
  if (detLoading[m.id]) return detLoading[m.id];
  detLoading[m.id] = (async () => {
    const body = m.tmdb_id ? { action: 'details', tmdb_id: m.tmdb_id } : { action: 'match', title: m.title, year: m.year };
    const { data, error } = await sb.functions.invoke('fa-search', { body });
    if (error || !data || data.error) { det[m.id] = null; return null; }
    const d = m.tmdb_id ? data : data.details;
    if (!d) { det[m.id] = null; return null; }
    det[m.id] = d;
    // Eintrag mit TMDB-Daten nachrüsten (Laufzeit, Genre, deutsches Poster/Beschreibung)
    const patch = {};
    if (!m.tmdb_id) Object.assign(patch, { tmdb_id: d.tmdb_id, ext_id: 'tmdb:' + d.tmdb_id });
    if (!m.runtime && d.runtime) patch.runtime = d.runtime;
    if (d.genre && m.genre !== d.genre) patch.genre = d.genre;
    if (d.poster && !String(m.poster || '').includes('image.tmdb.org')) patch.poster = d.poster;
    if (d.overview && (!m.overview || /\bfilm\b/i.test(m.overview) && m.overview.length < 120)) patch.overview = d.overview;
    if (Object.keys(patch).length) { Object.assign(m, patch); sb.from('fa_movies').update(patch).eq('id', m.id).then(() => {}); }
    return d;
  })();
  return detLoading[m.id];
}
function providersHtml(d) {
  if (d === undefined) return '<div class="mut" style="font-size:14px">Lädt…</div>';
  if (!d) return '<div class="mut" style="font-size:14px">Keine Streaming-Infos verfügbar.</div>';
  const p = d.providers || {};
  const groups = [['Im Abo', p.flatrate], ['Kostenlos', p.free], ['Leihen', p.rent], ['Kaufen', p.buy]].filter(g => g[1] && g[1].length);
  if (!groups.length) return '<div class="mut" style="font-size:14px">Läuft gerade bei keinem Streamingdienst in Deutschland.</div>';
  return groups.map(([k, list]) => `<div class="pv"><span class="pk">${k}</span><div class="pl">${list.slice(0, 8).map(x =>
    `<span class="pi">${safeUrl(x.logo) ? `<img src="${esc(x.logo)}" alt="" loading="lazy">` : ''}${esc(x.name)}</span>`).join('')}</div></div>`).join('')
    + (safeUrl(p.link) ? `<a class="jw" href="${esc(p.link)}" target="_blank" rel="noopener">Alle Angebote ansehen ›</a>` : '')
    + '<div class="src">Streamingdaten von JustWatch über TMDB</div>';
}
const streamLine = d => { const f = d && d.providers && d.providers.flatrate || []; return f.length ? 'Im Abo bei ' + f.slice(0, 3).map(x => x.name).join(', ') : ''; };

// ---------- Name-Auswahl (Vollbild) ----------
function showPicker() {
  const p = $('#picker'); p.hidden = false; p.classList.remove('out');
  $('#f-login').hidden = true;
  renderPicker();
}
function renderPicker() {
  const last = LS.get('fa_me', null);
  $('#pick-sub').textContent = loaded ? (members.length ? 'Wähle deinen Namen.' : 'Noch keine Namen angelegt.') : 'Lade…';
  if (!loaded) return;
  $('#people').innerHTML = members.map((m, i) =>
    `<button class="person ${last && last.id === m.id ? 'last' : ''}" data-join="${esc(m.id)}" style="animation-delay:${i * 40}ms">${av(m)}<span>${esc(m.name)}</span></button>`).join('')
    + `<button class="person add" id="add-person" style="animation-delay:${members.length * 40}ms"><span class="av">+</span><span>Neu</span></button>`;
}
function choose(m) {
  me = { id: m.id, name: m.name };
  LS.set('fa_me', me);
  const p = $('#picker'); p.classList.add('out'); setTimeout(() => (p.hidden = true), 350);
  joinPresence();
  render();
}

// ---------- Tabs ----------
function setTab() {
  let t = location.hash.slice(1);
  filmId = t.startsWith('film-') ? t.slice(5) : null;
  if (filmId) t = 'film';
  else if (!['heute', 'pool', 'geschaut'].includes(t)) t = 'heute';
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 's-' + t));
  const navT = filmId ? ((movies.find(m => m.id === filmId) || {}).status === 'pool' ? 'pool' : 'geschaut') : t;
  document.querySelectorAll('nav a').forEach(a => a.dataset.t === navT ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (filmId) renderFilm();
  window.scrollTo({ top: 0 });
}
let backTo = null;
window.addEventListener('hashchange', e => { const old = new URL(e.oldURL).hash.slice(1); if (!old.startsWith('film-')) backTo = old || 'heute'; setTab(); });
setTab();

// ---------- Render ----------
function renderHeader() {
  $('#me').innerHTML = me ? av(me) : '';
  $('#me').title = me ? me.name + ' – Person wechseln' : '';
  const P = pool().length; $('#npool').textContent = P || '';
  const unrated = me ? watched().filter(m => !m.ratings[me.id]).length : 0;
  const n = $('#nrate'); n.textContent = unrated || ''; n.classList.toggle('hot', !!unrated);
}

function renderHome() {
  const P = presentIds(), W = watched();
  const auto = members.filter(m => online.has(m.id)).length;
  $('#crew-l').textContent = `Heute dabei · ${P.length} ${P.length === 1 ? 'Person' : 'Personen'}` + (auto > 1 ? ' (automatisch erkannt)' : '');
  $('#crew').innerHTML = members.map(m => {
    const on = online.has(m.id);
    return `<button class="mate ${isPresent(m.id) ? '' : 'off'}" data-pres="${esc(m.id)}" aria-pressed="${isPresent(m.id)}" title="${on ? 'Hat die App gerade offen' : 'Tippen zum An-/Abwählen'}">${av(m, '', on ? '<i class="on"></i>' : '')}${esc(m.name)}</button>`;
  }).join('');

  const c = rank(pool(), P, W);
  if (!c.length) {
    $('#pick').innerHTML = `<div class="empty"><h3>${pool().length ? 'Kein passender Film' : 'Der Pool ist leer'}</h3>${pool().length ? 'Jeder Film im Pool hat ein „Nein“ von einer anwesenden Person.' : 'Füge Filme hinzu, um einen Vorschlag zu bekommen.'}<br><button class="b1" data-go="pool">Filme hinzufügen</button></div>`;
    $('#alts').innerHTML = '';
    return;
  }
  const i = skip % c.length, { m } = c[i], sg = m.signals;
  const bg = safeUrl(m.poster) ? `<div class="bg" style="background-image:url(&quot;${esc(m.poster)}&quot;)"></div>` : '';
  $('#pick').innerHTML = `<div class="hero">${bg}
    ${posterHtml(m, 'poster')}
    <div class="info">
      <div class="lab">${i === 0 ? 'Vorschlag für heute' : `Alternative ${i} von ${c.length - 1}`}</div>
      <h3>${esc(m.title)}</h3>
      <div class="meta">${meta(m)}${meta(m) ? ' · ' : ''}von ${esc(nameOf(m.added_by))}</div>
      ${streamLine(det[m.id]) ? `<div class="stream">${esc(streamLine(det[m.id]))}</div>` : ''}
      ${m.overview ? `<p class="ov">${esc(m.overview)}</p>` : ''}
      <div class="votes">${P.map(p => `<span class="v ${sg[p] || 'miss'}">${av(memberOf(p))}${sg[p] ? SIG[sg[p]] : 'offen'}</span>`).join('')}</div>
      <div class="acts">
        <button class="b1" data-watch="${esc(m.id)}">Als geschaut markieren</button>
        ${c.length > 1 ? '<button class="b2" id="next">Anderer Film</button>' : ''}
      </div>
    </div></div>`;
  if (det[m.id] === undefined) getDetails(m).then(d => { if (d) renderHome(); });
  $('#alts').innerHTML = c.length > 1
    ? `<h4>Weitere Optionen</h4><div class="strip">${c.slice(0, 12).map((x, j) =>
      `<button class="mini ${j === i ? 'cur' : ''}" data-skip="${j}">${posterHtml(x.m)}<b>${esc(x.m.title)}</b><small>${fmt1(x.s)} Punkte</small></button>`).join('')}</div>`
    : '';
}

function renderPool() {
  const P = pool().sort((a, b) => new Date(b.added_at) - new Date(a.added_at));
  $('#poollist').innerHTML = P.length ? '<div class="grid">' + P.map(m => {
    const sg = m.signals, mine = me && sg[me.id];
    const others = members.filter(x => sg[x.id] && (!me || x.id !== me.id))
      .map(x => av(x, sg[x.id]).replace('<span ', `<span title="${esc(x.name)}: ${SIG[sg[x.id]]}" `)).join('');
    return `<div class="card">
      <div class="pic" data-open="${esc(m.id)}" style="cursor:pointer">${posterHtml(m)}${me && m.added_by === me.id ? `<button class="x" data-del="${esc(m.id)}" aria-label="Löschen">✕</button>` : ''}</div>
      <b title="${esc(m.title)}">${esc(m.title)}</b><small>${meta(m) || '&nbsp;'}</small>
      <div class="seg">${['up', 'meh', 'down'].map(k => `<button class="${k}" data-sig="${k}" data-id="${esc(m.id)}" aria-pressed="${mine === k}">${SIG[k]}</button>`).join('')}</div>
      <div class="dots">${others}</div></div>`;
  }).join('') + '</div>' : '<div class="empty"><h3>Der Pool ist leer</h3>Suche oben nach einem Film.</div>';
}

function renderWatched() {
  const W = watched();
  const all = W.flatMap(m => Object.values(m.ratings));
  const best = W.map(m => { const r = Object.values(m.ratings); return { m, a: avg(r), n: r.length }; }).filter(x => x.n >= 2).sort((a, b) => b.a - a.a)[0];
  const per = members.map(x => { const r = W.map(m => m.ratings[x.id]).filter(Number); return { x, c: r.length, a: avg(r) }; }).filter(x => x.c);
  const harsh = per.length > 1 ? per.slice().sort((a, b) => a.a - b.a)[0] : null;
  $('#stats').innerHTML = (best ? `<div class="stat"><b>${esc(best.m.title)}</b><span>Bester Film · Ø ${fmt1(best.a)}</span></div>` : '')
    + (harsh ? `<div class="stat"><b>${esc(harsh.x.name)}</b><span>Niedrigster Schnitt · Ø ${fmt1(harsh.a)}</span></div>` : '');
  $('#stats').hidden = !best && !harsh;
  $('#watched').innerHTML = W.length ? '<div class="wl">' + W.map(m => {
    const r = m.ratings, vals = Object.values(r), mine = me && r[me.id];
    const chips = members.filter(x => r[x.id] && (!me || x.id !== me.id)).sort((a, b) => r[b.id] - r[a.id])
      .map(x => `<span title="${esc(x.name)}">${av(x)}${fmt(r[x.id])}</span>`).join('');
    const sub = [m.year, dateDe(m.watched_at), m.watched_where, vals.length ? `Ø ${fmt1(avg(vals))}` : '', m.comments.length ? `${m.comments.length} ${m.comments.length === 1 ? 'Kommentar' : 'Kommentare'}` : ''].filter(Boolean).map(esc).join(' · ');
    return `<div class="row" data-open="${esc(m.id)}" role="link" tabindex="0">${posterHtml(m)}
      <div class="t"><b>${esc(m.title)}</b><small>${sub}</small>${chips ? `<div class="rs">${chips}</div>` : ''}</div>
      <button class="myrate ${mine ? '' : 'empty'}" data-rate="${esc(m.id)}" aria-label="${mine ? 'Deine Bewertung ändern' : 'Bewerten'}" ${mine ? `style="color:${rateColor(mine)}"` : ''}>${mine ? fmt1(mine) : ''}</button></div>`;
  }).join('') + '</div>' : '<div class="empty"><h3>Noch keine Filme eingetragen</h3>Trage oben Filme ein, die ihr schon gesehen habt.</div>';
}

function renderFilm() {
  const m = movies.find(x => x.id === filmId), el = $('#film');
  if (!m) { el.innerHTML = loaded ? '<button class="back" data-back>‹ Zurück</button><div class="empty"><h3>Film nicht gefunden</h3></div>' : ''; return; }
  const r = m.ratings, vals = Object.values(r), mine = me && r[me.id], isPool = m.status === 'pool';
  const date = m.watched_at ? new Date(m.watched_at + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const att = (m.attendees || []).map(memberOf).filter(x => x.id);
  let body;
  if (isPool) {
    const sg = m.signals;
    body = `<h4 class="fh">Wer will ihn sehen?</h4><div class="bars">${members.map(x => {
      const v = sg[x.id], w = v === 'up' ? 100 : v === 'meh' ? 50 : v === 'down' ? 8 : 0, h = v === 'up' ? 120 : v === 'meh' ? 50 : 0;
      return `<div class="bar ${v ? '' : 'open'}">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"><i style="width:${w}%;--h:${h}"></i></span><span class="vl">${v ? SIG[v] : 'offen'}</span></div>`;
    }).join('')}</div>
    <div class="seg" style="margin-top:14px;max-width:360px">${['up', 'meh', 'down'].map(k => `<button class="${k}" data-sig="${k}" data-id="${esc(m.id)}" aria-pressed="${me && sg[me.id] === k}">${SIG[k]}</button>`).join('')}</div>`;
  } else {
    const rated = members.filter(x => r[x.id]).sort((a, b) => r[b.id] - r[a.id]);
    const open = members.filter(x => !r[x.id]);
    const a = avg(vals);
    const spread = vals.length > 1 ? Math.max(...vals) - Math.min(...vals) : null;
    body = `<div class="kpis">
      <div class="kpi"><span class="k">Durchschnitt</span><b style="color:${a ? rateColor(a) : 'var(--mut)'}">${a ? fmt1(a) : '–'}</b><small>${vals.length ? `${vals.length} von ${members.length} bewertet` : 'noch keine Bewertung'}</small></div>
      <button class="kpi tap" data-rate="${esc(m.id)}"><span class="k">Deine Note</span><b ${mine ? `style="color:${rateColor(mine)}"` : 'class="none"'}>${mine ? fmt1(mine) : '–'}</b><small>${mine ? 'ändern' : 'bewerten'}</small></button>
    </div>
    <button class="line" data-where="${esc(m.id)}"><span><b>${m.watched_at ? esc(dateDe(m.watched_at, true)) : 'Datum hinzufügen'}</b><span class="mut">${m.watched_where ? esc(m.watched_where) : 'Ort hinzufügen'}</span></span>${att.length ? `<span class="avs">${att.map(x => av(x)).join('')}</span>` : ''}<span class="chev">›</span></button>
    <h4 class="fh">Bewertungen</h4>
    <div class="bars">${rated.map(x => `<div class="bar">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"><i style="width:${r[x.id] * 10}%;--h:${hue(r[x.id])}"></i></span><span class="vl">${fmt1(r[x.id])}</span></div>`).join('')}
      ${open.map(x => `<div class="bar open">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"></span><span class="vl">offen</span></div>`).join('')}</div>`;
  }
  const cm = m.comments.map(c => { const who = memberOf(c.member_id); return `<div class="cm">${av(who)}<div class="cb"><div class="ch"><b>${esc(who.name)}</b><span>${esc(ago(c.created_at))}</span>${me && c.member_id === me.id ? `<button class="cx" data-delc="${esc(c.id)}" aria-label="Kommentar löschen">Löschen</button>` : ''}</div><p>${esc(c.body)}</p></div></div>`; }).join('');
  const prev = $('#cin'), keep = prev ? { v: prev.value, f: document.activeElement === prev } : null;
  el.innerHTML = `<button class="back" data-back>‹ Zurück</button>
    <div class="fhead">${posterHtml(m)}<div><h1>${esc(m.title)}</h1><div class="meta">${meta(m) || ''}</div>${m.overview ? `<p>${esc(m.overview)}</p>` : ''}</div></div>
    ${body}
    <h4 class="fh">Wo läuft der Film?</h4>
    <div class="prov" id="prov">${providersHtml(det[m.id])}</div>
    <h4 class="fh">Kommentare${m.comments.length ? ` <span class="mut">${m.comments.length}</span>` : ''}</h4>
    <div class="cms">${cm || '<div class="mut" style="font-size:14px;padding:4px 0 8px">Noch keine Kommentare.</div>'}
      ${me ? `<form class="cform" id="cform">${av(me)}<input id="cin" placeholder="Kommentar schreiben…" maxlength="1000" autocomplete="off" aria-label="Kommentar"><button class="b1" aria-label="Senden">Senden</button></form>` : ''}</div>
    <div class="facts"><div>${isPool ? 'Vorgeschlagen' : 'Eingetragen'} von ${esc(nameOf(m.added_by))}</div></div>`;
  if (keep && $('#cin')) { $('#cin').value = keep.v; if (keep.f) $('#cin').focus(); }
  if (det[m.id] === undefined) getDetails(m).then(() => { if (filmId === m.id) renderFilm(); });
}

function render() { renderHeader(); renderHome(); renderPool(); renderWatched(); if (filmId) renderFilm(); if (!$('#picker').hidden) renderPicker(); }

// ---------- Bewertungs-Sheet ----------
function openRate(id) {
  const m = movies.find(x => x.id === id); if (!m || !me) return;
  const cur = m.ratings[me.id];
  const s = $('#sheet');
  s.innerHTML = `<div class="box" role="dialog" aria-label="Bewerten"><div class="grab"></div>
    <h3>${esc(m.title)}</h3><div class="mut">Deine Bewertung</div>
    <div class="rv ${cur ? '' : 'empty'}" id="rv">${cur ? fmt(cur) : '–'}</div>
    <div class="rl" id="rl">${cur ? LABEL(cur) : 'Regler ziehen'}</div>
    <input class="rng" id="rr" type="range" min="1" max="10" step="0.5" value="${cur || 5.5}" aria-label="Bewertung">
    <div class="ticks">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<span>${n}</span>`).join('')}</div>
    <div class="steps"><button data-step="-0.5" aria-label="Minus 0,5">− 0,5</button><button data-step="0.5" aria-label="Plus 0,5">+ 0,5</button></div>
    <div class="sbtn">${cur ? '<button class="b2" data-unrate>Entfernen</button>' : ''}<button class="b1" data-save ${cur ? '' : 'disabled style="opacity:.4"'}>Speichern</button></div></div>`;
  s.dataset.id = id; s.hidden = false;
  const rr = $('#rr'), show = () => {
    const v = Number(rr.value);
    $('#rv').textContent = fmt(v); $('#rv').classList.remove('empty'); $('#rv').style.setProperty('--h', hue(v));
    $('#rl').textContent = LABEL(v);
    const sv = s.querySelector('[data-save]'); sv.disabled = false; sv.style.opacity = '';
  };
  if (cur) $('#rv').style.setProperty('--h', hue(cur));
  rr.addEventListener('input', show);
  s.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { rr.value = Math.min(10, Math.max(1, Number(rr.value) + Number(b.dataset.step))); show(); }));
}
function openWhere(id, mark) {
  const m = movies.find(x => x.id === id); if (!m || !me) return;
  const opts = ['Zuhause', 'Kino', ...members.map(x => 'Bei ' + x.name)];
  const cur = m.watched_where || '';
  const s = $('#sheet');
  s.innerHTML = `<div class="box" role="dialog" aria-label="Wann und wo"><div class="grab"></div>
    <h3>${esc(m.title)}</h3><div class="mut">${mark ? 'Wo und wann schaut ihr den Film?' : 'Wann und wo habt ihr ihn geschaut?'}</div>
    <label class="fl">Datum<input type="date" id="wd" value="${esc(m.watched_at || today())}" max="${today()}"></label>
    <div class="fl">Ort</div>
    <div class="places">${opts.map(o => `<button data-place="${esc(o)}" aria-pressed="${o === cur}">${esc(o)}</button>`).join('')}</div>
    <input id="wo" placeholder="Anderer Ort…" maxlength="60" value="${opts.includes(cur) ? '' : esc(cur)}" aria-label="Anderer Ort">
    <div class="sbtn" style="margin-top:18px"><button class="b1" data-savewhere="${mark ? 'mark' : 'edit'}">${mark ? 'Als geschaut markieren' : 'Speichern'}</button></div></div>`;
  s.dataset.id = id; s.hidden = false;
  s.querySelectorAll('[data-place]').forEach(b => b.addEventListener('click', () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    s.querySelectorAll('[data-place]').forEach(x => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', String(on)); if (on) $('#wo').value = '';
  }));
  $('#wo').addEventListener('input', () => { if ($('#wo').value) s.querySelectorAll('[data-place]').forEach(x => x.setAttribute('aria-pressed', 'false')); });
}
async function saveWhere(mode) {
  const s = $('#sheet'), id = s.dataset.id;
  const sel = s.querySelector('[data-place][aria-pressed="true"]');
  const where = (sel ? sel.dataset.place : $('#wo').value.trim()).slice(0, 60) || null;
  const d = $('#wd').value || null;
  const patch = { watched_at: d, watched_where: where };
  if (mode === 'mark') Object.assign(patch, { status: 'watched', attendees: presentIds() });
  closeSheet();
  if (await w(sb.from('fa_movies').update(patch).eq('id', id)) && mode === 'mark') { skip = 0; toast('Als geschaut markiert. Bewerten unter „Geschaut“.'); }
}
async function saveRating(v) {
  const id = $('#sheet').dataset.id, m = movies.find(x => x.id === id);
  if (m) { if (v) m.ratings[me.id] = v; else delete m.ratings[me.id]; renderWatched(); renderHeader(); if (filmId) renderFilm(); }
  closeSheet();
  if (v) await w(sb.from('fa_ratings').upsert({ movie_id: id, member_id: me.id, rating: v, rated_at: new Date().toISOString() }));
  else await w(sb.from('fa_ratings').delete().eq('movie_id', id).eq('member_id', me.id));
}
const closeSheet = () => { $('#sheet').hidden = true; };

// ---------- Suche ----------
function setupSearch(root, onPick) {
  const input = root.querySelector('input'), box = root.querySelector('.res');
  let t, seq = 0, items = [], sel = -1;
  const draw = (html) => { box.innerHTML = html; box.hidden = !html; };
  const paint = () => {
    const q = input.value.trim();
    draw(items.map((x, i) => `<button class="hit ${i === sel ? 'sel' : ''}" data-i="${i}">${posterHtml(x)}<span class="t"><b>${esc(x.title)}</b><small>${[x.year, x.genre].filter(Boolean).map(esc).join(' · ')}${x.overview && !x.genre ? (x.year ? ' · ' : '') + esc(x.overview) : ''}</small></span><span class="plus">+</span></button>`).join('')
      + (q ? `<button class="hit ${sel === items.length ? 'sel' : ''}" data-i="manual"><span class="ph" style="--c:#777">?</span><span class="t"><b>„${esc(q)}“</b><small>Ohne Datenbank hinzufügen</small></span><span class="plus">+</span></button>` : ''));
  };
  input.addEventListener('input', () => {
    clearTimeout(t);
    const q = input.value.trim();
    if (q.length < 2) { items = []; draw(''); return; }
    draw('<div class="note">Suche…</div>');
    t = setTimeout(async () => {
      const my = ++seq;
      const { data, error } = await sb.functions.invoke('fa-search', { body: { q } });
      if (my !== seq) return;
      items = error ? [] : (data?.results || []);
      sel = -1; paint();
      if (error) box.insertAdjacentHTML('afterbegin', '<div class="note">Filmdatenbank gerade nicht erreichbar.</div>');
    }, 280);
  });
  input.addEventListener('keydown', e => {
    if (box.hidden) return;
    const max = items.length;
    if (e.key === 'ArrowDown') { sel = Math.min(max, sel + 1); paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); paint(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(sel < 0 ? (items.length ? 0 : 'manual') : sel === max ? 'manual' : sel); }
    else if (e.key === 'Escape') { draw(''); input.blur(); }
  });
  box.addEventListener('click', e => { const b = e.target.closest('.hit'); if (b) pick(b.dataset.i === 'manual' ? 'manual' : Number(b.dataset.i)); });
  document.addEventListener('click', e => { if (!root.contains(e.target)) box.hidden = true; });
  input.addEventListener('focus', () => { if (input.value.trim().length >= 2 && box.innerHTML) box.hidden = false; });
  async function pick(i) {
    const q = input.value.trim();
    const x = i === 'manual' ? { title: q.slice(0, 120), year: null, genre: null, poster: null, overview: null, ext_id: null, tmdb_id: null } : items[i];
    if (!x || !x.title) return;
    if (await onPick(x)) { input.value = ''; items = []; draw(''); }
  }
}

const movieRow = x => ({
  title: String(x.title).slice(0, 120), year: Number.isInteger(x.year) ? x.year : null, genre: x.genre || null,
  poster: safeUrl(x.poster), overview: x.overview ? String(x.overview).slice(0, 1000) : null,
  ext_id: x.ext_id || null, tmdb_id: Number.isInteger(x.tmdb_id) ? x.tmdb_id : null, added_by: me.id,
});
const same = (a, x) => (x.ext_id && a.ext_id === x.ext_id) || (a.title.toLowerCase() === String(x.title).toLowerCase() && (!x.year || !a.year || a.year === x.year));

setupSearch($('#sr-pool'), async x => {
  if (!me) return false;
  const dup = movies.find(a => same(a, x));
  if (dup) { toast(dup.status === 'pool' ? 'Der Film ist schon im Pool.' : 'Der Film ist schon als geschaut eingetragen.'); return true; }
  const { data, error } = await sb.from('fa_movies').insert({ ...movieRow(x), status: 'pool' }).select('id').single();
  if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
  await w(sb.from('fa_signals').upsert({ movie_id: data.id, member_id: me.id, value: 'up' }));
  toast(`„${x.title}“ zum Pool hinzugefügt.`);
  return true;
});

setupSearch($('#sr-old'), async x => {
  if (!me) return false;
  const dup = movies.find(a => same(a, x));
  if (dup && dup.status === 'watched') { openRate(dup.id); return true; }
  let id;
  if (dup) {
    if (!await w(sb.from('fa_movies').update({ status: 'watched' }).eq('id', dup.id))) return false;
    id = dup.id;
  } else {
    const { data, error } = await sb.from('fa_movies').insert({ ...movieRow(x), status: 'watched' }).select('id').single();
    if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
    id = data.id;
    movies.push({ ...movieRow(x), id, status: 'watched', signals: {}, ratings: {}, added_at: new Date().toISOString() });
  }
  reload();
  openRate(id);
  return true;
});

// ---------- Aktionen ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button,a');
  if (!t) { const o = e.target.closest('[data-open]'); if (o) location.hash = 'film-' + o.dataset.open; return; }
  if (t.hasAttribute('data-back')) { location.hash = backTo || 'geschaut'; return; }
  if (t.id === 'me') { showPicker(); return; }
  if (t.dataset.join) { choose(members.find(x => x.id === t.dataset.join)); return; }
  if (t.id === 'add-person') { const f = $('#f-login'); f.hidden = false; f.name.focus(); return; }
  if (t.dataset.go) { location.hash = t.dataset.go; return; }
  if (t.dataset.pres) {
    const id = t.dataset.pres; ovr[id] = !isPresent(id); saveOvr(); skip = 0; renderHome(); return;
  }
  if (t.id === 'next') { skip++; renderHome(); return; }
  if (t.dataset.skip) { skip = Number(t.dataset.skip); renderHome(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (!me) return;
  if (t.dataset.sig) {
    const m = movies.find(x => x.id === t.dataset.id);
    if (m) { m.signals[me.id] = t.dataset.sig; renderPool(); renderHome(); }
    await w(sb.from('fa_signals').upsert({ movie_id: t.dataset.id, member_id: me.id, value: t.dataset.sig, updated_at: new Date().toISOString() }));
    return;
  }
  if (t.dataset.watch) { openWhere(t.dataset.watch, true); return; }
  if (t.dataset.where) { openWhere(t.dataset.where, false); return; }
  if (t.dataset.savewhere) { saveWhere(t.dataset.savewhere); return; }
  if (t.dataset.delc) {
    if (t.classList.contains('sure')) await w(sb.from('fa_comments').delete().eq('id', t.dataset.delc));
    else { t.classList.add('sure'); t.textContent = 'Wirklich löschen?'; setTimeout(() => { if (t.isConnected) { t.classList.remove('sure'); t.textContent = 'Löschen'; } }, 3000); }
    return;
  }
  if (t.dataset.del) {
    if (t.classList.contains('sure')) await w(sb.from('fa_movies').delete().eq('id', t.dataset.del));
    else { t.classList.add('sure'); t.textContent = 'Löschen?'; setTimeout(() => { if (t.isConnected) { t.classList.remove('sure'); t.textContent = '✕'; } }, 3000); }
    return;
  }
  if (t.dataset.rate) { openRate(t.dataset.rate); return; }
  if (t.hasAttribute('data-save')) { saveRating(Number($('#rr').value)); return; }
  if (t.hasAttribute('data-unrate')) { saveRating(0); return; }
});
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('submit', async e => {
  if (e.target.id !== 'cform') return;
  e.preventDefault();
  const inp = $('#cin'), body = inp.value.trim(); if (!body || !me || !filmId) return;
  inp.value = '';
  const m = movies.find(x => x.id === filmId);
  if (m) { m.comments.push({ id: 'tmp', member_id: me.id, body, created_at: new Date().toISOString() }); renderFilm(); $('#cin').focus(); }
  await w(sb.from('fa_comments').insert({ movie_id: filmId, member_id: me.id, body: body.slice(0, 1000) }));
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
  if (e.key === 'Enter' && e.target.matches('.row[data-open]')) location.hash = 'film-' + e.target.dataset.open;
});

$('#f-login').addEventListener('submit', async e => {
  e.preventDefault();
  const name = e.target.name.value.trim().slice(0, 30); if (!name) return;
  let m = members.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!m) {
    const { data, error } = await sb.from('fa_members').insert({ name }).select('id,name').single();
    if (error) { toast('Anlegen ging nicht: ' + error.message); return; }
    m = data; members.push(m);
  }
  e.target.reset();
  choose(m);
  reload();
});

showPicker();
load();
