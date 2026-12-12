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
export function openSheet(html, id = '') {
  const s = $('#sheet');
  s.innerHTML = `<div class="box" role="dialog"><div class="grab"></div>${html}</div>`;
  s.dataset.id = id; s.hidden = false; document.body.style.overflow = 'hidden';
  return s;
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
