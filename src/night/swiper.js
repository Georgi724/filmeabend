// Swipen im Vollbild: rechts Ja, links Nein, hoch Überspringen.
// Schnelles Swipen ist erlaubt; erst wer mehrmals hintereinander ohne zu lesen durchwischt, wird kurz gebremst.
import { S, memberOf } from '../core/state.js';
import { sb, load, reload, det, getDetails } from '../core/data.js';
import { $, esc, av, bigPoster, colorOf, dur } from '../core/util.js';
import { view, action, toast, renderAll } from '../core/ui.js';
import { deckMovies, myVotes, doneCount } from './session.js';
import { rateModeOpen, closeRateMode } from '../views/rating.js';

const FAST_MS = 1200;   // schneller als das gilt als „nicht gelesen“
const STRIKES = 4;      // so viele schnelle Swipes in Folge, dann Bremse
const BRAKE_MS = 3000;  // Bremse pro Karte, bis wieder normal gelesen wird
let sw = null, deciding = false, lockT = null, lockTick = null;

export async function openSwiper() {
  if (!S.me || !S.session || S.session.status !== 'swipe') return;
  if (S.session.deck.some(id => !S.movies.find(m => m.id === id))) await load();
  const mine = new Set(myVotes(S.me.id).map(v => v.movie_id));
  sw = { fast: 0, hist: [], deck: deckMovies().filter(m => !mine.has(m.id)), i: 0, total: S.session.deck.length };
  $('#swiper').hidden = false;
  document.body.style.overflow = 'hidden';
  draw();
}
export function closeSwiper() {
  clearTimeout(lockT); clearInterval(lockTick);
  $('#sw-btns').classList.remove('locked');
  $('#swiper').hidden = true; document.body.style.overflow = '';
  sw = null;
  renderAll();
}

// Neue Daten während des Swipens: Fortschritt aktualisieren, nachgeladene Karten ergänzen
function refresh() {
  if (!sw || $('#swiper').hidden || sw.i < sw.deck.length) return;
  if (!S.session || S.session.status !== 'swipe') { closeSwiper(); return; }
  const mine = new Set(myVotes(S.me.id).map(v => v.movie_id));
  const rest = deckMovies().filter(m => !mine.has(m.id));
  if (rest.length) { sw.deck = rest; sw.i = 0; }
  draw();
}
view('swiper', refresh);

const cardMeta = m => { const d = det[m.id]; const g = d && d.genres && d.genres.length ? d.genres.slice(0, 3).join(', ') : m.genre; return [m.year, g, dur(m.runtime || (d && d.runtime))].filter(Boolean).map(esc).join(' · '); };
function cardHtml(m, cls) {
  const bp = bigPoster(m.poster);
  // Gruppenvorschläge ohne Hinweis (anonym), Systemvorschläge mit Grund
  const tag = m.added_by ? '' : 'System · ' + esc(m.reason || 'Vorschlag');
  return `<div class="scard ${cls}" data-id="${esc(m.id)}" ${bp ? `style="background-image:url(&quot;${esc(bp)}&quot;)"` : `style="--c:${colorOf(m.title)}"`}>
    ${bp ? '' : `<div class="ph sph">${esc(m.title)}</div>`}
    <div class="shade"></div>
    <div class="stamp yes">Ja</div><div class="stamp no">Nein</div><div class="stamp skip">Überspringen</div>
    <div class="info">${tag ? `<span class="tag sys">${tag}</span>` : ''}
      <h2>${esc(m.title)}</h2><div class="meta" data-meta>${cardMeta(m)}</div>
      <p class="${(m.overview || '').length > 420 ? 'long' : ''}" data-ov>${esc(m.overview || '')}</p></div></div>`;
}
const progressHtml = () => {
  const n = S.session.deck.length;
  return `<div class="prog">${S.session.members.map(memberOf).filter(x => x.id).map(x => { const d = doneCount(x.id); return `<div class="pr">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"><i style="width:${n ? d / n * 100 : 0}%"></i></span><span class="vl">${d >= n ? 'fertig' : d + '/' + n}</span></div>`; }).join('')}</div>`;
};
export { progressHtml };

