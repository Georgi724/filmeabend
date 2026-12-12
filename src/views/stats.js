// Statistik: Notenverteilung, Top/Flop, Streitfilme, Personen, TMDB-Vergleich, Reihen, Genres, Jahrzehnte, Orte, Länge.
import { S, watched, nameOf, memberOf } from '../core/state.js';
import { sb } from '../core/data.js';
import { $, esc, av, posterHtml, fmt, fmt1, avg, sign, hue, rateColor, GENRES, plural } from '../core/util.js';
import { view, action } from '../core/ui.js';
import { seriesState } from './series.js';

let person = null, top = 'top', genreSort = 'n', allNights = false, confirmed = null;
const decade = m => m.year ? Math.floor(m.year / 10) * 10 : null;

const frow = (m, right, sub) => `<div class="srow" data-open="${esc(m.id)}">${posterHtml(m)}<div class="t"><b>${esc(m.title)}</b><small>${sub || [m.year, (m.genre_ids || []).slice(0, 2).map(g => GENRES[g]).filter(Boolean).join(', ')].filter(Boolean).map(esc).join(' · ')}</small></div>${right}</div>`;
const score = v => `<span class="sv" style="color:${rateColor(v)}">${fmt1(v)}</span>`;
const barRow = (name, n, max, a, title) => `<div class="sbar" title="${esc(title)}"><span class="nm">${esc(name)}</span><span class="tr"><i style="width:${Math.max(3, n / max * 100)}%;${a != null ? `--h:${hue(a)}` : ''}" class="${a == null ? 'na' : ''}"></i></span><span class="vl">${n}<em>${a != null ? 'Ø ' + fmt1(a) : ''}</em></span></div>`;
const seg = (key, cur, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-a="${key}" data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;

function histogram(vals, P) {
  if (!vals.length) return '';
  const steps = Array.from({ length: 19 }, (_, i) => 1 + i / 2);
  const bins = steps.map(st => vals.filter(v => Math.min(10, Math.max(1, Math.round(v * 2) / 2)) === st).length);
  const max = Math.max(1, ...bins);
  return `<h4 class="fh">Notenverteilung${P ? '' : ' · alle Einzelnoten'}</h4>
    <div class="hist">${bins.map((n, i) => `<div class="hb${steps[i] % 1 ? ' half' : ''}" title="Note ${fmt(steps[i])}: ${n}×"><span class="hbt">${n ? `<i style="height:${Math.max(3, n / max * 100)}%;--h:${hue(steps[i])}"><span class="hn">${n}</span></i>` : ''}</span><small>${steps[i] % 1 ? '&nbsp;' : steps[i]}</small></div>`).join('')}</div>`;
}

function peopleTable(W) {
  const rows = S.members.map(x => {
    const mine = W.filter(m => typeof m.ratings[x.id] === 'number');
    if (!mine.length) return { x, n: 0 };
    const diffs = mine.map(m => { const o = Object.entries(m.ratings).filter(([k]) => k !== x.id).map(e => e[1]); return o.length ? m.ratings[x.id] - avg(o) : null; }).filter(d => d != null);
    return { x, n: mine.length, a: avg(mine.map(m => m.ratings[x.id])), dev: avg(diffs), q: mine.length / W.length };
  }).sort((a, b) => (b.a ?? -1) - (a.a ?? -1));
  return `<h4 class="fh">Personen</h4><div class="ptab">
    <div class="pth"><span></span><span></span><span>Ø</span><span>vs. Rest</span><span>Bewertet</span></div>
    ${rows.map(r => `<div class="pr2" data-a="stats-person" data-id="${esc(r.x.id)}">${av(r.x)}<span class="nm">${esc(r.x.name)}</span>
      <span class="n" style="${r.a != null ? `color:${rateColor(r.a)}` : ''}">${r.a != null ? fmt1(r.a) : '–'}</span>
      <span class="n">${r.dev != null ? sign(r.dev) : '–'}</span>
      <span class="q"><span class="trk"><i style="width:${Math.round((r.q || 0) * 100)}%"></i></span><small>${r.n}/${W.length}</small></span></div>`).join('')}
  </div>
  <p class="mut snote">„vs. Rest“: wie viel höher oder niedriger jemand die gleichen Filme bewertet als die anderen. Tippen zeigt die Ansicht der Person.</p>`;
}


// ---------- Filmabend-Verlauf ----------
// Ein Filmabend = ein Datum, an dem ihr mindestens einen Film geschaut habt (mehrere Filme am selben Tag = ein Abend).
// Abende, die über die App ausgesucht und übernommen wurden, bekommen Runde und Ja-Stimmen dazu.
async function loadConfirmed() {
  if (confirmed) return;
  confirmed = [];
  const { data } = await sb.from('fa_sessions').select('result,members,ranking,confirmed_at').eq('status', 'confirmed');
  confirmed = data || [];
  renderStats();
}
// Abende aus den geschauten Filmen bilden
function buildNights(W) {
  const by = new Map();
  for (const m of W) if (m.watched_at) (by.get(m.watched_at) || by.set(m.watched_at, []).get(m.watched_at)).push(m);
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, films]) => {
    const sess = (confirmed || []).find(c => films.some(f => f.id === c.result));
    // Dabei: Runde des Abends bzw. eingetragene Teilnehmer; bei älteren Abenden alle, die einen der Filme bewertet haben
    const known = [...(sess ? sess.members : []), ...films.flatMap(f => f.attendees || [])];
    const ids = known.length ? known : films.flatMap(f => Object.keys(f.ratings));
    const who = S.members.filter(x => ids.includes(x.id));
    const r = sess && (sess.ranking || []).find(x => x.id === sess.result);
    return { date, films, where: [...new Set(films.map(f => f.watched_where).filter(Boolean))].join(', '), who, sess, yes: r ? r.yes : null, n: sess ? sess.members.length : 0, a: avg(films.flatMap(f => Object.values(f.ratings))) };
  });
}
function nightsHtml(nights) {
  if (!nights.length) return '';
  const list = allNights ? nights : nights.slice(0, 5);
  const day = d => new Date(d + 'T12:00');
  return `<h4 class="fh">Filmabende</h4>
    <div class="nights">${list.map(n => {
      const d = day(n.date), f = n.films;
      return `<div class="night" data-open="${esc(f[0].id)}">
        <div class="ncal"><small>${esc(d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', ''))}</small><b>${d.getDate()}</b><small>${esc(d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', ''))}</small></div>
        <div class="npst">${f.slice(0, 3).map(m => posterHtml(m)).join('')}</div>
        <div class="nt"><b>${esc(f.map(m => m.title).join(' · '))}</b>
          <small>${[n.where && esc(n.where), n.a != null ? `<span style="color:${rateColor(n.a)}">Ø ${fmt1(n.a)}</span>` : '', n.sess ? `<span class="napp">per App${n.yes != null ? ` · ${n.yes}/${n.n} Ja` : ''}</span>` : ''].filter(Boolean).join(' · ')}</small></div>
        ${n.who.length ? `<span class="navs">${n.who.map(x => av(x)).join('')}</span>` : ''}
      </div>`;
    }).join('')}</div>
    ${nights.length > 5 ? `<button class="b2 sm nmore" data-a="stats-nights">${allNights ? 'Weniger anzeigen' : `Alle ${nights.length} Abende anzeigen`}</button>` : ''}`;
}

