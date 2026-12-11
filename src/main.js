import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { profile, groupScore, topGenres, tasteStats } from './recommend.js';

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

const GENRES = { 28: 'Action', 12: 'Abenteuer', 16: 'Animation', 35: 'Komödie', 80: 'Krimi', 99: 'Dokumentarfilm', 18: 'Drama', 10751: 'Familie', 14: 'Fantasy', 36: 'Historie', 27: 'Horror', 10402: 'Musik', 9648: 'Mystery', 10749: 'Liebesfilm', 878: 'Science-Fiction', 10770: 'TV-Film', 53: 'Thriller', 10752: 'Kriegsfilm', 37: 'Western' };
const LENS = { 'l:kurz': 'Kurze Filme (unter 100 Min.)', 'l:mittel': 'Mittlere Länge', 'l:lang': 'Lange Filme (über 2 Std. 20)' };

// ---------- Zustand ----------
let me = null;
let members = [], movies = [], skip = 0, loaded = false;
let online = new Set(), presCh = null, filmId = null;
let session = null, votes = [], joining = false, taste = [], prefs = {}, rf = null;
const ovr = (() => { const o = LS.get('fa_ovr', null); return o && o.d === today() ? o.m : {}; })();
const saveOvr = () => LS.set('fa_ovr', { d: today(), m: ovr });

// ---------- Daten ----------
async function load() {
  const mq = await sb.from('fa_members').select('id,name,claimed,invited,is_admin').order('created_at');
  if (mq.error) { $('#pick-sub').textContent = 'Daten konnten nicht geladen werden: ' + mq.error.message; return; }
  members = mq.data.filter(x => x.claimed || x.invited);
  if (!me) { loaded = true; renderPicker(); return; }
  stX = null;
  const tq = loadTaste();
  const pq = sb.from('fa_prefs').select('*');
  const [v, s, r, c0] = await Promise.all([
    sb.from('fa_movies').select('*'),
    sb.from('fa_signals').select('movie_id,member_id,value,updated_at'),
    sb.from('fa_ratings').select('movie_id,member_id,rating,seen'),
    sb.from('fa_comments').select('id,movie_id,member_id,body,created_at').order('created_at'),
  ]);
  const err = v.error || s.error || r.error;
  if (err) { toast('Daten konnten nicht geladen werden: ' + err.message); return; }
  const byId = {};
  movies = v.data.map(x => (byId[x.id] = { ...x, tmdb_rating: x.tmdb_rating == null ? null : Number(x.tmdb_rating), signals: {}, sigAt: {}, ratings: {}, unseen: {}, comments: [] }));
  for (const x of (c0.data || [])) if (byId[x.movie_id]) byId[x.movie_id].comments.push(x);
  for (const x of s.data) if (byId[x.movie_id]) { byId[x.movie_id].signals[x.member_id] = x.value; byId[x.movie_id].sigAt[x.member_id] = x.updated_at; }
  for (const x of r.data) if (byId[x.movie_id]) { if (x.seen === false) byId[x.movie_id].unseen[x.member_id] = true; else byId[x.movie_id].ratings[x.member_id] = Number(x.rating); }
  await tq;
  prefs = Object.fromEntries((((await pq).data) || []).map(p => [p.member_id, p]));
  const since = new Date(Date.now() - 12 * 3600e3).toISOString();
  const sq = await sb.from('fa_sessions').select('*').gte('created_at', since).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(1);
  session = (sq.data && sq.data[0]) || null;
  votes = session ? ((await sb.from('fa_votes').select('movie_id,member_id,vote').eq('session_id', session.id)).data || []) : [];
  loaded = true;
  loadSeries();
  autoJoin();
  maybeFinish();
  render();
}
// Persönliche Bewertungen (aus „Geschmacksprofil verfeinern“) – nur fürs Profil
async function loadTaste() {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('fa_taste').select('member_id,tmdb_id,title,year,rating,genre_ids').range(from, from + 999);
    if (error || !data) break;
    all.push(...data);
    if (data.length < 1000) break;
  }
  taste = all.map(t => ({ ...t, rating: Number(t.rating) }));
}
const tasteOf = id => taste.filter(t => t.member_id === id);
const tasteMovies = id => {
  const rated = new Set(movies.filter(m => m.tmdb_id && typeof m.ratings[id] === 'number').map(m => m.tmdb_id));
  return tasteOf(id).filter(t => !rated.has(t.tmdb_id)).map(t => ({ tmdb_id: t.tmdb_id, title: t.title, genre_ids: t.genre_ids || [], year: t.year, runtime: null, ratings: { [id]: t.rating }, signals: {} }));
};
// Profil = gelernte Gewichte + Angaben aus „Geschmacksprofil verfeinern“ (als leichter Startwert)
const OLD = [1950, 1960, 1970, 1980, 1990];
const profFor = id => {
  const w = profile(movies.concat(tasteMovies(id)), id), p = prefs[id];
  const add = (f, v) => { w[f] = (w[f] || 0) + v; };
  if (p) {
    for (const g of p.likes || []) add('g:' + g, 0.3);
    for (const g of p.dislikes || []) add('g:' + g, -0.5);
    if (p.length === 'kurz') { add('l:lang', -0.3); add('l:kurz', 0.15); }
    if (p.length === 'lang') add('l:lang', 0.2);
    if (p.era === 'neu') OLD.forEach(d => add('d:' + d, -0.3));
    if (p.era === 'klassiker') OLD.forEach(d => add('d:' + d, 0.1));
  }
  return w;
};
let reloadT;
const reload = () => { clearTimeout(reloadT); reloadT = setTimeout(load, 120); };

let dataCh = null;
function joinData() {
  if (dataCh) return;
  dataCh = sb.channel('filmabend')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_members' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_movies' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_signals' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_ratings' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_comments' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_sessions' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_votes' }, reload)
  .subscribe();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) reload(); });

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
const byName = m => m.added_by ? nameOf(m.added_by) : 'System';
const memberOf = id => members.find(m => m.id === id) || { name: '?' };
const pool = () => movies.filter(m => m.status === 'pool');
const toRate = () => me ? watched().filter(m => m.ratings[me.id] === undefined && !m.unseen[me.id]) : [];
const watched = () => movies.filter(m => m.status === 'watched')
  .sort((a, b) => whenOf(b) - whenOf(a));
// Zeitpunkt fürs Sortieren: Schau-Datum, sonst wann der Film angelegt wurde
const whenOf = m => m.watched_at ? new Date(m.watched_at + 'T12:00').getTime() : new Date(m.added_at || 0).getTime();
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
    if ((!m.genre_ids || !m.genre_ids.length) && d.genre_ids && d.genre_ids.length) patch.genre_ids = d.genre_ids;
    if (m.tmdb_rating == null && d.tmdb_rating) patch.tmdb_rating = d.tmdb_rating;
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
  const p = d.providers || {}, list = [...(p.flatrate || []), ...(p.free || [])];
  if (!list.length) return '<div class="mut" style="font-size:14px">Gerade in keinem Streaming-Abo enthalten.</div><div class="src">Streamingdaten von JustWatch über TMDB</div>';
  return `<div class="pl">${list.slice(0, 10).map(x => `<span class="pi">${safeUrl(x.logo) ? `<img src="${esc(x.logo)}" alt="" loading="lazy">` : ''}${esc(x.name)}</span>`).join('')}</div>
    <div class="src">Im Abo · Streamingdaten von JustWatch über TMDB</div>`;
}
const streamLine = d => { const f = d && d.providers && d.providers.flatrate || []; return f.length ? 'Im Abo bei ' + f.slice(0, 3).map(x => x.name).join(', ') : ''; };

// ---------- Name-Auswahl (Vollbild) ----------
let pickSel = null;
function showPicker() {
  const p = $('#picker'); p.hidden = false; p.classList.remove('out');
  pickSel = null;
  renderPicker();
}
function renderPicker() {
  const f = $('#f-login'), m = pickSel && members.find(x => x.id === pickSel);
  $('#pick-h').textContent = m ? m.name : 'Wer bist du?';
  if (m) {
    $('#people').innerHTML = `<div class="person solo">${av(m)}</div>`;
    $('#pick-sub').textContent = m.claimed ? 'Gib dein Passwort ein.' : 'Erstes Mal hier: Gib deinen Einladungscode ein und wähle ein Passwort.';
    f.hidden = false;
    f.code.hidden = m.claimed; f.code.required = !m.claimed;
    f.pw.placeholder = m.claimed ? 'Passwort' : 'Neues Passwort (mind. 6 Zeichen)';
    f.pw.autocomplete = m.claimed ? 'current-password' : 'new-password';
    f.go.textContent = m.claimed ? 'Anmelden' : 'Konto einrichten';
    f.err.textContent = '';
    setTimeout(() => (m.claimed ? f.pw : f.code).focus(), 50);
    return;
  }
  f.hidden = true;
  $('#pick-sub').textContent = loaded ? 'Wähle deinen Namen.' : 'Lade…';
  if (!loaded) { $('#people').innerHTML = ''; return; }
  $('#people').innerHTML = members.map((m, i) =>
    `<button class="person" data-join="${esc(m.id)}" style="animation-delay:${i * 40}ms">${av(m)}<span>${esc(m.name)}</span></button>`).join('');
}
const emailFor = id => `${id}@filmeabend-zeta.vercel.app`;
async function enter() {
  const { data } = await sb.rpc('fa_me');
  const m = data && members.find(x => x.id === data);
  if (!m) { await sb.auth.signOut(); me = null; showPicker(); return false; }
  me = { id: m.id, name: m.name, admin: !!m.is_admin };
  const p = $('#picker'); p.classList.add('out'); setTimeout(() => (p.hidden = true), 350);
  joinData();
  joinPresence();
  await load();
  return true;
}
async function logout() {
  if (presCh) { sb.removeChannel(presCh); presCh = null; }
  if (dataCh) { sb.removeChannel(dataCh); dataCh = null; }
  await sb.auth.signOut();
  me = null; session = null; movies = []; votes = []; taste = []; prefs = {}; stX = null;
  location.hash = '';
  showPicker();
}

// ---------- Tabs ----------
function setTab() {
  let t = location.hash.slice(1);
  filmId = t.startsWith('film-') ? t.slice(5) : null;
  if (filmId) t = 'film';
  else if (!['heute', 'geschaut', 'stats', 'profil'].includes(t)) t = 'heute';
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 's-' + t));
  const navT = filmId ? ((movies.find(m => m.id === filmId) || {}).status === 'watched' ? 'geschaut' : 'heute') : t;
  document.querySelectorAll('nav a').forEach(a => a.dataset.t === navT ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (filmId) renderFilm();
  if (t === 'profil') renderProfile();
  if (t === 'stats') renderStats();
  window.scrollTo({ top: 0 });
}
let backTo = null;
window.addEventListener('hashchange', e => { const old = new URL(e.oldURL).hash.slice(1); if (!old.startsWith('film-')) backTo = old || 'heute'; setTab(); });
setTab();

// ---------- Render ----------
function renderHeader() {
  $('#me').innerHTML = me ? av(me) : '';
  $('#me').title = me ? me.name + ' – Person wechseln' : '';
  const unrated = toRate().length;
  const n = $('#nrate'); n.textContent = unrated || ''; n.classList.toggle('hot', !!unrated);
}

