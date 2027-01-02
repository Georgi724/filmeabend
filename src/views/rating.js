// Bewerten: Bewertungs-Sheet, „Wann und wo“-Sheet und der Schnell-Bewerten-Modus.
import { S, findMovie, toRate } from '../core/state.js';
import { sb, save } from '../core/data.js';
import { $, esc, fmt1, hue, LABEL, rateColor, today, nightOf, bigPoster, colorOf, meta } from '../core/util.js';
import { action, openSheet, closeSheet, sheetId, render, toast, placePicker, bindPlacePicker, pickedPlace } from '../core/ui.js';

// v > 0: Note · 0: entfernen · -1: nicht gesehen
export async function storeRating(id, v) {
  const m = findMovie(id), me = S.me.id;
  if (m) { delete m.ratings[me]; delete m.unseen[me]; if (v > 0) m.ratings[me] = v; if (v === -1) m.unseen[me] = true; }
  render('header', 'home', 'session', 'watched', 'film');
  const at = new Date().toISOString();
  if (v > 0) return save(sb.from('fa_ratings').upsert({ movie_id: id, member_id: me, rating: v, seen: true, rated_at: at }));
  if (v === -1) return save(sb.from('fa_ratings').upsert({ movie_id: id, member_id: me, rating: null, seen: false, rated_at: at }));
  return save(sb.from('fa_ratings').delete().eq('movie_id', id).eq('member_id', me));
}

// Regler mit Anzeige (Wert + Bezeichnung) verbinden
export function bindSlider(root, onFirst) {
  const rr = root.querySelector('.rng'), val = root.querySelector('[data-val]'), lab = root.querySelector('[data-lab]');
  const show = () => {
    const v = Number(rr.value);
    val.textContent = fmt1(v); val.classList.remove('empty'); val.style.setProperty('--h', hue(v)); val.style.color = rateColor(v);
    lab.textContent = LABEL(v);
    onFirst && onFirst();
  };
  rr.addEventListener('input', show);
  root.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { rr.value = Math.min(10, Math.max(1, Number(rr.value) + Number(b.dataset.step))); show(); }));
  return () => Number(rr.value);
}