// ---------- Auf einen Blick (laufend aktuell) ----------
function reviewHtml(W, nights) {
  const Y = W, N = nights; // alle Filme und Abende, aktualisiert sich mit jedem Eintrag
  if (Y.length < 3) return '';
  const cards = [];
  const mins = Y.reduce((s, m) => s + (m.runtime || 0), 0);
  cards.push(['Filmabende', N.length, `${plural(Y.length, 'Film', 'Filme')} · ${Math.round(mins / 60)} Stunden`]);
  const best = Y.filter(m => Object.keys(m.ratings).length >= 2).sort((a, b) => avg(Object.values(b.ratings)) - avg(Object.values(a.ratings)))[0];
  if (best) cards.push(['Bester Film', esc(best.title), `Ø ${fmt1(avg(Object.values(best.ratings)))} von ${Object.keys(best.ratings).length}`, best]);
  const worst = Y.filter(m => Object.keys(m.ratings).length >= 2).sort((a, b) => avg(Object.values(a.ratings)) - avg(Object.values(b.ratings)))[0];
  if (worst && worst !== best) cards.push(['Reinfall', esc(worst.title), `Ø ${fmt1(avg(Object.values(worst.ratings)))}`, worst]);
  const fight = Y.map(m => { const v = Object.entries(m.ratings).sort((a, b) => b[1] - a[1]); return v.length < 2 ? null : { m, hi: v[0], lo: v[v.length - 1], d: v[0][1] - v[v.length - 1][1] }; }).filter(Boolean).sort((a, b) => b.d - a.d)[0];
  if (fight && fight.d >= 2) cards.push(['Größter Streit', esc(fight.m.title), `${esc(nameOf(fight.hi[0]))} ${fmt(fight.hi[1])} vs. ${esc(nameOf(fight.lo[0]))} ${fmt(fight.lo[1])}`, fight.m]);
  const pc = {}; N.forEach(n => n.where && (pc[n.where] = (pc[n.where] || 0) + 1));
  const place = Object.entries(pc).sort((a, b) => b[1] - a[1])[0];
  if (place) cards.push(['Lieblingsort', esc(place[0]), `${plural(place[1], 'Abend', 'Abende')}`]);
  const mc = {}; Y.forEach(m => { if (!m.watched_at) return; const k = m.watched_at.slice(0, 7); mc[k] = (mc[k] || 0) + 1; });
  const month = Object.entries(mc).sort((a, b) => b[1] - a[1])[0];
  if (month) cards.push(['Stärkster Monat', esc(new Date(month[0] + '-15').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })), plural(month[1], 'Film', 'Filme')]);
  if (N[0]) { const d = Math.round((Date.now() - new Date(N[0].date + 'T20:00')) / 864e5); cards.splice(1, 0, ['Letzter Abend', d <= 0 ? 'Heute' : d === 1 ? 'Gestern' : `vor ${d} Tagen`, esc(N[0].films.map(f => f.title).join(', ')), N[0].films[0]]); }
  const ser = seriesState().sort((a, b) => b.n - a.n)[0];
  if (ser && ser.n >= 2) cards.push(['Lieblingsreihe', esc(ser.name), `${ser.n} von ${ser.total} Teilen`]);
  return `<h4 class="fh">Auf einen Blick</h4>
    <div class="review">${cards.map(([k, v, sub, m], i) => `<div class="rc" style="--i:${i}" ${m ? `data-open="${esc(m.id)}"` : ''}>${m && m.poster ? `<div class="rc-bg" style="background-image:url(&quot;${esc(m.poster)}&quot;)"></div>` : ''}<small>${k}</small><b>${v}</b><span>${sub}</span></div>`).join('')}</div>`;
}

