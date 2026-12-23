// Modul Geld: gemeinsame Ausgaben eintragen, Stand pro Person, wenigste nötige Überweisungen, Erhalt bestätigen.
// Beträge in Cent. Eine Ausgabe während eines Filmabends hängt automatisch an dessen Runde (session_id),
// und die Aufteilung startet mit genau diesen Leuten – ohne dass man etwas anlegen muss.
import { S, memberOf } from '../core/state.js';
import { sb, onLoaded, save } from '../core/data.js';
import { $, esc, av, ago } from '../core/util.js';
import { view, action, render, openSheet, closeSheet, toast, confirmTap } from '../core/ui.js';
import { module, modHero, MODULES } from '../core/modules.js';

const ICON = '<rect x="2" y="6" width="20" height="12" rx="3"/><circle cx="12" cy="12" r="2.5"/>';
const G = { expenses: [], settlements: [], loaded: false };
export const eur = c => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const signed = c => (c > 0 ? '+' : c < 0 ? '−' : '') + eur(Math.abs(c));
const people = () => S.members.filter(m => m.claimed);

// ---------- Rechnen ----------
// Stand: positiv = bekommt Geld. Rest-Cent einer Aufteilung gehen reihum an die ersten in der Liste.
export function balances() {
  const b = {};
  const add = (id, c) => { b[id] = (b[id] || 0) + c; };
  for (const e of G.expenses) {
    add(e.payer, e.amount_cents);
    const n = e.split.length, base = Math.floor(e.amount_cents / n), rest = e.amount_cents - base * n;
    e.split.forEach((id, i) => add(id, -(base + (i < rest ? 1 : 0))));
  }
  for (const s of G.settlements) { add(s.from_id, s.amount_cents); add(s.to_id, -s.amount_cents); }
  return b;
}
// Wenigste Überweisungen: größten Schuldner mit größtem Gläubiger verrechnen, bis alles bei 0 ist
export function transfers(b = balances()) {
  const cred = Object.entries(b).filter(([, v]) => v > 0).map(([id, v]) => ({ id, v })).sort((x, y) => y.v - x.v);
  const debt = Object.entries(b).filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v })).sort((x, y) => y.v - x.v);
  const out = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const amt = Math.min(debt[i].v, cred[j].v);
    if (amt > 0) out.push({ from: debt[i].id, to: cred[j].id, amount: amt });
    debt[i].v -= amt; cred[j].v -= amt;
    if (debt[i].v === 0) i++;
    if (cred[j].v === 0) j++;
  }
  return out;
}

// ---------- Laden ----------
async function loadGeld() {
  if (!S.me) return;
  const [e, s] = await Promise.all([
    sb.from('fa_expenses').select('id,payer,amount_cents,title,split,session_id,created_by,created_at').order('created_at', { ascending: false }).limit(500),
    sb.from('fa_settlements').select('id,from_id,to_id,amount_cents,created_by,created_at').order('created_at', { ascending: false }).limit(500),
  ]);
  G.expenses = e.error ? [] : e.data; G.settlements = s.error ? [] : s.data; G.loaded = true;
  render('geld', 'start');
}
onLoaded(loadGeld);

// ---------- Modul anmelden ----------
module({
  id: 'geld', name: 'Geld', order: 20,
  color: ['#4ade80', '#16a34a', '#0f4a2a', '#0c2417'], icon: ICON,
  sub: () => { if (!G.loaded || !S.me) return ''; const v = balances()[S.me.id] || 0; return v ? signed(v) : 'Alles ausgeglichen'; },
  subClass: () => { const v = S.me ? balances()[S.me.id] || 0 : 0; return v > 0 ? 'pos' : v < 0 ? 'neg' : ''; },
  actions: () => [{ a: 'geld-add', label: 'Ausgabe eintragen', sub: 'Betrag rein, wird auf die Runde aufgeteilt' }],
});

