// Anmeldung: Namensauswahl, Einladungscode beim ersten Mal, Passwort danach.
import { S } from '../core/state.js';
import { sb, load, connect, disconnect, fnError } from '../core/data.js';
import { $, esc, av } from '../core/util.js';
import { view, action } from '../core/ui.js';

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
  const pw = f.pw.value;
  f.go.disabled = true; f.err.textContent = '';
  try {
    if (!m.claimed) {
      const { data, error } = await sb.functions.invoke('fa-auth', { body: { action: 'claim', member_id: m.id, code: f.code.value, password: pw } });
      if (error || !data || !data.ok) { f.err.textContent = error ? await fnError(error, 'Das hat nicht geklappt.') : 'Das hat nicht geklappt.'; return; }
      m.claimed = true;
    }
    const { error } = await sb.auth.signInWithPassword({ email: emailFor(m.id), password: pw });
    if (error) { f.err.textContent = /invalid/i.test(error.message) ? 'Passwort stimmt nicht.' : error.message; return; }
    f.reset();
    await enter();
  } finally { f.go.disabled = false; }
});

// Einladungslink: ?einladung=<member_id>.<code> – füllt den Code vor
export function inviteFromUrl() {
  const v = new URLSearchParams(location.search).get('einladung'); if (!v) return null;
  history.replaceState(null, '', location.pathname + location.hash);
  const i = v.lastIndexOf('.');
  return i > 0 ? { id: v.slice(0, i), code: v.slice(i + 1) } : null;
}
export function openInvite(inv) {
  picked = inv.id; renderPicker();
  $('#f-login').code.value = inv.code;
  setTimeout(() => $('#f-login').pw.focus(), 80);
}
