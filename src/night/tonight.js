// Nach dem Übernehmen: „Heute Abend“ → „Läuft gerade“ → gemeinsame Bewertung.
// „Jetzt bewerten“ setzt rate_at am Abend; über Realtime öffnet sich der Bewertungs-Bildschirm
// auf allen Handys der Runde gleichzeitig. Jeder bewertet für sich, Noten werden erst gezeigt,
// wenn alle fertig sind (oder man selbst bewertet hat und auf „Ergebnis“ tippt).
import { S, memberOf } from '../core/state.js';
import { sb, save, reload } from '../core/data.js';
import { $, esc, av, posterHtml, meta, bigPoster, colorOf, fmt1, hue, LABEL, rateColor, avg, LS } from '../core/util.js';
import { view, action, confirmTap, render, toast } from '../core/ui.js';
import { storeRating } from '../views/rating.js';

const minutesLeft = t => {
  const run = t.movie.runtime || 120;
  return Math.ceil(run - (Date.now() - new Date(t.session.started_at)) / 6e4);
};
// Wer soll bewerten: die Runde, ohne „nicht gesehen“
const raters = t => (t.session.members || []).map(memberOf).filter(x => x.id && !t.movie.unseen[x.id]);
const ratedCount = t => raters(t).filter(x => typeof t.movie.ratings[x.id] === 'number').length;

export function tonightHtml(t) {
  const m = t.movie, s = t.session, mem = (s.members || []).map(memberOf).filter(x => x.id);
  const inRound = (s.members || []).includes(S.me.id);
  let lab = 'Heute Abend', extra = '', acts;
  if (s.rate_at) {
    const n = ratedCount(t), total = raters(t).length;
    lab = n >= total ? 'Bewertet' : 'Bewertung läuft';
    extra = `<div class="tn-prog"><i style="width:${total ? n / total * 100 : 0}%"></i></div><div class="tn-sub">${n} von ${total} haben bewertet</div>`;
    const rated = m.ratings[S.me.id] || m.unseen[S.me.id];
    // Nach dem Film: direkt die nächste Runde (Swipen usw.) für einen zweiten Film
    acts = `<button class="${rated ? 'b2' : 'b1'}" data-a="tn-open">${rated ? 'Ergebnis' : 'Jetzt bewerten'}</button>${!S.session ? `<button class="${rated ? 'b1' : 'b2'}" data-a="night-next">Noch einen Film</button>` : ''}`;
  } else if (s.started_at) {
    const left = minutesLeft(t), run = m.runtime || 120;
    lab = left > 0 ? 'Läuft gerade' : 'Film vorbei?';
    extra = `<div class="tn-prog"><i style="width:${Math.min(100, (run - Math.max(0, left)) / run * 100)}%"></i></div><div class="tn-sub">${left > 0 ? `noch ca. ${left} Min.` : 'Laufzeit ist um'}</div>`;
    acts = inRound ? `<button class="${left > 0 ? 'b2' : 'b1'}" data-a="tn-rate-now">Film vorbei – jetzt bewerten</button>` : '';
  } else {
    acts = (inRound ? '<button class="b1" data-a="tn-start">Film starten</button>' : '') + (!S.session && inRound ? '<button class="b2" data-a="tn-undo">Anderer Film</button>' : '');
  }
  return `<div class="tonight ${s.started_at && !s.rate_at ? 'playing' : ''}">
    <div class="tn-bg" ${m.poster ? `style="background-image:url(&quot;${esc(m.poster)}&quot;)"` : ''}></div>
    <div class="tn-in" data-open="${esc(m.id)}">${posterHtml(m)}<div class="t">
      <span class="tn-lab">${s.started_at && !s.rate_at ? '<i></i>' : ''}${lab}</span>
      <h3>${esc(m.title)}</h3>
      <div class="meta">${[meta(m), m.watched_where ? esc(m.watched_where) : ''].filter(Boolean).join(' · ')}</div>
      <div class="avs">${mem.map(x => av(x)).join('')}</div>
    </div></div>
    ${extra}
    ${acts ? `<div class="acts">${acts}</div>` : ''}
  </div>`;
}

// Fortschritt des laufenden Films jede halbe Minute aktualisieren
setInterval(() => { if (S.tonight && S.tonight.session.started_at && !S.tonight.session.rate_at) render('home'); }, 30000);

