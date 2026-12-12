// Profil: eigener Geschmack (relativ zum eigenen Schnitt), Favoriten, Admin-Einladungen, Abmelden.
import { S, watched, toRate } from '../core/state.js';
import { sb, fnError } from '../core/data.js';
import { $, esc, av, posterHtml, fmt1, sign, GENRES, LENS, safeUrl } from '../core/util.js';
import { view, action, toast, confirmTap, openSheet, closeSheet } from '../core/ui.js';
import { setupSearch } from './search.js';
import { reload } from '../core/data.js';
import { tasteStats } from '../core/recommend.js';

function tasteHtml() {
  const t = tasteStats(S.movies, S.me.id);
  if (t.n < 5) return '<p class="mut pempty">Ab 5 Bewertungen siehst du hier, welche Genres du besser oder schlechter bewertest als im Schnitt.</p>';
  const gen = t.stats.filter(x => x.f.startsWith('g:') && x.n >= 2 && GENRES[x.f.slice(2)]);
  const likes = gen.filter(x => x.diff >= 0.4).sort((a, b) => b.diff - a.diff).slice(0, 5);
  const dislikes = gen.filter(x => x.diff <= -0.4).sort((a, b) => a.diff - b.diff).slice(0, 4);
  const best = pre => t.stats.filter(x => x.f.startsWith(pre) && x.n >= 2 && x.diff >= 0.3).sort((a, b) => b.diff - a.diff)[0];
  const dec = best('d:'), len = best('l:');
  const top = watched().filter(m => typeof m.ratings[S.me.id] === 'number').sort((a, b) => b.ratings[S.me.id] - a.ratings[S.me.id]).slice(0, 3);
  const row = (x, neg) => `<div class="bar"><span class="nm">${esc(GENRES[x.f.slice(2)])}</span><span class="tr"><i style="width:${Math.max(6, Math.min(100, Math.round(Math.abs(x.diff) / 2.5 * 100)))}%;--h:${neg ? 0 : 120}"></i></span><span class="vl">Ø ${fmt1(x.avg)} <em>${sign(x.diff)}</em></span></div>`;
  return `<p class="mut pexp">Verglichen mit deinem Schnitt von ${fmt1(t.mean)}: Wie bewertest du Filme eines Genres?</p>
    ${likes.length ? `<h4 class="fh">Bewertest du besser</h4><div class="bars pbars">${likes.map(x => row(x)).join('')}</div>` : ''}
    ${dislikes.length ? `<h4 class="fh">Bewertest du schlechter</h4><div class="bars pbars">${dislikes.map(x => row(x, true)).join('')}</div>` : ''}
    ${!likes.length && !dislikes.length ? '<p class="mut pempty">Noch keine klaren Vorlieben: Deine Noten liegen in allen Genres nah an deinem Schnitt.</p>' : ''}
    ${dec || len ? `<h4 class="fh">Außerdem über deinem Schnitt</h4><div class="ptags">${dec ? `<span>${dec.f.slice(2)}er-Filme · Ø ${fmt1(dec.avg)}</span>` : ''}${len ? `<span>${esc(LENS[len.f])} · Ø ${fmt1(len.avg)}</span>` : ''}</div>` : ''}
    ${top.length ? `<h4 class="fh">Deine Favoriten</h4><div class="ideas">${top.map(m => `<div class="idea" data-open="${esc(m.id)}" style="cursor:pointer">${posterHtml(m)}<b>${esc(m.title)}</b><small>${fmt1(m.ratings[S.me.id])}</small></div>`).join('')}</div>` : ''}`;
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


// ---------- Profilbild: Szenenbild oder Poster eines Films ----------
function openAvatarPicker() {
  const s = openSheet(`<h3>Profilbild</h3><div class="mut">Such einen Film und wähl ein Bild daraus.</div>
    <div class="search" id="sr-av" style="margin:16px 0 0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" placeholder="Film suchen…" autocomplete="off" aria-label="Film suchen"><div class="res" hidden></div></div>
    <div id="av-pics"></div>
    ${S.me.avatar ? '<div class="sbtn" style="margin-top:16px"><button class="b2" data-a="avatar-clear">Profilbild entfernen</button></div>' : ''}`, 'avatar');
  setupSearch(s.querySelector('#sr-av'), async x => {
    if (!x.tmdb_id) { toast('Dazu gibt es keine Bilder.'); return false; }
    const box = $('#av-pics');
    box.innerHTML = `<p class="mut small" style="margin:14px 0">Bilder aus „${esc(x.title)}“ werden geladen…</p>`;
    const { data, error } = await sb.functions.invoke('fa-media', { body: { tmdb_id: x.tmdb_id } });
    const pics = error || !data ? [] : [...(data.scenes || []), ...(data.posters || [])].filter(safeUrl);
    box.innerHTML = pics.length ? `<div class="label" style="margin-top:18px">${esc(x.title)}</div><div class="avgrid">${pics.map(u => `<button class="avopt" data-a="avatar-set" data-url="${esc(u)}" style="--c:var(--soft)"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join('')}</div>`
      : '<p class="mut small" style="margin:14px 0">Keine Bilder gefunden.</p>';
    return true;
  });
  setTimeout(() => s.querySelector('#sr-av input').focus(), 60);
}
async function setAvatar(url) {
  const { error } = await sb.rpc('fa_set_avatar', { p_url: url });
  if (error) { toast('Ging nicht: ' + error.message); return; }
  S.me.avatar = url;
  const m = S.members.find(x => x.id === S.me.id); if (m) m.avatar = url;
  closeSheet(); renderProfile(); reload();
}
action('avatar-pick', openAvatarPicker);
action('avatar-set', el => setAvatar(el.dataset.url));
action('avatar-clear', () => setAvatar(null));

function renderProfile() {
  const el = $('#profil'); if (!S.me || location.hash !== '#profil') return;
  const rated = watched().filter(m => typeof m.ratings[S.me.id] === 'number');
  const mean = tasteStats(S.movies, S.me.id).mean;
  const tr = toRate().length;
  el.innerHTML = `<div class="phead"><button class="avbtn" data-a="avatar-pick" aria-label="Profilbild ändern">${av(S.me)}<span class="avlbl">Ändern</span></button><div><h2>${esc(S.me.name)}</h2><div class="mut">${rated.length} ${rated.length === 1 ? 'Film' : 'Filme'} bewertet${mean != null ? ` · dein Schnitt ${fmt1(mean)}` : ''}</div></div></div>
    ${tr ? `<button class="b1 wide" data-a="ratemode">${tr} ${tr === 1 ? 'Film' : 'Filme'} bewerten</button>` : ''}
    ${tasteHtml()}
    ${S.me.admin ? adminHtml() : ''}
    <button class="b2 wide" data-a="logout" style="margin-top:36px">Abmelden</button>`;
}
view('profile', renderProfile);
