// Laden, Speichern und Live-Updates über Supabase.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { S } from './state.js';
import { nightOf } from './util.js';
import { toast, renderAll, render } from './ui.js';
import { setAnswers } from './recommend.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// Nach dem Laden: Hooks anderer Module (z. B. Filmreihen, Auto-Beitritt)
const afterLoad = [];
export const onLoaded = fn => afterLoad.push(fn);

const OPEN = ['lobby', 'swipe', 'final', 'done'];
const STALE_H = 12; // offene Abende, die älter sind, gelten als liegengeblieben

export async function loadMembers() {
  const { data, error } = await sb.from('fa_members').select('id,name,claimed,invited,is_admin,avatar,avatar_pos,avatar_label,banner,banner_pos,banner_title').order('created_at');
  if (error) throw error;
  S.members = data.filter(x => x.claimed || x.invited);
  if (S.me) { const m = S.members.find(x => x.id === S.me.id); if (m) Object.assign(S.me, { avatar: m.avatar || null, avatar_pos: m.avatar_pos, avatar_label: m.avatar_label, banner: m.banner || null, banner_pos: m.banner_pos, banner_title: m.banner_title }); }
}

export async function load() {
  await loadMembers();
  if (!S.me) { S.loaded = true; renderAll(); return; }
  const [v, s, r, c, a] = await Promise.all([
    sb.from('fa_movies').select('*'),
    sb.from('fa_signals').select('movie_id,member_id,value,updated_at'),
    sb.from('fa_ratings').select('movie_id,member_id,rating,seen'),
    sb.from('fa_comments').select('id,movie_id,member_id,body,created_at').order('created_at'),
    sb.from('fa_answers').select('member_id,kind,key,value,meta'),
  ]);
  // Antworten aus „Geschmack verfeinern“ (fehlt die Tabelle, geht es ohne weiter)
  S.answers = a.error ? [] : a.data;
  setAnswers(S.answers);
  const err = v.error || s.error || r.error || c.error;
  if (err) { toast('Daten konnten nicht geladen werden: ' + err.message); return; }
  const byId = {};
  S.movies = v.data.map(x => (byId[x.id] = { ...x, tmdb_rating: x.tmdb_rating == null ? null : Number(x.tmdb_rating), signals: {}, sigAt: {}, ratings: {}, unseen: {}, comments: [] }));
  for (const x of c.data) byId[x.movie_id]?.comments.push(x);
  for (const x of s.data) { const m = byId[x.movie_id]; if (m) { m.signals[x.member_id] = x.value; m.sigAt[x.member_id] = x.updated_at; } }
  for (const x of r.data) { const m = byId[x.movie_id]; if (!m) continue; if (x.seen === false) m.unseen[x.member_id] = true; else m.ratings[x.member_id] = Number(x.rating); }
  await Promise.all([loadSession(), loadPlans()]);
  S.loaded = true;
  for (const f of afterLoad) f();
  renderAll();
}

// Offener Abend + heute übernommener Film
async function loadSession() {
  const since = new Date(Date.now() - 36 * 3600e3).toISOString();
  // Offener Abend: egal wie alt (ein liegengebliebener blockiert sonst jeden neuen Start); dazu die letzten fürs „Heute Abend“
  const [o, r] = await Promise.all([
    sb.from('fa_sessions').select('*').in('status', OPEN).order('created_at', { ascending: false }).limit(1),
    sb.from('fa_sessions').select('*').gte('created_at', since).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(3),
  ]);
  const list = r.data || [];
  const open = (o.data || [])[0];
  S.session = open && Date.now() - new Date(open.created_at) < STALE_H * 3600e3 ? open : null;
  S.staleSession = open && !S.session ? open : null;
  const conf = list.find(x => x.status === 'confirmed' && x.confirmed_at && nightOf(x.confirmed_at) === nightOf(Date.now()));
  S.tonight = conf ? { session: conf, movie: S.movies.find(m => m.id === conf.result) } : null;
  S.votes = S.session ? ((await sb.from('fa_votes').select('movie_id,member_id,vote').eq('session_id', S.session.id)).data || []) : [];
}

// Geplante Abende (offen oder gerade gestartet) mit Zu-/Absagen
async function loadPlans() {
  const since = new Date(Date.now() - 36 * 3600e3).toISOString();
  const [p, r] = await Promise.all([
    sb.from('fa_plans').select('*').in('status', ['open', 'started']).gte('starts_at', since).order('starts_at'),
    sb.from('fa_plan_rsvp').select('plan_id,member_id,answer'),
  ]);
  const plans = (p.data || []).map(x => ({ ...x, rsvp: {} }));
  for (const x of r.data || []) { const pl = plans.find(y => y.id === x.plan_id); if (pl) pl.rsvp[x.member_id] = x.answer; }
  S.plans = plans;
}