const setSession = patch => save(sb.from('fa_sessions').update(patch).eq('id', S.tonight.session.id));
action('tn-start', () => { S.tonight.session.started_at = new Date().toISOString(); render('home'); setSession({ started_at: S.tonight.session.started_at }); });
action('tn-rate-now', el => {
  if (minutesLeft(S.tonight) > 15 && !confirmTap(el, 'Wirklich schon vorbei?')) return;
  S.tonight.session.rate_at = new Date().toISOString();
  setSession({ rate_at: S.tonight.session.rate_at });
  openRateNight();
});
action('tn-open', () => openRateNight());
// Noch nicht gestartet und doch ein anderer Film: Übernahme rückgängig, zurück zum Ergebnis des Abends
action('tn-undo', async el => {
  if (!confirmTap(el, 'Zurück zur Auswahl?')) return;
  const t = S.tonight; if (!t || t.session.started_at) return;
  el.disabled = true;
  const back = t.session.ranking && t.session.ranking.length;
  const r1 = await sb.from('fa_sessions').update(back ? { status: 'done', confirmed_at: null } : { status: 'cancelled' }).eq('id', t.session.id).eq('status', 'confirmed');
  if (r1.error) { toast(r1.error.code === '23505' ? 'Es läuft schon eine neue Runde.' : 'Ging nicht: ' + r1.error.message); el.disabled = false; return; }
  await sb.from('fa_movies').update({ status: 'pool', watched_at: null, watched_where: null, attendees: null, together: null }).eq('id', t.movie.id);
  reload();
});

// ---------- Bewertungs-Bildschirm (Vollbild) ----------
let showResult = false;
const isOpen = () => !$('#ratenight').hidden;

export function openRateNight() {
  if (!S.tonight || !S.tonight.movie) return;
  showResult = false;
  const el = $('#ratenight'); el.hidden = false; document.body.style.overflow = 'hidden';
  draw(true);
}
function closeRateNight() { $('#ratenight').hidden = true; document.body.style.overflow = ''; render('home'); }