// ---------- Bewertungs-Sheet ----------
let readSlider = null;
export function openRate(id) {
  const m = findMovie(id); if (!m || !S.me) return;
  const cur = m.ratings[S.me.id];
  const s = openSheet(`<h3>${esc(m.title)}</h3><div class="mut">Deine Bewertung</div>
    <div class="rv ${cur ? '' : 'empty'}" data-val ${cur ? `style="color:${rateColor(cur)}"` : ''}>${cur ? fmt1(cur) : '–'}</div>
    <div class="rl" data-lab>${cur ? LABEL(cur) : 'Regler ziehen'}</div>
    <input class="rng" type="range" min="1" max="10" step="0.5" value="${cur || 5.5}" aria-label="Bewertung">
    <div class="ticks">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<span>${n}</span>`).join('')}</div>
    <div class="steps"><button data-step="-0.5" aria-label="Minus 0,5">− 0,5</button><button data-step="0.5" aria-label="Plus 0,5">+ 0,5</button></div>
    <div class="sbtn">${cur ? '<button class="b2" data-a="rate-remove">Entfernen</button>' : '<button class="b2" data-a="rate-unseen">Nicht gesehen</button>'}
      <button class="b1" data-a="rate-save" ${cur ? '' : 'disabled'}>Speichern</button></div>`, id);
  readSlider = bindSlider(s, () => { s.querySelector('[data-a="rate-save"]').disabled = false; });
}
const finish = v => { const id = sheetId(); closeSheet(); storeRating(id, v); };
action('rate', el => openRate(el.dataset.id));
action('rate-save', () => finish(readSlider()));
action('rate-remove', () => finish(0));
action('rate-unseen', () => finish(-1));

// ---------- Wann und wo ----------
// Orte zur Auswahl: „Bei …“ für die Runde, dazu eure bisherigen Orte nach Häufigkeit
export const placeOptions = ids => {
  const bei = S.members.filter(x => !ids || ids.includes(x.id)).map(x => 'Bei ' + x.name);
  const count = {}; for (const m of S.movies) if (m.watched_where) count[m.watched_where] = (count[m.watched_where] || 0) + 1;
  const used = Object.entries(count).sort((a, b) => b[1] - a[1]).map(e => e[0]).filter(p => !p.startsWith('Bei ') && !/^flug/i.test(p)).slice(0, 4);
  return [...new Set([...bei, 'Kino', ...used])];
};
export function openWhere(id) {
  const m = findMovie(id); if (!m || !S.me) return;
  const s = openSheet(`<h3>${esc(m.title)}</h3><div class="mut">Wann und wo?</div>
    <label class="fl">Datum<input type="date" id="wd" value="${esc(m.watched_at || nightOf(new Date()))}" max="${today()}"></label>
    <div class="fl">Ort</div>
    ${placePicker(placeOptions(), m.watched_where || '')}
    <div class="sbtn" style="margin-top:18px"><button class="b1" data-a="where-save">Speichern</button></div>`, id);
  bindPlacePicker(s);
}
action('where', el => openWhere(el.dataset.id));
action('where-save', async () => {
  const s = $('#sheet'), id = sheetId();
  const patch = { watched_at: $('#wd').value || null, watched_where: pickedPlace(s) };
  // „Zuhause“ ist kein Ort der Runde, sondern heißt: nicht zusammen geschaut
  if (/^zu ?hause$/i.test((patch.watched_where || '').trim())) { patch.watched_where = null; patch.together = false; }
  closeSheet();
  await save(sb.from('fa_movies').update(patch).eq('id', id));
});

// ---------- Schnell bewerten (Vollbild, Film für Film) ----------
let rm = null;
export const rateModeOpen = () => !!rm;
export function openRateMode() {
  if (!S.me) return;
  rm = { list: toRate(), i: 0, done: 0 };
  if (!rm.list.length) { rm = null; toast('Alles bewertet.'); return; }
  const sw = $('#swiper'); sw.hidden = false; sw.classList.add('ratemode'); document.body.style.overflow = 'hidden';
  $('#sw-btns').hidden = true; $('#sw-undo').hidden = true;
  drawRate();
}
export function closeRateMode() {
  rm = null;
  const sw = $('#swiper'); sw.hidden = true; sw.classList.remove('ratemode'); $('#sw-rate').hidden = true; document.body.style.overflow = '';
}
function drawRate() {
  const m = rm.list[rm.i], st = $('#sw-stack'), r = $('#sw-rate');
  if (!m) {
    $('#sw-count').textContent = ''; r.hidden = true;
    st.innerHTML = `<div class="swend"><h2>Danke</h2><p>${rm.done} ${rm.done === 1 ? 'Film' : 'Filme'} bewertet.</p><button class="b1 wide" data-a="rm-close">Fertig</button></div>`;
    return;
  }
  $('#sw-count').textContent = `${rm.i + 1} / ${rm.list.length}`;
  const bp = bigPoster(m.poster);
  st.innerHTML = `<div class="scard top still" ${bp ? `style="background-image:url(&quot;${esc(bp)}&quot;)"` : ''}>${bp ? '' : `<div class="ph sph" style="--c:${colorOf(m.title)}">${esc(m.title)}</div>`}<div class="shade"></div>
    <div class="info"><h2>${esc(m.title)}</h2><div class="meta">${meta(m)}</div></div></div>`;
  r.hidden = false;
  r.innerHTML = `<div class="rmv" data-val>–</div><div class="rml" data-lab>Regler ziehen</div>
    <input class="rng" type="range" min="1" max="10" step="0.5" value="5.5" aria-label="Bewertung">
    <div class="rmb"><button class="b2" data-a="rm-unseen">Nicht gesehen</button><button class="b1" data-a="rm-save" disabled>Speichern</button></div>
    <button class="rmskip" data-a="rm-skip">Später</button>`;
  readSlider = bindSlider(r, () => { r.querySelector('[data-a="rm-save"]').disabled = false; });
}
const rmNext = () => { rm.i++; drawRate(); };
const rmSave = v => { const m = rm.list[rm.i]; if (!m) return; storeRating(m.id, v); if (v > 0) rm.done++; rmNext(); };
action('ratemode', openRateMode);
action('rm-save', () => rm && rmSave(readSlider()));
action('rm-unseen', () => rm && rmSave(-1));
action('rm-skip', () => rm && rmNext());
action('rm-close', closeRateMode);
