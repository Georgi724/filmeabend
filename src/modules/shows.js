// Modul Serien: Serien aus TMDB hinzufügen, gesamt und je Staffel bewerten (1–10 in 0,5-Schritten), Gruppenschnitt sehen.
// Daten: fa_shows (Serie mit Staffeln) und fa_show_ratings (season 0 = Serie gesamt, 1… = Staffel).
import { S } from '../core/state.js';
import { sb, onLoaded } from '../core/data.js';
import { $, esc, av, avg, fmt1, rateColor, LABEL, safeUrl } from '../core/util.js';
import { view, action, render, openSheet, closeSheet, toast, confirmTap } from '../core/ui.js';
import { module, modHero, MODULES } from '../core/modules.js';
import { bindSlider } from '../views/rating.js';

const ICON = '<rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M8 21h8M12 17v4"/><path d="m10 9 4 2-4 2z"/>';
const T = { shows: [], ratings: [] };

// ---------- Laden ----------
async function loadShows() {
  if (!S.me) return;
  const [a, b] = await Promise.all([
    sb.from('fa_shows').select('*').order('created_at', { ascending: false }),
    sb.from('fa_show_ratings').select('show_id,member_id,season,rating,rated_at'),
  ]);
  if (a.error || b.error) return;
  T.shows = a.data || []; T.ratings = (b.data || []).map(r => ({ ...r, rating: Number(r.rating) }));
  render('start', 'serien', 'profile');
}
onLoaded(loadShows); // läuft nach jedem Laden – auch nach Live-Änderungen anderer

const rOf = (showId, season) => T.ratings.filter(r => r.show_id === showId && r.season === season);
const mine = (showId, season) => { const r = rOf(showId, season).find(x => x.member_id === S.me.id); return r ? r.rating : null; };
const groupAvg = (showId, season) => avg(rOf(showId, season).map(r => r.rating));
const lastTouch = s => Math.max(new Date(s.created_at).getTime(), ...T.ratings.filter(r => r.show_id === s.id).map(r => new Date(r.rated_at).getTime()));
const years = s => s.year ? (s.end_year && s.end_year !== s.year ? `${s.year}–${s.end_year}` : s.end_year ? String(s.year) : `seit ${s.year}`) : '';
const poster = (u, cls = 'sposter') => safeUrl(u) ? `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy">` : `<span class="${cls} none"></span>`;
const badge = (v, cls = '') => v != null ? `<b class="sbadge ${cls}" style="color:${rateColor(v)}">${fmt1(v)}</b>` : `<b class="sbadge none ${cls}">–</b>`;

// ---------- Modul ----------
module({
  id: 'serien', name: 'Serien', order: 12,
  color: ['#a78bfa', '#7c3aed', '#2e1065', '#170a33'], icon: ICON,
  sub: () => {
    if (!T.shows.length) return 'Noch keine Serie';
    const last = T.shows.slice().sort((a, b) => lastTouch(b) - lastTouch(a))[0];
    return `${T.shows.length} ${T.shows.length === 1 ? 'Serie' : 'Serien'} · zuletzt ${last.title}`;
  },
  actions: () => [{ a: 'show-add', label: 'Serie bewerten', sub: 'Suchen und Staffeln bewerten' }],
});

// ---------- Seiten ----------
const showId = () => location.hash.startsWith('#serien-') ? location.hash.slice(8).split('/')[0] : null;
const seasonNo = () => { const p = location.hash.slice(8).split('/')[1]; return p ? Number(p) : null; };
function renderSerien() {
  if (!location.hash.startsWith('#serien')) return;
  const m = MODULES.find(x => x.id === 'serien'), id = showId();
  if (id && seasonNo()) return renderSeason(id, seasonNo(), m);
  if (id) return renderShow(id, m);
  const list = T.shows.slice().sort((a, b) => lastTouch(b) - lastTouch(a));
  $('#serien').innerHTML = modHero(m) + `
    <button class="ssearch" data-a="show-add"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>Serie suchen und bewerten</button>
    ${list.length ? `<div class="slist">${list.map(s => {
      const g = groupAvg(s.id, 0), my = mine(s.id, 0), n = rOf(s.id, 0).length;
      const ratedSeasons = new Set(T.ratings.filter(r => r.show_id === s.id && r.season > 0 && r.member_id === S.me.id).map(r => r.season)).size;
      return `<a class="srow" href="#serien-${esc(s.id)}">${poster(s.poster)}
        <div class="sinfo"><b>${esc(s.title)}</b><small>${[years(s), s.seasons.length ? `${s.seasons.length} ${s.seasons.length === 1 ? 'Staffel' : 'Staffeln'}` : ''].filter(Boolean).join(' · ')}</small>
          <small class="smine">${my != null ? `Du: <span style="color:${rateColor(my)}">${fmt1(my)}</span>` : 'Noch nicht bewertet'}${ratedSeasons ? ` · ${ratedSeasons} ${ratedSeasons === 1 ? 'Staffel' : 'Staffeln'} bewertet` : ''}</small></div>
        <div class="savg">${badge(g)}<small>${n ? `Ø ${n} ${n === 1 ? 'Note' : 'Noten'}` : 'Gruppe'}</small></div></a>`;
    }).join('')}</div>` : '<p class="mut pempty">Noch keine Serien. Such oben eine Serie und bewerte sie – gesamt und Staffel für Staffel.</p>'}`;
}

