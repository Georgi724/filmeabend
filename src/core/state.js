// Gemeinsamer App-Zustand und Abfragen darauf. Alle Module lesen und schreiben über S.

export const S = {
  me: null,          // { id, name, admin }
  members: [],       // { id, name, claimed, invited, is_admin }
  answers: [],       // fa_answers: Geschmack verfeinern + Lieblingsfilme
  movies: [],        // Filme inkl. ratings/unseen/signals/comments
  session: null,     // offener Filmabend (lobby | swipe | done)
  tonight: null,     // heute übernommener Film: { session, movie }
  votes: [],         // Swipes des offenen Abends
  plans: [],         // geplante Abende { …, rsvp: { member_id: 'yes'|'maybe'|'no' } }
  online: new Set(), // wer die App gerade offen hat
  loaded: false,
  filmId: null,      // geöffnete Filmseite
};

export const findMovie = id => S.movies.find(m => m.id === id);
export const memberOf = id => S.members.find(m => m.id === id) || { name: '?' };
export const nameOf = id => (S.members.find(m => m.id === id) || {}).name || '–';

// Schau-Datum, sonst Anlegedatum – neueste zuerst
const whenOf = m => m.watched_at ? new Date(m.watched_at + 'T12:00').getTime() : new Date(m.added_at || 0).getTime();
export const watched = () => S.movies.filter(m => m.status === 'watched').sort((a, b) => whenOf(b) - whenOf(a));
// Zusammen an einem Filmabend geschaut? Von Hand festgelegt (m.together) oder automatisch:
// Der Film lief an einem Filmabend in der App (dann ist die Runde in attendees eingetragen) → ja, sonst nein.
// Gilt pro Film für alle, unabhängig davon, wer ihn bewertet hat.
export const autoTogether = m => (m.attendees || []).length > 0;
export const isTogether = m => m.together == null ? autoTogether(m) : m.together;
// Filme, die als Filmabend zählen (Abende, Anwesenheit, Statistik)
export const nightFilms = () => watched().filter(m => m.watched_at && isTogether(m));
export const pool = () => S.movies.filter(m => m.status === 'pool');
export const toRate = () => S.me ? watched().filter(m => m.ratings[S.me.id] === undefined && !m.unseen[S.me.id]) : [];

// Eigene Vorschläge für den nächsten Filmabend
export const MAX_IDEAS = 3;
// Wer einen Film vorgeschlagen hat (Erster + weitere)
export const suggesters = m => m.added_by ? [m.added_by, ...(m.also_by || [])] : [];
export const myIdeas = () => S.me ? pool().filter(m => suggesters(m).includes(S.me.id)).sort((a, b) => new Date(a.added_at) - new Date(b.added_at)) : [];

export const isHostOrAdmin = () => !!(S.me && (S.me.admin || (S.session && S.session.host === S.me.id)));
