// Filmabend auf der Startseite: Lobby, Swipe-Fortschritt, Ergebnis, „Heute Abend“.
import { S, memberOf, nameOf, findMovie, myIdeas, MAX_IDEAS, isHostOrAdmin, suggesters } from '../core/state.js';
import { det, getDetails } from '../core/data.js';
import { $, esc, av, posterHtml, meta, ago, listDe, CHECK } from '../core/util.js';
import { view, action, confirmTap, openSheet, closeSheet, sheetId, placePicker, bindPlacePicker, pickedPlace, render } from '../core/ui.js';
import { inSession, isDone, doneCount, allReady, join, setReady, kick, cancel, startSession, startSwipe, finish, ranking, confirm, planOf, finalists, finalOrders, hasOrdered, submitOrder, finishFinal, computeRanking, autoAdvance } from './session.js';
import { openSwiper, progressHtml } from './swiper.js';
import { setupSearch } from '../views/search.js';
import { ideasHtml, addIdea } from '../views/home.js';
import { placeOptions } from '../views/rating.js';
import { openReveal, maybeReveal } from './reveal.js';

const head = (title, sub, right = '') => `<div class="sh"><div><div class="live"><i></i>${title}</div><small>${sub}</small></div>${right}</div>`;
const endBtn = () => isHostOrAdmin() ? '<button class="b2 sm" data-a="night-end">Beenden</button>' : '';
export const suggestedBy = m => m.added_by ? `Vorschlag von ${esc(listDe(suggesters(m).map(nameOf)))}` : `Systemvorschlag${m.reason ? ' · ' + esc(m.reason) : ''}`;

function lobby(mem) {
  const ready = S.session.ready || [], amReady = inSession() && ready.includes(S.me.id);
  const waiting = mem.filter(x => !ready.includes(x.id));
  const others = S.movies.filter(m => m.status === 'pool' && suggesters(m).some(id => S.session.members.includes(id)) && !suggesters(m).includes(S.me.id)).length;
  const canKick = isHostOrAdmin();
  $('#sr-sess').hidden = !inSession() || amReady || myIdeas().length >= MAX_IDEAS;
  const plan = planOf(S.session);
  $('#sess-head').innerHTML = head('Filmabend', plan && plan.place ? `${esc(plan.place)} · gestartet von ${esc(nameOf(S.session.host))}` : `Gestartet von ${esc(nameOf(S.session.host))} · ${esc(ago(S.session.created_at))}`, endBtn())
    + `<div class="crew2"><div class="c2h"><span>Dabei · ${mem.length}</span>${mem.length ? `<span class="c2r">${ready.length >= mem.length ? 'alle bereit' : `${mem.filter(x => ready.includes(x.id)).length}/${mem.length} bereit`}</span>` : ''}</div>
    <div class="c2s">${mem.map(x => {
      const r = ready.includes(x.id), kickable = canKick && !r && x.id !== S.me.id, tag = kickable ? 'button' : 'span';
      return `<${tag} class="c2m ${r ? 'rdy' : ''}" ${kickable ? `data-a="night-kick" data-id="${esc(x.id)}" aria-label="${esc(x.name)} entfernen"` : ''}><span class="c2a">${av(x, '', S.online.has(x.id) ? '<i class="on"></i>' : '')}${r ? `<i class="c2k">${CHECK}</i>` : ''}<i class="c2x">×</i></span><small>${x.id === S.me.id ? 'Du' : esc(x.name)}</small></${tag}>`;
    }).join('')}${!inSession() ? '<button class="c2m join" data-a="night-join"><span class="c2a"><span class="av plus">+</span></span><small>Mitmachen</small></button>' : ''}</div></div>
    ${inSession() ? `<div class="label">Deine Vorschläge · ${myIdeas().length}/${MAX_IDEAS}</div>${ideasHtml(!amReady)}` : ''}`;
  $('#sess-body').innerHTML = `${others ? `<p class="hint">+ ${others} von anderen</p>` : ''}
    ${!inSession() ? '' : !amReady ? '<button class="b1 wide" data-a="night-ready" data-v="1">Bereit</button>'
      : waiting.length ? `<button class="b1 wide" disabled>Warte auf ${esc(listDe(waiting.map(x => x.name)))}</button><button class="b2 wide unready" data-a="night-ready" data-v="0">Doch noch was ändern</button>`
      : '<button class="b1 wide" data-a="night-swipe">Swipen starten</button>'}
    ${canKick && waiting.some(x => x.id !== S.me.id) ? '<p class="hint small">Person antippen = aus der Runde nehmen</p>' : ''}`;
}