function draw() {
  if (!sw) return;
  $('#sw-undo').hidden = !sw.hist.length;
  const cur = sw.deck[sw.i], nxt = sw.deck[sw.i + 1], st = $('#sw-stack');
  $('#sw-count').textContent = cur ? `${Math.min(doneCount(S.me.id) + 1, sw.total)} / ${sw.total}` : '';
  if (!cur) {
    // Durch: direkt zurück zur Übersicht – die zeigt den Fortschritt der anderen ohnehin
    st.innerHTML = ''; $('#sw-btns').hidden = true; closeSwiper(); return;
  }
  $('#sw-btns').hidden = false;
  if (sw.lockFor !== cur.id) { sw.lockFor = cur.id; sw.lockUntil = sw.fast >= STRIKES ? Date.now() + BRAKE_MS : 0; sw.shownAt = Math.max(Date.now(), sw.lockUntil); }
  lockUi();
  st.innerHTML = (nxt ? cardHtml(nxt, 'next') : '') + cardHtml(cur, 'top');
  bindDrag(st.querySelector('.scard.top'));
  for (const m of [cur, nxt]) if (m && det[m.id] === undefined) getDetails(m).then(d => {
    const c = st.querySelector(`.scard[data-id="${CSS.escape(m.id)}"]`); if (!c || !d) return;
    c.querySelector('[data-meta]').innerHTML = cardMeta(m);
    const ov = c.querySelector('[data-ov]'); if (!ov.textContent && d.overview) ov.textContent = d.overview;
  });
}

