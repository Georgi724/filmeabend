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

// ---------- Zustand ----------
let me = null;
let members = [], movies = [], skip = 0, loaded = false;
let online = new Set(), presCh = null;
const ovr = (() => { const o = LS.get('fa_ovr', null); return o && o.d === today() ? o.m : {}; })();
const saveOvr = () => LS.set('fa_ovr', { d: today(), m: ovr });

// ---------- Daten ----------
async function load() {
  const [m, v, s, r] = await Promise.all([
    sb.from('fa_members').select('id,name').order('created_at'),
    sb.from('fa_movies').select('*'),
    sb.from('fa_signals').select('movie_id,member_id,value'),
    sb.from('fa_ratings').select('movie_id,member_id,rating'),
  ]);
  const err = m.error || v.error || s.error || r.error;
  if (err) { $('#pick-sub').textContent = 'Daten konnten nicht geladen werden: ' + err.message; return; }
  members = m.data;
  const byId = {};
  movies = v.data.map(x => (byId[x.id] = { ...x, signals: {}, ratings: {} }));
  for (const x of s.data) if (byId[x.movie_id]) byId[x.movie_id].signals[x.member_id] = x.value;
  for (const x of r.data) if (byId[x.movie_id]) byId[x.movie_id].ratings[x.member_id] = x.rating;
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
const meta = m => [m.year, m.genre].filter(Boolean).map(esc).join(' · ');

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
  if (!['heute', 'pool', 'geschaut'].includes(t)) t = 'heute';
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 's-' + t));
  document.querySelectorAll('nav a').forEach(a => a.dataset.t === t ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  window.scrollTo({ top: 0 });
}
window.addEventListener('hashchange', setTab);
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
      ${m.overview ? `<p class="ov">${esc(m.overview)}</p>` : ''}
      <div class="votes">${P.map(p => `<span class="v ${sg[p] || 'miss'}">${av(memberOf(p))}${sg[p] ? SIG[sg[p]] : 'offen'}</span>`).join('')}</div>
      <div class="acts">
        <button class="b1" data-watch="${esc(m.id)}">Als geschaut markieren</button>
        ${c.length > 1 ? '<button class="b2" id="next">Anderer Film</button>' : ''}
      </div>
    </div></div>`;
  $('#alts').innerHTML = c.length > 1
    ? `<h4>Weitere Optionen</h4><div class="strip">${c.slice(0, 12).map((x, j) =>
      `<button class="mini ${j === i ? 'cur' : ''}" data-skip="${j}">${posterHtml(x.m)}<b>${esc(x.m.title)}</b><small>${x.s.toFixed(1)} Punkte</small></button>`).join('')}</div>`
    : '';
}

function renderPool() {
  const P = pool().sort((a, b) => new Date(b.added_at) - new Date(a.added_at));
  $('#poollist').innerHTML = P.length ? '<div class="grid">' + P.map(m => {
    const sg = m.signals, mine = me && sg[me.id];
    const others = members.filter(x => sg[x.id] && (!me || x.id !== me.id))
      .map(x => av(x, sg[x.id]).replace('<span ', `<span title="${esc(x.name)}: ${SIG[sg[x.id]]}" `)).join('');
    return `<div class="card">
      <div class="pic">${posterHtml(m)}${me && m.added_by === me.id ? `<button class="x" data-del="${esc(m.id)}" aria-label="Löschen">✕</button>` : ''}</div>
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
  $('#stats').innerHTML = `<div class="stat"><b>${W.length}</b><span>Filme geschaut</span></div>
    <div class="stat"><b>${all.length ? avg(all).toFixed(1) : '–'}</b><span>Ø Note</span></div>
    ${best ? `<div class="stat"><b style="font-size:19px">${esc(best.m.title)}</b><span>Bester Film · Ø ${best.a.toFixed(1)}</span></div>` : ''}
    ${harsh ? `<div class="stat"><b style="font-size:19px">${esc(harsh.x.name)}</b><span>Niedrigster Schnitt · Ø ${harsh.a.toFixed(1)}</span></div>` : ''}`;
  $('#watched').innerHTML = W.length ? W.map(m => {
    const r = m.ratings, vals = Object.values(r), mine = me && r[me.id];
    const date = m.watched_at ? new Date(m.watched_at + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    return `<div class="row">${posterHtml(m)}
      <div class="t"><b>${esc(m.title)}</b><small>${[meta(m), esc(date)].filter(Boolean).join(' · ')}${vals.length ? ` · Ø ${avg(vals).toFixed(1)}` : ''}</small>
      <div class="rs">${members.filter(x => r[x.id] && (!me || x.id !== me.id)).map(x => `<span>${av(x)}${Number(r[x.id])}</span>`).join('')}</div></div>
      ${mine ? `<button class="rate" data-rate="${esc(m.id)}"><b>${Number(mine)}</b><small class="mut">deine Note</small></button>`
             : `<button class="rate todo" data-rate="${esc(m.id)}">Bewerten</button>`}</div>`;
  }).join('') : '<div class="empty"><h3>Noch keine Filme eingetragen</h3>Trage oben Filme ein, die ihr schon gesehen habt.</div>';
}

function render() { renderHeader(); renderHome(); renderPool(); renderWatched(); if (!$('#picker').hidden) renderPicker(); }

// ---------- Bewertungs-Sheet ----------
function openRate(id) {
  const m = movies.find(x => x.id === id); if (!m || !me) return;
  const cur = m.ratings[me.id];
  const s = $('#sheet');
  s.innerHTML = `<div class="box" role="dialog" aria-label="Bewerten"><div class="grab"></div>
    <h3>${esc(m.title)}</h3><div class="mut">Deine Bewertung von 1 bis 10</div>
    <div class="nums">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button data-note="${n}" aria-pressed="${cur === n}">${n}</button>`).join('')}</div>
    ${cur ? '<button class="b2" data-note="0" style="width:100%">Bewertung entfernen</button>' : ''}</div>`;
  s.dataset.id = id; s.hidden = false;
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
  const t = e.target.closest('button,a'); if (!t) return;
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
  if (t.dataset.watch) {
    const id = t.dataset.watch;
    if (await w(sb.from('fa_movies').update({ status: 'watched', watched_at: today(), attendees: presentIds() }).eq('id', id))) {
      skip = 0; toast('Als geschaut markiert. Bewerten unter „Geschaut“.');
    }
    return;
  }
  if (t.dataset.del) {
    if (t.classList.contains('sure')) await w(sb.from('fa_movies').delete().eq('id', t.dataset.del));
    else { t.classList.add('sure'); t.textContent = 'Löschen?'; setTimeout(() => { if (t.isConnected) { t.classList.remove('sure'); t.textContent = '✕'; } }, 3000); }
    return;
  }
  if (t.dataset.rate) { openRate(t.dataset.rate); return; }
  if (t.dataset.note) {
    const id = $('#sheet').dataset.id, v = Number(t.dataset.note);
    const m = movies.find(x => x.id === id);
    if (m) { if (v) m.ratings[me.id] = v; else delete m.ratings[me.id]; renderWatched(); renderHeader(); }
    closeSheet();
    if (v) await w(sb.from('fa_ratings').upsert({ movie_id: id, member_id: me.id, rating: v, rated_at: new Date().toISOString() }));
    else await w(sb.from('fa_ratings').delete().eq('movie_id', id).eq('member_id', me.id));
  }
});
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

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