function swiping(mem) {
  const n = S.session.deck.length, left = mem.filter(x => !isDone(x.id));
  $('#sess-head').innerHTML = head('Es wird geswipt', `${n} Filme · ${left.length ? `noch nicht fertig: ${esc(listDe(left.map(x => x.name)))}` : 'alle fertig'}`, endBtn());
  if (!left.length) autoAdvance();
  $('#sess-body').innerHTML = `${progressHtml()}
    <div class="acts">
      ${!inSession() ? '<button class="b1" data-a="night-join">Mitmachen</button>' : ''}
      ${inSession() && !isDone(S.me.id) ? `<button class="b1" data-a="swipe">${doneCount(S.me.id) ? 'Weiter swipen' : 'Jetzt swipen'}</button>` : ''}
      ${isHostOrAdmin() && left.some(x => x.id !== S.me.id) ? '<button class="skipall" data-a="night-finish">Nicht warten – Ergebnis jetzt zeigen</button>' : ''}
    </div>`;
}

// ---------- Finale: jeder sortiert die Top-Filme ----------
let ord = null, dragging = false, editing = false;
function myOrder() {
  const f = finalists(), sid = S.session.id, saved = finalOrders()[S.me.id];
  if (ord && ord.sid === sid && ord.ids.length === f.length) return ord.ids;
  let ids = Array.isArray(saved) ? saved.slice() : null;
  if (!ids) {
    // Start: eigene Ja zuerst, sonst nach Swipe-Ergebnis
    const sc = Object.fromEntries(computeRanking().map(x => [x.id, x.score]));
    const mine = Object.fromEntries(S.votes.filter(v => v.member_id === S.me.id).map(v => [v.movie_id, v.vote]));
    ids = f.slice().sort((a, b) => (mine[b] || 0) - (mine[a] || 0) || (sc[b] || 0) - (sc[a] || 0));
  }
  ord = { sid, ids };
  return ids;
}
function finalRound(mem) {
  if (dragging) return;
  const f = finalists(), done = hasOrdered(S.me.id), waiting = mem.filter(x => !hasOrdered(x.id));
  if (!waiting.length) autoAdvance();
  const sc = Object.fromEntries(computeRanking().map(x => [x.id, x]));
  $('#sess-head').innerHTML = head('Finale', `Top ${f.length} aus ${S.session.deck.length} Filmen · ${waiting.length ? `noch offen: ${esc(listDe(waiting.map(x => x.name)))}` : 'alle fertig'}`, endBtn());
  if (!inSession()) { $('#sess-body').innerHTML = `<p class="hint">Die Runde sortiert gerade ihre Favoriten.</p>`; return; }
  const locked = done && !editing;
  const ids = myOrder();
  $('#sess-body').innerHTML = `<p class="hint fin-hint">${locked ? 'Abgegeben' : 'Ziehen zum Sortieren · oben = Favorit'}</p>
    <div class="fin ${locked ? 'locked' : ''}" id="fin">${ids.map((id, i) => {
      const m = findMovie(id); if (!m) return ''; const x = sc[id] || { yes: 0, no: 0 };
      return `<div class="fr" data-id="${esc(id)}"><span class="fn">${i + 1}</span>${posterHtml(m)}<div class="t"><b>${esc(m.title)}</b><small>${[m.year, `${x.yes}× Ja`].filter(Boolean).join(' · ')}</small></div>${locked ? '' : '<span class="grip" aria-hidden="true"><i></i><i></i><i></i></span>'}</div>`;
    }).join('')}</div>
    <div class="acts big">${locked ? `<button class="b1" disabled>${waiting.length ? `Warte auf ${esc(listDe(waiting.map(x => x.name)))}` : 'Wird ausgewertet…'}</button><button class="b2" data-a="fin-edit">Ändern</button>`
      : `<button class="b1" data-a="fin-send">${done ? 'Speichern' : 'Abgeben'}</button>`}</div>
    ${isHostOrAdmin() && waiting.some(x => x.id !== S.me.id) ? '<button class="skipall" data-a="fin-force">Nicht warten – Ergebnis jetzt zeigen</button>' : ''}`;
  if (!locked) bindSort($('#fin'));
}
// Sortieren per Ziehen (Finger oder Maus), ganze Zeile greifbar
function bindSort(list) {
  list.querySelectorAll('.fr').forEach(row => row.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const rows = [...list.children], from = rows.indexOf(row), h = row.offsetHeight + 8, y0 = e.clientY;
    let to = from, moved = false;
    dragging = true; row.setPointerCapture(e.pointerId); row.classList.add('drag');
    const move = ev => {
      const dy = ev.clientY - y0; if (Math.abs(dy) > 4) moved = true;
      row.style.transform = `translateY(${dy}px)`;
      to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
      rows.forEach((r, i) => { const pos = r === row ? to : from < to && i > from && i <= to ? i - 1 : from > to && i < from && i >= to ? i + 1 : i; r.querySelector('.fn').textContent = pos + 1; });
      rows.forEach((r, i) => { if (r === row) return; r.style.transform = from < to && i > from && i <= to ? `translateY(${-h}px)` : from > to && i < from && i >= to ? `translateY(${h}px)` : ''; });
    };
    const up = () => {
      row.removeEventListener('pointermove', move); row.removeEventListener('pointerup', up); row.removeEventListener('pointercancel', up);
      dragging = false;
      if (moved && to !== from) { const ids = ord.ids; ids.splice(to, 0, ids.splice(from, 1)[0]); if (navigator.vibrate) navigator.vibrate(8); }
      render('session');
    };
    row.addEventListener('pointermove', move); row.addEventListener('pointerup', up); row.addEventListener('pointercancel', up);
  }));
}
action('fin-send', async el => { el.disabled = true; if (await submitOrder(myOrder().slice())) editing = false; else el.disabled = false; render('session'); });
action('fin-edit', () => { editing = true; render('session'); });
action('fin-force', el => { if (confirmTap(el, 'Noch nicht alle fertig – trotzdem?')) finishFinal(); });