// ---------- Lesezeit ----------
const isLocked = () => sw && sw.lockUntil && Date.now() < sw.lockUntil;
function lockUi() {
  const b = $('#sw-btns'), left = sw ? sw.lockUntil - Date.now() : 0;
  clearTimeout(lockT); clearInterval(lockTick);
  if (left <= 0) { b.classList.remove('locked'); $('#sw-wait').textContent = ''; return; }
  b.classList.add('locked');
  const bar = $('#sw-lockbar');
  bar.style.animation = 'none'; void bar.offsetWidth;
  bar.style.animation = `swlock ${left}ms linear forwards`;
  const tick = () => { const s = Math.ceil((sw ? sw.lockUntil - Date.now() : 0) / 1000); $('#sw-wait').textContent = s > 0 ? `Etwas langsamer · erst lesen · ${s}` : ''; };
  tick(); lockTick = setInterval(tick, 250);
  lockT = setTimeout(() => { clearInterval(lockTick); lockUi(); }, left);
}
function nudgeLock() { const w = $('#sw-wait'); w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake'); }

// ---------- Gesten ----------
function bindDrag(card) {
  let sx = 0, sy = 0, dx = 0, dy = 0, drag = false;
  const stamp = c => card.querySelector('.stamp.' + c);
  const reset = () => { card.style.transform = ''; card.querySelectorAll('.stamp').forEach(x => (x.style.opacity = 0)); };
  card.addEventListener('pointerdown', e => { drag = true; sx = e.clientX; sy = e.clientY; dx = dy = 0; card.setPointerCapture(e.pointerId); card.style.transition = 'none'; });
  card.addEventListener('pointermove', e => {
    if (!drag) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    card.style.transform = `translate(${dx}px,${Math.min(dy, 40)}px) rotate(${dx / 20}deg)`;
    const vert = -dy > Math.abs(dx);
    stamp('yes').style.opacity = vert ? 0 : Math.max(0, dx / 110);
    stamp('no').style.opacity = vert ? 0 : Math.max(0, -dx / 110);
    stamp('skip').style.opacity = vert ? Math.max(0, -dy / 130) : 0;
  });
  const end = () => {
    if (!drag) return; drag = false; card.style.transition = '';
    const v = dx > 110 ? 1 : dx < -110 ? -1 : (-dy > 120 && -dy > Math.abs(dx)) ? 0 : null;
    if (v === null) { reset(); return; }
    if (isLocked()) { nudgeLock(); reset(); return; }
    decide(v);
  };
  card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
}

async function decide(v) {
  if (!sw || deciding) return;
  const m = sw.deck[sw.i]; if (!m) return;
  if (isLocked()) { nudgeLock(); return; }
  deciding = true;
  // Spam-Erkennung: zu schnell → Strike, normal gelesen → zurücksetzen
  sw.fast = Date.now() - (sw.shownAt || 0) < FAST_MS ? sw.fast + 1 : 0;
  const card = $('#sw-stack .scard.top');
  if (card) {
    card.querySelector('.stamp.' + (v === 1 ? 'yes' : v === -1 ? 'no' : 'skip')).style.opacity = 1;
    card.style.transition = 'transform .28s ease-in, opacity .28s';
    card.style.transform = v === 0 ? 'translateY(-120%)' : `translateX(${v * 140}%) rotate(${v * 18}deg)`;
    card.style.opacity = '0';
  }
  const me = S.me.id;
  sw.hist.push({ m, v, sig: m.signals[me], status: m.status });
  setTimeout(() => { sw && sw.i++; deciding = false; draw(); }, 260);
  // Ja/Nein fließen auch ins Geschmacksprofil; Ja holt Systemvorschläge in den Pool
  if (v !== 0) {
    m.signals[me] = v === 1 ? 'up' : 'down'; m.sigAt[me] = new Date().toISOString();
    sb.from('fa_signals').upsert({ movie_id: m.id, member_id: me, value: m.signals[me], updated_at: m.sigAt[me] }).then(() => {});
    if (v === 1 && m.status === 'suggested' && !S.movies.some(o => o !== m && o.tmdb_id && o.tmdb_id === m.tmdb_id && o.status !== 'suggested')) { m.status = 'pool'; sb.from('fa_movies').update({ status: 'pool' }).eq('id', m.id).then(() => {}); }
  }
  S.votes = S.votes.filter(x => !(x.movie_id === m.id && x.member_id === me)).concat({ movie_id: m.id, member_id: me, vote: v });
  const { error } = await sb.from('fa_votes').upsert({ session_id: S.session.id, movie_id: m.id, member_id: me, vote: v });
  if (error) toast('Speichern ging nicht: ' + error.message);
  else if (doneCount(me) >= S.session.deck.length) reload(); // letzte Karte: frisch laden, damit es ohne Warten weitergeht
}

async function undo() {
  if (!sw || deciding || !sw.hist.length) return;
  const h = sw.hist.pop(), m = h.m, me = S.me.id;
  sw.lockFor = m.id; sw.lockUntil = 0; // schon gelesen
  sw.i = Math.max(0, sw.i - 1);
  if (sw.deck[sw.i] !== m) sw.deck.splice(sw.i, 0, m);
  if (h.sig) m.signals[me] = h.sig; else delete m.signals[me];
  m.status = h.status;
  S.votes = S.votes.filter(x => !(x.movie_id === m.id && x.member_id === me));
  draw();
  const ops = [sb.from('fa_votes').delete().eq('session_id', S.session.id).eq('movie_id', m.id).eq('member_id', me)];
  if (h.v !== 0) ops.push(h.sig ? sb.from('fa_signals').upsert({ movie_id: m.id, member_id: me, value: h.sig, updated_at: new Date().toISOString() }) : sb.from('fa_signals').delete().eq('movie_id', m.id).eq('member_id', me));
  if (h.status === 'suggested') ops.push(sb.from('fa_movies').update({ status: 'suggested' }).eq('id', m.id));
  const res = await Promise.all(ops);
  if (res.some(r => r.error)) toast('Rückgängig ging nicht ganz.');
}

action('swipe', openSwiper);
action('sw-yes', () => decide(1));
action('sw-no', () => decide(-1));
action('sw-skip', () => decide(0));
action('sw-undo', undo);
action('sw-close', () => (rateModeOpen() ? closeRateMode() : closeSwiper()));

let wheelT = 0;
$('#swiper').addEventListener('wheel', e => { if (!sw || Date.now() - wheelT < 700) return; if (e.deltaY > 30) { wheelT = Date.now(); decide(0); } }, { passive: true });
document.addEventListener('keydown', e => {
  if ($('#swiper').hidden) return;
  if (e.key === 'Escape') { rateModeOpen() ? closeRateMode() : closeSwiper(); return; }
  if (!sw) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); return; }
  if (e.key === 'ArrowRight') decide(1); else if (e.key === 'ArrowLeft') decide(-1);
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); decide(0); }
});
