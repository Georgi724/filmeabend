// Die große Auflösung: Trommelwirbel, Poster rattern durch, euer Film.
// Läuft auf jedem Gerät einmal automatisch, sobald das Ergebnis da ist.
import { S, findMovie } from '../core/state.js';
import { $, esc, bigPoster, colorOf, LS } from '../core/util.js';
import { serverNow } from '../core/data.js';
import { action } from '../core/ui.js';
import { ranking } from './session.js';
import { openConfirm, suggestedBy } from './view.js';

let timers = [];
const later = (ms, fn) => timers.push(setTimeout(fn, ms));
const stop = () => { timers.forEach(clearTimeout); timers = []; };

export function maybeReveal() {
  if (!S.session || S.session.status !== 'done' || !S.session.result) return;
  if (!(S.session.members || []).includes(S.me.id)) return;
  const seen = LS.get('fa_revealed', []);
  if (seen.includes(S.session.id) || !$('#reveal').hidden || !$('#swiper').hidden) return;
  // Ein paar Minuten nach dem Ergebnis gibt es keine Show mehr, dann steht es einfach auf der Seite
  if (S.session.finished_at && serverNow() - Date.parse(S.session.finished_at) > 5 * 60e3) return;
  LS.set('fa_revealed', [...seen.slice(-20), S.session.id]);
  openReveal();
}

