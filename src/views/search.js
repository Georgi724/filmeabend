// Filmsuche (TMDB über Edge Function) mit Tastatursteuerung.
import { sb } from '../core/data.js';
import { S } from '../core/state.js';
import { esc, posterHtml, safeUrl } from '../core/util.js';

export function setupSearch(root, onPick) {
  const input = root.querySelector('input'), box = root.querySelector('.res');
  let t, seq = 0, items = [], sel = -1;
  const draw = html => { box.innerHTML = html; box.hidden = !html; };
  const paint = () => {
    const q = input.value.trim();
    draw(items.map((x, i) => `<button class="hit ${i === sel ? 'sel' : ''}" data-i="${i}">${posterHtml(x)}<span class="t"><b>${esc(x.title)}</b><small>${[x.year, x.genre].filter(Boolean).map(esc).join(' · ')}</small></span><span class="plus">+</span></button>`).join('')
      + (q ? `<button class="hit ${sel === items.length ? 'sel' : ''}" data-i="manual"><span class="ph" style="--c:#777">?</span><span class="t"><b>„${esc(q)}“</b><small>Ohne Datenbank hinzufügen</small></span><span class="plus">+</span></button>` : ''));
  };
  input.addEventListener('input', () => {
    clearTimeout(t);
    const q = input.value.trim();
    if (q.length < 2) { items = []; draw(''); return; }
    draw('<div class="note">Suche…</div>');
    t = setTimeout(async () => {
      const my = ++seq;
      const { data, error } = await sb.functions.invoke('fa-search', { body: { q } });
      if (my !== seq) return;
      items = error ? [] : (data?.results || []);
      sel = -1; paint();
      if (error) box.insertAdjacentHTML('afterbegin', '<div class="note">Filmdatenbank gerade nicht erreichbar.</div>');
    }, 280);
  });
  input.addEventListener('keydown', e => {
    if (box.hidden) return;
    const max = items.length;
    if (e.key === 'ArrowDown') { sel = Math.min(max, sel + 1); paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); paint(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(sel < 0 ? (items.length ? 0 : 'manual') : sel === max ? 'manual' : sel); }
    else if (e.key === 'Escape') { draw(''); input.blur(); }
  });
  box.addEventListener('click', e => { const b = e.target.closest('.hit'); if (b) pick(b.dataset.i === 'manual' ? 'manual' : Number(b.dataset.i)); });
  document.addEventListener('click', e => { if (!root.contains(e.target)) box.hidden = true; });
  input.addEventListener('focus', () => { if (input.value.trim().length >= 2 && box.innerHTML) box.hidden = false; });
  async function pick(i) {
    // Nur das gerade sichtbare Suchfeld darf etwas eintragen (verhindert, dass z. B. die versteckte
    // „Geschaut“-Suche einen Treffer übernimmt, während man im Profilbild-Fenster sucht)
    if (!root.offsetParent || root.closest('[hidden]')) return;
    const q = input.value.trim();
    const x = i === 'manual' ? { title: q.slice(0, 120) } : items[i];
    if (!x || !x.title) return;
    if (await onPick(x)) { input.value = ''; items = []; draw(''); }
  }
}

// Datenbankzeile aus einem Suchtreffer
export const movieRow = x => ({
  title: String(x.title).slice(0, 120), year: Number.isInteger(x.year) ? x.year : null, genre: x.genre || null,
  genre_ids: Array.isArray(x.genre_ids) ? x.genre_ids : undefined, tmdb_rating: x.tmdb_rating ?? undefined,
  poster: safeUrl(x.poster), overview: x.overview ? String(x.overview).slice(0, 1000) : null,
  ext_id: x.ext_id || null, tmdb_id: Number.isInteger(x.tmdb_id) ? x.tmdb_id : null, added_by: S.me.id,
});
export const sameMovie = (a, x) => (x.ext_id && a.ext_id === x.ext_id) || (a.title.toLowerCase() === String(x.title).toLowerCase() && (!x.year || !a.year || a.year === x.year));
export const blankMovie = row => ({ ...row, signals: {}, sigAt: {}, ratings: {}, unseen: {}, comments: [] });
