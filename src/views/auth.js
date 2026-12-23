// Anmeldung: Der persönliche Link loggt direkt ein (ohne Passwort). Wer im Profil ein Passwort gesetzt hat,
// kann sich auf anderen Geräten mit Name + Passwort anmelden. Ohne Link/Passwort kommt man nicht in fremde Konten.
import { S } from '../core/state.js';
import { sb, load, connect, disconnect, fnError } from '../core/data.js';
import { $, esc, av } from '../core/util.js';
import { view, action, render, openSheet, closeSheet, toast } from '../core/ui.js';

const emailFor = id => `${id}@filmeabend-zeta.vercel.app`;
let picked = null;

export function showPicker() {
  const p = $('#picker'); p.hidden = false; p.classList.remove('out', 'boot');
  picked = null;
  renderPicker();
}
function hidePicker() { const p = $('#picker'); p.classList.add('out'); setTimeout(() => (p.hidden = true), 350); }

function renderPicker() {
  if ($('#picker').hidden) return;
  const f = $('#f-login'), m = picked && S.members.find(x => x.id === picked);
  $('#pick-h').textContent = m ? m.name : 'Wer bist du?';
  if (m) {
    $('#people').innerHTML = `<div class="person solo">${av(m)}</div>`;
    $('#pick-sub').textContent = m.claimed ? 'Gib dein Passwort ein.' : 'Öffne deinen persönlichen Link oder gib den Code daraus ein.';
    f.hidden = false;
    f.code.hidden = m.claimed; f.code.required = !m.claimed;
    f.pw.hidden = !m.claimed; f.pw.required = m.claimed;
    f.pw.placeholder = 'Passwort'; f.pw.autocomplete = 'current-password';
    f.go.textContent = m.claimed ? 'Anmelden' : 'Loslegen';
    f.err.textContent = '';
    $('#pw-hint').hidden = !m.claimed;
    setTimeout(() => (m.claimed ? f.pw : f.code).focus(), 50);
    return;
  }
  f.hidden = true;
  $('#pick-sub').textContent = S.loaded ? 'Wähle deinen Namen.' : 'Lade…';
  $('#people').innerHTML = S.loaded ? S.members.map((x, i) =>
    `<button class="person" data-a="pick" data-id="${esc(x.id)}" style="animation-delay:${i * 40}ms">${av(x)}<span>${esc(x.name)}</span></button>`).join('') : '';
}
view('picker', renderPicker);
action('pick', el => { picked = el.dataset.id; renderPicker(); });
action('pick-back', () => { picked = null; renderPicker(); });

// Eingeloggt: Mitglied zum Login suchen und App starten
export async function enter() {
  const { data } = await sb.rpc('fa_me');
  const m = data && S.members.find(x => x.id === data);
  if (!m) { await sb.auth.signOut(); S.me = null; showPicker(); return false; }
  S.me = { id: m.id, name: m.name, admin: !!m.is_admin, avatar: m.avatar || null, avatar_pos: m.avatar_pos, avatar_label: m.avatar_label, banner: m.banner || null, banner_pos: m.banner_pos, banner_title: m.banner_title };
  sb.from('fa_members').select('has_pw').eq('id', m.id).maybeSingle().then(r => { if (r.data && S.me) { S.me.hasPw = r.data.has_pw; render('profile'); } });
  hidePicker();
  connect();
  await load();
  return true;
}

async function logout() {
  disconnect();
  await sb.auth.signOut();
  Object.assign(S, { me: null, session: null, tonight: null, movies: [], votes: [], online: new Set() });
  location.hash = '';
  showPicker();
}
action('logout', logout);

$('#f-login').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, m = S.members.find(x => x.id === picked); if (!m) return;
  f.go.disabled = true; f.err.textContent = '';
  try {
    if (!m.claimed) { const err = await linkLogin(m.id, f.code.value); if (err) f.err.textContent = err; return; }
    const { error } = await sb.auth.signInWithPassword({ email: emailFor(m.id), password: f.pw.value });
    if (error) { f.err.textContent = /invalid/i.test(error.message) ? 'Passwort stimmt nicht.' : error.message; return; }
    f.reset();
    await enter();
  } finally { f.go.disabled = false; }
});

// Persönlicher Link/Code → Sitzung. Gibt bei Fehler den Text zurück, sonst null.
export async function linkLogin(id, code) {
  const { data, error } = await sb.functions.invoke('fa-auth', { body: { action: 'link', member_id: id, code: String(code || '') } });
  if (error || !data || !data.token_hash) return error ? await fnError(error, 'Das hat nicht geklappt.') : 'Das hat nicht geklappt.';
  const v = await sb.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' });
  if (v.error) return 'Anmelden ging nicht: ' + v.error.message;
  const m = S.members.find(x => x.id === id); if (m) m.claimed = true;
  await enter();
  return null;
}

// Einladungslink: ?einladung=<member_id>.<code> – füllt den Code vor
export function inviteFromUrl() {
  const v = new URLSearchParams(location.search).get('einladung'); if (!v) return null;
  history.replaceState(null, '', location.pathname + location.hash);
  const i = v.lastIndexOf('.');
  return i > 0 ? { id: v.slice(0, i), code: v.slice(i + 1) } : null;
}
export async function openInvite(inv) {
  picked = inv.id; renderPicker();
  const f = $('#f-login');
  f.code.value = inv.code; f.hidden = true;
  $('#pick-sub').textContent = 'Melde dich an …';
  const err = await linkLogin(inv.id, inv.code);
  if (err) { renderPicker(); f.code.value = inv.code; f.err.textContent = err; }
}

// ---------- Passwort (optional, im eigenen Profil) ----------
action('pw-set', () => {
  const has = S.me && S.me.hasPw !== false;
  const s = openSheet(`<h3>${has ? 'Passwort ändern' : 'Passwort festlegen'}</h3><div class="mut">${has ? 'Dein Passwort brauchst du nur zum Anmelden auf anderen Geräten.' : 'Damit kannst du dich auf anderen Geräten mit deinem Namen anmelden. Ohne Passwort geht das nur über einen neuen Link.'}</div>
    <form id="f-pw" class="pwf"><input name="pw" type="password" minlength="6" maxlength="72" placeholder="Neues Passwort (mind. 6 Zeichen)" autocomplete="new-password" required aria-label="Neues Passwort">
    <button class="b1" name="go">Speichern</button><output name="err" class="ferr"></output></form>`, 'pw');
  const f = s.querySelector('#f-pw');
  setTimeout(() => f.pw.focus(), 80);
  f.addEventListener('submit', async e => {
    e.preventDefault(); f.go.disabled = true; f.err.textContent = '';
    const { error } = await sb.auth.updateUser({ password: f.pw.value });
    f.go.disabled = false;
    if (error) { f.err.textContent = /different|same/i.test(error.message) ? 'Das ist schon dein Passwort.' : 'Ging nicht: ' + error.message; return; }
    sb.rpc('fa_mark_pw').then(() => {}); if (S.me) S.me.hasPw = true; render('profile');
    closeSheet(); toast('Passwort gespeichert.');
  });
});