function result() {
  const r = ranking(), win = findMovie(S.session.result) || (r[0] && findMovie(r[0].id));
  if (!win) { $('#sess-head').innerHTML = head('Kein Ergebnis', 'Niemand hat geswipt.', endBtn()); $('#sess-body').innerHTML = ''; return; }
  const wr = r.find(x => x.id === win.id) || { yes: 0, no: 0 };
  const n = S.session.members.length;
  if (det[win.id] === undefined) getDetails(win).then(() => render('session'));
  $('#sess-head').innerHTML = head('Euer Film', wr.pts != null ? `${wr.firsts} von ${n} haben ihn auf Platz 1` : `${wr.yes} von ${n} sagen Ja`, endBtn());
  $('#sess-body').innerHTML = `<div class="win" data-open="${esc(win.id)}">${posterHtml(win)}<div class="info">
      <h3>${esc(win.title)}</h3><div class="meta">${meta(win)}</div>
      <div class="who">${suggestedBy(win)}</div></div></div>
    <div class="acts big"><button class="b1" data-a="night-confirm" data-id="${esc(win.id)}">Den schauen wir</button><button class="b2" data-a="night-replay">Nochmal zeigen</button></div>
    ${r.length > 1 ? `<div class="label" style="margin-top:26px">${wr.pts != null ? 'Im Finale' : 'Knapp dahinter'}</div><div class="ranks">${r.filter(x => x.id !== win.id).slice(0, 4).map(x => {
      const m = findMovie(x.id); if (!m) return '';
      return `<div class="rk">${posterHtml(m)}<div class="t"><b>${esc(m.title)}</b><small>${x.pts != null ? `${x.pts} Punkte · ${x.firsts}× Platz 1` : `${x.yes}× Ja${x.no ? ` · ${x.no}× Nein` : ''}`} · ${m.added_by ? esc(listDe(suggesters(m).map(nameOf))) : 'System'}</small></div><button class="b2 sm" data-a="night-confirm" data-id="${esc(m.id)}">Lieber den</button></div>`;
    }).join('')}</div>` : ''}`;
  maybeReveal();
}