function renderHome() {
  renderSession();
  const on = members.filter(m => online.has(m.id) || (me && m.id === me.id));
  const names = on.map(m => m.name);
  const txt = names.length <= 1 ? 'Gerade ist nur du online.' : names.length === 2 ? `${names[0]} und ${names[1]} sind online.` : `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]} sind online.`;
  $('#hello').textContent = me ? `Hallo ${me.name}` : 'Hallo';
  $('#today').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#online').innerHTML = `<span class="stack">${on.map(m => av(m, '', '<i class="on"></i>')).join('')}</span><span>${esc(txt)}</span>`;
  const n = myIdeas().length;
  $('#ideas-l').textContent = `Deine Vorschläge für den nächsten Filmabend · ${n}/${MAX_IDEAS}`;
  $('#ideas').innerHTML = ideasHtml();
  $('#sr-idea').hidden = !me || n >= MAX_IDEAS;
  const ss = seriesState().filter(x => x.next).sort((a, b) => b.n / b.total - a.n / a.total || b.n - a.n).slice(0, 4);
  $('#series').innerHTML = ss.length ? `<div class="label">Weiter in euren Reihen</div><div class="slist">${ss.map(x => {
      const inPool = movies.find(m => m.tmdb_id === x.next.tmdb_id && m.status === 'pool');
      const mineFull = myIdeas().length >= MAX_IDEAS;
      return `<div class="srow ser">${posterHtml(x.next)}<div class="t"><b>${esc(x.next.title)}</b><small>${esc(x.name)} · Teil ${x.nextNo} von ${x.total} · ${x.n} gesehen</small></div>
        ${inPool ? '<span class="mut sertag">Vorgeschlagen</span>' : !me || mineFull ? '' : `<button class="b2 sm" data-sernext="${x.id}">Vorschlagen</button>`}</div>`;
    }).join('')}</div>` : '';
  const tr = toRate();
  $('#nudge').innerHTML = tr.length ? `<button class="nudge" data-ratemode>
      <span class="pst">${tr.slice(0, 3).map(m => posterHtml(m)).join('')}</span>
      <span class="nt"><b>${tr.length} ${tr.length === 1 ? 'Film wartet' : 'Filme warten'} auf deine Bewertung</b><span>Je mehr ihr bewertet, desto besser die Vorschläge.</span></span>
      <span class="chev">›</span></button>` : '';
}

