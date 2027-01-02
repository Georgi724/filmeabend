// Profil (eigenes unter #profil, fremde unter #profil-<id>): Banner, Kennzahlen, Match, Geschmack, Favoriten; eigenes zusätzlich Admin-Einladungen und Abmelden.
import { S, watched, toRate } from '../core/state.js';
import { sb, fnError } from '../core/data.js';
import { $, esc, av, posterHtml, fmt1, sign, GENRES, LENS, safeUrl, colorOf, rateColor } from '../core/util.js';
import { view, action, toast, confirmTap, openSheet, closeSheet } from '../core/ui.js';
import { setupSearch } from './search.js';
import { favsHtml, radarHtml, histHtml, attendanceHtml, trophiesHtml, titlesHtml } from './profile-extra.js';
import { reload } from '../core/data.js';
import { personShows } from '../modules/shows.js';

// Höchste und niedrigste Noten
// ---------- Tabs Filme | Serien: Notenverteilung, beste, schlechteste, alle ----------
let ptab = { id: null, t: 'filme' };
const rated = (id, t) => (t === 'serien'
  ? personShows(id).map(x => ({ r: x.rating, m: x.show, open: `data-a="show-open" data-id="${esc(x.show.id)}"`, sub: x.fromSeasons ? ' · Ø Staffeln' : '', seasons: x.seasons }))
  : watched().filter(m => typeof m.ratings[id] === 'number').map(m => ({ r: m.ratings[id], m, open: `data-open="${esc(m.id)}"` }))
).sort((a, b) => b.r - a.r || a.m.title.localeCompare(b.m.title));

// Handy zeigt 3, PC bis zu 6 (CSS). Nichts steht in beiden Reihen; „schlechteste“ erst ab 6 Bewertungen
function rankRows(list, word) {
  const nf = list.length >= 6 ? Math.min(6, Math.floor(list.length / 2)) : 0;
  const top = list.slice(0, Math.min(6, list.length - nf)), flop = nf ? list.slice(-nf).reverse() : [];
  const row = (title, l) => `<h4 class="fh">${title}</h4><div class="ideas ptop">${l.map(x => `<div class="idea" ${x.open} style="cursor:pointer">${posterHtml(x.m)}<b>${esc(x.m.title)}</b><small>${fmt1(x.r)}${x.sub || ''}</small></div>`).join('')}</div>`;
  return row('Beste ' + word, top) + (flop.length ? row('Schlechteste ' + word, flop) : '');
}
function tabsHtml(id) {
  if (ptab.id !== id) ptab = { id, t: 'filme' };
  const t = ptab.t, list = rated(id, t), word = t === 'serien' ? 'Serien' : 'Filme';
  const tab = (k, l) => `<button role="tab" data-a="ptab" data-t="${k}" aria-selected="${t === k}">${l}</button>`;
  return `<div class="ptabs" role="tablist">${tab('filme', 'Filme')}${tab('serien', 'Serien')}</div>
    ${list.length ? `${histHtml(list.map(x => x.r))}${rankRows(list, word)}
      <button class="b2 wide pall" data-a="prated-all">Alle ${list.length > 1 ? list.length + ' ' : ''}${word} anzeigen</button>` : `<p class="mut pempty">Noch keine ${word} bewertet.</p>`}`;
}
action('ptab', el => { ptab.t = el.dataset.t; renderProfile(); });
action('prated-all', () => {
  const { id, t } = ptab, list = rated(id, t), who = id === S.me.id ? 'Deine' : `${(S.members.find(x => x.id === id) || {}).name || ''}:`;
  openSheet(`<h3>${esc(who)} ${t === 'serien' ? 'Serien' : 'Filme'}</h3><div class="mut">${list.length} bewertet · beste zuerst</div>
    <div class="prl">${list.map(x => `<div class="prr" ${x.open} role="link" tabindex="0">${posterHtml(x.m)}<div><b>${esc(x.m.title)}</b><small>${[x.m.year, x.seasons && x.seasons.length ? x.seasons.map(r => `S${r.season} ${fmt1(r.rating)}`).join(' · ') : ''].filter(Boolean).join(' · ')}</small></div><span style="color:${rateColor(x.r)}">${fmt1(x.r)}</span></div>`).join('')}</div>`, 'prated', { full: true });
});

