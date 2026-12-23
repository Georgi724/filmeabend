// Ablauf eines Filmabends: Lobby → Swipen → Ergebnis → Film übernehmen.
// Es gibt immer nur einen offenen Abend (in der Datenbank erzwungen).
import { S, findMovie, suggesters } from '../core/state.js';
import { sb, save, reload, onLoaded, load } from '../core/data.js';
import { toast } from '../core/ui.js';
import { profile, groupScore } from '../core/recommend.js';
import { buildDeck } from './deck.js';
import { openSwiper } from './swiper.js';

export const inSession = () => !!(S.me && S.session && (S.session.members || []).includes(S.me.id));
export const deckMovies = () => (S.session ? S.session.deck : []).map(findMovie).filter(Boolean);
export const myVotes = id => S.votes.filter(v => v.member_id === id);
export const doneCount = id => { const ids = new Set(S.session ? S.session.deck : []); return myVotes(id).filter(v => ids.has(v.movie_id)).length; };
export const isDone = id => !!S.session && S.session.deck.length > 0 && doneCount(id) >= S.session.deck.length;
export const allReady = () => !!S.session && (S.session.members || []).every(id => (S.session.ready || []).includes(id));

// ---------- Lobby ----------
let joining = false;
async function autoJoin() {
  if (!S.me || !S.session || S.session.status !== 'lobby' || inSession() || joining) return;
  joining = true;
  await sb.rpc('fa_join', { p_session: S.session.id, p_member: S.me.id });
  joining = false; reload();
}
onLoaded(autoJoin);
export const join = async () => { await sb.rpc('fa_join', { p_session: S.session.id, p_member: S.me.id }); reload(); };

// plan: geplanter Abend → alle Zusagen sind direkt in der Runde
export async function startSession(plan = null, next = false) {
  if (!S.me) return;
  if (S.session) { toast('Es läuft schon ein Filmabend.'); return; }
  if (!plan && S.plans.some(p => p.status === 'open' && Date.now() - new Date(p.starts_at) < 12 * 3600e3)) { toast('Es ist schon ein Filmabend geplant. Starte ihn über die Karte.'); return; }
  // Liegengebliebenen Abend (älter als 12 Std.) vorher schließen
  if (S.staleSession) await sb.from('fa_sessions').update({ status: 'cancelled' }).eq('id', S.staleSession.id);
  const yes = plan ? Object.entries(plan.rsvp).filter(([, a]) => a === 'yes').map(([id]) => id) : [];
  // Zweiter Film am selben Abend: die Runde vom ersten Film ist wieder dabei, gleicher Plan
  const prev = next && S.tonight ? S.tonight.session : null;
  const members = [...new Set([S.me.id, ...yes, ...(prev ? prev.members || [] : []), ...S.members.filter(m => S.online.has(m.id)).map(m => m.id)])];
  const { data, error } = await sb.from('fa_sessions').insert({ host: S.me.id, members, plan_id: plan ? plan.id : prev ? prev.plan_id || null : null }).select('id').single();
  if (error && error.code === '23505' && !next && !S._retried) {
    // Ein offener Abend, den diese App noch nicht kannte: neu laden; ist er liegengeblieben, wird er beim zweiten Versuch geschlossen
    S._retried = true; await load(); const again = await startSession(plan, next); S._retried = false; return again;
  }
  if (error) toast(error.code === '23505' ? 'Es läuft schon ein Filmabend.' : 'Starten ging nicht: ' + error.message);
  else if (plan) await sb.from('fa_plans').update({ status: 'started', session_id: data.id }).eq('id', plan.id);
  reload();
}
export const planOf = s => s && s.plan_id ? S.plans.find(p => p.id === s.plan_id) : null;

export async function setReady(on) {
  const { error } = await sb.rpc('fa_ready', { p_session: S.session.id, p_on: on });
  if (error) { toast('Ging nicht: ' + error.message); return; }
  const r = S.session.ready || [];
  S.session.ready = on ? [...new Set([...r, S.me.id])] : r.filter(x => x !== S.me.id);
  // Wer als Letzter „Bereit“ drückt, startet das Swipen für alle
  if (on && allReady() && (S.session.members || []).length) { await startSwipe(true); return; }
  reload();
}

