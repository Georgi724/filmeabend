import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { rank } from './scoring.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const GENRES = ['Action', 'Abenteuer', 'Animation', 'Doku', 'Drama', 'Fantasy', 'Horror', 'Komödie', 'Krimi', 'Romanze', 'Sci-Fi', 'Thriller', 'Sonstiges'];
const SIG = { up: 'Bock', meh: 'Egal', down: 'Nö' };
const NOTES = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let me = LS.get('fa_me', null);
let present = LS.get('fa_present', null);
let members = [], movies = [], skip = 0, loaded = false, pending = false;

// ---------- Daten ----------
async function load() {
  const [m, v, s, r] = await Promise.all([
    sb.from('fa_members').select('id,name').order('name'),
    sb.from('fa_movies').select('*'),
    sb.from('fa_signals').select('movie_id,member_id,value'),
    sb.from('fa_ratings').select('movie_id,member_id,rating'),
  ]);
  const err = m.error || v.error || s.error || r.error;
  if (err) { $('#status').hidden = false; $('#status').textContent = 'Daten konnten nicht geladen werden: ' + err.message; return; }
  members = m.data;
  const byId = {};
  movies = v.data.map(x => (byId[x.id] = { ...x, signals: {}, ratings: {} }));
  for (const x of s.data) if (byId[x.movie_id]) byId[x.movie_id].signals[x.member_id] = x.value;
  for (const x of r.data) if (byId[x.movie_id]) byId[x.movie_id].ratings[x.member_id] = x.rating;
  if (me && !members.some(x => x.id === me.id)) { me = null; LS.set('fa_me', null); }
  loaded = true;
  $('#status').hidden = true;
  render();
}

let reloadT;
const reload = () => { clearTimeout(reloadT); reloadT = setTimeout(load, 150); };

sb.channel('filmabend')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_members' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_movies' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_signals' }, reload)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'fa_ratings' }, reload)
  .subscribe();
document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });

function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 4000); }
async function w(q) {
  const { error } = await q;
  if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
  reload();
  return true;
}

// ---------- Helfer ----------
const nameOf = id => (members.find(m => m.id === id) || {}).name || '–';
const pool = () => movies.filter(m => m.status === 'pool');
const watched = () => movies.filter(m => m.status === 'watched')
  .sort((a, b) => String(b.watched_at || '').localeCompare(String(a.watched_at || '')) || new Date(b.added_at) - new Date(a.added_at));
const presentIds = () => { const ids = members.map(m => m.id); return present ? present.filter(i => ids.includes(i)) : ids; };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const meta = m => [m.year, m.genre].filter(Boolean).map(esc).join(' · ');

