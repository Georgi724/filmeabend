// Die große Auflösung: Platz 3, Platz 2, Trommelwirbel, euer Film.
// Läuft auf jedem Gerät einmal automatisch, sobald das Ergebnis da ist.
import { S, findMovie } from '../core/state.js';
import { $, esc, bigPoster, posterHtml, colorOf, LS } from '../core/util.js';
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
  LS.set('fa_revealed', [...seen.slice(-20), S.session.id]);
  openReveal();
}

export function openReveal() {
  const r = ranking(), win = findMovie(S.session.result);
  if (!win) return;
  const wr = r.find(x => x.id === win.id) || { yes: 0, no: 0 };
  const others = r.filter(x => x.id !== win.id).slice(0, 2).map(x => ({ ...x, m: findMovie(x.id) })).filter(x => x.m);
  const n = S.session.members.length;
  const close = r.length > 1 && others[0] && Math.abs(others[0].score - wr.score) < 1;
  const bp = bigPoster(win.poster);
  const place = (x, no) => `<div class="rv-place" data-step="${no}"><span class="rv-no">Platz ${no}</span>${posterHtml(x.m)}<b>${esc(x.m.title)}</b><small>${x.yes}× Ja</small></div>`;
  const confetti = Array.from({ length: 36 }, (_, i) => `<i style="--x:${Math.random() * 100}%;--d:${(Math.random() * 1.2).toFixed(2)}s;--r:${Math.round(Math.random() * 360)}deg;--c:${colorOf(i * 7)}"></i>`).join('');

  const el = $('#reveal');
  el.innerHTML = `<div class="rv-stage">
      <p class="rv-intro" data-step="0">${n} haben geswipt.<br>Die Stimmen sind ausgezählt.</p>
      <div class="rv-podium">${others[1] ? place(others[1], 3) : ''}${others[0] ? place(others[0], 2) : ''}</div>
      <p class="rv-drum" data-step="4">Und euer Film ist …</p>
      <div class="rv-win" data-step="5">
        <div class="rv-confetti">${confetti}</div>
        <div class="rv-poster" ${bp ? `style="background-image:url(&quot;${esc(bp)}&quot;)"` : `style="--c:${colorOf(win.title)}"`}>${bp ? '' : esc(win.title)}</div>
        <h2>${esc(win.title)}</h2>
        <p class="rv-stats"><b>${wr.yes} von ${n}</b> sagen Ja${wr.no ? ` · ${wr.no}× Nein` : ''}${close ? ' · knapp vor ' + esc(others[0].m.title) : ''}</p>
        <p class="rv-who">${suggestedBy(win)}</p>
        <div class="rv-acts"><button class="b1" data-a="reveal-take">Den schauen wir</button><button class="b2" data-a="reveal-close">Später</button></div>
      </div>
    </div>
    <button class="rv-skip" data-a="reveal-skip">Überspringen</button>`;
  el.hidden = false; el.className = '';
  document.body.style.overflow = 'hidden';
  stop();
  const show = k => el.classList.add('s' + k);
  // Ablauf: Intro → Platz 3 → Platz 2 → Trommelwirbel → Gewinner
  later(100, () => show(0));
  later(1900, () => show(3));
  later(3400, () => show(2));
  later(4900, () => show(4));
  later(6900, () => show(5));
}
function closeReveal() { stop(); $('#reveal').hidden = true; document.body.style.overflow = ''; }
action('reveal-skip', () => { stop(); ['0', '3', '2', '4', '5'].forEach(k => $('#reveal').classList.add('s' + k)); });
action('reveal-close', closeReveal);
action('reveal-take', () => { const id = S.session && S.session.result; closeReveal(); if (id) openConfirm(id); });