// Fallback: alle bereit, aber niemand hat gestartet (z. B. Letzter hat die App zu früh geschlossen) → der Starter übernimmt
let autoStarting = false;
onLoaded(async () => {
  if (autoStarting || !S.me || !S.session || S.session.status !== 'lobby' || !allReady() || !(S.session.members || []).length) return;
  const starter = S.session.members.includes(S.session.host) ? S.session.host : [...S.session.members].sort()[0];
  if (starter !== S.me.id) return;
  autoStarting = true; await startSwipe(true); autoStarting = false;
});

// Starter oder Admin kann Leute aus der Lobby nehmen, die gar nicht da sind
export const kick = id => save(sb.from('fa_sessions').update({
  members: S.session.members.filter(x => x !== id), ready: (S.session.ready || []).filter(x => x !== id),
}).eq('id', S.session.id));

export const cancel = () => save(sb.from('fa_sessions').update({ status: 'cancelled' }).eq('id', S.session.id));

// ---------- Swipen ----------
export async function startSwipe(auto = false) {
  if (!S.session || S.session.status !== 'lobby') return false;
  if (!allReady()) { if (!auto) toast('Noch nicht alle bereit.'); return false; }
  const deck = await buildDeck(S.session.members);
  if (!deck.length) { toast('Keine Filme zum Swipen.'); return false; }
  const { data, error } = await sb.from('fa_sessions').update({ status: 'swipe', deck }).eq('id', S.session.id).eq('status', 'lobby').select('id');
  if (error) { toast('Ging nicht: ' + error.message); return false; }
  if (data && !data.length) { reload(); return false; } // jemand anderes war schneller – dessen Stapel gilt
  Object.assign(S.session, { status: 'swipe', deck });
  reload();
  return true;
}

// Sobald der Abend von Lobby auf Swipen springt, geht bei jedem in der Runde der Swiper von selbst auf
const seen = {};
onLoaded(() => {
  const x = S.session; if (!x) return;
  const was = seen[x.id]; seen[x.id] = x.status;
  if (was === 'lobby' && x.status === 'swipe' && inSession() && document.getElementById('swiper').hidden && !isDone(S.me.id)) openSwiper();
});

// ---------- Ergebnis ----------
// Ja zählt 2, Nein −2,5, Mehrfach-Vorschläge bekommen einen Bonus; bei Gleichstand entscheidet die Geschmacksvorhersage, Systemfilme leicht bevorzugt.
export function computeRanking() {
  const P = S.session.members;
  const profs = Object.fromEntries(P.map(p => [p, profile(S.movies, p)]));
  return deckMovies().map(m => {
    const vs = S.votes.filter(v => v.movie_id === m.id && P.includes(v.member_id));
    const yes = vs.filter(v => v.vote === 1).length, no = vs.filter(v => v.vote === -1).length;
    // Von mehreren aus der Runde vorgeschlagen: +0,75 je weiterer Person
    const extra = Math.max(0, suggesters(m).filter(id => P.includes(id)).length - 1);
    return { id: m.id, yes, no, votes: vs.length, score: Math.round((yes * 2 - no * 2.5 + extra * 0.75 + (m.added_by ? 0 : 0.3) + groupScore(m, P, profs) * 0.01) * 1000) / 1000 };
  }).sort((a, b) => b.score - a.score || b.yes - a.yes);
}
// Gespeicherte Rangliste (für alle gleich), sonst live berechnet
export const ranking = () => (S.session && S.session.ranking) || computeRanking();

// ---------- Finale ----------
// Aus der Swipe-Rangliste kommen bis zu 5 Filme ins Finale. Setzen sich die ersten 2–4
// deutlich ab (Abstand ≥ 4 Punkte, also rund zwei Stimmen), sind nur die dabei.
export function pickFinalists(r) {
  let c = r.slice(0, 5);
  const pos = c.filter(x => x.score >= 0);
  if (pos.length >= 2) c = pos;
  let cut = c.length, best = 0;
  for (let k = 2; k < c.length; k++) { const gap = c[k - 1].score - c[k].score; if (gap >= 4 && gap > best) { best = gap; cut = k; } }
  return c.slice(0, cut).map(x => x.id);
}
export const finalists = () => (S.session && S.session.finalists) || [];
export const finalOrders = () => (S.session && S.session.final) || {};
export const hasOrdered = id => Array.isArray(finalOrders()[id]);

