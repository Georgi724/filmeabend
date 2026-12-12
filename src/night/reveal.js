// Die große Auflösung: Trommelwirbel, Poster rattern durch, euer Film.
// Läuft auf jedem Gerät einmal automatisch, sobald das Ergebnis da ist.
import { S, findMovie } from '../core/state.js';
import { $, esc, bigPoster, colorOf, LS } from '../core/util.js';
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
  const n = S.session.members.length;
  const second = r.find(x => x.id !== win.id);
  const fin = wr.pts != null;
  const close = second && (fin ? second.pts === wr.pts || wr.pts - second.pts <= 1 : Math.abs(second.score - wr.score) < 1);
  const bp = bigPoster(win.poster);
  // Kandidaten für das „Durchrattern“: die anderen Filme des Abends, am Ende der Gewinner
  const pool = r.map(x => findMovie(x.id)).filter(m => m && m.id !== win.id && m.poster).slice(0, 10);
  const confetti = Array.from({ length: 40 }, (_, i) => `<i style="--x:${Math.random() * 100}%;--d:${(Math.random() * 1.2).toFixed(2)}s;--r:${Math.round(Math.random() * 360)}deg;--c:${colorOf(i * 7)}"></i>`).join('');

  const el = $('#reveal');
  el.innerHTML = `<div class="rv-stage">
      <p class="rv-intro">${fin ? `${r.length} Filme im Finale.<br>Alle Reihenfolgen sind ausgezählt.` : `${n} haben geswipt.<br>Die Stimmen sind ausgezählt.`}</p>
      <p class="rv-drum">Und euer Film ist …</p>
      <div class="rv-win">
        <div class="rv-confetti">${confetti}</div>
        <div class="rv-poster" id="rv-poster" style="--c:#222"></div>
        <div class="rv-text">
          <h2>${esc(win.title)}</h2>
          <p class="rv-stats">${fin ? `<b>${wr.firsts} von ${n}</b> haben ihn auf Platz 1 · ${wr.pts} Punkte` : `<b>${wr.yes} von ${n}</b> sagen Ja${wr.no ? ` · ${wr.no}× Nein` : ''}`}${close ? ' · ganz knapp' : ''}</p>
          <p class="rv-who">${suggestedBy(win)}</p>
          <div class="rv-acts"><button class="b1" data-a="reveal-take">Den schauen wir</button><button class="b2" data-a="reveal-close">Später</button></div>
        </div>
      </div>
    </div>
    <button class="rv-skip" data-a="reveal-skip">Überspringen</button>`;
  el.hidden = false; el.className = '';
  document.body.style.overflow = 'hidden';
  stop();
  const poster = $('#rv-poster');
  const showPoster = m => { const u = bigPoster(m.poster); poster.style.backgroundImage = u ? `url("${u}")` : ''; poster.textContent = u ? '' : m.title; poster.style.setProperty('--c', colorOf(m.title)); };
  const land = () => { showPoster(win); el.classList.add('landed'); };
  // Ablauf: Intro → Trommelwirbel → Poster rattern immer langsamer durch → Gewinner
  later(100, () => el.classList.add('s-intro'));
  later(1900, () => el.classList.add('s-drum'));
  later(3000, () => {
    el.classList.add('s-spin');
    if (!pool.length) { later(900, land); return; }
    let t = 0, k = 0, delay = 70;
    while (t < 3600) { const m = pool[k++ % pool.length]; later(t, () => showPoster(m)); t += delay; delay *= 1.12; }
    later(t, land);
  });
  window.__rvLand = land;
}
function closeReveal() { stop(); $('#reveal').hidden = true; document.body.style.overflow = ''; }
action('reveal-skip', () => { stop(); $('#reveal').classList.add('s-intro', 's-drum', 's-spin'); window.__rvLand && window.__rvLand(); });
action('reveal-close', closeReveal);
action('reveal-take', () => { const id = S.session && S.session.result; closeReveal(); if (id) openConfirm(id); });