function whoHtml(id, season) {
  const rs = rOf(id, season).slice().sort((a, b) => b.rating - a.rating);
  if (!rs.length) return '';
  return `<div class="swho">${rs.map(r => { const mm = S.members.find(x => x.id === r.member_id); return mm ? `<span>${av(mm)}<b style="color:${rateColor(r.rating)}">${fmt1(r.rating)}</b></span>` : ''; }).join('')}</div>`;
}
// Bewertungsblock: deine Note (antippen = bewerten) + Gruppe + wer was gegeben hat
function rateBlock(id, season, label) {
  const my = mine(id, season), g = groupAvg(id, season), n = rOf(id, season).length;
  return `<div class="sall">
      <button class="sme" data-a="show-rate" data-s="${season}"><small>${label} · deine Note</small>${my != null ? `<b style="color:${rateColor(my)}">${fmt1(my)}</b><em>${LABEL(my)} · ändern</em>` : '<b class="none">–</b><em>Antippen zum Bewerten</em>'}</button>
      <div class="sgrp"><small>Gruppe</small>${g != null ? `<b style="color:${rateColor(g)}">${fmt1(g)}</b>` : '<b class="none">–</b>'}<em>${n} ${n === 1 ? 'Note' : 'Noten'}</em></div>
    </div>${whoHtml(id, season)}`;
}
function renderSeason(id, n, m) {
  const s = T.shows.find(x => x.id === id);
  if (!s) { $('#serien').innerHTML = modHero(m, '', { href: '#serien', label: 'Serien' }, 'Staffel') + '<p class="mut pempty">Lade …</p>'; return; }
  const i = s.seasons.findIndex(x => x.n === n), se = s.seasons[i] || { n, name: 'Staffel ' + n };
  const prev = s.seasons[i - 1], next = s.seasons[i + 1], img = se.poster || s.poster;
  // Wie bewertet die Gruppe diese Staffel im Vergleich zur Serie insgesamt?
  const gS = groupAvg(id, n), gAll = groupAvg(id, 0);
  const cmp = gS != null && gAll != null && Math.abs(gS - gAll) >= 0.5 ? `<p class="scmp">${gS > gAll ? '▲' : '▼'} ${fmt1(Math.abs(gS - gAll))} ${gS > gAll ? 'über' : 'unter'} dem Schnitt der Serie (${fmt1(gAll)})</p>` : '';
  // Alle Staffeln im Überblick (Gruppe), aktuelle hervorgehoben
  const bars = s.seasons.map(x => { const g = groupAvg(id, x.n); return `<a class="stb ${x.n === n ? 'on' : ''}" href="#serien-${esc(id)}/${x.n}"><i style="height:${g != null ? Math.max(8, g * 10) : 4}%;${g != null ? `background:${rateColor(g)}` : ''}"></i><small>${x.n}</small></a>`; }).join('');
  $('#serien').innerHTML = `<div class="shead">${safeUrl(img) ? `<div class="sbg" style="background-image:url('${esc(img)}')"></div>` : ''}
      <a class="mback" href="#serien-${esc(id)}">‹ ${esc(s.title)}</a>
      <div class="shrow">${poster(img, 'sposter big')}<div><small class="skick">${esc(s.title)}</small><h2>${esc(se.name || 'Staffel ' + n)}</h2><small>${[se.year, se.episodes ? `${se.episodes} Folgen` : ''].filter(Boolean).join(' · ')}</small></div></div>
    </div>
    ${rateBlock(id, n, 'Staffel ' + n)}${cmp}
    ${s.seasons.length > 1 ? `<div class="sh"><h4 class="fh">Alle Staffeln · Gruppe</h4></div><div class="stbs">${bars}</div>` : ''}
    <div class="snav">${prev ? `<a class="b2" href="#serien-${esc(id)}/${prev.n}">‹ Staffel ${prev.n}</a>` : '<span></span>'}${next ? `<a class="b2" href="#serien-${esc(id)}/${next.n}">Staffel ${next.n} ›</a>` : '<span></span>'}</div>`;
}
function renderShow(id, m) {
  const s = T.shows.find(x => x.id === id);
  if (!s) { $('#serien').innerHTML = modHero(m, '', { href: '#serien', label: 'Serien' }, 'Serie') + '<p class="mut pempty">Lade …</p>'; return; }
  const canDel = s.added_by === S.me.id || S.me.admin;
  $('#serien').innerHTML = `<div class="shead">${safeUrl(s.poster) ? `<div class="sbg" style="background-image:url('${esc(s.poster)}')"></div>` : ''}
      <a class="mback" href="#serien">‹ Serien</a>
      <div class="shrow">${poster(s.poster, 'sposter big')}<div><h2>${esc(s.title)}</h2><small>${[years(s), `${s.seasons.length} ${s.seasons.length === 1 ? 'Staffel' : 'Staffeln'}`].filter(Boolean).join(' · ')}</small></div></div>
    </div>
    ${rateBlock(id, 0, 'Serie gesamt')}
    <div class="sh"><h4 class="fh">Staffeln</h4><span class="mut small">antippen für Details</span></div>
    <div class="sseasons">${s.seasons.map(se => {
      const v = mine(id, se.n), ga = groupAvg(id, se.n), n = rOf(id, se.n).length;
      return `<a class="sseason" href="#serien-${esc(id)}/${se.n}">${poster(se.poster || s.poster, 'sposter sm')}
        <div class="sinfo"><b>${esc(se.name || 'Staffel ' + se.n)}</b><small>${[se.year, se.episodes ? `${se.episodes} Folgen` : ''].filter(Boolean).join(' · ')}</small>
          ${n ? `<small class="sga">Gruppe ${fmt1(ga)} · ${n} ${n === 1 ? 'Note' : 'Noten'}</small>` : ''}</div>
        ${badge(v, 'my')}</a>`;
    }).join('') || '<p class="mut pempty">Keine Staffeln bekannt.</p>'}</div>
    ${canDel ? '<button class="tlink sdel" data-a="show-del">Serie entfernen</button>' : ''}`;
}
view('serien', renderSerien);