// ---------- Tabs ----------
function setTab() {
  let t = location.hash.slice(1);
  if (!['heute', 'pool', 'geschaut'].includes(t)) t = 'heute';
  document.querySelectorAll('section').forEach(s => s.classList.toggle('on', s.id === 's-' + t));
  document.querySelectorAll('nav a').forEach(a => a.dataset.t === t ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}
window.addEventListener('hashchange', setTab);
setTab();

// ---------- Render ----------
const gopts = '<option value="">Genre</option>' + GENRES.map(g => `<option>${g}</option>`).join('');
document.querySelectorAll('select[name=genre]').forEach(s => (s.innerHTML = gopts));
$('#f-old select[name=rating]').innerHTML = '<option value="">Deine Note</option>' + NOTES.map(n => `<option>${n}</option>`).join('');

function renderWho() {
  const b = $('#who'); b.hidden = !me; if (me) { b.textContent = me.name.trim().charAt(0).toUpperCase(); b.title = me.name + ' – Person wechseln'; b.setAttribute('aria-label', b.title); }
  $('#login').hidden = !!me || !loaded;
  $('#names').innerHTML = members.map(m => `<button class="chip" data-join="${esc(m.id)}">${esc(m.name)}</button>`).join('')
    || '<span class="mut">Noch niemand da – du bist der Erste.</span>';
}

function renderHeute() {
  const P = presentIds(), W = watched();
  $('#present').innerHTML = members.map(m => `<button class="chip" data-pres="${esc(m.id)}" aria-pressed="${P.includes(m.id)}">${esc(m.name)}</button>`).join('')
    || '<span class="mut">Noch keine Mitglieder.</span>';
  const c = rank(pool(), P, W);
  if (!c.length) {
    $('#pick').innerHTML = `<div class="empty"><h3 style="font-size:28px;margin-bottom:6px">Kein passender Film</h3><p class="mut" style="margin:0 0 14px">${pool().length ? 'Alle Filme im Pool haben ein „Nö“ von jemandem, der heute da ist.' : 'Der Pool ist noch leer.'}</p><a href="#pool" class="mut">Filme vorschlagen →</a></div>`;
    $('#alts').innerHTML = '';
    return;
  }
  const i = skip % c.length, { m } = c[i], sg = m.signals;
  $('#pick').innerHTML = `<div class="ticket">
    <div class="lab">${i === 0 ? 'Heute läuft' : 'Alternative ' + i + ' von ' + (c.length - 1)}</div>
    <h3>${esc(m.title)}</h3>
    <div class="meta">${meta(m)}${meta(m) ? ' · ' : ''}vorgeschlagen von ${esc(nameOf(m.added_by))}</div>
    <div class="votes">${P.map(p => `<span class="v ${sg[p] || 'miss'}">${esc(nameOf(p))}: ${sg[p] ? SIG[sg[p]] : 'noch offen'}</span>`).join('')}</div>
    <div class="acts">
      <button class="b1" data-watch="${esc(m.id)}">Schauen wir!</button>
      ${c.length > 1 ? '<button class="b2" id="next">Nö, nächster</button>' : ''}
    </div></div>`;
  $('#alts').innerHTML = c.length > 1
    ? '<h4 class="mut">Rangliste für heute</h4>' + c.slice(0, 6).map((x, j) => `<div class="row"><div class="t"><b>${esc(x.m.title)}</b><small>${esc(nameOf(x.m.added_by))}${j === i ? ' · gerade vorgeschlagen' : ''}</small></div><div class="score">${x.s.toFixed(1)}</div></div>`).join('')
    : '';
}

function renderPool() {
  const P = pool().sort((a, b) => new Date(b.added_at) - new Date(a.added_at));
  $('#npool').textContent = P.length;
  $('#poollist').innerHTML = P.length ? P.map(m => {
    const sg = m.signals, mine = me && sg[me.id];
    const others = members.filter(x => !me || x.id !== me.id)
      .map(x => `<i class="${sg[x.id] || ''}">${esc(x.name)}${sg[x.id] ? ': ' + SIG[sg[x.id]] : ''}</i>`).join('');
    return `<div class="row"><div class="t"><b>${esc(m.title)}</b><small>${meta(m)}${meta(m) ? ' · ' : ''}von ${esc(nameOf(m.added_by))}</small><div class="ini">${others}</div></div>
      <div class="seg">${['up', 'meh', 'down'].map(k => `<button class="${k}" data-sig="${k}" data-id="${esc(m.id)}" aria-pressed="${mine === k}">${SIG[k]}</button>`).join('')}</div>
      ${me && m.added_by === me.id ? `<button class="del" data-del="${esc(m.id)}">Löschen</button>` : ''}</div>`;
  }).join('') : '<div class="empty mut">Noch keine Vorschläge. Leg los!</div>';
}

function renderGeschaut() {
  const list = $('#watched');
  if (list.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') { pending = true; return; }
  const W = watched();
  const unrated = me ? W.filter(m => !m.ratings[me.id]).length : 0;
  $('#nrate').hidden = !unrated; $('#nrate').textContent = unrated;
  const all = W.flatMap(m => Object.values(m.ratings));
  const per = members.map(x => { const r = W.map(m => m.ratings[x.id]).filter(Number); return { n: x.name, c: r.length, a: avg(r) }; }).filter(x => x.c);
  const best = W.map(m => { const r = Object.values(m.ratings); return { m, a: avg(r), n: r.length }; }).filter(x => x.n >= 2).sort((a, b) => b.a - a.a)[0];
  $('#stats').innerHTML = `<div class="stat"><b>${W.length}</b><span>Filme geschaut</span></div>
    <div class="stat"><b>${all.length ? avg(all).toFixed(1) : '–'}</b><span>Ø Note der Gruppe</span></div>
    ${best ? `<div class="stat"><b style="font-size:22px;overflow-wrap:anywhere">${esc(best.m.title)}</b><span>Bester Film (Ø ${best.a.toFixed(1)})</span></div>` : ''}
    ${per.length ? `<div class="stat"><span>Ø pro Person</span>${per.map(x => `<div style="font-size:14px">${esc(x.n)}: <b style="display:inline;font-size:16px">${x.a.toFixed(1)}</b> <span>(${x.c})</span></div>`).join('')}</div>` : ''}`;
  list.innerHTML = W.length ? W.map(m => {
    const r = m.ratings, vals = Object.values(r), mine = me && r[me.id];
    const date = m.watched_at ? new Date(m.watched_at + 'T12:00').toLocaleDateString('de-DE') : '';
    return `<div class="row"><div class="t"><b>${esc(m.title)}</b><small>${[meta(m), esc(date)].filter(Boolean).join(' · ')}</small>
      <div class="ini">${members.filter(x => r[x.id]).map(x => `<i>${esc(x.name)}: ${Number(r[x.id])}</i>`).join('')}</div>
      ${me && !mine ? '<div class="need">Du hast noch nicht bewertet</div>' : ''}</div>
      <select data-rate="${esc(m.id)}" aria-label="Deine Note für ${esc(m.title)}"><option value="">Deine Note</option>${NOTES.map(n => `<option ${mine === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <div class="avg">${vals.length ? avg(vals).toFixed(1) : '–'}</div></div>`;
  }).join('') : '<div class="empty mut">Noch nichts geschaut. Tragt oben die Filme ein, die ihr schon zusammen gesehen habt.</div>';
}

function render() { renderWho(); renderHeute(); renderPool(); renderGeschaut(); }

// ---------- Aktionen ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button,a'); if (!t) return;
  if (t.id === 'who') { me = null; LS.set('fa_me', null); render(); return; }
  if (t.dataset.join) { const m = members.find(x => x.id === t.dataset.join); me = { id: m.id, name: m.name }; LS.set('fa_me', me); render(); return; }
  if (t.dataset.pres) {
    let P = presentIds(); const id = t.dataset.pres;
    P = P.includes(id) ? P.filter(i => i !== id) : [...P, id];
    present = P; LS.set('fa_present', P); skip = 0; renderHeute(); return;
  }
  if (t.id === 'next') { skip++; renderHeute(); return; }
  if (!me && (t.dataset.sig || t.dataset.watch || t.dataset.del)) { renderWho(); return; }
  if (t.dataset.sig) {
    const m = movies.find(x => x.id === t.dataset.id); if (m) { m.signals[me.id] = t.dataset.sig; renderPool(); renderHeute(); }
    await w(sb.from('fa_signals').upsert({ movie_id: t.dataset.id, member_id: me.id, value: t.dataset.sig, updated_at: new Date().toISOString() }));
    return;
  }
  if (t.dataset.watch) {
    if (await w(sb.from('fa_movies').update({ status: 'watched', watched_at: today(), attendees: presentIds() }).eq('id', t.dataset.watch))) {
      skip = 0; location.hash = 'geschaut'; toast('Viel Spaß! Bewertet den Film danach hier.');
    }
    return;
  }
  if (t.dataset.del) {
    if (t.dataset.sure) await w(sb.from('fa_movies').delete().eq('id', t.dataset.del));
    else { t.dataset.sure = '1'; t.textContent = 'Sicher?'; setTimeout(() => { if (t.isConnected) { delete t.dataset.sure; t.textContent = 'Löschen'; } }, 3000); }
  }
});

document.addEventListener('change', async e => {
  const s = e.target; if (!s.dataset || !s.dataset.rate) return;
  if (!me) { renderWho(); return; }
  const v = Number(s.value), id = s.dataset.rate;
  s.blur();
  if (v) await w(sb.from('fa_ratings').upsert({ movie_id: id, member_id: me.id, rating: v, rated_at: new Date().toISOString() }));
  else await w(sb.from('fa_ratings').delete().eq('movie_id', id).eq('member_id', me.id));
});
$('#watched').addEventListener('focusout', () => { if (pending) { pending = false; setTimeout(renderGeschaut, 0); } });

$('#f-login').addEventListener('submit', async e => {
  e.preventDefault();
  const name = e.target.name.value.trim().slice(0, 30); if (!name) return;
  let m = members.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!m) {
    const { data, error } = await sb.from('fa_members').insert({ name }).select('id,name').single();
    if (error) { toast('Anlegen ging nicht: ' + error.message); return; }
    m = data; members.push(m);
  }
  me = { id: m.id, name: m.name }; LS.set('fa_me', me); e.target.reset(); render(); reload();
});

function readMovie(f) {
  const y = f.year.value.trim();
  return { title: f.title.value.trim().slice(0, 120), year: /^\d{4}$/.test(y) ? Number(y) : null, genre: GENRES.includes(f.genre.value) ? f.genre.value : null };
}

$('#f-pool').addEventListener('submit', async e => {
  e.preventDefault(); if (!me) { renderWho(); return; }
  const m = readMovie(e.target); if (!m.title) return;
  if (pool().some(x => x.title.toLowerCase() === m.title.toLowerCase())) { toast('Der ist schon im Pool.'); return; }
  const { data, error } = await sb.from('fa_movies').insert({ ...m, status: 'pool', added_by: me.id }).select('id').single();
  if (error) { toast('Speichern ging nicht: ' + error.message); return; }
  await w(sb.from('fa_signals').upsert({ movie_id: data.id, member_id: me.id, value: 'up' }));
  e.target.reset();
});

$('#f-old').addEventListener('submit', async e => {
  e.preventDefault(); if (!me) { renderWho(); return; }
  const m = readMovie(e.target), r = Number(e.target.rating.value); if (!m.title) return;
  const { data, error } = await sb.from('fa_movies').insert({ ...m, status: 'watched', added_by: me.id }).select('id').single();
  if (error) { toast('Speichern ging nicht: ' + error.message); return; }
  if (r) await w(sb.from('fa_ratings').upsert({ movie_id: data.id, member_id: me.id, rating: r }));
  else reload();
  e.target.reset(); e.target.title.focus();
  toast('Eingetragen. Die anderen können ihre Note selbst ergänzen.');
});

render();
load();