// ---------- Seite ----------
function renderGeld() {
  if (!S.me || location.hash !== '#geld') return;
  const m = MODULES.find(x => x.id === 'geld'), me = S.me.id, b = balances(), mine = b[me] || 0;
  const T = transfers(b);
  const hero = modHero(m, `<div class="mcard">
      <small class="mlab">Dein Stand</small>
      <div class="gstand"><b class="${mine > 0 ? 'pos' : mine < 0 ? 'neg' : ''}">${mine ? signed(mine) : '0,00 €'}</b>
        <button class="b1 sm gadd" data-a="geld-add"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Ausgabe</button></div>
      <small class="mmut">${mine > 0 ? 'Du hast mehr ausgelegt als verbraucht' : mine < 0 ? 'Du hast weniger ausgelegt als verbraucht' : 'Alles ausgeglichen'}</small>
    </div>`);
  const tRow = t => {
    const toMe = t.to === me, fromMe = t.from === me, who = memberOf(toMe ? t.from : fromMe ? t.to : t.from);
    if (toMe) return `<div class="grow">${av(who)}<span class="gt"><b>${esc(who.name)}</b> an dich</span><b class="ga">${eur(t.amount)}</b><button class="b2 sm gok" data-a="geld-got" data-from="${esc(t.from)}" data-amt="${t.amount}">Erhalten</button></div>`;
    if (fromMe) return `<div class="grow">${av(who)}<span class="gt">Du an <b>${esc(who.name)}</b></span><b class="ga neg">${eur(t.amount)}</b></div>`;
    return `<div class="grow other">${av(who)}<span class="gt">${esc(who.name)} an ${esc(memberOf(t.to).name)}</span><span class="ga">${eur(t.amount)}</span></div>`;
  };
  // Verlauf: Ausgaben und bestätigte Zahlungen gemischt, neueste zuerst
  const hist = [...G.expenses.map(e => ({ t: e.created_at, e })), ...G.settlements.map(s => ({ t: s.created_at, s }))].sort((a, b) => b.t.localeCompare(a.t)).slice(0, 25);
  const hRow = ({ e, s }) => {
    if (s) return `<div class="hrow"><span class="hi">↔</span><div class="ht"><b>${esc(memberOf(s.from_id).name)} hat ${esc(memberOf(s.to_id).name)} bezahlt</b><small>${esc(ago(s.created_at))}</small></div><span class="ha">${eur(s.amount_cents)}</span>${s.created_by === me ? `<button class="hx" data-a="geld-del-s" data-id="${esc(s.id)}" aria-label="Löschen">✕</button>` : ''}</div>`;
    const canDel = e.created_by === me || e.payer === me || S.me.admin;
    const tag = e.session_id ? ' · <span class="htag">Filmabend</span>' : '';
    return `<div class="hrow"><span class="hi">€</span><div class="ht"><b>${esc(e.title || 'Ausgabe')}</b><small>${esc(e.payer === me ? 'Du' : memberOf(e.payer).name)} · ${e.split.length} ${e.split.length === 1 ? 'Person' : 'Personen'} · ${esc(ago(e.created_at))}${tag}</small></div><span class="ha">${eur(e.amount_cents)}</span>${canDel ? `<button class="hx" data-a="geld-del" data-id="${esc(e.id)}" aria-label="Löschen">✕</button>` : ''}</div>`;
  };
  $('#geld').innerHTML = hero + `
    <div class="sh gsh"><h4 class="fh">Ausgleichen</h4><span class="mut small">${T.length ? `${T.length} ${T.length === 1 ? 'Überweisung reicht' : 'Überweisungen reichen'}` : ''}</span></div>
    ${T.length ? `<div class="gcard">${T.map(tRow).join('')}</div>` : '<p class="mut pempty">Niemand schuldet jemandem etwas.</p>'}
    <div class="sh gsh"><h4 class="fh">Verlauf</h4></div>
    ${hist.length ? `<div class="gcard">${hist.map(hRow).join('')}</div>` : '<p class="mut pempty">Noch keine Ausgaben. Tipp auf „Ausgabe“, sobald jemand etwas auslegt.</p>'}`;
}
view('geld', renderGeld);