// ---------- Abzeichen (Test) ----------
function badgesHtml(W) {
  const ppl = S.members.map(x => {
    const mine = W.filter(m => typeof m.ratings[x.id] === 'number');
    const diffs = mine.map(m => { const o = Object.entries(m.ratings).filter(([k]) => k !== x.id).map(e => e[1]); return o.length ? m.ratings[x.id] - avg(o) : null; }).filter(d => d != null);
    return { x, n: mine.length, dev: avg(diffs), spread: avg(diffs.map(Math.abs)), tens: mine.filter(m => m.ratings[x.id] >= 9.5).length, low: mine.filter(m => m.ratings[x.id] <= 4).length };
  }).filter(p => p.n >= 3);
  if (ppl.length < 2) return '';
  const wins = {}; (confirmed || []).forEach(c => { const m = W.find(f => f.id === c.result); if (m && m.added_by) wins[m.added_by] = (wins[m.added_by] || 0) + 1; });
  const host = {}; W.forEach(m => { const h = S.members.find(x => m.watched_where === 'Bei ' + x.name); if (h) host[h.id] = (host[h.id] || 0) + 1; });
  const pick = (arr, f, ok = () => true) => arr.filter(ok).sort((a, b) => f(b) - f(a))[0];
  const B = [];
  const add = (p, title, why, sym) => p && B.push({ p, title, why, sym });
  const crit = pick(ppl, p => -(p.dev ?? 0), p => p.dev != null && p.dev < -0.2);
  add(crit, 'Kritiker', `bewertet im Schnitt ${fmt1(Math.abs(crit?.dev || 0))} unter den anderen`, '◆');
  const fan = pick(ppl, p => p.dev ?? 0, p => p.dev != null && p.dev > 0.2);
  add(fan, 'Fan', `bewertet im Schnitt ${fmt1(fan?.dev || 0)} über den anderen`, '♥');
  const odd = pick(ppl, p => p.spread ?? 0, p => p.spread != null && p !== crit && p !== fan);
  add(odd, 'Querdenker', `liegt am weitesten vom Rest weg (Ø ${fmt1(odd?.spread || 0)} Punkte)`, '↯');
  const cons = pick(ppl, p => -(p.spread ?? 9), p => p.spread != null && p !== odd);
  add(cons, 'Stimme der Gruppe', `liegt am nächsten am Gruppenschnitt`, '≈');
  const busy = pick(ppl, p => p.n);
  add(busy, 'Bewertungsmaschine', `${busy.n} Filme bewertet`, '✓');
  const ten = pick(ppl, p => p.tens, p => p.tens >= 2);
  add(ten, 'Großzügig mit der 10', `${ten?.tens} Filme mit 9,5 oder 10`, '★');
  const hostTop = Object.entries(host).sort((a, b) => b[1] - a[1])[0];
  if (hostTop && hostTop[1] >= 2) add({ x: memberOf(hostTop[0]) }, 'Gastgeber', `${hostTop[1]} Filme bei ${esc(memberOf(hostTop[0]).name)}`, '⌂');
  const winTop = Object.entries(wins).sort((a, b) => b[1] - a[1])[0];
  if (winTop) add({ x: memberOf(winTop[0]) }, 'Trüffelschwein', `${plural(winTop[1], 'Vorschlag hat', 'Vorschläge haben')} gewonnen`, '◎');
  return `<h4 class="fh">Abzeichen</h4><div class="badges">${B.map(b => `<div class="badge"><span class="bav">${av(b.p.x)}<i>${b.sym}</i></span><div><b>${esc(b.title)} · ${esc(b.p.x.name)}</b><small>${b.why}</small></div></div>`).join('')}</div>`;
}