function renderSession() {
  const box = $('#sess'), open = S.me && S.session;
  box.hidden = !open;
  if (!open) { $('#sr-sess').hidden = true; return; }
  const mem = (S.session.members || []).map(memberOf).filter(x => x.id);
  if (S.session.status !== 'lobby') $('#sr-sess').hidden = true;
  if (S.session.status === 'lobby') lobby(mem);
  else if (S.session.status === 'swipe') swiping(mem);
  else if (S.session.status === 'final') finalRound(mem);
  else result();
}
view('session', renderSession);
setupSearch($('#sr-sess'), addIdea);

// ---------- Aktionen ----------
action('night-start', el => { if (S.tonight && !confirmTap(el, 'Neue Runde starten?')) return; startSession(); });
action('night-next', () => startSession(null, true));
action('night-join', join);
action('night-ready', el => { el.disabled = true; setReady(el.dataset.v === '1'); });
action('night-kick', el => {
  if (el.classList.contains('sure')) return kick(el.dataset.id);
  el.classList.add('sure'); setTimeout(() => el.isConnected && el.classList.remove('sure'), 3000);
});
action('night-end', el => { if (confirmTap(el, 'Wirklich beenden?')) cancel(); });
action('night-swipe', async el => {
  el.disabled = true; el.textContent = 'Filme werden zusammengestellt…';
  if (await startSwipe()) openSwiper(); else { el.disabled = false; el.textContent = 'Swipen starten'; }
});
action('night-finish', el => { if (confirmTap(el, 'Noch nicht alle fertig – trotzdem?')) finish(); });
action('night-replay', () => openReveal(true));

// Film übernehmen: Ort wählen, dann wird er als heute geschaut eingetragen
export function openConfirm(id) {
  const m = findMovie(id); if (!m) return;
  const host = memberOf(S.session.host), plan = planOf(S.session);
  const opts = placeOptions(S.session.members), def = plan && plan.place ? plan.place : host.id ? 'Bei ' + host.name : '';
  const s = openSheet(`<h3>${esc(m.title)}</h3><div class="mut">Wo schaut ihr?</div>
    <div class="fl"></div>${placePicker(def && !opts.includes(def) ? [def, ...opts] : opts, def)}
    <p class="mut small" style="margin:14px 0 0">Wird als heute geschaut eingetragen.</p>
    <div class="sbtn" style="margin-top:16px"><button class="b1" data-a="night-confirm-go">Los geht's</button></div>`, id);
  bindPlacePicker(s);
}
action('night-confirm', el => openConfirm(el.dataset.id));
action('night-confirm-go', async el => {
  el.disabled = true;
  const id = sheetId(), where = pickedPlace($('#sheet'));
  if (await confirm(id, where)) closeSheet(); else el.disabled = false;
});
