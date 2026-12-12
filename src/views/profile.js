// Profil (eigenes unter #profil, fremde unter #profil-<id>): Banner, Kennzahlen, Match, Geschmack, Favoriten; eigenes zusätzlich Admin-Einladungen und Abmelden.
import { S, watched, toRate } from '../core/state.js';
import { sb, fnError } from '../core/data.js';
import { $, esc, av, posterHtml, fmt1, sign, GENRES, LENS, safeUrl, colorOf } from '../core/util.js';
import { view, action, toast, confirmTap, openSheet, closeSheet } from '../core/ui.js';
import { setupSearch } from './search.js';
import { reload } from '../core/data.js';
import { tasteStats } from '../core/recommend.js';

// Geschmack relativ zum eigenen Schnitt – für das eigene oder ein fremdes Profil
function tasteHtml(id, own, name) {
  const t = tasteStats(S.movies, id);
  if (t.n < 5) return `<p class="mut pempty">${own ? 'Ab 5 Bewertungen siehst du hier, welche Genres du besser oder schlechter bewertest als im Schnitt.' : `${esc(name)} hat noch zu wenig bewertet für ein Geschmacksprofil.`}</p>`;
  const gen = t.stats.filter(x => x.f.startsWith('g:') && x.n >= 2 && GENRES[x.f.slice(2)]);
  const likes = gen.filter(x => x.diff >= 0.4).sort((a, b) => b.diff - a.diff).slice(0, 5);
  const dislikes = gen.filter(x => x.diff <= -0.4).sort((a, b) => a.diff - b.diff).slice(0, 4);
  const best = pre => t.stats.filter(x => x.f.startsWith(pre) && x.n >= 2 && x.diff >= 0.3).sort((a, b) => b.diff - a.diff)[0];
  const dec = best('d:'), len = best('l:');
  const mine = watched().filter(m => typeof m.ratings[id] === 'number').sort((a, b) => b.ratings[id] - a.ratings[id]);
  const top = mine.slice(0, 3), flop = mine.length >= 8 ? mine.slice(-3).reverse() : [];
  const row = (x, neg) => `<div class="bar"><span class="nm">${esc(GENRES[x.f.slice(2)])}</span><span class="tr"><i style="width:${Math.max(6, Math.min(100, Math.round(Math.abs(x.diff) / 2.5 * 100)))}%;--h:${neg ? 0 : 120}"></i></span><span class="vl">Ø ${fmt1(x.avg)} <em>${sign(x.diff)}</em></span></div>`;
  const films = list => `<div class="ideas">${list.map(m => `<div class="idea" data-open="${esc(m.id)}" style="cursor:pointer">${posterHtml(m)}<b>${esc(m.title)}</b><small>${fmt1(m.ratings[id])}</small></div>`).join('')}</div>`;
  const W = own ? { exp: `Verglichen mit deinem Schnitt von ${fmt1(t.mean)}: Wie bewertest du Filme eines Genres?`, up: 'Bewertest du besser', down: 'Bewertest du schlechter', none: 'Noch keine klaren Vorlieben: Deine Noten liegen in allen Genres nah an deinem Schnitt.', more: 'Außerdem über deinem Schnitt', fav: 'Deine Favoriten', flop: 'Deine Flops' }
    : { exp: `Verglichen mit ${esc(name)}s Schnitt von ${fmt1(t.mean)}.`, up: 'Bewertet besser', down: 'Bewertet schlechter', none: 'Keine klaren Vorlieben: Die Noten liegen in allen Genres nah am Schnitt.', more: 'Außerdem über dem Schnitt', fav: 'Favoriten', flop: 'Flops' };
  return `<p class="mut pexp">${W.exp}</p>
    ${likes.length ? `<h4 class="fh">${W.up}</h4><div class="bars pbars">${likes.map(x => row(x)).join('')}</div>` : ''}
    ${dislikes.length ? `<h4 class="fh">${W.down}</h4><div class="bars pbars">${dislikes.map(x => row(x, true)).join('')}</div>` : ''}
    ${!likes.length && !dislikes.length ? `<p class="mut pempty">${W.none}</p>` : ''}
    ${dec || len ? `<h4 class="fh">${W.more}</h4><div class="ptags">${dec ? `<span>${dec.f.slice(2)}er-Filme · Ø ${fmt1(dec.avg)}</span>` : ''}${len ? `<span>${esc(LENS[len.f])} · Ø ${fmt1(len.avg)}</span>` : ''}</div>` : ''}
    ${top.length ? `<h4 class="fh">${W.fav}</h4>${films(top)}` : ''}
    ${flop.length ? `<h4 class="fh">${W.flop}</h4>${films(flop)}` : ''}`;
}

