// Filmabend auf der Startseite: Lobby, Swipe-Fortschritt, Ergebnis, „Heute Abend“.
import { S, memberOf, nameOf, findMovie, myIdeas, MAX_IDEAS, isHostOrAdmin } from '../core/state.js';
import { det, getDetails } from '../core/data.js';
import { $, esc, av, posterHtml, meta, ago, listDe, CHECK } from '../core/util.js';
import { view, action, confirmTap, openSheet, closeSheet, sheetId, placePicker, bindPlacePicker, pickedPlace, render } from '../core/ui.js';
import { inSession, isDone, doneCount, allReady, join, setReady, kick, cancel, startSession, startSwipe, finish, ranking, confirm } from './session.js';
import { openSwiper, progressHtml } from './swiper.js';
import { setupSearch } from '../views/search.js';
import { ideasHtml, addIdea } from '../views/home.js';
import { placeOptions } from '../views/rating.js';
import { openReveal, maybeReveal } from './reveal.js';

const head = (title, sub, right = '') => `<div class="sh"><div><div class="live"><i></i>${title}</div><small>${sub}</small></div>${right}</div>`;
const endBtn = () => isHostOrAdmin() ? '<button class="b2 sm" data-a="night-end">Beenden</button>' : '';
export const suggestedBy = m => m.added_by ? `Vorschlag von ${esc(nameOf(m.added_by))}` : `Systemvorschlag${m.reason ? ' · ' + esc(m.reason) : ''}`;

function lobby(mem) {
  const ready = S.session.ready || [], amReady = inSession() && ready.includes(S.me.id);
  const waiting = mem.filter(x => !ready.includes(x.id));
  const others = S.movies.filter(m => m.status === 'pool' && S.session.members.includes(m.added_by) && m.added_by !== S.me.id).length;
  const canKick = isHostOrAdmin();
  $('#sr-sess').hidden = !inSession() || amReady || myIdeas().length >= MAX_IDEAS;
  $('#sess-head').innerHTML = head('Filmabend', `Gestartet von ${esc(nameOf(S.session.host))} · ${esc(ago(S.session.created_at))}`, endBtn())
    + `<div class="label">Dabei · ${mem.length}</div>
    <div class="crew">${mem.map(x => {
      const r = ready.includes(x.id), kickable = canKick && !r && x.id !== S.me.id;
      return `<${kickable ? 'button' : 'span'} class="mate ${r ? 'rdy' : ''}" ${kickable ? `data-a="night-kick" data-id="${esc(x.id)}" title="${esc(x.name)} entfernen"` : ''}>${av(x, '', S.online.has(x.id) ? '<i class="on"></i>' : '')}${esc(x.name)}${r ? CHECK : ''}</${kickable ? 'button' : 'span'}>`;
    }).join('')}${!inSession() ? '<button class="b1 sm" data-a="night-join">Mitmachen</button>' : ''}</div>
    ${inSession() ? `<div class="label">Deine Vorschläge · ${myIdeas().length}/${MAX_IDEAS}</div>${ideasHtml(!amReady)}` : ''}`;
  $('#sess-body').innerHTML = `${others ? `<p class="hint">+ ${others} ${others === 1 ? 'Vorschlag' : 'Vorschläge'} von anderen · siehst du beim Swipen</p>` : ''}
    ${!inSession() ? '' : !amReady ? '<button class="b1 wide" data-a="night-ready" data-v="1">Bereit</button>'
      : waiting.length ? `<button class="b1 wide" disabled>Warte auf ${esc(listDe(waiting.map(x => x.name)))}</button><button class="b2 wide unready" data-a="night-ready" data-v="0">Doch noch was ändern</button>`
      : '<button class="b1 wide" data-a="night-swipe">Swipen starten</button>'}
    ${canKick && waiting.some(x => x.id !== S.me.id) ? '<p class="hint small">Wer gar nicht da ist: auf den Namen tippen, um ihn aus der Runde zu nehmen.</p>' : ''}`;
}

function swiping(mem) {
  const n = S.session.deck.length, left = mem.filter(x => !isDone(x.id));
  $('#sess-head').innerHTML = head('Es wird geswipt', `${n} Filme · ${left.length ? `noch nicht fertig: ${esc(listDe(left.map(x => x.name)))}` : 'alle fertig'}`, endBtn());
  $('#sess-body').innerHTML = `${progressHtml()}
    <div class="acts">
      ${!inSession() ? '<button class="b1" data-a="night-join">Mitmachen</button>' : ''}
      ${inSession() && !isDone(S.me.id) ? `<button class="b1" data-a="swipe">${doneCount(S.me.id) ? 'Weiter swipen' : 'Jetzt swipen'}</button>` : ''}
      ${isHostOrAdmin() && left.length ? '<button class="b2" data-a="night-finish">Ergebnis jetzt zeigen</button>' : ''}
    </div>`;
}