// ---------- Ausgabe eintragen ----------
// Voreinstellung der Aufteilung: Runde des laufenden Abends, sonst des heutigen, sonst alle
function defaultSplit() {
  const s = S.session || (S.tonight && S.tonight.session);
  const ids = s && s.members && s.members.length ? s.members : people().map(m => m.id);
  return ids.filter(id => people().some(m => m.id === id));
}
let form = null;
function openAdd() {
  form = { payer: S.me.id, split: new Set(defaultSplit()), session: (S.session || (S.tonight && S.tonight.session) || {}).id || null };
  openSheet(`<h3>Ausgabe</h3>${form.session ? '<span class="gtagbig">Gehört zum Filmabend</span>' : ''}
    <label class="gamt"><input id="g-amt" inputmode="decimal" placeholder="0,00" autocomplete="off" aria-label="Betrag in Euro"><span>€</span></label>
    <div class="gper" id="g-per"></div>
    <label class="fl">Wofür? <span class="mut">optional</span><input id="g-title" maxlength="60" placeholder="z. B. Pizza" autocomplete="off"></label>
    <div class="label">Bezahlt von</div><div class="gpay" id="g-pay"></div>
    <div class="label">Aufteilen auf <span id="g-n"></span></div><div class="gsplit" id="g-split"></div>
    <div class="sbtn" style="margin-top:18px"><button class="b1" data-a="geld-save">Eintragen</button></div>`, 'geld-add', { full: matchMedia('(max-width:699px)').matches });
  drawForm();
  $('#g-amt').addEventListener('input', drawPer);
  setTimeout(() => $('#g-amt').focus(), 60);
}
const cents = () => { const v = parseFloat(($('#g-amt').value || '').replace(/\./g, '').replace(',', '.')); return isFinite(v) ? Math.round(v * 100) : 0; };
function drawPer() { const c = cents(), n = form.split.size; $('#g-per').innerHTML = c && n ? `je Person <b>${eur(Math.ceil(c / n))}</b>` : '&nbsp;'; }
function drawForm() {
  const P = people();
  $('#g-pay').innerHTML = P.map(x => `<button class="gchip ${form.payer === x.id ? 'on' : ''}" data-a="geld-payer" data-id="${esc(x.id)}">${av(x)}${esc(x.id === S.me.id ? 'Du' : x.name)}</button>`).join('');
  $('#g-split').innerHTML = P.map(x => `<button class="gperson ${form.split.has(x.id) ? 'on' : ''}" data-a="geld-split" data-id="${esc(x.id)}" aria-pressed="${form.split.has(x.id)}">${av(x)}<span>${esc(x.id === S.me.id ? 'Du' : x.name)}</span></button>`).join('');
  $('#g-n').textContent = `· ${form.split.size}`;
  drawPer();
}
action('geld-add', () => { if (S.me) openAdd(); });
action('geld-payer', el => { form.payer = el.dataset.id; drawForm(); });
action('geld-split', el => { const id = el.dataset.id; form.split.has(id) ? form.split.delete(id) : form.split.add(id); drawForm(); });
action('geld-save', async el => {
  const c = cents();
  if (c <= 0) { toast('Bitte einen Betrag eintragen.'); $('#g-amt').focus(); return; }
  if (c > 10000000) { toast('Das ist zu viel auf einmal.'); return; }
  if (!form.split.size) { toast('Wähl mindestens eine Person.'); return; }
  el.disabled = true;
  const row = { payer: form.payer, amount_cents: c, title: $('#g-title').value.trim().slice(0, 60) || null, split: [...form.split], session_id: form.session, created_by: S.me.id };
  const { error } = await sb.from('fa_expenses').insert(row);
  if (error) { toast('Ging nicht: ' + error.message); el.disabled = false; return; }
  closeSheet(); toast(`${eur(c)} eingetragen`); loadGeld();
});
action('geld-got', async el => {
  if (!confirmTap(el, 'Wirklich erhalten?')) return;
  el.disabled = true;
  const { error } = await sb.from('fa_settlements').insert({ from_id: el.dataset.from, to_id: S.me.id, amount_cents: Number(el.dataset.amt), created_by: S.me.id });
  if (error) { toast('Ging nicht: ' + error.message); el.disabled = false; return; }
  loadGeld();
});
action('geld-del', async el => { if (!confirmTap(el, 'Löschen?')) return; if (await save(sb.from('fa_expenses').delete().eq('id', el.dataset.id))) loadGeld(); });
action('geld-del-s', async el => { if (!confirmTap(el, 'Löschen?')) return; if (await save(sb.from('fa_settlements').delete().eq('id', el.dataset.id))) loadGeld(); });
