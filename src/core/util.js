// Kleine Helfer ohne App-Zustand: DOM, Formatierung, Farben, Konstanten.

export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privater Modus */ } },
};

// ---------- Datum ----------
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => ymd(new Date());
// Ein „Abend“ geht bis 6 Uhr morgens: 1:30 Uhr zählt noch zum Vortag.
export const nightOf = t => ymd(new Date(new Date(t).getTime() - 6 * 3600e3));
export const dateDe = (d, long) => d ? new Date(d + 'T12:00').toLocaleDateString('de-DE', long
  ? { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }
  : { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const ago = t => {
  const m = (Date.now() - new Date(t)) / 6e4;
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${Math.floor(m)} Min.`;
  if (m < 1440) return `vor ${Math.floor(m / 60)} Std.`;
  return new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
};

// ---------- Zahlen ----------
export const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
export const fmt = n => Number.isInteger(n) ? String(n) : Number(n).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const fmt1 = n => Number(n).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const sign = d => (d > 0 ? '+' : '−') + fmt1(Math.abs(d));
export const dur = n => n ? (n >= 60 ? `${Math.floor(n / 60)} Std. ${n % 60 ? (n % 60) + ' Min.' : ''}`.trim() : `${n} Min.`) : '';
export const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const listDe = names => names.length <= 1 ? (names[0] || '') : `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;

// ---------- Noten ----------
export const hue = r => Math.round((Math.max(1, Math.min(10, r)) - 1) / 9 * 120);
export const rateColor = v => `color-mix(in srgb,hsl(${hue(v)} 75% 45%) 80%,var(--ink))`;
export const LABEL = r => r >= 9.5 ? 'Meisterwerk' : r >= 8.5 ? 'Sehr gut' : r >= 7 ? 'Gut' : r >= 5.5 ? 'Okay' : r >= 4 ? 'Mittelmäßig' : r >= 2.5 ? 'Schlecht' : 'Sehr schlecht';

// ---------- Darstellung ----------
const COLORS = ['#f43f5e', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899', '#0ea5e9', '#84cc16'];
export const colorOf = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
// Ausschnitt „x,y,zoom“ (Prozent, Prozent, Faktor) als CSS
export const cropStyle = pos => {
  const [x, y, z] = String(pos || '50,50,1').split(',').map(Number);
  return `object-position:${x}% ${y}%;transform-origin:${x}% ${y}%;transform:scale(${z || 1})`;
};
// Avatar: Initiale auf Farbe, oder Profilbild mit Farbring und Initiale (damit man die Person weiter erkennt)
export const av = (m, cls = '', extra = '') => {
  const ini = esc(String(m.name || '?').trim().charAt(0).toUpperCase());
  const dm = m.id ? ` data-m="${esc(m.id)}"` : '';
  if (m.avatar && safeUrl(m.avatar)) return `<span class="av pic ${cls}"${dm} style="--c:${colorOf(m.name)}"><span class="avi"><img src="${esc(m.avatar)}" alt="" loading="lazy" style="${cropStyle(m.avatar_pos)}"></span><b>${ini}</b>${extra}</span>`;
  return `<span class="av ${cls}"${dm} style="--c:${colorOf(m.name)}">${ini}${extra}</span>`;
};
export const safeUrl = u => (typeof u === 'string' && u.startsWith('https://')) ? u : null;
export const bigPoster = u => safeUrl(u) ? u.replace('/w342/', '/w780/') : null;
export const posterHtml = (m, cls = '') => safeUrl(m.poster)
  ? `<img class="${cls}" src="${esc(m.poster)}" alt="" loading="lazy">`
  : `<div class="ph ${cls}" style="--c:${colorOf(m.title)}">${esc(m.title)}</div>`;

export const GENRES = { 28: 'Action', 12: 'Abenteuer', 16: 'Animation', 35: 'Komödie', 80: 'Krimi', 99: 'Dokumentarfilm', 18: 'Drama', 10751: 'Familie', 14: 'Fantasy', 36: 'Historie', 27: 'Horror', 10402: 'Musik', 9648: 'Mystery', 10749: 'Liebesfilm', 878: 'Science-Fiction', 10770: 'TV-Film', 53: 'Thriller', 10752: 'Kriegsfilm', 37: 'Western' };
export const LENS = { 'l:kurz': 'Kurze Filme (unter 100 Min.)', 'l:mittel': 'Mittlere Länge', 'l:lang': 'Lange Filme (über 2 Std. 20)' };
export const meta = m => [m.year, m.genre, dur(m.runtime)].filter(Boolean).map(esc).join(' · ');

export const TOGETHER = '<svg class="tg" viewBox="0 0 24 24" role="img" aria-label="Zusammen geschaut" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.6c1.9.9 3 2.8 3 5.4"/></svg>';
// Umschalter „Zusammen / Nicht zusammen“ für Film und Serie; auto = nicht von Hand festgelegt
export const togetherSwitch = (act, id, on, auto) => `<div class="tgsw"><div class="seg2" role="group" aria-label="Zusammen geschaut?">
  <button data-a="${act}" data-id="${esc(id)}" data-v="1" aria-pressed="${on}">${TOGETHER}Zusammen geschaut</button>
  <button data-a="${act}" data-id="${esc(id)}" data-v="0" aria-pressed="${!on}">Nicht zusammen</button></div>${auto ? `<small class="mut">${auto}</small>` : ''}</div>`;
export const CHECK = '<svg class="ck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
