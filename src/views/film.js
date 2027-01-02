// Filmseite: Beschreibung, Bewertungen, Datum/Ort, Streaming, Kommentare.
import { S, findMovie, memberOf, nameOf, isTogether } from '../core/state.js';
import { sb, save, det, getDetails } from '../core/data.js';
import { $, esc, av, posterHtml, fmt1, avg, hue, rateColor, dateDe, ago, meta, safeUrl, togetherSwitch } from '../core/util.js';
import { view, action, confirmTap } from '../core/ui.js';

const providerName = n => String(n || '')
  .replace(/\s+(standard|basic)?\s*with ads$/i, '')
  .replace(/\s+(amazon|apple tv|roku premium)\s+channel$/i, '')
  .replace(/\s+kids$/i, '')
  .trim();
function providersHtml(d) {
  if (d === undefined) return '<div class="mut" style="font-size:14px">Lädt…</div>';
  if (!d) return '<div class="mut" style="font-size:14px">Keine Streaming-Infos verfügbar.</div>';
  const p = d.providers || {}, seen = new Set();
  // Varianten zusammenfassen: „Netflix Standard with Ads“, „Paramount+ Amazon Channel“ → ein Eintrag
  const list = [...(p.flatrate || []), ...(p.free || [])].map(x => ({ ...x, name: providerName(x.name) }))
    .filter(x => !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase()));
  if (!list.length) return '<div class="mut" style="font-size:14px">Gerade in keinem Streaming-Abo enthalten.</div><div class="src">Streamingdaten von JustWatch über TMDB</div>';
  return `<div class="pl">${list.slice(0, 10).map(x => `<span class="pi">${safeUrl(x.logo) ? `<img src="${esc(x.logo)}" alt="" loading="lazy">` : ''}${esc(x.name)}</span>`).join('')}</div>
    <div class="src">Im Abo · Streamingdaten von JustWatch über TMDB</div>`;
}