// Kennzahlen: bewertet, Schnitt, Abende dabei, eigene Vorschläge geschaut
function factsHtml(id) {
  const w = watched();
  const rated = w.filter(m => typeof m.ratings[id] === 'number');
  const mean = tasteStats(S.movies, id).mean;
  const nights = new Set(w.filter(m => m.watched_at && ((m.attendees || []).includes(id) || typeof m.ratings[id] === 'number')).map(m => m.watched_at)).size;
  const picks = w.filter(m => m.added_by === id || (m.also_by || []).includes(id)).length;
  const f = [[rated.length, rated.length === 1 ? 'Film bewertet' : 'Filme bewertet'], [mean != null ? fmt1(mean) : '–', 'Schnitt'], [nights, nights === 1 ? 'Abend dabei' : 'Abende dabei'], [picks, picks === 1 ? 'Vorschlag geschaut' : 'Vorschläge geschaut']];
  return `<div class="pfacts">${f.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div>`;
}

// Fremdes Profil: Wie gut passt euer Geschmack zusammen?
function matchHtml(id, name) {
  const both = watched().filter(m => typeof m.ratings[id] === 'number' && typeof m.ratings[S.me.id] === 'number');
  if (both.length < 3) return '';
  const diff = both.reduce((a, m) => a + Math.abs(m.ratings[id] - m.ratings[S.me.id]), 0) / both.length;
  const pct = Math.max(0, Math.min(100, Math.round(100 - diff * 22)));
  const fight = both.slice().sort((a, b) => Math.abs(b.ratings[id] - b.ratings[S.me.id]) - Math.abs(a.ratings[id] - a.ratings[S.me.id]))[0];
  const love = both.filter(m => m.ratings[id] >= 8 && m.ratings[S.me.id] >= 8).sort((a, b) => (b.ratings[id] + b.ratings[S.me.id]) - (a.ratings[id] + a.ratings[S.me.id]))[0];
  const fd = Math.abs(fight.ratings[id] - fight.ratings[S.me.id]);
  return `<div class="pmatch"><div class="pm-top"><div class="pm-pct">${pct}<small>%</small></div><div><b>Geschmacks-Match mit dir</b><span class="mut">Ø ${fmt1(diff)} Punkte auseinander · ${both.length} gemeinsame Filme</span></div></div>
    <div class="pm-bar"><i style="width:${pct}%"></i></div>
    ${love ? `<div class="pm-row" data-open="${esc(love.id)}"><span>Beide lieben</span><b>${esc(love.title)}</b><small>${fmt1(love.ratings[S.me.id])} / ${fmt1(love.ratings[id])}</small></div>` : ''}
    ${fd >= 2 ? `<div class="pm-row" data-open="${esc(fight.id)}"><span>Größter Streit</span><b>${esc(fight.title)}</b><small>du ${fmt1(fight.ratings[S.me.id])} · ${esc(name)} ${fmt1(fight.ratings[id])}</small></div>` : ''}</div>`;
}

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
    <p class="mut invnote">Ein Link gilt einmal. „Zurücksetzen“ sperrt das alte Passwort, Bewertungen bleiben erhalten.</p>`;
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
  const text = `Hier ist dein Zugang für unsere Filmabend-App, ${m ? m.name : ''}. Link öffnen und Passwort wählen:`;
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
    ${m.banner_title ? `<span class="pban-t">${esc(m.banner_title)}</span>` : ''}
    ${own ? `<button class="pban-b" data-a="banner-pick">${u ? 'Banner ändern' : 'Banner wählen'}</button>` : ''}</div>`;
}

export const profileId = () => { const h = location.hash.slice(1); return h.startsWith('profil-') ? h.slice(7) : h === 'profil' ? (S.me && S.me.id) : null; };
function renderProfile() {
  const el = $('#profil'), id = profileId();
  if (!S.me || !id) return;
  const own = id === S.me.id, m = own ? S.me : S.members.find(x => x.id === id);
  if (!m) { el.innerHTML = '<p class="mut pempty">Profil nicht gefunden.</p>'; return; }
  const tr = own ? toRate().length : 0;
  el.innerHTML = `${!own ? '<button class="back pback" data-a="back">‹ Zurück</button>' : ''}${bannerHtml(m, own)}
    <div class="phead">${own ? `<button class="avbtn" data-a="avatar-pick" aria-label="Profilbild ändern">${av(m)}<span class="avlbl">Ändern</span></button>` : av(m)}
      <div><h2>${esc(m.name)}</h2>${m.avatar_label ? `<div class="avas">als ${esc(m.avatar_label)}</div>` : ''}${!own && m.is_admin ? '<div class="mut small">Admin</div>' : ''}</div></div>
    ${factsHtml(id)}
    ${!own ? matchHtml(id, m.name) : ''}
    ${tr ? `<button class="b1 wide" data-a="ratemode" style="margin-bottom:28px">${tr} ${tr === 1 ? 'Film' : 'Filme'} bewerten</button>` : ''}
    ${tasteHtml(id, own, m.name)}
    ${own && S.me.admin ? adminHtml() : ''}
    ${own ? '<button class="b2 wide" data-a="logout" style="margin-top:36px">Abmelden</button>' : ''}`;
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