let reloadT;
export const reload = () => { clearTimeout(reloadT); reloadT = setTimeout(load, 120); };

// Schreibt und lädt danach neu; Fehler werden angezeigt.
export async function save(q) {
  const { error } = await q;
  if (error) { toast('Speichern ging nicht: ' + error.message); return false; }
  reload();
  return true;
}

// Fehlermeldung aus einer Edge Function lesen
export async function fnError(error, fallback) {
  try { const b = await error.context.json(); if (b && b.error) return b.error; } catch { /* keine JSON-Antwort */ }
  return fallback;
}

// ---------- Live ----------
let dataCh = null, presCh = null;
// Uhrenabgleich mit der Datenbank: Live-Events tragen den Server-Zeitstempel. Der kleinste Abstand der letzten Events
// ist die beste Schätzung (Handy-Uhr − Server-Uhr). Damit laufen zeitgesteuerte Dinge (Auflösung) auf allen Geräten gleich.
const offs = [];
function onChange(p) {
  const ts = p && p.commit_timestamp && Date.parse(p.commit_timestamp);
  if (ts) { offs.push(Date.now() - ts); if (offs.length > 12) offs.shift(); S.clockOff = Math.min(...offs); }
  reload();
}
export const serverNow = () => Date.now() - (S.clockOff || 0);
export function connect() {
  if (!dataCh) {
    dataCh = sb.channel('filmabend');
    for (const t of ['fa_members', 'fa_movies', 'fa_signals', 'fa_ratings', 'fa_comments', 'fa_sessions', 'fa_votes', 'fa_plans', 'fa_plan_rsvp', 'fa_answers', 'fa_expenses', 'fa_settlements', 'fa_shows', 'fa_show_ratings'])
      dataCh.on('postgres_changes', { event: '*', schema: 'public', table: t }, onChange);
    dataCh.subscribe();
  }
  if (presCh) sb.removeChannel(presCh);
  S.online = new Set();
  presCh = sb.channel('fa-presence', { config: { presence: { key: S.me.id } } });
  presCh.on('presence', { event: 'sync' }, () => { S.online = new Set(Object.keys(presCh.presenceState())); render('home', 'session'); })
    .subscribe(async st => { if (st === 'SUBSCRIBED') await presCh.track({ at: Date.now() }); });
}
export function disconnect() {
  if (presCh) { sb.removeChannel(presCh); presCh = null; }
  if (dataCh) { sb.removeChannel(dataCh); dataCh = null; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) reload(); });

// ---------- TMDB-Details & Streaming (Edge Function fa-search) ----------
export const det = {};
const detLoading = {};
export function getDetails(m) {
  if (det[m.id] !== undefined) return Promise.resolve(det[m.id]);
  if (detLoading[m.id]) return detLoading[m.id];
  detLoading[m.id] = (async () => {
    const body = m.tmdb_id ? { action: 'details', tmdb_id: m.tmdb_id } : { action: 'match', title: m.title, year: m.year };
    const { data, error } = await sb.functions.invoke('fa-search', { body });
    const d = error || !data || data.error ? null : (m.tmdb_id ? data : data.details) || null;
    det[m.id] = d;
    if (d) {
      // Eintrag mit TMDB-Daten nachrüsten (Laufzeit, Genre, deutsches Poster/Beschreibung)
      const patch = {};
      if (!m.tmdb_id) Object.assign(patch, { tmdb_id: d.tmdb_id, ext_id: 'tmdb:' + d.tmdb_id });
      if (!m.runtime && d.runtime) patch.runtime = d.runtime;
      if (!(m.genre_ids || []).length && (d.genre_ids || []).length) patch.genre_ids = d.genre_ids;
      if (m.tmdb_rating == null && d.tmdb_rating) patch.tmdb_rating = d.tmdb_rating;
      if (d.genre && m.genre !== d.genre) patch.genre = d.genre;
      if (d.poster && !String(m.poster || '').includes('image.tmdb.org')) patch.poster = d.poster;
      if (d.overview && (!m.overview || (/\bfilm\b/i.test(m.overview) && m.overview.length < 120))) patch.overview = d.overview;
      if (Object.keys(patch).length) { Object.assign(m, patch); sb.from('fa_movies').update(patch).eq('id', m.id).then(() => {}); }
    }
    return d;
  })();
  return detLoading[m.id];
}