function ratingsHtml(m) {
  const r = m.ratings, vals = Object.values(r), mine = r[S.me.id], a = avg(vals);
  const rated = S.members.filter(x => r[x.id]).sort((x, y) => r[y.id] - r[x.id]);
  const open = S.members.filter(x => !r[x.id]);
  const att = (m.attendees || []).map(memberOf).filter(x => x.id);
  return `<div class="kpis">
      <div class="kpi"><span class="k">Durchschnitt</span><b style="color:${a ? rateColor(a) : 'var(--mut)'}">${a ? fmt1(a) : '–'}</b><small>${vals.length ? `${vals.length} von ${S.members.length - Object.keys(m.unseen).length} bewertet` : 'noch keine Bewertung'}</small></div>
      <button class="kpi tap" data-a="rate" data-id="${esc(m.id)}"><span class="k">Deine Note</span><b ${mine ? `style="color:${rateColor(mine)}"` : 'class="none"'}>${mine ? fmt1(mine) : '–'}</b><small>${mine ? 'ändern' : m.unseen[S.me.id] ? 'nicht gesehen' : 'bewerten'}</small></button>
    </div>
    <button class="line" data-a="where" data-id="${esc(m.id)}"><span><b>${m.watched_at ? esc(dateDe(m.watched_at, true)) : 'Datum hinzufügen'}</b><span class="mut">${m.watched_where ? esc(m.watched_where) : 'Ort hinzufügen'}</span></span>${att.length ? `<span class="avs">${att.map(x => av(x)).join('')}</span>` : ''}<span class="chev">›</span></button>
    ${togetherSwitch('film-together', m.id, isTogether(m), m.together == null ? 'Gilt für alle · automatisch' : 'Gilt für alle')}
    <h4 class="fh">Bewertungen</h4>
    <div class="bars">${rated.map(x => `<div class="bar">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"><i style="width:${r[x.id] * 10}%;--h:${hue(r[x.id])}"></i></span><span class="vl">${fmt1(r[x.id])}</span></div>`).join('')}
      ${open.map(x => `<div class="bar open">${av(x)}<span class="nm">${esc(x.name)}</span><span class="tr"></span><span class="vl">${m.unseen[x.id] ? 'nicht gesehen' : 'offen'}</span></div>`).join('')}</div>`;
}

function renderFilm() {
  const el = $('#film'), m = S.filmId && findMovie(S.filmId);
  if (!S.filmId || !S.me) return;
  if (!m) { el.innerHTML = S.loaded ? '<button class="back" data-a="back">‹ Zurück</button><div class="empty"><h3>Film nicht gefunden</h3></div>' : ''; return; }
  const isWatched = m.status === 'watched';
  const cm = m.comments.map(c => { const who = memberOf(c.member_id); return `<div class="cm">${av(who)}<div class="cb"><div class="ch"><b>${esc(who.name)}</b><span>${esc(ago(c.created_at))}</span>${c.member_id === S.me.id ? `<button class="cx" data-a="comment-del" data-id="${esc(c.id)}" aria-label="Kommentar löschen">Löschen</button>` : ''}</div><p>${esc(c.body)}</p></div></div>`; }).join('');
  const prev = $('#cin'), keep = prev ? { v: prev.value, f: document.activeElement === prev } : null;
  el.innerHTML = `<button class="back" data-a="back">‹ Zurück</button>
    <div class="fhead">${posterHtml(m)}<div><h1>${esc(m.title)}</h1><div class="meta">${meta(m)}</div></div></div>
    ${m.overview ? `<p class="fov">${esc(m.overview)}</p>` : ''}
    ${isWatched ? ratingsHtml(m) : ''}
    <h4 class="fh">Im Abo bei</h4>
    <div class="prov">${providersHtml(det[m.id])}</div>
    <h4 class="fh">Kommentare${m.comments.length ? ` <span class="mut">${m.comments.length}</span>` : ''}</h4>
    <div class="cms">${cm || '<div class="mut" style="font-size:14px;padding:4px 0 8px">Noch keine Kommentare.</div>'}
      <form class="cform" id="cform">${av(S.me)}<input id="cin" placeholder="Kommentar schreiben…" maxlength="1000" autocomplete="off" aria-label="Kommentar"><button class="b1">Senden</button></form></div>
    ${isWatched ? `<div class="facts"><div>Eingetragen von ${esc(m.added_by ? nameOf(m.added_by) : 'System')}</div></div>` : ''}
    ${isWatched && S.me.admin ? `<button class="b2 wide danger" data-a="film-delete" data-id="${esc(m.id)}" style="margin-top:28px">Film entfernen</button>` : ''}`;
  if (keep && $('#cin')) { $('#cin').value = keep.v; if (keep.f) $('#cin').focus(); }
  if (det[m.id] === undefined) getDetails(m).then(() => { if (S.filmId === m.id) renderFilm(); });
}
view('film', renderFilm);

action('film-together', async el => {
  const m = findMovie(el.dataset.id), v = el.dataset.v === '1'; if (!m) return;
  m.together = v; renderFilm();
  await save(sb.from('fa_movies').update({ together: v }).eq('id', m.id));
});

// Admins: geschauten Film komplett entfernen (mit Bewertungen und Kommentaren)
action('film-delete', async el => {
  if (!S.me.admin || !confirmTap(el, 'Wirklich entfernen? Bewertungen gehen verloren')) return;
  const id = el.dataset.id;
  el.disabled = true;
  if (await save(sb.from('fa_movies').delete().eq('id', id))) { S.movies = S.movies.filter(m => m.id !== id); location.hash = 'filme'; }
  else el.disabled = false;
});
action('comment-del', async el => { if (confirmTap(el, 'Wirklich löschen?')) await save(sb.from('fa_comments').delete().eq('id', el.dataset.id)); });
document.addEventListener('submit', async e => {
  if (e.target.id !== 'cform') return;
  e.preventDefault();
  const inp = $('#cin'), body = inp.value.trim(), m = findMovie(S.filmId);
  if (!body || !m) return;
  inp.value = '';
  m.comments.push({ id: 'tmp', member_id: S.me.id, body, created_at: new Date().toISOString() });
  renderFilm(); $('#cin').focus();
  await save(sb.from('fa_comments').insert({ movie_id: m.id, member_id: S.me.id, body: body.slice(0, 1000) }));
});