function result() {
  const r = ranking(), win = findMovie(S.session.result) || (r[0] && findMovie(r[0].id));
  if (!win) { $('#sess-head').innerHTML = head('Kein Ergebnis', 'Niemand hat geswipt.', endBtn()); $('#sess-body').innerHTML = ''; return; }
  const wr = r.find(x => x.id === win.id) || { yes: 0, no: 0 };
  const n = S.session.members.length;
  if (det[win.id] === undefined) getDetails(win).then(() => render('session'));
  $('#sess-head').innerHTML = head('Euer Film', `${wr.yes} von ${n} sagen Ja`, endBtn());
  $('#sess-body').innerHTML = `<div class="win" data-open="${esc(win.id)}">${posterHtml(win)}<div class="info">
      <h3>${esc(win.title)}</h3><div class="meta">${meta(win)}</div>
      <div class="who">${suggestedBy(win)}</div></div></div>
    <div class="acts big"><button class="b1" data-a="night-confirm" data-id="${esc(win.id)}">Den schauen wir</button><button class="b2" data-a="night-replay">Nochmal zeigen</button></div>
    ${r.length > 1 ? `<div class="label" style="margin-top:26px">Knapp dahinter</div><div class="ranks">${r.filter(x => x.id !== win.id).slice(0, 4).map(x => {
      const m = findMovie(x.id); if (!m) return '';
      return `<div class="rk">${posterHtml(m)}<div class="t"><b>${esc(m.title)}</b><small>${x.yes}× Ja${x.no ? ` · ${x.no}× Nein` : ''} · ${m.added_by ? esc(nameOf(m.added_by)) : 'System'}</small></div><button class="b2 sm" data-a="night-confirm" data-id="${esc(m.id)}">Lieber den</button></div>`;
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
  else result();
}
view('session', renderSession);
setupSearch($('#sr-sess'), addIdea);

// ---------- Heute Abend (übernommener Film) ----------
export function tonightHtml(t) {
  const m = t.movie, mem = (t.session.members || []).map(memberOf).filter(x => x.id);
  const mine = m.ratings[S.me.id];
  return `<div class="tonight">
    <div class="tn-bg" ${m.poster ? `style="background-image:url(&quot;${esc(m.poster)}&quot;)"` : ''}></div>
    <div class="tn-in" data-open="${esc(m.id)}">${posterHtml(m)}<div class="t">
      <span class="tn-lab">Heute Abend</span>
      <h3>${esc(m.title)}</h3>
      <div class="meta">${[meta(m), m.watched_where ? esc(m.watched_where) : ''].filter(Boolean).join(' · ')}</div>
      <div class="avs">${mem.map(x => av(x)).join('')}</div>
    </div></div>
    <div class="acts"><button class="b1" data-a="rate" data-id="${esc(m.id)}">${mine ? 'Deine Note ändern' : 'Bewerten'}</button><button class="b2" data-a="night-start">Weiterer Film</button></div>
  </div>`;
}

// ---------- Aktionen ----------
action('night-start', el => { if (S.tonight && !confirmTap(el, 'Neue Runde starten?')) return; startSession(); });
action('night-join', join);
action('night-ready', el => { el.disabled = true; setReady(el.dataset.v === '1'); });
action('night-kick', el => { if (confirmTap(el, 'Entfernen?')) kick(el.dataset.id); });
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
  const host = memberOf(S.session.host);
  const s = openSheet(`<h3>${esc(m.title)}</h3><div class="mut">Wo schaut ihr?</div>
    <div class="fl"></div>${placePicker(placeOptions(S.session.members), host.id ? 'Bei ' + host.name : '')}
    <p class="mut small" style="margin:14px 0 0">Der Film wird als heute geschaut eingetragen. Danach kann jeder bewerten.</p>
    <div class="sbtn" style="margin-top:16px"><button class="b1" data-a="night-confirm-go">Los geht's</button></div>`, id);
  bindPlacePicker(s);
}
action('night-confirm', el => openConfirm(el.dataset.id));
action('night-confirm-go', async el => {
  el.disabled = true;
  const id = sheetId(), where = pickedPlace($('#sheet'));
  if (await confirm(id, where)) closeSheet(); else el.disabled = false;
});