function renderWatched() {
  const W = watched();
  $('#watched').innerHTML = W.length ? '<div class="wl">' + W.map(m => {
    const r = m.ratings, vals = Object.values(r), mine = me && r[me.id];
    const chips = members.filter(x => r[x.id] && (!me || x.id !== me.id)).sort((a, b) => r[b.id] - r[a.id])
      .map(x => `<span title="${esc(x.name)}">${av(x)}${fmt(r[x.id])}</span>`).join('');
    const sub = [m.year, dateDe(m.watched_at), m.watched_where, vals.length ? `Ø ${fmt1(avg(vals))}` : '', m.comments.length ? `${m.comments.length} ${m.comments.length === 1 ? 'Kommentar' : 'Kommentare'}` : ''].filter(Boolean).map(esc).join(' · ');
    return `<div class="row" data-open="${esc(m.id)}" role="link" tabindex="0">${posterHtml(m)}
      <div class="t"><b>${esc(m.title)}</b><small>${sub}</small>${chips ? `<div class="rs">${chips}</div>` : ''}</div>
      <button class="myrate ${mine ? '' : m.unseen[me && me.id] ? 'unseen' : 'empty'}" data-rate="${esc(m.id)}" aria-label="${mine ? 'Deine Bewertung ändern' : 'Bewerten'}" ${mine ? `style="color:${rateColor(mine)}"` : ''}>${mine ? fmt1(mine) : m.unseen[me && me.id] ? 'nicht<br>gesehen' : ''}</button></div>`;
  }).join('') + '</div>' : '<div class="empty"><h3>Noch keine Filme eingetragen</h3></div>';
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
      <div class="kpi"><span class="k">Durchschnitt</span><b style="color:${a ? rateColor(a) : 'var(--mut)'}">${a ? fmt1(a) : '–'}</b><small>${vals.length ? `${vals.length} von ${members.length - Object.keys(m.unseen).length} bewertet` : 'noch keine Bewertung'}</small></div>
      <button class="kpi tap" data-rate="${esc(m.id)}"><span class="k">Deine Note</span><b ${mine ? `style="color:${rateColor(mine)}"` : 'class="none"'}>${mine ? fmt1(mine) : '–'}</b><small>${mine ? 'ändern' : m.unseen[me && me.id] ? 'nicht gesehen' : 'bewerten'}</small></button>
    </div>
    <button class="line" data-where="${esc(m.id)}"><span><b>${m.watched_at ? esc(dateDe(m.watched_at, true)) : 'Datum hinzufügen'}</b><span class="mut">${m.watched_where ? esc(m.watched_where) : 'Ort hinzufügen'}</span></span>${att.length ? `<span class="avs">${att.map(x => av(x)).join('')}</span>` : ''}<span class="chev">›</span></button>
    <h4 class="fh">Bewertungen</h4>
    <div class="bars">${rated.map(x => `<div class="bar">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"><i style="width:${r[x.id] * 10}%;--h:${hue(r[x.id])}"></i></span><span class="vl">${fmt1(r[x.id])}</span></div>`).join('')}
      ${open.map(x => `<div class="bar open">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"></span><span class="vl">${m.unseen[x.id] ? 'nicht gesehen' : 'offen'}</span></div>`).join('')}</div>`;
  }
  const cm = m.comments.map(c => { const who = memberOf(c.member_id); return `<div class="cm">${av(who)}<div class="cb"><div class="ch"><b>${esc(who.name)}</b><span>${esc(ago(c.created_at))}</span>${me && c.member_id === me.id ? `<button class="cx" data-delc="${esc(c.id)}" aria-label="Kommentar löschen">Löschen</button>` : ''}</div><p>${esc(c.body)}</p></div></div>`; }).join('');
  const prev = $('#cin'), keep = prev ? { v: prev.value, f: document.activeElement === prev } : null;
  el.innerHTML = `<button class="back" data-back>‹ Zurück</button>
    <div class="fhead">${posterHtml(m)}<div><h1>${esc(m.title)}</h1><div class="meta">${meta(m) || ''}</div></div></div>
    ${m.overview ? `<p class="fov">${esc(m.overview)}</p>` : ''}
    ${body}
    <h4 class="fh">Im Abo bei</h4>
    <div class="prov" id="prov">${providersHtml(det[m.id])}</div>
    <h4 class="fh">Kommentare${m.comments.length ? ` <span class="mut">${m.comments.length}</span>` : ''}</h4>
    <div class="cms">${cm || '<div class="mut" style="font-size:14px;padding:4px 0 8px">Noch keine Kommentare.</div>'}
      ${me ? `<form class="cform" id="cform">${av(me)}<input id="cin" placeholder="Kommentar schreiben…" maxlength="1000" autocomplete="off" aria-label="Kommentar"><button class="b1" aria-label="Senden">Senden</button></form>` : ''}</div>
    ${isPool ? '' : `<div class="facts"><div>Eingetragen von ${esc(byName(m))}</div></div>`}`;
  if (keep && $('#cin')) { $('#cin').value = keep.v; if (keep.f) $('#cin').focus(); }
  if (det[m.id] === undefined) getDetails(m).then(() => { if (filmId === m.id) renderFilm(); });
}

function render() { renderHeader(); renderHome(); renderWatched(); if (location.hash === '#profil') renderProfile(); if (location.hash === '#stats') renderStats(); if (filmId) renderFilm(); if (!$('#picker').hidden) renderPicker(); refreshSwiper(); }
function refreshSwiper() {
  if (!sw || sw.mode !== 'session' || $('#swiper').hidden || sw.i < sw.deck.length) return;
  if (!session || session.status !== 'swipe') { if (session && session.status === 'done') closeSwiper(); return; }
  const mine = new Set(myVotes(me.id).map(v => v.movie_id));
  const rest = deckMovies().filter(m => !mine.has(m.id));
  if (rest.length) { sw.deck = rest; sw.i = 0; sw.done0 = doneCount(me.id); }
  drawSwiper();
}

// ---------- Dein Geschmack ----------
// ---------- Filmreihen ----------
let series = (LS.get('fa_series', null) || {}).data || [];
const seriesName = n => String(n || '').replace(/\s*[-–]?\s*(Filmreihe|Collection|Reihe)$/i, '').trim();
async function loadSeries() {
  const ids = [...new Set(watched().filter(m => m.tmdb_id).map(m => m.tmdb_id))].sort((a, b) => a - b);
  if (!ids.length) return;
  const key = ids.join(','), c = LS.get('fa_series', null);
  if (c && c.key === key && Date.now() - c.at < 3 * 864e5) return;
  const { data, error } = await sb.functions.invoke('fa-series', { body: { ids } });
  if (error || !data || !data.results) return;
  series = data.results;
  LS.set('fa_series', { key, at: Date.now(), data: series });
  renderHome(); renderStats();
}
// Stand jeder Reihe: gesehen / erschienen, nächster fehlender Teil
function seriesState() {
  const seen = new Set(watched().filter(m => m.tmdb_id).map(m => m.tmdb_id));
  return series.map(c => {
    const out = c.parts.filter(p => p.released);
    const n = out.filter(p => seen.has(p.tmdb_id)).length;
    const nextI = out.findIndex(p => !seen.has(p.tmdb_id));
    const next = nextI >= 0 ? out[nextI] : null;
    const soon = c.parts.find(p => !p.released);
    return { id: c.id, name: seriesName(c.name), parts: out, n, total: out.length, next, nextNo: nextI + 1, soon };
  }).filter(x => x.n > 0 && x.total >= 2);
}

// ---------- Statistik ----------
let stF = {}, stX = null, stLoading = false, stTop = 'top', stGen = 'n';
const stDecade = m => m.year ? Math.floor(m.year / 10) * 10 : null;
async function loadStatsExtra() {
  if (stLoading || !me) return; stLoading = true;
  const [s, v] = await Promise.all([
    sb.from('fa_sessions').select('id,status,members,deck,result,created_at,host'),
    sb.from('fa_votes').select('session_id,member_id,movie_id,vote'),
  ]);
  stX = { sessions: s.data || [], votes: v.data || [] }; stLoading = false;
  renderStats();
}
function stFilmset() {
  const now = Date.now();
  return watched().filter(m => {
    if (stF.g && !(m.genre_ids || []).includes(Number(stF.g))) return false;
    if (stF.d && String(stDecade(m)) !== stF.d) return false;
    if (stF.o && (m.watched_where || '') !== stF.o) return false;
    if (stF.t) {
      if (!m.watched_at) return false;
      const t = new Date(m.watched_at + 'T12:00').getTime();
      if (stF.t === 'y' && new Date(t).getFullYear() !== new Date().getFullYear()) return false;
      if (stF.t === '90' && now - t > 90 * 864e5) return false;
      if (stF.t === '30' && now - t > 30 * 864e5) return false;
    }
    if (stF.a && !(m.attendees || []).includes(stF.a)) return false;
    return true;
  });
}
const stGroupAvg = m => avg(Object.values(m.ratings));
function renderStats() {
  const el = $('#stats'); if (!el || !me || !$('#s-stats').classList.contains('on')) return;
  const P = stF.p || '', who = P ? members.find(x => x.id === P) : null;
  const val = m => P ? m.ratings[P] : stGroupAvg(m);
  const W = stFilmset(), R = W.filter(m => typeof val(m) === 'number' && !Number.isNaN(val(m)));
  const all = watched();
  const opt = (k, v, label) => `<option value="${esc(v)}"${String(stF[k] || '') === String(v) ? ' selected' : ''}>${esc(label)}</option>`;
  const gIds = [...new Set(all.flatMap(m => m.genre_ids || []))].filter(g => GENRES[g]).sort((a, b) => GENRES[a].localeCompare(GENRES[b]));
  const decs = [...new Set(all.map(stDecade).filter(Boolean))].sort();
  const places = [...new Set(all.map(m => m.watched_where).filter(Boolean))].sort();
  const sel = (k, label, opts) => `<label class="sf${stF[k] ? ' on' : ''}"><span>${label}</span><select data-stf="${k}">${opts}</select></label>`;
  const active = Object.values(stF).some(Boolean);
  const filters = `<div class="sfs">
    ${sel('p', 'Wer', opt('p', '', 'Gruppe') + members.map(x => opt('p', x.id, x.name)).join(''))}
    ${sel('g', 'Genre', opt('g', '', 'Alle') + gIds.map(g => opt('g', g, GENRES[g])).join(''))}
    ${sel('d', 'Jahrzehnt', opt('d', '', 'Alle') + decs.map(d => opt('d', d, d + 'er')).join(''))}
    ${sel('t', 'Zeitraum', opt('t', '', 'Gesamt') + opt('t', 'y', 'Dieses Jahr') + opt('t', '90', 'Letzte 3 Monate') + opt('t', '30', 'Letzte 30 Tage'))}
    ${places.length ? sel('o', 'Ort', opt('o', '', 'Alle') + places.map(p => opt('o', p, p)).join('')) : ''}
    ${sel('a', 'Dabei', opt('a', '', 'Egal') + members.map(x => opt('a', x.id, x.name)).join(''))}
    ${active ? '<button class="sfx" data-streset>Zurücksetzen</button>' : ''}
  </div>`;
  const chip = who ? `<button class="stback" data-stclear>‹ Ganze Gruppe</button><div class="stwho">${av(who)}<b>${esc(who.name)}</b></div>` : '';
  if (!W.length) { el.innerHTML = chip + '<p class="mut pempty">Noch keine geschauten Filme.</p>'; return; }

  // Kennzahlen
  const mins = W.reduce((s, m) => s + (m.runtime || 0), 0);
  const nRatings = P ? R.length : W.reduce((s, m) => s + Object.keys(m.ratings).length, 0);
  const possible = P ? W.length : W.length * members.length;
  const ravg = avg(R.map(val));
  const kpi = (k, v, sub) => `<div class="sk"><small>${k}</small><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const kpis = `<div class="sks">
    ${kpi('Filme', W.length, W.length < all.length ? `von ${all.length}` : '')}
    ${kpi('Stunden', Math.round(mins / 60), mins ? `Ø ${Math.round(mins / W.filter(m => m.runtime).length)} Min.` : '')}
    ${kpi(P ? `Ø ${esc(who.name)}` : 'Ø Note', ravg == null ? '–' : fmt1(ravg), R.length ? `${R.length} ${R.length === 1 ? 'Film' : 'Filme'}` : '')}
    ${kpi('Bewertet', possible ? Math.round(nRatings / possible * 100) + ' %' : '–', `${nRatings} Noten`)}
  </div>`;

  // Notenverteilung (ganze Noten)
  const vals = P ? R.map(val) : W.flatMap(m => Object.values(m.ratings));
  const steps = Array.from({ length: 19 }, (_, i) => 1 + i / 2);
  const bins = steps.map(st => vals.filter(v => Math.min(10, Math.max(1, Math.round(v * 2) / 2)) === st).length);
  const bmax = Math.max(1, ...bins);
  const hist = vals.length ? `<h4 class="fh">Notenverteilung${P ? '' : ' · alle Einzelnoten'}</h4>
    <div class="hist">${bins.map((n, i) => `<div class="hb${steps[i] % 1 ? ' half' : ''}" title="Note ${fmt(steps[i])}: ${n}×"><span class="hn">${n || ''}</span><i style="height:${n ? Math.max(4, n / bmax * 100) : 0}%;--h:${hue(steps[i])}"></i><small>${steps[i] % 1 ? '&nbsp;' : steps[i]}</small></div>`).join('')}</div>` : '';

  // Top / Flop
  const sorted = R.slice().sort((a, b) => val(b) - val(a));
  const list = stTop === 'top' ? sorted.slice(0, 5) : sorted.slice(-5).reverse();
  const frow = (m, right, sub) => `<div class="srow" data-open="${esc(m.id)}">${posterHtml(m)}<div class="t"><b>${esc(m.title)}</b><small>${sub || [m.year, (m.genre_ids || []).slice(0, 2).map(g => GENRES[g]).filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</small></div>${right}</div>`;
  const score = v => `<span class="sv" style="color:${rateColor(v)}">${fmt1(v)}</span>`;
  const topflop = R.length >= 2 ? `<div class="sh"><h4 class="fh">${stTop === 'top' ? 'Am besten bewertet' : 'Am schlechtesten bewertet'}</h4>
      <div class="seg"><button data-sttop="top" class="${stTop === 'top' ? 'on' : ''}">Top</button><button data-sttop="flop" class="${stTop === 'flop' ? 'on' : ''}">Flop</button></div></div>
    <div class="slist">${list.map(m => frow(m, score(val(m)))).join('')}</div>` : '';

  // Streitfilme (größte Spannweite) – nur Gruppe
  let fights = '';
  if (!P) {
    const sp = W.map(m => { const e = Object.entries(m.ratings); if (e.length < 2) return null; e.sort((a, b) => b[1] - a[1]); return { m, hi: e[0], lo: e[e.length - 1], d: e[0][1] - e[e.length - 1][1] }; }).filter(x => x && x.d >= 2).sort((a, b) => b.d - a.d).slice(0, 4);
    if (sp.length) fights = `<h4 class="fh">Streitfilme</h4><div class="slist">${sp.map(x => frow(x.m, `<span class="sv">${fmt1(x.d)}</span>`, `${esc(nameOf(x.hi[0]))} ${fmt(x.hi[1])} · ${esc(nameOf(x.lo[0]))} ${fmt(x.lo[1])}`)).join('')}</div>`;
  }

  // Wir vs. TMDB
  const vs = R.filter(m => m.tmdb_rating).map(m => ({ m, d: val(m) - m.tmdb_rating })).sort((a, b) => b.d - a.d);
  const sign = d => (d > 0 ? '+' : '−') + fmt1(Math.abs(d));
  const vsTxt = vs.length >= 4 ? (() => {
    const up = vs.filter(x => x.d >= 0.5).slice(0, 3), dn = vs.filter(x => x.d <= -0.5).slice(-3).reverse();
    const mean = avg(vs.map(x => x.d));
    return `<h4 class="fh">${P ? esc(who.name) : 'Wir'} vs. TMDB · im Schnitt ${sign(mean)}</h4>
      <div class="slist">${up.map(x => frow(x.m, `<span class="sv up">${sign(x.d)}</span>`, `${fmt1(val(x.m))} statt ${fmt1(x.m.tmdb_rating)} bei TMDB`)).join('')}
      ${dn.map(x => frow(x.m, `<span class="sv dn">${sign(x.d)}</span>`, `${fmt1(val(x.m))} statt ${fmt1(x.m.tmdb_rating)} bei TMDB`)).join('')}</div>`;
  })() : '';

  // Genres
  const gstat = gIds.map(g => { const ms = W.filter(m => (m.genre_ids || []).includes(g)), rs = ms.filter(m => R.includes(m)).map(val); return { g, n: ms.length, a: avg(rs) }; }).filter(x => x.n);
  gstat.sort((a, b) => stGen === 'n' ? b.n - a.n || (b.a || 0) - (a.a || 0) : (b.a ?? -1) - (a.a ?? -1));
  const gmax = Math.max(1, ...gstat.map(x => x.n));
  const brow = (name, n, max, a, title) => `<div class="sbar" title="${esc(title)}"><span class="nm">${esc(name)}</span><span class="tr"><i style="width:${Math.max(3, n / max * 100)}%;${a != null ? `--h:${hue(a)}` : ''}" class="${a == null ? 'na' : ''}"></i></span><span class="vl">${n}<em>${a != null ? 'Ø ' + fmt1(a) : ''}</em></span></div>`;
  const genres = gstat.length > 1 && !stF.g ? `<div class="sh"><h4 class="fh">Genres</h4><div class="seg"><button data-stgen="n" class="${stGen === 'n' ? 'on' : ''}">Anzahl</button><button data-stgen="a" class="${stGen === 'a' ? 'on' : ''}">Note</button></div></div>
    <div class="sbars">${gstat.slice(0, 10).map(x => brow(GENRES[x.g], x.n, gmax, x.a, `${GENRES[x.g]}: ${x.n} Filme${x.a != null ? ', Ø ' + fmt1(x.a) : ''}`)).join('')}</div>` : '';

  // Jahrzehnte
  const dstat = decs.map(d => { const ms = W.filter(m => stDecade(m) === d); return { d, n: ms.length, a: avg(ms.filter(m => R.includes(m)).map(val)) }; }).filter(x => x.n);
  const dmax = Math.max(1, ...dstat.map(x => x.n));
  const decades = dstat.length > 1 ? `<h4 class="fh">Jahrzehnte</h4><div class="sbars">${dstat.map(x => brow(x.d + 'er', x.n, dmax, x.a, `${x.d}er: ${x.n} Filme`)).join('')}</div>` : '';

  // Personen
  let people = '';
  if (!P) {
    const ps = members.map(x => {
      const mine = W.filter(m => typeof m.ratings[x.id] === 'number');
      if (!mine.length) return { x, n: 0 };
      const others = mine.map(m => { const o = Object.entries(m.ratings).filter(([k]) => k !== x.id).map(e => e[1]); return o.length ? m.ratings[x.id] - avg(o) : null; }).filter(d => d != null);
      return { x, n: mine.length, a: avg(mine.map(m => m.ratings[x.id])), dev: avg(others), q: mine.length / W.length };
    }).sort((a, b) => (b.a ?? -1) - (a.a ?? -1));
    people = `<h4 class="fh">Personen</h4><div class="ptab">
      <div class="pth"><span></span><span></span><span>Ø</span><span>vs. Rest</span><span>Bewertet</span></div>
      ${ps.map(r => `<div class="pr2" data-stp="${esc(r.x.id)}" title="${esc(r.x.name)} filtern">${av(r.x)}<span class="nm">${esc(r.x.name)}</span>
        <span class="n" style="${r.a != null ? `color:${rateColor(r.a)}` : ''}">${r.a != null ? fmt1(r.a) : '–'}</span>
        <span class="n">${r.dev != null ? sign(r.dev) : '–'}</span>
        <span class="q"><span class="trk"><i style="width:${Math.round((r.q || 0) * 100)}%"></i></span><small>${r.n}/${W.length}</small></span></div>`).join('')}
    </div>
    <p class="mut snote">„vs. Rest“: wie viel höher oder niedriger jemand die gleichen Filme bewertet als die anderen. Tippen filtert auf die Person.</p>`;
  } else {
    // Person vs Gruppe: größte Abweichungen
    const dev = R.map(m => { const o = Object.entries(m.ratings).filter(([k]) => k !== P).map(e => e[1]); return o.length ? { m, d: m.ratings[P] - avg(o), o: avg(o) } : null; }).filter(Boolean).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 5);
    if (dev.length) people = `<h4 class="fh">Wo ${esc(who.name)} anders denkt als der Rest</h4><div class="slist">${dev.map(x => frow(x.m, `<span class="sv ${x.d > 0 ? 'up' : 'dn'}">${sign(x.d)}</span>`, `${fmt1(x.m.ratings[P])} statt Ø ${fmt1(x.o)}`)).join('')}</div>`;
  }

  // Orte
  const pc = {}; W.forEach(m => { if (m.watched_where) pc[m.watched_where] = (pc[m.watched_where] || 0) + 1; });
  const pl = Object.entries(pc).sort((a, b) => b[1] - a[1]);
  const pmax = Math.max(1, ...pl.map(x => x[1]));
  const placesH = pl.length && !stF.o ? `<h4 class="fh">Orte</h4><div class="sbars">${pl.slice(0, 6).map(([p, n]) => brow(p, n, pmax, null, `${p}: ${n}`)).join('')}</div>` : '';

  // Länge
  const rt = W.filter(m => m.runtime).sort((a, b) => b.runtime - a.runtime);
  const lenH = rt.length >= 3 ? `<h4 class="fh">Länge</h4><div class="slist">${frow(rt[0], `<span class="sv">${rt[0].runtime} Min.</span>`, 'Längster Film')}${frow(rt[rt.length - 1], `<span class="sv">${rt[rt.length - 1].runtime} Min.</span>`, 'Kürzester Film')}</div>` : '';

  // Filmabende (Sessions + Swipes)
  let nights = '';
  if (stX) {
    const done = stX.sessions.filter(s => s.status === 'done');
    const V = P ? stX.votes.filter(v => v.member_id === P) : stX.votes;
    const yes = V.filter(v => v.vote > 0).length;
    const sysWins = done.filter(s => { const m = movies.find(x => x.id === s.result); return m && !m.added_by; }).length;
    const vm = members.map(x => { const vv = stX.votes.filter(v => v.member_id === x.id); return { x, n: vv.length, y: vv.filter(v => v.vote > 0).length }; }).filter(r => r.n).sort((a, b) => b.y / b.n - a.y / a.n);
    nights = `<h4 class="fh">Filmabende</h4><div class="sks">
      ${kpi('Abende', done.length, '')}
      ${kpi('Swipes', V.length, P ? esc(who.name) : '')}
      ${kpi('Ja-Quote', V.length ? Math.round(yes / V.length * 100) + ' %' : '–', '')}
      ${kpi('Systemfilm gewonnen', done.length ? `${sysWins}/${done.length}` : '–', '')}
    </div>
    ${!P && vm.length > 1 ? `<div class="sbars" style="margin-top:16px">${vm.map(r => `<div class="sbar" title="${esc(r.x.name)}: ${r.y} von ${r.n} Ja"><span class="nm">${esc(r.x.name)}</span><span class="tr"><i class="na" style="width:${Math.max(3, r.y / r.n * 100)}%"></i></span><span class="vl">${Math.round(r.y / r.n * 100)} %<em>Ja</em></span></div>`).join('')}</div>` : ''}`;
  }

  const sst = seriesState().sort((a, b) => b.n / b.total - a.n / a.total || b.total - a.total);
  const seriesH = !P && sst.length ? `<h4 class="fh">Filmreihen</h4><div class="sbars">${sst.map(x => `<div class="sbar" title="${esc(x.name)}: ${x.n} von ${x.total}${x.next ? ' · als Nächstes ' + esc(x.next.title) : ''}"><span class="nm">${esc(x.name)}</span><span class="tr"><i class="${x.n >= x.total ? '' : 'na'}" style="width:${Math.max(3, x.n / x.total * 100)}%;${x.n >= x.total ? '--h:130' : ''}"></i></span><span class="vl">${x.n}/${x.total}<em>${x.n >= x.total ? 'komplett' : ''}</em></span></div>`).join('')}</div>` : '';
  el.innerHTML = chip + hist + topflop + fights + people + vsTxt + seriesH + genres + decades + placesH + lenH;
}

