// Ablauf eines Filmabends: Lobby → Swipen → Ergebnis → Film übernehmen.
// Es gibt immer nur einen offenen Abend (in der Datenbank erzwungen).
import { S, findMovie, suggesters } from '../core/state.js';
import { sb, save, reload, onLoaded } from '../core/data.js';
import { toast } from '../core/ui.js';
import { profile, groupScore } from '../core/recommend.js';
import { buildDeck } from './deck.js';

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
export async function startSession(plan = null) {
  if (!S.me) return;
  if (S.session) { toast('Es läuft schon ein Filmabend.'); return; }
  if (!plan && S.plans.some(p => p.status === 'open' && Date.now() - new Date(p.starts_at) < 12 * 3600e3)) { toast('Es ist schon ein Filmabend geplant. Starte ihn über die Karte.'); return; }
  // Liegengebliebenen Abend (älter als 12 Std.) vorher schließen
  if (S.staleSession) await sb.from('fa_sessions').update({ status: 'cancelled' }).eq('id', S.staleSession.id);
  const yes = plan ? Object.entries(plan.rsvp).filter(([, a]) => a === 'yes').map(([id]) => id) : [];
  const members = [...new Set([S.me.id, ...yes, ...S.members.filter(m => S.online.has(m.id)).map(m => m.id)])];
  const { data, error } = await sb.from('fa_sessions').insert({ host: S.me.id, members, plan_id: plan ? plan.id : null }).select('id').single();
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
  reload();
}

// Starter oder Admin kann Leute aus der Lobby nehmen, die gar nicht da sind
export const kick = id => save(sb.from('fa_sessions').update({
  members: S.session.members.filter(x => x !== id), ready: (S.session.ready || []).filter(x => x !== id),
}).eq('id', S.session.id));

export const cancel = () => save(sb.from('fa_sessions').update({ status: 'cancelled' }).eq('id', S.session.id));

// ---------- Swipen ----------
export async function startSwipe() {
  if (!S.session || S.session.status !== 'lobby') return false;
  if (!allReady()) { toast('Noch nicht alle bereit.'); return false; }
  const deck = await buildDeck(S.session.members);
  if (!deck.length) { toast('Keine Filme zum Swipen.'); return false; }
  const { error } = await sb.from('fa_sessions').update({ status: 'swipe', deck }).eq('id', S.session.id).eq('status', 'lobby');
  if (error) { toast('Ging nicht: ' + error.message); return false; }
  Object.assign(S.session, { status: 'swipe', deck });
  reload();
  return true;
}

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

export async function finish() {
  if (!S.session || S.session.status !== 'swipe') return;
  const r = computeRanking();
  await sb.from('fa_sessions').update({ status: 'done', result: r[0] ? r[0].id : null, ranking: r.slice(0, 6), finished_at: new Date().toISOString() })
    .eq('id', S.session.id).eq('status', 'swipe');
  reload();
}
// Sobald alle durch sind, schließt das erste Gerät den Abend ab
onLoaded(() => { if (S.session && S.session.status === 'swipe' && S.session.members.length && S.session.members.every(isDone)) finish(); });

// Film übernehmen: wird als heute geschaut eingetragen, Abend ist abgeschlossen
export async function confirm(movieId, where) {
  const { error } = await sb.rpc('fa_confirm', { p_session: S.session.id, p_movie: movieId, p_where: where || '' });
  if (error) { toast('Ging nicht: ' + error.message); return false; }
  reload();
  return true;
}