function renderStats() {
  const el = $('#stats'); if (!S.me || location.hash !== '#stats') return;
  const P = person, who = P && S.members.find(x => x.id === P);
  const val = m => P ? m.ratings[P] : avg(Object.values(m.ratings));
  const W = watched(), R = W.filter(m => typeof val(m) === 'number');
  const head = who ? `<button class="stback" data-a="stats-group">‹ Ganze Gruppe</button><div class="stwho">${av(who)}<b>${esc(who.name)}</b></div>` : '';
  if (!W.length) { el.innerHTML = head + '<p class="mut pempty">Noch keine geschauten Filme.</p>'; return; }
  if (confirmed === null) loadConfirmed();
  const nights = buildNights(W);
  const out = [head, P ? '' : reviewHtml(W, nights), P ? '' : nightsHtml(nights), histogram(P ? R.map(val) : W.flatMap(m => Object.values(m.ratings)), P)];

  // Top / Flop
  const sorted = R.slice().sort((a, b) => val(b) - val(a));
  if (R.length >= 2) out.push(`<div class="sh"><h4 class="fh">${top === 'top' ? 'Am besten bewertet' : 'Am schlechtesten bewertet'}</h4>${seg('stats-top', top, [['top', 'Top'], ['flop', 'Flop']])}</div>
    <div class="slist">${(top === 'top' ? sorted.slice(0, 5) : sorted.slice(-5).reverse()).map(m => frow(m, score(val(m)))).join('')}</div>`);

  if (!P) {
    // Streitfilme: größte Spannweite der Noten
    const fights = W.map(m => { const e = Object.entries(m.ratings).sort((a, b) => b[1] - a[1]); return e.length < 2 ? null : { m, hi: e[0], lo: e[e.length - 1], d: e[0][1] - e[e.length - 1][1] }; })
      .filter(x => x && x.d >= 2).sort((a, b) => b.d - a.d).slice(0, 4);
    if (fights.length) out.push(`<h4 class="fh">Streitfilme</h4><div class="slist">${fights.map(x => frow(x.m, `<span class="sv">${fmt1(x.d)}</span>`, `${esc(nameOf(x.hi[0]))} ${fmt(x.hi[1])} · ${esc(nameOf(x.lo[0]))} ${fmt(x.lo[1])}`)).join('')}</div>`);
    out.push(peopleTable(W));
    out.push(badgesHtml(W));
  } else {
    const dev = R.map(m => { const o = Object.entries(m.ratings).filter(([k]) => k !== P).map(e => e[1]); return o.length ? { m, d: m.ratings[P] - avg(o), o: avg(o) } : null; })
      .filter(Boolean).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 5);
    if (dev.length) out.push(`<h4 class="fh">Wo ${esc(who.name)} anders denkt als der Rest</h4><div class="slist">${dev.map(x => frow(x.m, `<span class="sv ${x.d > 0 ? 'up' : 'dn'}">${sign(x.d)}</span>`, `${fmt1(x.m.ratings[P])} statt Ø ${fmt1(x.o)}`)).join('')}</div>`);
  }

  // Wir vs. TMDB
  const vs = R.filter(m => m.tmdb_rating).map(m => ({ m, d: val(m) - m.tmdb_rating })).sort((a, b) => b.d - a.d);
  if (vs.length >= 4) {
    const up = vs.filter(x => x.d >= 0.5).slice(0, 3), dn = vs.filter(x => x.d <= -0.5).slice(-3).reverse();
    const line = x => frow(x.m, `<span class="sv ${x.d > 0 ? 'up' : 'dn'}">${sign(x.d)}</span>`, `${fmt1(val(x.m))} statt ${fmt1(x.m.tmdb_rating)} bei TMDB`);
    out.push(`<h4 class="fh">${P ? esc(who.name) : 'Wir'} vs. TMDB · im Schnitt ${sign(avg(vs.map(x => x.d)))}</h4><div class="slist">${[...up, ...dn].map(line).join('')}</div>`);
  }

  // Filmreihen
  const ser = seriesState().sort((a, b) => b.n / b.total - a.n / a.total || b.total - a.total);
  if (!P && ser.length) out.push(`<h4 class="fh">Filmreihen</h4><div class="sbars">${ser.map(x => { const full = x.n >= x.total; return `<div class="sbar" title="${esc(x.name)}: ${x.n} von ${x.total}${x.next ? ' · als Nächstes ' + esc(x.next.title) : ''}"><span class="nm">${esc(x.name)}</span><span class="tr"><i class="${full ? '' : 'na'}" style="width:${Math.max(3, x.n / x.total * 100)}%;${full ? '--h:130' : ''}"></i></span><span class="vl">${x.n}/${x.total}<em>${full ? 'komplett' : ''}</em></span></div>`; }).join('')}</div>`);

  // Genres
  const gIds = [...new Set(W.flatMap(m => m.genre_ids || []))].filter(g => GENRES[g]);
  const gs = gIds.map(g => { const ms = W.filter(m => (m.genre_ids || []).includes(g)); return { g, n: ms.length, a: avg(ms.filter(m => R.includes(m)).map(val)) }; })
    .sort((a, b) => genreSort === 'n' ? b.n - a.n || (b.a || 0) - (a.a || 0) : (b.a ?? -1) - (a.a ?? -1));
  const gmax = Math.max(1, ...gs.map(x => x.n));
  if (gs.length > 1) out.push(`<div class="sh"><h4 class="fh">Genres</h4>${seg('stats-genres', genreSort, [['n', 'Anzahl'], ['a', 'Note']])}</div>
    <div class="sbars">${gs.slice(0, 10).map(x => barRow(GENRES[x.g], x.n, gmax, x.a, `${GENRES[x.g]}: ${x.n} Filme${x.a != null ? ', Ø ' + fmt1(x.a) : ''}`)).join('')}</div>`);

  // Jahrzehnte
  const decs = [...new Set(W.map(decade).filter(Boolean))].sort();
  const ds = decs.map(d => { const ms = W.filter(m => decade(m) === d); return { d, n: ms.length, a: avg(ms.filter(m => R.includes(m)).map(val)) }; });
  const dmax = Math.max(1, ...ds.map(x => x.n));
  if (ds.length > 1) out.push(`<h4 class="fh">Jahrzehnte</h4><div class="sbars">${ds.map(x => barRow(x.d + 'er', x.n, dmax, x.a, `${x.d}er: ${x.n} Filme`)).join('')}</div>`);

  // Orte
  const pc = {}; W.forEach(m => { if (m.watched_where) pc[m.watched_where] = (pc[m.watched_where] || 0) + 1; });
  const pl = Object.entries(pc).sort((a, b) => b[1] - a[1]);
  const pmax = Math.max(1, ...pl.map(x => x[1]));
  if (pl.length) out.push(`<h4 class="fh">Orte</h4><div class="sbars">${pl.slice(0, 6).map(([p, n]) => barRow(p, n, pmax, null, `${p}: ${n}`)).join('')}</div>`);

  // Länge
  const rt = W.filter(m => m.runtime).sort((a, b) => b.runtime - a.runtime);
  if (rt.length >= 3) out.push(`<h4 class="fh">Länge</h4><div class="slist">${frow(rt[0], `<span class="sv">${rt[0].runtime} Min.</span>`, 'Längster Film')}${frow(rt[rt.length - 1], `<span class="sv">${rt[rt.length - 1].runtime} Min.</span>`, 'Kürzester Film')}</div>`);

  el.innerHTML = out.join('');
}
view('stats', renderStats);

action('stats-person', el => { person = el.dataset.id; renderStats(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
action('stats-group', () => { person = null; renderStats(); });
action('stats-top', el => { top = el.dataset.v; renderStats(); });
action('stats-nights', () => { allNights = !allNights; renderStats(); });
action('stats-genres', el => { genreSort = el.dataset.v; renderStats(); });