// ---------- Suchen & hinzufügen ----------
let searchT = null;
action('show-add', () => {
  const sh = openSheet(`<h3>Serie suchen</h3><input id="show-q" class="sq" placeholder="Titel, z. B. Breaking Bad" autocomplete="off" aria-label="Serie suchen"><div id="show-res" class="sres"></div>`, 'show-add', { full: true });
  const q = sh.querySelector('#show-q');
  setTimeout(() => q.focus(), 80);
  q.addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(() => search(q.value), 300); });
});
async function search(q) {
  const box = $('#show-res'); if (!box) return;
  if (q.trim().length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = '<p class="mut">Suche …</p>';
  const { data, error } = await sb.functions.invoke('fa-tv', { body: { action: 'search', q } });
  if (!$('#show-res') || $('#show-q').value !== q) return;
  if (error || !data || !data.results) { box.innerHTML = '<p class="mut">Suche ging gerade nicht.</p>'; return; }
  box.innerHTML = data.results.length ? data.results.map(r => {
    const have = T.shows.find(x => x.tmdb_id === r.tmdb_id);
    return `<button class="sresr" data-a="show-pick" data-t="${r.tmdb_id}">${poster(r.poster, 'sposter sm')}<div class="sinfo"><b>${esc(r.title)}</b><small>${r.year || ''}${have ? ' · schon da' : ''}</small><small class="sov">${esc(r.overview)}</small></div></button>`;
  }).join('') : '<p class="mut">Nichts gefunden.</p>';
}
action('show-pick', async el => {
  const tid = Number(el.dataset.t);
  const have = T.shows.find(x => x.tmdb_id === tid);
  if (have) { closeSheet(); location.hash = '#serien-' + have.id; return; }
  el.disabled = true;
  const { data, error } = await sb.functions.invoke('fa-tv', { body: { action: 'details', tmdb_id: tid } });
  if (error || !data || !data.title) { el.disabled = false; toast('Serie konnte nicht geladen werden.'); return; }
  const row = { tmdb_id: data.tmdb_id, title: data.title, year: data.year, end_year: data.end_year, poster: data.poster, seasons: data.seasons || [], added_by: S.me.id };
  let { data: ins, error: e2 } = await sb.from('fa_shows').insert(row).select().single();
  if (e2 && e2.code === '23505') ({ data: ins } = await sb.from('fa_shows').select('*').eq('tmdb_id', tid).single()); // gleichzeitig von jemand anderem angelegt
  else if (e2) { el.disabled = false; toast('Ging nicht: ' + e2.message); return; }
  if (!T.shows.some(x => x.id === ins.id)) T.shows.unshift(ins);
  closeSheet(); location.hash = '#serien-' + ins.id;
});
action('show-del', async el => {
  if (!confirmTap(el, 'Wirklich? Alle Noten dazu sind dann weg')) return;
  const id = showId();
  const { error } = await sb.from('fa_shows').delete().eq('id', id);
  if (error) { toast('Ging nicht: ' + error.message); return; }
  T.shows = T.shows.filter(x => x.id !== id); T.ratings = T.ratings.filter(r => r.show_id !== id);
  location.hash = '#serien';
});

// ---------- Bewerten (gleicher Regler wie bei Filmen) ----------
let readSlider = null, rateFor = null;
action('show-rate', el => {
  const id = showId(), season = Number(el.dataset.s), s = T.shows.find(x => x.id === id); if (!s) return;
  const se = s.seasons.find(x => x.n === season), cur = mine(id, season);
  rateFor = { id, season };
  const sh = openSheet(`<h3>${esc(s.title)}</h3><div class="mut">${season ? esc(se ? se.name || 'Staffel ' + season : 'Staffel ' + season) : 'Serie gesamt'} · deine Note</div>
    <div class="rv ${cur ? '' : 'empty'}" data-val ${cur ? `style="color:${rateColor(cur)}"` : ''}>${cur ? fmt1(cur) : '–'}</div>
    <div class="rl" data-lab>${cur ? LABEL(cur) : 'Regler ziehen'}</div>
    <input class="rng" type="range" min="1" max="10" step="0.5" value="${cur || 5.5}" aria-label="Bewertung">
    <div class="ticks">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<span>${n}</span>`).join('')}</div>
    <div class="steps"><button data-step="-0.5" aria-label="Minus 0,5">− 0,5</button><button data-step="0.5" aria-label="Plus 0,5">+ 0,5</button></div>
    <div class="sbtn">${cur ? '<button class="b2" data-a="show-rate-del">Entfernen</button>' : '<button class="b2" data-a="close-sheet">Abbrechen</button>'}
      <button class="b1" data-a="show-rate-save" ${cur ? '' : 'disabled'}>Speichern</button></div>`, 'show-rate');
  readSlider = bindSlider(sh, () => { sh.querySelector('[data-a="show-rate-save"]').disabled = false; });
});
async function storeShowRating(v) {
  const { id, season } = rateFor; closeSheet();
  const me = S.me.id;
  T.ratings = T.ratings.filter(r => !(r.show_id === id && r.season === season && r.member_id === me));
  if (v) T.ratings.push({ show_id: id, member_id: me, season, rating: v, rated_at: new Date().toISOString() });
  render('serien', 'start', 'profile');
  const q = v ? sb.from('fa_show_ratings').upsert({ show_id: id, member_id: me, season, rating: v, rated_at: new Date().toISOString() })
    : sb.from('fa_show_ratings').delete().eq('show_id', id).eq('member_id', me).eq('season', season);
  const { error } = await q;
  if (error) { toast('Speichern ging nicht: ' + error.message); loadShows(); }
}
action('show-rate-save', () => storeShowRating(readSlider()));
action('show-rate-del', () => storeShowRating(0));
action('close-sheet', () => closeSheet());

// ---------- Profil: Serien-Noten einer Person (beste zuerst), Staffelnoten als kleine Chips ----------
function personShows(id) {
  return T.shows.map(s => {
    const rs = T.ratings.filter(r => r.show_id === s.id && r.member_id === id);
    const all = rs.find(r => r.season === 0), seasons = rs.filter(r => r.season > 0).sort((a, b) => a.season - b.season);
    return { s, all: all ? all.rating : null, seasons, sort: all ? all.rating : avg(seasons.map(r => r.rating)) };
  }).filter(x => x.all != null || x.seasons.length).sort((a, b) => b.sort - a.sort || a.s.title.localeCompare(b.s.title));
}
const personRow = x => `<a class="srow psrow" href="#serien-${esc(x.s.id)}">${poster(x.s.poster, 'sposter sm')}
  <div class="sinfo"><b>${esc(x.s.title)}</b>${x.seasons.length ? `<div class="pss">${x.seasons.map(r => `<span>S${r.season} <b style="color:${rateColor(r.rating)}">${fmt1(r.rating)}</b></span>`).join('')}</div>` : `<small>${years(x.s)}</small>`}</div>
  ${badge(x.all)}</a>`;
export function profileShowsHtml(id, own) {
  const list = personShows(id); if (!list.length) return '';
  return `<div class="sh"><h4 class="fh">${own ? 'Deine Serien' : 'Serien'}</h4>${list.length > 4 ? `<button class="tlink" data-a="pshows-all" data-id="${esc(id)}">Alle ${list.length} ›</button>` : ''}</div>
    <div class="slist pslist">${list.slice(0, 4).map(personRow).join('')}</div>`;
}
action('pshows-all', el => {
  const list = personShows(el.dataset.id);
  openSheet(`<h3>Serien</h3><div class="slist" style="margin-top:14px">${list.map(personRow).join('')}</div>`, 'pshows', { full: true });
});