// ---------- Admin: Einladungen ----------
let invites = {}; // member_id -> frisch erstellter Code (nur in dieser Sitzung sichtbar)
const inviteUrl = (id, code) => `${location.origin}/?einladung=${id}.${code}`;
function adminHtml() {
  const rows = members.filter(m => m.id !== me.id).map(m => {
    const c = invites[m.id];
    return `<div class="inv"><div class="it">${av(m)}<div><b>${esc(m.name)}</b><small>${c ? `Code ${esc(c)}` : m.claimed ? 'Eingerichtet' : 'Einladung offen'}</small></div></div>
      ${c ? `<button class="b1 sm" data-invshare="${esc(m.id)}">Link teilen</button>` : `<button class="b2 sm" data-invnew="${esc(m.id)}">${m.claimed ? 'Zurücksetzen' : 'Neuer Link'}</button>`}</div>`;
  }).join('');
  return `<h4 class="fh" style="margin-top:36px">Einladungen</h4>
    <div class="invs">${rows}</div>
    <form id="f-inv" class="invadd"><input name="name" placeholder="Neue Person" maxlength="30" autocomplete="off" aria-label="Name der neuen Person"><button class="b2 sm">Einladen</button></form>
    <p class="mut invnote">Ein Link gilt einmal. „Zurücksetzen“ sperrt das alte Passwort, Bewertungen bleiben erhalten.</p>`;
}
async function invite(body) {
  const { data, error } = await sb.functions.invoke('fa-auth', { body: { action: 'invite', ...body } });
  if (error || !data || !data.ok) {
    let msg = 'Ging nicht.';
    try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch {}
    toast(msg); return null;
  }
  invites[data.member_id] = data.code;
  return data;
}
async function shareInvite(id) {
  const m = members.find(x => x.id === id), url = inviteUrl(id, invites[id]);
  const text = `Hier ist dein Zugang für unsere Filmabend-App, ${m ? m.name : ''}. Link öffnen und Passwort wählen:`;
  try { if (navigator.share) { await navigator.share({ title: 'Filmabend', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Link kopiert.'); } catch { prompt('Link kopieren:', url); }
}

function renderProfile() {
  const el = $('#profil'); if (!el || !me) return;
  const rated = watched().filter(m => typeof m.ratings[me.id] === 'number');
  const swipes = movies.filter(m => m.signals[me.id] === 'up' || m.signals[me.id] === 'down').length;
  const t = tasteStats(movies.concat(tasteMovies(me.id)), me.id);
  const gen = t.stats.filter(x => x.f.startsWith('g:') && x.n >= 2 && GENRES[x.f.slice(2)]);
  const likes = gen.filter(x => x.diff >= 0.4).sort((a, b) => b.diff - a.diff).slice(0, 5);
  const dislikes = gen.filter(x => x.diff <= -0.4).sort((a, b) => a.diff - b.diff).slice(0, 4);
  const best = pre => t.stats.filter(x => x.f.startsWith(pre) && x.n >= 2 && x.diff >= 0.3).sort((a, b) => b.diff - a.diff)[0];
  const dec = best('d:'), len = best('l:');
  const top = rated.slice().sort((a, b) => b.ratings[me.id] - a.ratings[me.id]).slice(0, 3);
  const enough = t.n >= 5;
  const sign = d => (d > 0 ? '+' : '−') + fmt1(Math.abs(d));
  const row = (x, neg) => { const pct = Math.min(100, Math.round(Math.abs(x.diff) / 2.5 * 100)); return `<div class="bar"><span class="nm">${esc(GENRES[x.f.slice(2)])}</span><span class="tr"><i style="width:${Math.max(6, pct)}%;--h:${neg ? 0 : 120}"></i></span><span class="vl">Ø ${fmt1(x.avg)} <em>${sign(x.diff)}</em></span></div>`; };
  const tr = toRate().length;
  const pf = prefs[me.id], quizN = tasteOf(me.id).length;
  const gl = ids => (ids || []).map(g => GENRES[g]).filter(Boolean).join(', ');
  const LEN = { kurz: 'Lieber unter 2 Stunden', lang: 'Gern auch lange Filme', egal: 'Länge egal' }, ERA = { neu: 'Lieber neuere Filme', klassiker: 'Gern auch Klassiker', egal: 'Alter egal' };
  const refine = `<button class="refine" data-refine>
      <span class="rt"><b>${pf ? 'Geschmacksprofil weiter verfeinern' : 'Geschmacksprofil verfeinern'}</b><span>${pf ? (quizN ? `${quizN} bekannte Filme bewertet · Angaben ändern oder mehr bewerten` : 'Angaben ändern oder bekannte Filme bewerten') : 'Ein paar Fragen und bekannte Filme bewerten · ca. 2 Minuten'}</span></span><span class="chev">›</span></button>
    ${pf ? `<div class="ptags pf">${pf.likes && pf.likes.length ? `<span>Gern: ${esc(gl(pf.likes))}</span>` : ''}${pf.dislikes && pf.dislikes.length ? `<span>Lieber nicht: ${esc(gl(pf.dislikes))}</span>` : ''}${pf.length ? `<span>${LEN[pf.length]}</span>` : ''}${pf.era ? `<span>${ERA[pf.era]}</span>` : ''}</div>` : ''}`;
  el.innerHTML = `<div class="phead">${av(me)}<div><h2>${esc(me.name)}</h2><div class="mut">${rated.length} ${rated.length === 1 ? 'Film' : 'Filme'} bewertet${t.mean != null ? ` · dein Schnitt ${fmt1(t.mean)}` : ''}</div></div></div>
    ${tr ? `<button class="b1 wide" data-ratemode>${tr} ${tr === 1 ? 'Film' : 'Filme'} bewerten</button>` : ''}
    ${!enough ? `<p class="mut pempty">Ab 5 Bewertungen siehst du hier, welche Genres du besser oder schlechter bewertest als im Schnitt.</p>` : `
      <p class="mut pexp">Verglichen mit deinem Schnitt von ${fmt1(t.mean)}: Wie bewertest du Filme eines Genres?</p>
      ${likes.length ? `<h4 class="fh">Bewertest du besser</h4><div class="bars pbars">${likes.map(x => row(x)).join('')}</div>` : ''}
      ${dislikes.length ? `<h4 class="fh">Bewertest du schlechter</h4><div class="bars pbars">${dislikes.map(x => row(x, true)).join('')}</div>` : ''}
      ${!likes.length && !dislikes.length ? '<p class="mut pempty">Noch keine klaren Vorlieben: Deine Noten liegen in allen Genres nah an deinem Schnitt.</p>' : ''}
      ${dec || len ? `<h4 class="fh">Außerdem über deinem Schnitt</h4><div class="ptags">${dec ? `<span>${dec.f.slice(2)}er-Filme · Ø ${fmt1(dec.avg)}</span>` : ''}${len ? `<span>${esc(LENS[len.f])} · Ø ${fmt1(len.avg)}</span>` : ''}</div>` : ''}
      ${top.length ? `<h4 class="fh">Deine Favoriten</h4><div class="ideas">${top.map(m => `<div class="idea" data-open="${esc(m.id)}" style="cursor:pointer">${posterHtml(m)}<b>${esc(m.title)}</b><small>${fmt1(m.ratings[me.id])}</small></div>`).join('')}</div>` : ''}`}
    ${me.admin ? adminHtml() : ''}
    <button class="b2 wide" data-logout style="margin-top:36px">Abmelden</button>`;
}


// ---------- Bewertungs-Sheet ----------
function openRate(id) {
  const m = movies.find(x => x.id === id); if (!m || !me) return;
  const cur = m.ratings[me.id];
  const s = $('#sheet');
  s.innerHTML = `<div class="box" role="dialog" aria-label="Bewerten"><div class="grab"></div>
    <h3>${esc(m.title)}</h3><div class="mut">Deine Bewertung</div>
    <div class="rv ${cur ? '' : 'empty'}" id="rv">${cur ? fmt1(cur) : '–'}</div>
    <div class="rl" id="rl">${cur ? LABEL(cur) : 'Regler ziehen'}</div>
    <input class="rng" id="rr" type="range" min="1" max="10" step="0.5" value="${cur || 5.5}" aria-label="Bewertung">
    <div class="ticks">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<span>${n}</span>`).join('')}</div>
    <div class="steps"><button data-step="-0.5" aria-label="Minus 0,5">− 0,5</button><button data-step="0.5" aria-label="Plus 0,5">+ 0,5</button></div>
    <div class="sbtn">${cur ? '<button class="b2" data-unrate>Entfernen</button>' : `<button class="b2" data-unseen>Nicht gesehen</button>`}<button class="b1" data-save ${cur ? '' : 'disabled style="opacity:.4"'}>Speichern</button></div></div>`;
  s.dataset.id = id; s.hidden = false;
  const rr = $('#rr'), show = () => {
    const v = Number(rr.value);
    $('#rv').textContent = fmt1(v); $('#rv').classList.remove('empty'); $('#rv').style.setProperty('--h', hue(v));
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
    <h3>${esc(m.title)}</h3><div class="mut">Wann und wo?</div>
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
  if (mode === 'mark') Object.assign(patch, { status: 'watched', attendees: session && session.result === id ? session.members : presentIds() });
  closeSheet();
  if (await w(sb.from('fa_movies').update(patch).eq('id', id)) && mode === 'mark') { skip = 0; toast('Als geschaut markiert.'); }
}
// v > 0: Note · 0: entfernen · -1: nicht gesehen
async function storeRating(id, v) {
  const m = movies.find(x => x.id === id);
  if (m) { delete m.ratings[me.id]; delete m.unseen[me.id]; if (v > 0) m.ratings[me.id] = v; if (v === -1) m.unseen[me.id] = true; }
  renderWatched(); renderHeader(); renderHome(); if (filmId) renderFilm();
  if (v > 0) return w(sb.from('fa_ratings').upsert({ movie_id: id, member_id: me.id, rating: v, seen: true, rated_at: new Date().toISOString() }));
  if (v === -1) return w(sb.from('fa_ratings').upsert({ movie_id: id, member_id: me.id, rating: null, seen: false, rated_at: new Date().toISOString() }));
  return w(sb.from('fa_ratings').delete().eq('movie_id', id).eq('member_id', me.id));
}
async function saveRating(v) { const id = $('#sheet').dataset.id; closeSheet(); await storeRating(id, v); }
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

// ---------- Eigene Vorschläge (max. 3 pro Person, jederzeit) ----------
const MAX_IDEAS = 3;
const myIdeas = () => me ? pool().filter(m => m.added_by === me.id).sort((a, b) => new Date(a.added_at) - new Date(b.added_at)) : [];
const lockedIdea = id => session && session.status === 'swipe' && session.deck.includes(id);
const ideasHtml = () => { const l = myIdeas(); return l.length ? `<div class="ideas">${l.map(m => `<div class="idea">${posterHtml(m)}${lockedIdea(m.id) ? '' : `<button class="x" data-delidea="${esc(m.id)}" aria-label="${esc(m.title)} entfernen">✕</button>`}<b>${esc(m.title)}</b><small>${esc(m.year || '')}</small></div>`).join('')}</div>` : ''; };
async function addIdea(x) {
  if (!me) return false;
  if (myIdeas().length >= MAX_IDEAS) { toast('Maximal 3 Vorschläge. Entferne erst einen.'); return false; }
  const dup = movies.find(a => same(a, x));
  if (dup && dup.status === 'watched') { toast('Den habt ihr schon geschaut.'); return true; }
  if (dup && dup.status === 'pool') { toast(dup.added_by === me.id ? 'Hast du schon vorgeschlagen.' : 'Ist schon vorgeschlagen.'); return true; }
  if (dup) {
    await w(sb.from('fa_movies').update({ status: 'pool', added_by: me.id, added_at: new Date().toISOString() }).eq('id', dup.id));
    await w(sb.from('fa_signals').upsert({ movie_id: dup.id, member_id: me.id, value: 'up' }));
    return true;
  }
  const { data, error } = await sb.from('fa_movies').insert({ ...movieRow(x), status: 'pool' }).select('*').single();
  if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
  const nm = { ...data, signals: { [me.id]: 'up' }, sigAt: {}, ratings: {}, unseen: {}, comments: [] };
  movies.push(nm); getDetails(nm);
  render();
  await w(sb.from('fa_signals').upsert({ movie_id: data.id, member_id: me.id, value: 'up' }));
  return true;
}
setupSearch($('#sr-sess'), addIdea);
setupSearch($('#sr-idea'), addIdea);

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
    const nm = { ...movieRow(x), id, status: 'watched', signals: {}, sigAt: {}, ratings: {}, unseen: {}, comments: [], added_at: new Date().toISOString() };
    movies.push(nm); getDetails(nm);
  }
  reload();
  openRate(id);
  return true;
});


// ---------- Filmabend-Sitzung ----------
const ACTIVE = () => session && (session.status === 'lobby' || session.status === 'swipe');
const inSession = () => !!(me && session && (session.members || []).includes(me.id));
const deckMovies = () => (session ? session.deck : []).map(id => movies.find(m => m.id === id)).filter(Boolean);
const myVotes = id => votes.filter(v => v.member_id === id);
const doneCount = id => { const ids = new Set(session ? session.deck : []); return myVotes(id).filter(v => ids.has(v.movie_id)).length; };
const isDone = id => session && session.deck.length > 0 && doneCount(id) >= session.deck.length;

async function autoJoin() {
  if (!me || !session || session.status !== 'lobby' || inSession() || joining) return;
  joining = true;
  await sb.rpc('fa_join', { p_session: session.id, p_member: me.id });
  joining = false; reload();
}

async function startSession() {
  if (!me) return;
  if (ACTIVE()) { toast('Es läuft schon ein Filmabend.'); return; }
  const ids = [...new Set([me.id, ...members.filter(m => online.has(m.id)).map(m => m.id)])];
  const { error } = await sb.from('fa_sessions').insert({ host: me.id, members: ids });
  if (error) { toast('Starten ging nicht: ' + error.message); return; }
  LS.set('fa_dismiss', null);
  reload();
}

// Systemvorschläge holen (TMDB-Empfehlungen zu euren besten Filmen) und als "suggested" speichern
// ---------- Vorschlagssystem ----------
const avgOf = (m, ids) => { const r = ids.map(p => m.ratings[p]).filter(x => typeof x === 'number'); return { a: avg(r), n: r.length }; };
const cooldown = (m, P) => P.some(p => m.signals[p] === 'down' && Date.now() - new Date(m.sigAt[p] || 0).getTime() < 30 * 864e5);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function buildSeeds(P) {
  const W = watched().filter(m => m.tmdb_id);
  const need = Math.min(2, P.length);
  const grp = W.map(m => ({ m, ...avgOf(m, P) })).filter(x => x.n >= need).sort((a, b) => b.a - a.a).slice(0, 8).map(x => x.m);
  const per = P.flatMap(p => W.filter(m => typeof m.ratings[p] === 'number').sort((a, b) => b.ratings[p] - a.ratings[p]).slice(0, 2));
  const lb = P.flatMap(p => tasteOf(p).filter(t => t.rating >= 8).sort((a, b) => b.rating - a.rating).slice(0, 2));
  let seeds = [...new Map([...grp, ...per, ...lb].map(m => [m.tmdb_id, m])).values()];
  if (seeds.length < 4) seeds = [...seeds, ...shuffle(W.filter(m => !seeds.includes(m))).slice(0, 8 - seeds.length)];
  const franchise = W.filter(m => { const x = avgOf(m, P); return x.n ? x.a >= 7 : true; }).map(m => m.tmdb_id);
  return { seeds: seeds.map(m => ({ tmdb_id: m.tmdb_id, title: m.title })), franchise };
}

// Stellt den Stapel zusammen: Lobby-Vorschläge + übrige Pool-Filme + Systemvorschläge (60 % beste, 25 % andere Genres, 15 % Überraschung)
async function buildDeck(P) {
  const profs = Object.fromEntries(P.map(p => [p, profFor(p)]));
  const fresh = pool().filter(m => P.includes(m.added_by));
  const poolLeft = pool().filter(m => !fresh.includes(m) && !cooldown(m, P))
    .map(m => ({ m, s: groupScore(m, P, profs) })).sort((a, b) => b.s - a.s).slice(0, 4).map(x => x.m);
  const { seeds, franchise } = buildSeeds(P);
  const genres = topGenres(P, profs, watched());
  const exclude = movies.filter(m => m.tmdb_id).map(m => m.tmdb_id);
  const watchedIds = watched().filter(m => m.tmdb_id).map(m => m.tmdb_id);
  const { data } = await sb.functions.invoke('fa-search', { body: { action: 'candidates', seeds, franchise, genres, exclude, watched: watchedIds } });
  const known = new Map(movies.filter(m => m.tmdb_id).map(m => [m.tmdb_id, m]));
  const cands = [];
  for (const c of ((data && data.results) || [])) {
    const k = known.get(c.tmdb_id);
    if (!k) cands.push({ ...c, signals: {}, ratings: {}, isNew: true });
    else if (k.status === 'suggested' && !cooldown(k, P)) cands.push(Object.assign(k, { source: c.source, hits: c.hits }));
  }
  // nächster Teil aus Reihen, die ihr angefangen habt
  for (const x of seriesState()) {
    if (!x.next || cands.some(c => c.tmdb_id === x.next.tmdb_id)) continue;
    const k = known.get(x.next.tmdb_id);
    const reason = `Nächster Teil: ${x.name} (${x.n} von ${x.total} gesehen)`;
    if (!k) cands.push({ ...x.next, genre: GENRES[(x.next.genre_ids || [])[0]] || null, reason, source: 'franchise', hits: 1, signals: {}, ratings: {}, isNew: true });
    else if (k.status === 'suggested' && !cooldown(k, P)) cands.push(Object.assign(k, { source: 'franchise', hits: 1 }));
  }
  const oldSug = movies.filter(m => m.status === 'suggested' && !cooldown(m, P) && !P.some(p => m.signals[p]) && !cands.includes(m));
  const seenBy = tid => P.filter(p => taste.some(t => t.member_id === p && t.tmdb_id === tid)).length;
  const all = [...cands, ...oldSug].map(m => ({ m, s: groupScore(m, P, profs) + (m.source === 'franchise' ? 0.6 : 0) + (m.hits > 1 ? 0.2 * (m.hits - 1) : 0) - (m.tmdb_id ? 0.6 * seenBy(m.tmdb_id) / P.length : 0) }))
    .sort((a, b) => b.s - a.s);
  const nSys = Math.max(6, Math.min(12, 18 - fresh.length - poolLeft.length));
  const pick = [], g0 = m => (m.genre_ids || [])[0];
  const take = x => { pick.push(x.m); all.splice(all.indexOf(x), 1); };
  for (const x of all.slice(0, Math.ceil(nSys * 0.6))) take(x);
  const used = new Set(pick.map(g0));
  for (const x of all.slice()) { if (pick.length >= Math.ceil(nSys * 0.85)) break; if (!used.has(g0(x.m))) { used.add(g0(x.m)); take(x); } }
  for (const x of shuffle(all.slice(0, 40))) { if (pick.length >= nSys) break; take(x); }
  // neue Vorschläge speichern
  const news = pick.filter(m => m.isNew);
  let ids = {};
  if (news.length) {
    const rows = news.map(r => ({ title: String(r.title).slice(0, 120), year: r.year || null, genre: r.genre || null, genre_ids: r.genre_ids || [], tmdb_rating: r.tmdb_rating || null, poster: safeUrl(r.poster), overview: r.overview ? String(r.overview).slice(0, 1000) : null, ext_id: r.ext_id, tmdb_id: r.tmdb_id, status: 'suggested', added_by: null, reason: String(r.reason || '').slice(0, 200) }));
    const ins = await sb.from('fa_movies').insert(rows).select('*');
    if (!ins.error) for (const x of ins.data) {
      ids[x.tmdb_id] = x.id;
      movies.push({ ...x, tmdb_rating: x.tmdb_rating == null ? null : Number(x.tmdb_rating), signals: {}, sigAt: {}, ratings: {}, unseen: {}, comments: [] });
    }
  }
  const sys = pick.map(m => m.isNew ? ids[m.tmdb_id] : m.id).filter(Boolean);
  const own = shuffle([...fresh, ...poolLeft].map(m => m.id));
  const deck = [];
  while ((sys.length || own.length) && deck.length < 18) {
    if (sys.length) deck.push(sys.shift());
    if (own.length) deck.push(own.shift());
    if (sys.length) deck.push(sys.shift());
  }
  return [...new Set(deck)];
}

async function startSwipe(btn) {
  if (!session || session.status !== 'lobby') return;
  if (!(session.members || []).every(id => (session.ready || []).includes(id))) { toast('Noch nicht alle bereit.'); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Filme werden zusammengestellt…'; }
  const deck = await buildDeck(session.members);
  if (!deck.length) { toast('Keine Filme zum Swipen.'); if (btn) { btn.disabled = false; btn.textContent = 'Swipen starten'; } return; }
  const { error } = await sb.from('fa_sessions').update({ status: 'swipe', deck }).eq('id', session.id).eq('status', 'lobby');
  if (error) { toast('Ging nicht: ' + error.message); return; }
  session.status = 'swipe'; session.deck = deck;
  reload();
  openSwiper('session');
}

function sessionResults() {
  const P = session.members;
  const profs = Object.fromEntries(P.map(p => [p, profFor(p)]));
  return deckMovies().map(m => {
    const vs = votes.filter(v => v.movie_id === m.id && P.includes(v.member_id));
    const yes = vs.filter(v => v.vote === 1).length, no = vs.filter(v => v.vote === -1).length;
    return { m, yes, no, score: yes * 2 - no * 2.5 + (m.added_by ? 0 : 0.3) + groupScore(m, P, profs) * 0.01 };
  }).sort((a, b) => b.score - a.score || b.yes - a.yes);
}
async function finishSession() {
  if (!session || session.status !== 'swipe') return;
  const r = sessionResults();
  await sb.from('fa_sessions').update({ status: 'done', result: r[0] ? r[0].m.id : null, finished_at: new Date().toISOString() }).eq('id', session.id).eq('status', 'swipe');
  reload();
}
function maybeFinish() {
  if (session && session.status === 'swipe' && session.members.length && session.members.every(isDone)) finishSession();
}

function renderSession() {
  const box = $('#sess'), none = $('#nosess');
  const dismissed = session && LS.get('fa_dismiss', null) === session.id;
  const show = session && (ACTIVE() || (session.status === 'done' && !dismissed));
  box.hidden = !show; none.hidden = !!show;
  if (!(show && session.status === 'lobby')) $('#sr-sess').hidden = true;
  if (!show) return;
  const host = session.host ? nameOf(session.host) : '–';
  const mem = (session.members || []).map(memberOf).filter(x => x.id);
  const head = (title, sub, right = '') => `<div class="sh"><div><div class="live"><i></i>${title}</div><small>${sub}</small></div>${right}</div>`;

  if (session.status === 'lobby') {
    const n = myIdeas().length;
    const others = pool().filter(m => (session.members || []).includes(m.added_by) && (!me || m.added_by !== me.id)).length;
    const ready = session.ready || [], amReady = inSession() && ready.includes(me.id);
    const waiting = mem.filter(x => !ready.includes(x.id));
    $('#sr-sess').hidden = !inSession() || n >= MAX_IDEAS || amReady;
    $('#sess-head').innerHTML = head('Filmabend läuft', `Gestartet von ${esc(host)} · ${esc(ago(session.created_at))}`, '<button class="b2 sm" data-endsess>Beenden</button>')
      + `<div class="label">Dabei · ${mem.length}</div><div class="crew">${mem.map(x => `<span class="mate ${ready.includes(x.id) ? 'rdy' : ''}">${av(x, '', online.has(x.id) ? '<i class="on"></i>' : '')}${esc(x.name)}${ready.includes(x.id) ? '<svg class="ck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : ''}</span>`).join('')}
        ${me && !inSession() ? '<button class="b1 sm" data-joinsess>Mitmachen</button>' : ''}</div>
        ${inSession() ? `<div class="label">Deine Vorschläge · ${n}/${MAX_IDEAS}</div>${amReady ? ideasHtml().replace(/<button[^>]*data-delidea[^>]*>.*?<\/button>/gs, '') : ideasHtml()}` : ''}`;
    $('#sess-body').innerHTML = `${others ? `<p class="hint">+ ${others} von anderen</p>` : ''}
      ${!inSession() ? '' : !amReady ? '<button class="b1 wide" data-ready="1">Bereit</button>'
        : waiting.length ? `<button class="b1 wide" disabled>Warte auf ${esc(waiting.map(x => x.name).join(', '))}</button><button class="b2 wide unready" data-ready="0">Doch noch was ändern</button>`
        : '<button class="b1 wide" data-startswipe>Swipen starten</button>'}`;
    return;
  }
  if (session.status === 'swipe') {
    const n = session.deck.length;
    const allDone = mem.every(x => isDone(x.id));
    $('#sess-head').innerHTML = head('Es wird geswipt', `${n} Filme · gestartet von ${esc(host)}`, '<button class="b2 sm" data-endsess>Beenden</button>');
    $('#sess-body').innerHTML = `<div class="prog">${mem.map(x => { const d = doneCount(x.id); return `<div class="pr">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"><i style="width:${n ? d / n * 100 : 0}%"></i></span><span class="vl">${d >= n ? 'fertig' : d + '/' + n}</span></div>`; }).join('')}</div>
      <div class="acts">
        ${me && !inSession() ? '<button class="b1" data-joinsess>Mitmachen</button>' : ''}
        ${inSession() && !isDone(me.id) ? `<button class="b1" data-swipe="session">${doneCount(me.id) ? 'Weiter swipen' : 'Jetzt swipen'}</button>` : ''}
        <button class="b2" data-finish>Ergebnis zeigen</button>
      </div>`;
    return;
  }
  // Ergebnis
  const r = sessionResults(), win = movies.find(m => m.id === session.result) || (r[0] && r[0].m);
  if (!win) { $('#sess-head').innerHTML = head('Filmabend beendet', 'Kein Ergebnis', '<button class="b2 sm" data-dismiss>Schließen</button>'); $('#sess-body').innerHTML = ''; return; }
  const wr = r.find(x => x.m.id === win.id) || { yes: 0, no: 0 };
  const watchedNow = win.status === 'watched';
  if (det[win.id] === undefined) getDetails(win).then(d => { if (d) renderSession(); });
  $('#sess-head').innerHTML = head('Euer Film für heute', `${mem.length} Personen haben geswipt`, '<button class="b2 sm" data-dismiss>Schließen</button>');
  $('#sess-body').innerHTML = `<div class="win" data-open="${esc(win.id)}">${posterHtml(win)}<div class="info">
      <h3>${esc(win.title)}</h3><div class="meta">${meta(win)}</div>
      <div class="votes"><span class="v up">${wr.yes}× Ja</span>${wr.no ? `<span class="hv">${wr.no}× Nein</span>` : ''}${win.added_by ? '' : '<span class="hv">Systemvorschlag</span>'}</div>
      ${streamLine(det[win.id]) ? `<div class="stream">${esc(streamLine(det[win.id]))}</div>` : ''}
      <div class="acts">${watchedNow ? `<button class="b1" data-rate="${esc(win.id)}">Bewerten</button>` : `<button class="b1" data-watch="${esc(win.id)}">Als geschaut markieren</button>`}</div>
    </div></div>
    ${r.length > 1 ? `<div class="label" style="margin-top:22px">Weitere Ergebnisse</div><div class="ranks">${r.filter(x => x.m.id !== win.id).slice(0, 4).map(x =>
      `<div class="rk">${posterHtml(x.m)}<div class="t"><b>${esc(x.m.title)}</b><small>${x.yes}× Ja${x.no ? ` · ${x.no}× Nein` : ''}</small></div>${watchedNow ? '' : `<button class="b2 sm" data-pickres="${esc(x.m.id)}">Stattdessen</button>`}</div>`).join('')}</div>` : ''}`;
}

// ---------- Geschmacksprofil verfeinern ----------
const RF_GENRES = [28, 12, 35, 18, 27, 878, 53, 80, 14, 10749, 9648, 16, 99, 10752, 36, 37];
function openRefine() {
  if (!me) return;
  const p = prefs[me.id] || {};
  rf = { step: 0, likes: new Set(p.likes || []), dislikes: new Set(p.dislikes || []), length: p.length || null, era: p.era || null, films: null, i: 0, done: 0 };
  $('#swiper').hidden = false; $('#swiper').classList.add('ratemode', 'refining'); document.body.style.overflow = 'hidden';
  $('#sw-btns').hidden = true; $('#sw-undo').hidden = true;
  drawRefine();
}
function drawRefine() {
  const st = $('#sw-stack'), r = $('#sw-rate');
  const steps = ['likes', 'dislikes', 'length', 'era', 'films'];
  const k = steps[rf.step];
  $('#swiper').classList.toggle('refining', k !== 'films');
  $('#sw-count').textContent = k === 'films' ? (rf.films && rf.films[rf.i] ? `Film ${rf.i + 1} / ${rf.films.length}` : '') : `${rf.step + 1} / 5`;
  r.hidden = true;
  const chips = (sel, skip) => `<div class="rfchips">${RF_GENRES.filter(g => !skip || !skip.has(g)).map(g => `<button data-rfg="${g}" aria-pressed="${sel.has(g)}">${esc(GENRES[g])}</button>`).join('')}</div>`;
  const opts = (key, list) => `<div class="rfopts">${list.map(([v, l]) => `<button data-rfo="${key}:${v}" aria-pressed="${rf[key] === v}">${l}</button>`).join('')}</div>`;
  if (k === 'likes') st.innerHTML = `<div class="rf"><h2>Was schaust du gern?</h2><p>Wähle so viele, wie du willst.</p>${chips(rf.likes)}<button class="b1 wide" data-rfnext>Weiter</button></div>`;
  else if (k === 'dislikes') st.innerHTML = `<div class="rf"><h2>Und was gar nicht?</h2><p>Diese Genres schlägt das System seltener vor.</p>${chips(rf.dislikes, rf.likes)}<button class="b1 wide" data-rfnext>Weiter</button></div>`;
  else if (k === 'length') st.innerHTML = `<div class="rf"><h2>Wie lang darf ein Film sein?</h2>${opts('length', [['kurz', 'Lieber unter 2 Stunden'], ['egal', 'Egal'], ['lang', 'Gern auch über 2½ Stunden']])}</div>`;
  else if (k === 'era') st.innerHTML = `<div class="rf"><h2>Wie stehst du zu älteren Filmen?</h2>${opts('era', [['neu', 'Lieber neuere Filme'], ['egal', 'Egal'], ['klassiker', 'Gern auch Klassiker']])}</div>`;
  else if (!rf.films) { st.innerHTML = '<div class="rf"><h2>Kennst du diese Filme?</h2><p>Einen Moment…</p></div>'; loadRefineFilms(); }
  else {
    const m = rf.films[rf.i];
    if (!m) { st.innerHTML = `<div class="swend"><h2>Danke</h2><p>Dein Profil ist verfeinert${rf.done ? ` · ${rf.done} ${rf.done === 1 ? 'Film' : 'Filme'} bewertet` : ''}.</p><button class="b1 wide" data-swclose>Fertig</button></div>`; return; }
    const bp = bigPoster(m.poster);
    st.innerHTML = `<div class="scard top still" ${bp ? `style="background-image:url(&quot;${esc(bp)}&quot;)"` : ''}>${bp ? '' : `<div class="ph sph" style="--c:${colorOf(m.title)}">${esc(m.title)}</div>`}<div class="shade"></div>
      <div class="info"><span class="tag">Kennst du den?</span><h2>${esc(m.title)}</h2><div class="meta">${[m.year, (m.genre_ids || []).slice(0, 2).map(g => GENRES[g]).filter(Boolean).join(', ')].filter(Boolean).map(esc).join(' · ')}</div></div></div>`;
    r.hidden = false;
    r.innerHTML = `<div class="rmv" id="rmv">–</div><div class="rml" id="rml">Wie fandest du ihn?</div>
      <input class="rng" id="rmr" type="range" min="1" max="10" step="0.5" value="5.5" aria-label="Bewertung">
      <div class="rmb"><button class="b2" data-rfskip>Nicht gesehen</button><button class="b1" data-rfsave disabled style="opacity:.4">Speichern</button></div>
      <button class="rmskip" data-swclose>Fertig</button>`;
    const rr = $('#rmr');
    rr.addEventListener('input', () => { const v = Number(rr.value); $('#rmv').textContent = fmt1(v); $('#rmv').style.color = rateColor(v); $('#rml').textContent = LABEL(v); const b = r.querySelector('[data-rfsave]'); b.disabled = false; b.style.opacity = ''; });
  }
}
async function saveRefinePrefs() {
  const row = { member_id: me.id, likes: [...rf.likes], dislikes: [...rf.dislikes].filter(g => !rf.likes.has(g)), length: rf.length, era: rf.era, updated_at: new Date().toISOString() };
  prefs[me.id] = row;
  const { error } = await sb.from('fa_prefs').upsert(row);
  if (error) toast('Speichern ging nicht: ' + error.message);
}
async function loadRefineFilms() {
  const exclude = [...movies.filter(m => m.tmdb_id).map(m => m.tmdb_id), ...tasteOf(me.id).map(t => t.tmdb_id)];
  const { data, error } = await sb.functions.invoke('fa-search', { body: { action: 'calibration', exclude } });
  if (!rf) return;
  rf.films = error || !data || !data.results ? [] : data.results.slice(0, 15);
  if (!rf.films.length) toast('Filme konnten nicht geladen werden.');
  drawRefine();
}
async function rfRate(v) {
  const m = rf.films[rf.i]; if (!m) return;
  rf.i++; drawRefine();
  if (v) {
    rf.done++;
    const row = { member_id: me.id, tmdb_id: m.tmdb_id, title: String(m.title).slice(0, 200), year: m.year, rating: v, genre_ids: m.genre_ids || [], source: 'quiz' };
    taste = taste.filter(t => !(t.member_id === me.id && t.tmdb_id === m.tmdb_id)).concat({ ...row });
    const { error } = await sb.from('fa_taste').upsert(row, { onConflict: 'member_id,tmdb_id' });
    if (error) toast('Speichern ging nicht: ' + error.message);
  }
}

// ---------- Schnell bewerten ----------
let rm = null;
function openRateMode() {
  if (!me) return;
  rm = { list: toRate(), i: 0, done: 0 };
  if (!rm.list.length) { toast('Alles bewertet.'); return; }
  $('#swiper').hidden = false; $('#swiper').classList.add('ratemode'); document.body.style.overflow = 'hidden';
  $('#sw-btns').hidden = true;
  drawRate();
}
function drawRate() {
  const m = rm.list[rm.i], st = $('#sw-stack');
  if (!m) {
    $('#sw-count').textContent = '';
    st.innerHTML = `<div class="swend"><h2>Danke</h2><p>${rm.done} ${rm.done === 1 ? 'Film' : 'Filme'} bewertet.</p><button class="b1 wide" data-swclose>Fertig</button></div>`;
    $('#sw-rate').hidden = true; return;
  }
  $('#sw-count').textContent = `${rm.i + 1} / ${rm.list.length}`;
  const bp = bigPoster(m.poster);
  st.innerHTML = `<div class="scard top still" ${bp ? `style="background-image:url(&quot;${esc(bp)}&quot;)"` : ''}>${bp ? '' : `<div class="ph sph" style="--c:${colorOf(m.title)}">${esc(m.title)}</div>`}<div class="shade"></div>
    <div class="info"><h2>${esc(m.title)}</h2><div class="meta">${meta(m)}</div></div></div>`;
  const r = $('#sw-rate'); r.hidden = false;
  r.innerHTML = `<div class="rmv" id="rmv">–</div><div class="rml" id="rml">Regler ziehen</div>
    <input class="rng" id="rmr" type="range" min="1" max="10" step="0.5" value="5.5" aria-label="Bewertung">
    <div class="rmb"><button class="b2" data-rmunseen>Nicht gesehen</button><button class="b1" data-rmsave disabled style="opacity:.4">Speichern</button></div>
    <button class="rmskip" data-rmskip>Später</button>`;
  const rr = $('#rmr');
  rr.addEventListener('input', () => { const v = Number(rr.value); $('#rmv').textContent = fmt1(v); $('#rmv').style.color = rateColor(v); $('#rml').textContent = LABEL(v); const b = r.querySelector('[data-rmsave]'); b.disabled = false; b.style.opacity = ''; });
}
function rmNext() { rm.i++; drawRate(); }
function rmSave(v) { const m = rm.list[rm.i]; if (!m) return; storeRating(m.id, v); if (v > 0) rm.done++; rmNext(); }

// ---------- Swipen ----------
let sw = null;
const bigPoster = u => safeUrl(u) ? u.replace('/w342/', '/w780/') : null;

async function openSwiper(mode) {
  if (!me) return;
  let deck;
  if (mode === 'session') {
    if (!session || session.status !== 'swipe') return;
    if (session.deck.some(id => !movies.find(m => m.id === id))) await load();
    const mine = new Set(myVotes(me.id).map(v => v.movie_id));
    deck = deckMovies().filter(m => !mine.has(m.id));
  } else return;
  sw = { mode, hist: [], deck, i: 0, total: mode === 'session' ? session.deck.length : deck.length, done0: mode === 'session' ? doneCount(me.id) : 0 };
  $('#swiper').hidden = false;
  document.body.style.overflow = 'hidden';
  drawSwiper();
}
function closeSwiper() { clearTimeout(lockT); clearInterval(lockTick); $('#sw-btns').classList.remove('locked'); closeSwiper0(); }
function closeSwiper0() { $('#swiper').hidden = true; $('#swiper').classList.remove('ratemode', 'refining'); rf = null; $('#sw-rate').hidden = true; document.body.style.overflow = ''; sw = null; rm = null; render(); }

const cardMeta = m => { const d = det[m.id]; const g = d && d.genres && d.genres.length ? d.genres.slice(0, 3).join(', ') : m.genre; return [m.year, g, dur(m.runtime || (d && d.runtime))].filter(Boolean).map(esc).join(' · '); };
function cardHtml(m, cls) {
  const tag = m.added_by ? 'Vorschlag aus der Gruppe' : esc(m.reason || 'Systemvorschlag');
  const bp = bigPoster(m.poster);
  return `<div class="scard ${cls}" data-id="${esc(m.id)}" ${bp ? `style="background-image:url(&quot;${esc(bp)}&quot;)"` : `style="--c:${colorOf(m.title)}"`}>
    ${bp ? '' : `<div class="ph sph">${esc(m.title)}</div>`}
    <div class="shade"></div>
    <div class="stamp yes">Ja</div><div class="stamp no">Nein</div><div class="stamp skip">Überspringen</div>
    <div class="info"><span class="tag ${m.added_by ? '' : 'sys'}">${m.added_by ? '' : 'System · '}${tag}</span>
      <h2>${esc(m.title)}</h2><div class="meta" data-meta>${cardMeta(m)}</div>
      <p class="${(m.overview || '').length > 420 ? 'long' : ''}" data-ov>${esc(m.overview || '')}</p></div></div>`;
}
function drawSwiper() {
  if (!sw) return;
  $('#sw-undo').hidden = !sw.hist.length;
  const cur = sw.deck[sw.i], nxt = sw.deck[sw.i + 1];
  const pos = sw.mode === 'session' ? doneCount(me.id) : sw.i;
  $('#sw-count').textContent = cur ? `${Math.min(pos + 1, sw.total)} / ${sw.total}` : '';
  const st = $('#sw-stack');
  if (!cur) {
    let html;
    if (sw.mode === 'session') {
      const mem = session ? session.members.map(memberOf).filter(x => x.id) : [];
      html = `<div class="swend"><h2>Fertig</h2><p>Warte auf die anderen.</p>
        <div class="prog">${mem.map(x => { const d = doneCount(x.id), n = session.deck.length; return `<div class="pr">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"><i style="width:${n ? d / n * 100 : 0}%"></i></span><span class="vl">${d >= n ? 'fertig' : d + '/' + n}</span></div>`; }).join('')}</div>
        <button class="b1 wide" data-swclose>Zur Übersicht</button></div>`;
    } else {
      html = `<div class="swend"><h2>Alles durch</h2><button class="b2 wide" data-swclose>Schließen</button></div>`;
    }
    st.innerHTML = html; $('#sw-btns').hidden = true; return;
  }
  $('#sw-btns').hidden = false;
  if (sw.lockFor !== cur.id) {
    sw.lockFor = cur.id;
    sw.lockUntil = Date.now() + READ_MS;
  }
  lockUi();
  st.innerHTML = (nxt ? cardHtml(nxt, 'next') : '') + cardHtml(cur, 'top');
  bindDrag(st.querySelector('.scard.top'));
  for (const m of [cur, nxt]) if (m && det[m.id] === undefined) getDetails(m).then(d => {
    const c = st.querySelector(`.scard[data-id="${CSS.escape(m.id)}"]`); if (!c || !d) return;
    c.querySelector('[data-meta]').innerHTML = cardMeta(m);
    const ov = c.querySelector('[data-ov]'); if (!ov.textContent && d.overview) ov.textContent = d.overview;
  });
}
const READ_MS = 10000;
let lockT = null, lockTick = null;
function lockUi() {
  const b = $('#sw-btns'), left = sw ? sw.lockUntil - Date.now() : 0;
  clearTimeout(lockT); clearInterval(lockTick);
  if (left <= 0) { b.classList.remove('locked'); b.style.removeProperty('--left'); $('#sw-wait').textContent = ''; return; }
  b.classList.add('locked');
  const bar = $('#sw-lockbar');
  bar.style.animation = 'none'; void bar.offsetWidth;
  bar.style.animation = `swlock ${left}ms linear forwards`;
  const tick = () => { const s = Math.ceil((sw ? sw.lockUntil - Date.now() : 0) / 1000); $('#sw-wait').textContent = s > 0 ? `Erst lesen · ${s}` : ''; };
  tick(); lockTick = setInterval(tick, 250);
  lockT = setTimeout(() => { clearInterval(lockTick); lockUi(); }, left);
}
const isLocked = () => sw && sw.lockUntil && Date.now() < sw.lockUntil;
function bindDrag(card) {
  let sx = 0, sy = 0, dx = 0, dy = 0, drag = false;
  const st = c => card.querySelector('.stamp.' + c);
  card.addEventListener('pointerdown', e => { drag = true; sx = e.clientX; sy = e.clientY; dx = dy = 0; card.setPointerCapture(e.pointerId); card.style.transition = 'none'; });
  card.addEventListener('pointermove', e => {
    if (!drag) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    card.style.transform = `translate(${dx}px,${Math.min(dy, 40)}px) rotate(${dx / 20}deg)`;
    const vert = -dy > Math.abs(dx);
    st('yes').style.opacity = vert ? 0 : Math.max(0, dx / 110);
    st('no').style.opacity = vert ? 0 : Math.max(0, -dx / 110);
    st('skip').style.opacity = vert ? Math.max(0, -dy / 130) : 0;
  });
  const end = () => {
    if (!drag) return; drag = false; card.style.transition = '';
    if (isLocked() && (Math.abs(dx) > 110 || -dy > 120)) { nudgeLock(); card.style.transform = ''; card.querySelectorAll('.stamp').forEach(x => (x.style.opacity = 0)); return; }
    if (dx > 110) decide(1); else if (dx < -110) decide(-1); else if (-dy > 120 && -dy > Math.abs(dx)) decide(0);
    else { card.style.transform = ''; card.querySelectorAll('.stamp').forEach(x => (x.style.opacity = 0)); }
  };
  card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
}
let deciding = false;
async function decide(v) {
  if (!sw || deciding) return;
  const m = sw.deck[sw.i]; if (!m) return;
  if (isLocked()) { nudgeLock(); return; }
  deciding = true;
  const card = $('#sw-stack .scard.top');
  if (card) {
    card.querySelector('.stamp.' + (v === 1 ? 'yes' : v === -1 ? 'no' : 'skip')).style.opacity = 1;
    card.style.transition = 'transform .28s ease-in, opacity .28s';
    card.style.transform = v === 0 ? 'translateY(-120%)' : `translateX(${v * 140}%) rotate(${v * 18}deg)`;
    card.style.opacity = '0';
  }
  sw.hist.push({ m, v, sig: m.signals[me.id], status: m.status });
  setTimeout(() => { sw.i++; deciding = false; drawSwiper(); }, 260);
  // speichern
  if (v !== 0) {
    m.signals[me.id] = v === 1 ? 'up' : 'down';
    sb.from('fa_signals').upsert({ movie_id: m.id, member_id: me.id, value: v === 1 ? 'up' : 'down', updated_at: new Date().toISOString() }).then(() => {});
    if (v === 1 && m.status === 'suggested') { m.status = 'pool'; sb.from('fa_movies').update({ status: 'pool' }).eq('id', m.id).then(() => {}); }
  }
  if (sw.mode === 'session') {
    votes = votes.filter(x => !(x.movie_id === m.id && x.member_id === me.id)).concat({ movie_id: m.id, member_id: me.id, vote: v });
    const { error } = await sb.from('fa_votes').upsert({ session_id: session.id, movie_id: m.id, member_id: me.id, vote: v });
    if (error) toast('Speichern ging nicht: ' + error.message);
    maybeFinish();
  }
}
function nudgeLock() { const w = $('#sw-wait'); w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake'); }
async function undoSwipe() {
  if (!sw || deciding || !sw.hist.length) return;
  const h = sw.hist.pop(), m = h.m;
  sw.lockFor = m.id; sw.lockUntil = 0; // schon gelesen
  sw.i = Math.max(0, sw.i - 1);
  if (sw.deck[sw.i] !== m) { sw.deck.splice(sw.i, 0, m); }
  if (h.sig) m.signals[me.id] = h.sig; else delete m.signals[me.id];
  if (h.status !== m.status) m.status = h.status;
  if (sw.mode === 'session') votes = votes.filter(x => !(x.movie_id === m.id && x.member_id === me.id));
  drawSwiper();
  const ops = [];
  if (h.v !== 0) ops.push(h.sig ? sb.from('fa_signals').upsert({ movie_id: m.id, member_id: me.id, value: h.sig, updated_at: new Date().toISOString() }) : sb.from('fa_signals').delete().eq('movie_id', m.id).eq('member_id', me.id));
  if (h.status === 'suggested') ops.push(sb.from('fa_movies').update({ status: 'suggested' }).eq('id', m.id));
  if (sw.mode === 'session') ops.push(sb.from('fa_votes').delete().eq('session_id', session.id).eq('movie_id', m.id).eq('member_id', me.id));
  const res = await Promise.all(ops);
  if (res.some(r => r.error)) toast('Rückgängig ging nicht ganz.');
}
let wheelT = 0;
$('#swiper').addEventListener('wheel', e => { if (!sw || Date.now() - wheelT < 700) return; if (e.deltaY > 30) { wheelT = Date.now(); decide(0); } }, { passive: true });
document.addEventListener('keydown', e => {
  if (rm && !$('#swiper').hidden && e.key === 'Escape') { closeSwiper(); return; }
  if (!sw || $('#swiper').hidden) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undoSwipe(); return; }
  if (e.key === 'ArrowRight') decide(1); else if (e.key === 'ArrowLeft') decide(-1);
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); decide(0); } else if (e.key === 'Escape') closeSwiper();
});

// ---------- Aktionen ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button,a');
  if (!t) {
    const sp = e.target.closest('[data-stp]'); if (sp) { stF = { p: sp.dataset.stp }; renderStats(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const o = e.target.closest('[data-open]'); if (o) location.hash = 'film-' + o.dataset.open; return;
  }
  if (t.hasAttribute('data-back')) { location.hash = backTo || 'geschaut'; return; }
  if (t.id === 'me') { location.hash = 'profil'; return; }
  if (t.hasAttribute('data-logout')) { logout(); return; }
  if (t.dataset.sernext) {
    const x = seriesState().find(c => String(c.id) === t.dataset.sernext); if (!x || !x.next) return;
    t.disabled = true;
    if (await addIdea({ ...x.next, genre: GENRES[(x.next.genre_ids || [])[0]] || null })) toast(`${x.next.title} vorgeschlagen.`);
    renderHome(); return;
  }
  if (t.dataset.sttop) { stTop = t.dataset.sttop; renderStats(); return; }
  if (t.dataset.stgen) { stGen = t.dataset.stgen; renderStats(); return; }
  if (t.hasAttribute('data-stclear')) { stF = {}; renderStats(); return; }
  if (t.dataset.invshare) { shareInvite(t.dataset.invshare); return; }
  if (t.dataset.invnew) {
    const m = members.find(x => x.id === t.dataset.invnew);
    if (m && m.claimed && !t.classList.contains('sure')) { t.classList.add('sure'); t.textContent = 'Sicher?'; return; }
    t.disabled = true;
    if (await invite({ member_id: t.dataset.invnew })) { if (m) m.claimed = false; }
    renderProfile(); return;
  }
  if (t.hasAttribute('data-pickback')) { pickSel = null; renderPicker(); return; }
  if (t.hasAttribute('data-refine')) { openRefine(); return; }
  if (t.dataset.rfg && rf) { const g = Number(t.dataset.rfg), set = rf.step === 0 ? rf.likes : rf.dislikes; set.has(g) ? set.delete(g) : set.add(g); t.setAttribute('aria-pressed', String(set.has(g))); return; }
  if (t.hasAttribute('data-rfnext') && rf) { rf.step++; drawRefine(); return; }
  if (t.dataset.rfo && rf) { const [k, v] = t.dataset.rfo.split(':'); rf[k] = v; rf.step++; if (k === 'era') saveRefinePrefs(); drawRefine(); return; }
  if (t.hasAttribute('data-rfsave') && rf) { rfRate(Number($('#rmr').value)); return; }
  if (t.hasAttribute('data-rfskip') && rf) { rfRate(0); return; }
  if (t.dataset.join) { pickSel = t.dataset.join; renderPicker(); return; }
  if (t.dataset.go) { location.hash = t.dataset.go; return; }
  if (t.dataset.pres) {
    const id = t.dataset.pres; ovr[id] = !isPresent(id); saveOvr(); skip = 0; renderHome(); return;
  }
  if (t.id === 'next') { skip++; renderHome(); return; }
  if (t.dataset.skip) { skip = Number(t.dataset.skip); renderHome(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (!me) return;
  if (t.dataset.sig) {
    const m = movies.find(x => x.id === t.dataset.id);
    if (m) { m.signals[me.id] = t.dataset.sig; renderHome(); if (filmId) renderFilm(); }
    await w(sb.from('fa_signals').upsert({ movie_id: t.dataset.id, member_id: me.id, value: t.dataset.sig, updated_at: new Date().toISOString() }));
    return;
  }
  if (t.dataset.watch) { openWhere(t.dataset.watch, true); return; }
  if (t.hasAttribute('data-startsess')) { startSession(); return; }
  if (t.hasAttribute('data-joinsess')) { await sb.rpc('fa_join', { p_session: session.id, p_member: me.id }); reload(); return; }
  if (t.hasAttribute('data-startswipe')) { startSwipe(t); return; }
  if (t.dataset.ready) {
    const on = t.dataset.ready === '1'; t.disabled = true;
    const { error } = await sb.rpc('fa_ready', { p_session: session.id, p_on: on });
    if (error) { toast('Ging nicht: ' + error.message); t.disabled = false; return; }
    session.ready = on ? [...new Set([...(session.ready || []), me.id])] : (session.ready || []).filter(x => x !== me.id);
    renderSession(); reload(); return;
  }
  if (t.dataset.swipe) { openSwiper(t.dataset.swipe); return; }
  if (t.hasAttribute('data-finish')) { finishSession(); return; }
  if (t.hasAttribute('data-endsess')) {
    if (t.classList.contains('sure')) { await w(sb.from('fa_sessions').update({ status: 'cancelled' }).eq('id', session.id)); }
    else { t.classList.add('sure'); t.textContent = 'Wirklich beenden?'; setTimeout(() => { if (t.isConnected) { t.classList.remove('sure'); t.textContent = 'Beenden'; } }, 3000); }
    return;
  }
  if (t.hasAttribute('data-dismiss')) { LS.set('fa_dismiss', session.id); renderHome(); return; }
  if (t.dataset.pickres) { await w(sb.from('fa_sessions').update({ result: t.dataset.pickres }).eq('id', session.id)); return; }
  if (t.hasAttribute('data-swyes')) { decide(1); return; }
  if (t.hasAttribute('data-swno')) { decide(-1); return; }
  if (t.hasAttribute('data-swskip')) { decide(0); return; }
  if (t.hasAttribute('data-swclose')) { closeSwiper(); return; }
  if (t.hasAttribute('data-swundo')) { undoSwipe(); return; }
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
  if (t.hasAttribute('data-unseen')) { saveRating(-1); return; }
  if (t.hasAttribute('data-ratemode')) { openRateMode(); return; }
  if (t.dataset.delidea) { const id = t.dataset.delidea; movies = movies.filter(m => m.id !== id); render(); await w(sb.from('fa_movies').delete().eq('id', id).eq('added_by', me.id)); return; }
  if (t.hasAttribute('data-rmsave')) { rmSave(Number($('#rmr').value)); return; }
  if (t.hasAttribute('data-rmunseen')) { rmSave(-1); return; }
  if (t.hasAttribute('data-rmskip')) { rmNext(); return; }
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
  const f = e.target, m = members.find(x => x.id === pickSel); if (!m) return;
  const pw = f.pw.value;
  f.go.disabled = true; f.err.textContent = '';
  try {
    if (!m.claimed) {
      const { data, error } = await sb.functions.invoke('fa-auth', { body: { action: 'claim', member_id: m.id, code: f.code.value, password: pw } });
      if (error || !data || !data.ok) {
        let msg = 'Das hat nicht geklappt.';
        try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch {}
        f.err.textContent = msg; return;
      }
      m.claimed = true;
    }
    const { error } = await sb.auth.signInWithPassword({ email: emailFor(m.id), password: pw });
    if (error) { f.err.textContent = /invalid/i.test(error.message) ? 'Passwort stimmt nicht.' : error.message; return; }
    f.reset();
    await enter();
  } finally { f.go.disabled = false; }
});

document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.stf; if (!k) return;
  stF[k] = e.target.value; LS.set('fa_stf', stF); renderStats();
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'f-inv') return;
  e.preventDefault();
  const name = e.target.name.value.trim(); if (!name) return;
  const d = await invite({ name });
  if (d) { members.push({ id: d.member_id, name: name.slice(0, 30), claimed: false, invited: true }); renderProfile(); }
});

// Einladungslink: ?einladung=<member_id>.<code>
const inv = (() => { const v = new URLSearchParams(location.search).get('einladung'); if (!v) return null; const i = v.lastIndexOf('.'); return i > 0 ? { id: v.slice(0, i), code: v.slice(i + 1) } : null; })();
if (inv) history.replaceState(null, '', location.pathname + location.hash);

(async () => {
  showPicker();
  await load();
  const { data } = await sb.auth.getSession();
  if (inv && members.some(x => x.id === inv.id && !x.claimed)) {
    if (data.session) await sb.auth.signOut(); // Einladung auf fremdem Gerät geöffnet
    pickSel = inv.id; renderPicker(); $('#f-login').code.value = inv.code;
    setTimeout(() => $('#f-login').pw.focus(), 80);
    return;
  }
  if (data.session) await enter();
})();