function draw(fresh) {
  const t = S.tonight, el = $('#ratenight');
  if (!t || !isOpen()) return;
  const m = t.movie, mine = m.ratings[S.me.id], unseen = m.unseen[S.me.id];
  const R = raters(t), done = ratedCount(t), all = done >= R.length;
  const bp = bigPoster(m.poster);
  const bg = `<div class="rn-bg" ${bp ? `style="background-image:url(&quot;${esc(bp)}&quot;)"` : `style="background:${colorOf(m.title)}"`}></div>`;
  const top = `<button class="rn-x" data-a="rn-close" aria-label="Schließen">✕</button><div class="rn-head">${posterHtml(m)}<div><small>Bewertung</small><h2>${esc(m.title)}</h2></div></div>`;

  // 1) Noch nicht bewertet: eigener Regler, keine fremden Noten sichtbar
  if (!mine && !unseen) {
    if (!fresh && el.querySelector('.rn-slider')) { drawStatus(); return; } // Regler nicht zurücksetzen
    el.innerHTML = `${bg}<div class="rn-in">${top}
      <div class="rn-slider"><div class="rn-val" data-val>–</div><div class="rn-lab" data-lab>Wie fandest du ihn?</div>
        <input class="rng" type="range" min="1" max="10" step="0.5" value="5.5" aria-label="Bewertung">
        <div class="rn-steps"><button data-step="-0.5">− 0,5</button><button data-step="0.5">+ 0,5</button></div>
        <div class="rn-btns"><button class="b2" data-a="rn-unseen">Nicht gesehen</button><button class="b1" data-a="rn-save" disabled>Abgeben</button></div></div>
      <div class="rn-status"></div></div>`;
    bindSlider(el);
    drawStatus();
    return;
  }
  // 2) Abgegeben, andere fehlen noch: nur wer schon fertig ist
  if (!all && !showResult) {
    el.innerHTML = `${bg}<div class="rn-in">${top}
      <div class="rn-wait"><div class="rn-big">${unseen ? '–' : fmt1(mine)}</div><p>${unseen ? 'Als nicht gesehen markiert.' : 'Deine Note ist abgegeben.'}<br>Die Noten der anderen siehst du, sobald alle fertig sind.</p></div>
      <div class="rn-status"></div>
      <div class="rn-btns"><button class="b2" data-a="rn-change">Ändern</button><button class="b2" data-a="rn-result">Ergebnis jetzt zeigen</button></div></div>`;
    drawStatus();
    return;
  }
  // 3) Ergebnis
  const rated = R.filter(x => typeof m.ratings[x.id] === 'number').sort((a, b) => m.ratings[b.id] - m.ratings[a.id]);
  const vals = rated.map(x => m.ratings[x.id]), a = avg(vals);
  const hi = rated[0], lo = rated[rated.length - 1];
  el.innerHTML = `${bg}<div class="rn-in">${top}
    <div class="rn-res"><small>${all ? 'Euer Urteil' : `Zwischenstand · ${done} von ${R.length}`}</small><div class="rn-big" style="color:${a ? rateColor(a) : '#fff'}">${a ? fmt1(a) : '–'}</div><p>${a ? LABEL(a) : ''}</p></div>
    <div class="rn-bars">${rated.map((x, i) => `<div class="rn-bar" style="--d:${i * 120}ms">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"><i style="width:${m.ratings[x.id] * 10}%;--h:${hue(m.ratings[x.id])}"></i></span><b>${fmt1(m.ratings[x.id])}</b></div>`).join('')}
      ${R.filter(x => typeof m.ratings[x.id] !== 'number').map(x => `<div class="rn-bar open">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"></span><b>offen</b></div>`).join('')}</div>
    ${hi && lo && hi !== lo && m.ratings[hi.id] - m.ratings[lo.id] >= 2 ? `<p class="rn-note">Größter Fan: ${esc(hi.name)} · Am kritischsten: ${esc(lo.name)}</p>` : ''}
    <div class="rn-btns"><button class="b2" data-a="rn-change">Meine Note ändern</button><button class="b1" data-a="rn-close">Fertig</button></div></div>`;
  if (all) LS.set('fa_rn_done', S.tonight.session.id);
}
// Wer ist schon fertig (ohne Noten)
function drawStatus() {
  const t = S.tonight, box = $('#ratenight .rn-status'); if (!box) return;
  const R = raters(t), done = ratedCount(t);
  box.innerHTML = `<div class="rn-who">${R.map(x => `<span class="${typeof t.movie.ratings[x.id] === 'number' ? 'ok' : ''}">${av(x)}</span>`).join('')}</div><small>${done} von ${R.length} haben bewertet</small>`;
}
function bindSlider(root) {
  const rr = root.querySelector('.rng'), val = root.querySelector('[data-val]'), lab = root.querySelector('[data-lab]'), btn = root.querySelector('[data-a="rn-save"]');
  const show = () => { const v = Number(rr.value); val.textContent = fmt1(v); val.style.color = rateColor(v); lab.textContent = LABEL(v); btn.disabled = false; };
  rr.addEventListener('input', show);
  root.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { rr.value = Math.min(10, Math.max(1, Number(rr.value) + Number(b.dataset.step))); show(); }));
}
action('rn-save', async () => { const v = Number($('#ratenight .rng').value); await storeRating(S.tonight.movie.id, v); draw(true); });
action('rn-unseen', async () => { await storeRating(S.tonight.movie.id, -1); draw(true); });
action('rn-change', async () => { await storeRating(S.tonight.movie.id, 0); showResult = false; draw(true); });
action('rn-result', () => { showResult = true; draw(true); });
action('rn-close', closeRateNight);

// Live: Bildschirm aktualisieren und bei Start der Bewertungsrunde automatisch öffnen
function sync() {
  const t = S.tonight;
  if (isOpen()) { draw(false); return; }
  if (!t || !t.movie || !t.session.rate_at || !(t.session.members || []).includes(S.me.id)) return;
  if (t.movie.ratings[S.me.id] || t.movie.unseen[S.me.id]) return;          // schon bewertet
  const seen = LS.get('fa_rn_auto', []);
  if (seen.includes(t.session.id) || !$('#swiper').hidden || !$('#reveal').hidden) return;
  LS.set('fa_rn_auto', [...seen.slice(-20), t.session.id]);
  openRateNight();
}
view('ratenight', sync);