// Punkte: Platz 1 bekommt n Punkte, Platz 2 n−1 … Gleichstand: mehr erste Plätze, dann Swipe-Ergebnis.
export function computeFinal() {
  const f = finalists(), n = f.length, swipe = computeRanking(), P = S.session.members;
  const rows = f.map(id => ({ ...(swipe.find(x => x.id === id) || { id, yes: 0, no: 0, score: 0 }), pts: 0, firsts: 0, swipeScore: (swipe.find(x => x.id === id) || {}).score || 0 }));
  for (const [mid, order] of Object.entries(finalOrders())) {
    if (!P.includes(mid) || !Array.isArray(order)) continue;
    order.forEach((id, i) => { const r = rows.find(x => x.id === id); if (r) { r.pts += n - i; if (i === 0) r.firsts++; } });
  }
  return rows.sort((a, b) => b.pts - a.pts || b.firsts - a.firsts || b.swipeScore - a.swipeScore);
}

// Swipen vorbei → Finale (oder direkt Ergebnis, wenn nur ein Film übrig bleibt)
export async function finish() {
  if (!S.session || S.session.status !== 'swipe') return;
  const r = computeRanking(), f = pickFinalists(r);
  if (f.length >= 2) {
    const { error } = await sb.from('fa_sessions').update({ status: 'final', finalists: f, final: {} }).eq('id', S.session.id).eq('status', 'swipe');
    if (!error) { reload(); return; }
    // Nur wenn die Datenbank das Finale nicht kennt (Check-Constraint) wie früher direkt auflösen
    if (error.code !== '23514') { toast('Ging nicht: ' + error.message); return; }
  }
  await done(r[0] ? r[0].id : null, r.slice(0, 6));
}
async function done(result, ranking) {
  await sb.from('fa_sessions').update({ status: 'done', result, ranking, finished_at: new Date().toISOString() })
    .eq('id', S.session.id).in('status', ['swipe', 'final']);
  reload();
}
export async function finishFinal() {
  if (!S.session || S.session.status !== 'final') return;
  const r = computeFinal();
  await done(r[0] ? r[0].id : null, r);
}
export async function submitOrder(order) {
  const { error } = await sb.rpc('fa_final_vote', { p_session: S.session.id, p_order: order });
  if (error) { toast('Ging nicht: ' + error.message); return false; }
  S.session.final = { ...finalOrders(), [S.me.id]: order };
  reload();
  return true;
}
// Sobald alle durch sind, schließt das erste Gerät den Schritt ab
// Alle fertig → automatisch weiter. Läuft nach jedem Laden UND beim Zeichnen (falls ein Live-Update fehlt);
// pro Abend und Phase nur ein Versuch gleichzeitig, das Update selbst prüft den Status ohnehin.
let advancing = '';
export async function autoAdvance() {
  const x = S.session; if (!x || !(x.members || []).length || !inSession()) return;
  const key = x.id + ':' + x.status; if (advancing === key) return;
  if (x.status === 'swipe' && x.members.every(isDone)) { advancing = key; await finish(); }
  else if (x.status === 'final' && x.members.every(hasOrdered)) { advancing = key; await finishFinal(); }
  else return;
  setTimeout(() => { if (advancing === key) advancing = ''; }, 4000);
}
onLoaded(autoAdvance);

// Film übernehmen: wird als heute geschaut eingetragen, Abend ist abgeschlossen
export async function confirm(movieId, where) {
  const { error } = await sb.rpc('fa_confirm', { p_session: S.session.id, p_movie: movieId, p_where: where || '' });
  if (error) { toast('Ging nicht: ' + error.message); return false; }
  reload();
  return true;
}