// ---------- Admin: Einladungen ----------
const invites = {}; // member_id -> frisch erstellter Code (nur in dieser Sitzung sichtbar)
function adminHtml() {
  const rows = S.members.filter(m => m.id !== S.me.id).map(m => {
    const c = invites[m.id];
    return `<div class="inv"><div class="it">${av(m)}<div><b>${esc(m.name)}</b><small>${c ? `Code ${esc(c)}` : m.claimed ? 'Eingerichtet' : 'Einladung offen'}</small></div></div>
      ${c ? `<button class="b1 sm" data-a="inv-share" data-id="${esc(m.id)}">Link teilen</button>` : `<button class="b2 sm" data-a="inv-new" data-id="${esc(m.id)}">${m.claimed ? 'Zurücksetzen' : 'Neuer Link'}</button>`}</div>`;
  }).join('');
  return `<h4 class="fh" style="margin-top:36px">Einladungen</h4>
    <div class="invs">${rows}</div>
    <form id="f-inv" class="invadd"><input name="name" placeholder="Neue Person" maxlength="30" autocomplete="off" aria-label="Name der neuen Person"><button class="b2 sm">Einladen</button></form>
    <p class="mut invnote">Ein Link gilt einmal und meldet direkt an. „Zurücksetzen“ meldet die Person überall ab und löscht ihr Passwort, Bewertungen bleiben.</p>`;
}
async function invite(body) {
  const { data, error } = await sb.functions.invoke('fa-auth', { body: { action: 'invite', ...body } });
  if (error || !data || !data.ok) { toast(error ? await fnError(error, 'Ging nicht.') : 'Ging nicht.'); return null; }
  invites[data.member_id] = data.code;
  return data;
}
action('inv-new', async el => {
  const m = S.members.find(x => x.id === el.dataset.id);
  if (m && m.claimed && !confirmTap(el, 'Sicher?')) return;
  el.disabled = true;
  if (await invite({ member_id: el.dataset.id }) && m) m.claimed = false;
  renderProfile();
});
action('inv-share', async el => {
  const id = el.dataset.id, m = S.members.find(x => x.id === id);
  const url = `${location.origin}/?einladung=${id}.${invites[id]}`;
  const text = `Hier ist dein Zugang für unsere Filmabend-App, ${m ? m.name : ''}. Einfach antippen, dann bist du drin:`;
  try { if (navigator.share) { await navigator.share({ title: 'Filmabend', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Link kopiert.'); } catch { prompt('Link kopieren:', url); }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'f-inv') return;
  e.preventDefault();
  const name = e.target.name.value.trim(); if (!name) return;
  const d = await invite({ name });
  if (d) { S.members.push({ id: d.member_id, name: name.slice(0, 30), claimed: false, invited: true }); renderProfile(); }
});


// ---------- Profilbild: Filmfigur ----------
// Ablauf: Film suchen → Figur aus der Besetzung → Szene mit der Figur → aufs Gesicht tippen und zoomen.
let pick = null; // { film, cast, person, character, url, x, y, z }
const fa = body => sb.functions.invoke('fa-media', { body }).then(({ data, error }) => (error || !data || data.error ? null : data));
const sheetBody = html => { const b = $('#av-step'); if (b) b.innerHTML = html; };
const back = to => `<button class="back" data-a="avatar-back" data-to="${to}">‹ Zurück</button>`;

function openAvatarPicker() {
  pick = null;
  const s = openSheet(`<h3>Profilbild</h3><div class="mut">Wähl eine Filmfigur.</div>
    <div class="search" id="sr-av" style="margin:16px 0 0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" placeholder="Film suchen…" autocomplete="off" aria-label="Film suchen"><div class="res" hidden></div></div>
    <div id="av-step"></div>
    ${S.me.avatar ? '<div class="sbtn" style="margin-top:16px"><button class="b2" data-a="avatar-clear">Profilbild entfernen</button></div>' : ''}`, 'avatar', { full: matchMedia('(max-width:699px)').matches });
  setupSearch(s.querySelector('#sr-av'), async x => {
    if (!x.tmdb_id) { toast('Zu diesem Eintrag gibt es keine Besetzung.'); return false; }
    pick = { film: x };
    await showCast();
    return true;
  });
  setTimeout(() => s.querySelector('#sr-av input').focus(), 60);
}
async function showCast() {
  $('#sr-av').hidden = false;
  if (!pick.cast) {
    sheetBody('<p class="mut small av-msg">Besetzung wird geladen…</p>');
    const d = await fa({ action: 'cast', tmdb_id: pick.film.tmdb_id });
    pick.cast = (d && d.cast) || [];
  }
  sheetBody(pick.cast.length ? `<div class="label av-l">${esc(pick.film.title)} · Figur wählen</div><div class="avcast">${pick.cast.map((c, i) => `<button class="avc" data-a="avatar-char" data-i="${i}">${c.photo ? `<img src="${esc(c.photo)}" alt="" loading="lazy">` : `<span class="avc-ph">${esc(c.character.charAt(0))}</span>`}<b>${esc(c.character)}</b><small>${esc(c.actor)}</small></button>`).join('')}</div>`
    : '<p class="mut small av-msg">Keine Besetzung gefunden.</p>');
}
async function showScenes() {
  $('#sr-av').hidden = true;
  sheetBody(`${back('cast')}<p class="mut small av-msg">Szenen mit ${esc(pick.character)} werden gesucht…</p>`);
  const d = await fa({ action: 'scenes', tmdb_id: pick.film.tmdb_id, person_id: pick.person });
  const tagged = (d && d.tagged || []).filter(safeUrl), portraits = (d && d.portraits || []).filter(safeUrl), rest = (d && d.scenes || []).filter(safeUrl);
  const grid = (list, port) => `<div class="avscenes ${port ? 'port' : ''}">${list.map(u => `<button class="avsc" data-a="avatar-scene" data-url="${esc(u)}" data-port="${port ? 1 : ''}"><img src="${esc(u.replace('/w780/', '/w300/').replace('/w342/', '/w185/'))}" alt="" loading="lazy"></button>`).join('')}</div>`;
  const c = pick.cast.find(x => x.person_id === pick.person) || {};
  // Reihenfolge: markierte Szenen der Figur → Porträts → übrige Szenen des Films
  sheetBody(`${back('cast')}
    ${tagged.length ? `<div class="label av-l">${esc(pick.character)} im Film</div>${grid(tagged)}` : ''}
    ${portraits.length ? `<div class="label av-l">Porträts · ${esc(c.actor || '')}</div>${grid(portraits, true)}` : ''}
    ${rest.length ? `<div class="label av-l">Weitere Szenen aus dem Film</div><p class="mut small" style="margin:-4px 0 10px">Szene wählen und danach auf ${esc(pick.character)} tippen.</p>${grid(rest)}` : ''}
    ${!tagged.length && !portraits.length && !rest.length ? '<p class="mut small av-msg">Keine Bilder gefunden.</p>' : ''}`);
}
function showCrop() {
  const prev = { name: S.me.name, avatar: pick.url, avatar_pos: `${pick.x},${pick.y},${pick.z}` };
  sheetBody(`${back('scenes')}
    <div class="avcrop">
      <div class="avprev">${av(prev)}<div><b>${esc(S.me.name)}</b><small>als ${esc(pick.character)}</small></div></div>
      <div class="avimg" id="av-img"><img src="${esc(pick.url)}" alt=""><i class="avdot" style="left:${pick.x}%;top:${pick.y}%"></i></div>
      <p class="mut small" style="margin:8px 0 4px">Tipp auf das Gesicht der Figur.</p>
      <label class="fl">Zoom<input class="rng" id="av-z" type="range" min="1" max="4" step="0.1" value="${pick.z}"></label>
      <div class="sbtn" style="margin-top:14px"><button class="b1" data-a="avatar-save">Übernehmen</button></div>
    </div>`);
  const img = $('#av-img');
  const upd = () => { $('.avprev').firstElementChild.outerHTML = av({ name: S.me.name, avatar: pick.url, avatar_pos: `${pick.x},${pick.y},${pick.z}` }); img.querySelector('.avdot').style.cssText = `left:${pick.x}%;top:${pick.y}%`; };
  img.addEventListener('click', e => { const r = img.getBoundingClientRect(); pick.x = Math.round((e.clientX - r.left) / r.width * 100); pick.y = Math.round((e.clientY - r.top) / r.height * 100); if (pick.z < 1.8) { pick.z = 2.2; $('#av-z').value = 2.2; } upd(); });
  $('#av-z').addEventListener('input', e => { pick.z = Number(e.target.value); upd(); });
}
async function setAvatar(url, pos, label) {
  const { error } = await sb.rpc('fa_set_avatar', { p_url: url, p_pos: pos || null, p_label: label || null });
  if (error) { toast('Ging nicht: ' + error.message); return; }
  const patch = { avatar: url, avatar_pos: url ? pos : null, avatar_label: url ? label : null };
  Object.assign(S.me, patch);
  const m = S.members.find(x => x.id === S.me.id); if (m) Object.assign(m, patch);
  closeSheet(); renderProfile(); reload();
}
action('avatar-pick', openAvatarPicker);
action('avatar-char', el => { const c = pick.cast[Number(el.dataset.i)]; Object.assign(pick, { person: c.person_id, character: c.character }); showScenes(); });
action('avatar-scene', el => { Object.assign(pick, el.dataset.port ? { url: el.dataset.url, x: 50, y: 30, z: 1.2 } : { url: el.dataset.url, x: 50, y: 35, z: 1.6 }); showCrop(); });
action('avatar-back', el => (el.dataset.to === 'cast' ? showCast() : showScenes()));
action('avatar-save', () => setAvatar(pick.url, `${pick.x},${pick.y},${Math.round(pick.z * 10) / 10}`, pick.character));
action('avatar-clear', () => setAvatar(null));

const bannerUrl = u => safeUrl(u) ? u.replace(/\/w(300|780)\//, '/w1280/') : null;
function bannerHtml(m, own) {
  const u = bannerUrl(m.banner);
  return `<div class="pban ${u ? '' : 'empty'}" style="--c:${colorOf(m.name)};${u ? `background-image:url(&quot;${esc(u)}&quot;);background-position:50% ${Number(m.banner_pos) || 50}%` : ''}">
    ${own ? `<button class="pban-b" data-a="banner-pick" aria-label="${u ? 'Banner ändern' : 'Banner wählen'}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg></button>` : ''}</div>`;
}

export const profileId = () => { const h = location.hash.slice(1); return h.startsWith('profil-') ? h.slice(7) : h === 'profil' ? (S.me && S.me.id) : null; };
function renderProfile() {
  const el = $('#profil'), id = profileId();
  if (!S.me || !id) return;
  const own = id === S.me.id, m = own ? S.me : S.members.find(x => x.id === id);
  if (!m) { el.innerHTML = '<p class="mut pempty">Profil nicht gefunden.</p>'; return; }
  const tr = own ? toRate().length : 0;
  el.innerHTML = `${!own ? '<button class="back pback" data-a="back">‹ Zurück</button>' : ''}
    <div class="phero">${bannerHtml(m, own)}
      <div class="pid">${own ? `<button class="avbtn" data-a="avatar-pick" aria-label="Profilbild ändern">${av(m)}<span class="avpen"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg></span></button>` : av(m)}
        <div class="pid-t"><h2>${esc(m.name)}</h2>${m.avatar_label ? `<div class="avas">als ${esc(m.avatar_label)}</div>` : ''}</div></div>
      ${titlesHtml(id)}</div>
    ${tr ? `<button class="b1 wide" data-a="ratemode" style="margin-bottom:28px">${tr} ${tr === 1 ? 'Film' : 'Filme'} bewerten</button>` : ''}
    ${favsHtml(id, own)}
    ${attendanceHtml(id, own)}
    ${trophiesHtml(id, own)}
    ${tabsHtml(id)}
    ${own && S.me.admin ? adminHtml() : ''}
    ${own ? `<div class="pacc"><button class="b2" data-a="pw-set">${S.me.hasPw === false ? 'Passwort festlegen' : 'Passwort ändern'}</button><button class="b2" data-a="logout">Abmelden</button></div>` : ''}`;
}

// ---------- Banner: Szene aus einem Film ----------
let ban = null; // { film, scenes, url, pos }
function openBannerPicker() {
  ban = null;
  const s = openSheet(`<h3>Banner</h3><div class="mut">Such einen Film und wähl eine Szene.</div>
    <div class="search" id="sr-ban" style="margin:16px 0 0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" placeholder="Film suchen…" autocomplete="off" aria-label="Film suchen"><div class="res" hidden></div></div>
    <div id="ban-step"></div>
    ${S.me.banner ? '<div class="sbtn" style="margin-top:16px"><button class="b2" data-a="banner-clear">Banner entfernen</button></div>' : ''}`, 'banner', { full: matchMedia('(max-width:699px)').matches });
  setupSearch(s.querySelector('#sr-ban'), async x => {
    if (!x.tmdb_id) { toast('Zu diesem Eintrag gibt es keine Bilder.'); return false; }
    ban = { film: x };
    await showBanScenes();
    return true;
  });
  setTimeout(() => s.querySelector('#sr-ban input').focus(), 60);
}
const banBody = html => { const b = $('#ban-step'); if (b) b.innerHTML = html; };
async function showBanScenes() {
  $('#sr-ban').hidden = false;
  if (!ban.scenes) {
    banBody('<p class="mut small av-msg">Szenen werden geladen…</p>');
    const d = await fa({ action: 'scenes', tmdb_id: ban.film.tmdb_id });
    ban.scenes = ((d && d.scenes) || []).filter(safeUrl);
  }
  banBody(ban.scenes.length ? `<div class="label av-l">${esc(ban.film.title)} · Szene wählen</div><div class="avscenes">${ban.scenes.map(u => `<button class="avsc" data-a="banner-scene" data-url="${esc(u)}"><img src="${esc(u.replace('/w780/', '/w300/'))}" alt="" loading="lazy"></button>`).join('')}</div>`
    : '<p class="mut small av-msg">Keine Szenen gefunden.</p>');
}
function showBanCrop() {
  $('#sr-ban').hidden = true;
  banBody(`<button class="back" data-a="banner-back">‹ Zurück</button>
    <div class="pban prev" id="ban-prev" style="background-image:url(&quot;${esc(ban.url)}&quot;);background-position:50% ${ban.pos}%"><span class="pban-t">${esc(ban.film.title)}</span></div>
    <label class="fl">Ausschnitt<input class="rng" id="ban-pos" type="range" min="0" max="100" step="1" value="${ban.pos}"></label>
    <div class="sbtn" style="margin-top:14px"><button class="b1" data-a="banner-save">Übernehmen</button></div>`);
  $('#ban-pos').addEventListener('input', e => { ban.pos = Number(e.target.value); $('#ban-prev').style.backgroundPosition = `50% ${ban.pos}%`; });
}
async function setBanner(url, pos, title) {
  const { error } = await sb.rpc('fa_set_banner', { p_url: url, p_pos: pos, p_title: title || null });
  if (error) { toast('Ging nicht: ' + error.message); return; }
  const patch = { banner: url, banner_pos: url ? pos : null, banner_title: url ? title : null };
  Object.assign(S.me, patch);
  const m = S.members.find(x => x.id === S.me.id); if (m) Object.assign(m, patch);
  closeSheet(); renderProfile(); reload();
}
action('banner-pick', openBannerPicker);
action('banner-scene', el => { ban.url = el.dataset.url; ban.pos = 40; showBanCrop(); });
action('banner-back', showBanScenes);
action('banner-save', () => setBanner(ban.url, ban.pos, ban.film.title));
action('banner-clear', () => setBanner(null, null, null));

view('profile', renderProfile);