export function openReveal() {
  const r = ranking(), win = findMovie(S.session.result);
  if (!win) return;
  const wr = r.find(x => x.id === win.id) || { yes: 0, no: 0 };
  const n = S.session.members.length;
  const second = r.find(x => x.id !== win.id);
  const fin = wr.pts != null;
  // „ganz knapp“ nur, wenn es wirklich ein Rennen gab (mehrere Leute)
  const close = n > 1 && second && (fin ? wr.pts - second.pts <= 1 : Math.abs(second.score - wr.score) < 1);
  const bp = bigPoster(win.poster);
  // Walze: die anderen Filme des Abends mehrfach hintereinander, dann der Gewinner, dahinter noch zwei
  const others = r.map(x => findMovie(x.id)).filter(m => m && m.id !== win.id).slice(0, 10);
  const reel = [];
  if (others.length) { while (reel.length < 22) reel.push(...others); reel.length = 22; }
  const wi = reel.length; reel.push(win);
  if (others.length) reel.push(others[0], others[1 % others.length]);
  const item = (m, i) => { const u = bigPoster(m.poster); return `<div class="rv-it${i === wi ? ' is-win' : ''}" style="--c:${colorOf(m.title)}${u ? `;background-image:url('${esc(u)}')` : ''}">${u ? '' : esc(m.title)}</div>`; };
  // Konfetti: explodiert aus der Mitte, fällt dann
  const confetti = Array.from({ length: 70 }, (_, i) => {
    const ang = Math.random() * Math.PI * 2, dist = 120 + Math.random() * 260;
    return `<i style="--tx:${Math.round(Math.cos(ang) * dist)}px;--ty:${Math.round(Math.sin(ang) * dist - 80)}px;--d:${(Math.random() * .25).toFixed(2)}s;--r:${Math.round(Math.random() * 360)}deg;--c:${['#fb7185', '#fbbf24', '#ffffff', '#f472b6', '#a78bfa', '#34d399'][i % 6]};--w:${6 + Math.round(Math.random() * 6)}px"></i>`;
  }).join('');
  const words = esc(win.title).split(' ').map((w, i) => `<span style="--i:${i}">${w}</span>`).join(' ');

  const el = $('#reveal');
  el.innerHTML = `<div class="rv-bg" ${bp ? `style="background-image:url('${esc(bp)}')"` : ''}></div>
    <div class="rv-flash"></div>
    <div class="rv-stage">
      <p class="rv-intro">${fin ? `${r.length} Filme im Finale.<br>Alle Reihenfolgen sind ausgezählt.` : `${n} ${n === 1 ? 'hat' : 'haben'} geswipt.<br>Die Stimmen sind ausgezählt.`}</p>
      <p class="rv-drum">Und euer Film ist …</p>
      <div class="rv-win">
        <div class="rv-reelbox">
          <div class="rv-rays"></div>
          <div class="rv-reel"><div class="rv-track" id="rv-track">${reel.map(item).join('')}</div></div>
          <div class="rv-confetti">${confetti}</div>
        </div>
        <div class="rv-text">
          <small class="rv-k">Heute läuft</small>
          <h2>${words}</h2>
          <p class="rv-stats">${fin ? `<b>${wr.firsts} von ${n}</b> ${wr.firsts === 1 ? 'hat' : 'haben'} ihn auf Platz 1 · ${wr.pts} Punkte` : `<b>${wr.yes} von ${n}</b> sagen Ja${wr.no ? ` · ${wr.no}× Nein` : ''}`}${close ? ' · ganz knapp' : ''}</p>
          <p class="rv-who">${suggestedBy(win)}</p>
          <div class="rv-acts"><button class="b1" data-a="reveal-take">Den schauen wir</button><button class="b2" data-a="reveal-close">Später</button></div>
        </div>
      </div>
    </div>
    <button class="rv-skip" data-a="reveal-skip">Überspringen</button>`;
  el.hidden = false; el.className = '';
  document.body.style.overflow = 'hidden';
  stop();
  const track = $('#rv-track');
  const target = () => {
    const it = track.children[wi]; if (!it) return 0;
    return -(it.offsetLeft + it.offsetWidth / 2 - track.parentElement.offsetWidth / 2);
  };
  const land = () => {
    if (el.classList.contains('landed')) return;
    el.classList.add('landed');
    try { navigator.vibrate && navigator.vibrate([30, 40, 80]); } catch (e) {}
  };
  window.__rvLand = () => {
    stop(); el.classList.add('s-intro', 's-drum', 's-spin', 's-slow', 'skipped');
    track.style.transition = 'none'; track.style.transform = `translateX(${target()}px)`;
    land();
  };
  // Ablauf: Intro → Trommelwirbel → Walze läuft an und bremst ab → Blitz, Gewinner.
  // Synchron: alle Geräte rechnen ab demselben Zeitpunkt (Ergebnis in der Datenbank + kurzer Vorlauf, damit es überall angekommen ist).
  const SPIN = others.length ? 4700 : 700, T_DRUM = 1900, T_SPIN = 2900, T_LAND = T_SPIN + SPIN;
  const t0 = S.session.finished_at ? Date.parse(S.session.finished_at) + 2500 : serverNow();
  const el0 = serverNow() - t0; // wie weit die anderen schon sind (negativ = Vorlauf)
  const at = (t, fn) => { const d = t - el0; if (d > 0) later(d, fn); else fn(); };
  if (el0 >= T_LAND) { window.__rvLand(); return; }
  if (el0 < T_DRUM) later(60, () => el.classList.add('s-intro'));
  at(T_DRUM, () => el.classList.add('s-intro', 's-drum'));
  if (el0 < T_SPIN) {
    at(T_SPIN, () => {
      el.classList.add('s-spin');
      track.style.transition = 'none'; track.style.transform = 'translateX(0)';
      requestAnimationFrame(() => requestAnimationFrame(() => {
        track.style.transition = others.length ? `transform ${SPIN / 1000}s cubic-bezier(.12,.62,.1,1)` : 'transform .6s ease-out';
        track.style.transform = `translateX(${target()}px)`;
      }));
    });
    at(T_SPIN + SPIN - 800, () => el.classList.add('s-slow'));
  }
  // Zu spät für die Walze: Trommelwirbel bis zum gemeinsamen Moment, dann direkt die Landung
  at(T_LAND, () => { if (!el.classList.contains('s-spin')) { el.classList.add('s-spin', 's-slow'); track.style.transition = 'none'; track.style.transform = `translateX(${target()}px)`; } land(); });
}
function closeReveal() { stop(); $('#reveal').hidden = true; document.body.style.overflow = ''; }
action('reveal-skip', () => window.__rvLand && window.__rvLand());
action('reveal-close', closeReveal);
action('reveal-take', () => { const id = S.session && S.session.result; closeReveal(); if (id) openConfirm(id); });
