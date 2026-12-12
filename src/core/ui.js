// Oberflächen-Grundlagen: Render-Registry, Toast, Bottom-Sheet, Aktionen.
import { $, esc } from './util.js';

// ---------- Render ----------
// Ansichten melden sich hier an; renderAll() zeichnet alles neu.
const views = new Map();
export const view = (name, fn) => views.set(name, fn);
export const render = (...names) => { for (const n of names) { const f = views.get(n); if (f) f(); } };
export const renderAll = () => { for (const f of views.values()) f(); };

// ---------- Aktionen ----------
// Buttons tragen data-a="name"; Handler bekommen (Element, Event).
const actions = new Map();
export const action = (name, fn) => actions.set(name, fn);
export const runAction = (el, e) => { const f = actions.get(el.dataset.a); if (f) { f(el, e); return true; } return false; };

// Zweistufige Bestätigung im Button selbst („Wirklich …?“)
export function confirmTap(btn, label) {
  if (btn.classList.contains('sure')) return true;
  const old = btn.textContent;
  btn.classList.add('sure'); btn.textContent = label;
  setTimeout(() => { if (btn.isConnected) { btn.classList.remove('sure'); btn.textContent = old; } }, 3000);
  return false;
}

// ---------- Toast ----------
let toastT;
export function toast(t) {
  const el = $('#toast'); el.textContent = t; el.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), 3500);
}

// ---------- Bottom-Sheet ----------
// opts.full: direkt in voller Höhe öffnen (z. B. für längere Auswahlen)
export function openSheet(html, id = '', opts = {}) {
  const s = $('#sheet');
  s.innerHTML = `<div class="box ${opts.full ? 'full' : ''}" role="dialog"><div class="grab" aria-hidden="true"><i></i></div>${html}</div>`;
  s.dataset.id = id; s.hidden = false; document.body.style.overflow = 'hidden';
  bindSheetDrag(s.querySelector('.box'));
  return s;
}
// Am Griff ziehen: hoch = volle Höhe, runter = kleiner bzw. schließen
function bindSheetDrag(box) {
  const grab = box.querySelector('.grab');
  let y0 = null, dy = 0;
  grab.addEventListener('pointerdown', e => { y0 = e.clientY; dy = 0; grab.setPointerCapture(e.pointerId); box.style.transition = 'none'; });
  grab.addEventListener('pointermove', e => { if (y0 === null) return; dy = e.clientY - y0; box.style.transform = dy > 0 ? `translateY(${dy}px)` : ''; });
  const end = () => {
    if (y0 === null) return; y0 = null;
    box.style.transition = ''; box.style.transform = '';
    if (dy < -40) box.classList.add('full');
    else if (dy > 90) { if (box.classList.contains('full') && dy < 260) box.classList.remove('full'); else closeSheet(); }
    else if (Math.abs(dy) < 6) box.classList.toggle('full'); // Tippen auf den Griff
  };
  grab.addEventListener('pointerup', end); grab.addEventListener('pointercancel', end);
}
export const closeSheet = () => { if ($('#sheet').hidden) return; $('#sheet').hidden = true; if ($('#swiper').hidden && $('#reveal').hidden && $('#ratenight').hidden) document.body.style.overflow = ''; };
export const sheetId = () => $('#sheet').dataset.id;

// Ort-Auswahl (Chips + Freitext), genutzt beim Eintragen und beim Übernehmen
export function placePicker(options, current = '') {
  return `<div class="places">${options.map(o => `<button type="button" data-place="${esc(o)}" aria-pressed="${o === current}">${esc(o)}</button>`).join('')}</div>
    <input id="wo" placeholder="Anderer Ort…" maxlength="60" value="${options.includes(current) ? '' : esc(current)}" aria-label="Anderer Ort">`;
}
export function bindPlacePicker(root) {
  root.querySelectorAll('[data-place]').forEach(b => b.addEventListener('click', () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    root.querySelectorAll('[data-place]').forEach(x => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', String(on)); if (on) root.querySelector('#wo').value = '';
  }));
  root.querySelector('#wo').addEventListener('input', () => { if (root.querySelector('#wo').value) root.querySelectorAll('[data-place]').forEach(x => x.setAttribute('aria-pressed', 'false')); });
}
export function pickedPlace(root) {
  const sel = root.querySelector('[data-place][aria-pressed="true"]');
  return ((sel ? sel.dataset.place : root.querySelector('#wo').value.trim()) || '').slice(0, 60) || null;
}
