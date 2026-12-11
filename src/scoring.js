// Auswahl-Logik für den Filmabend.
// Später kann hier die Vorhersage (predictRating) eingebaut werden, ohne den Rest zu ändern.

export const SIGNAL_POINTS = { up: 2, meh: 0 };
export const MISSING_SIGNAL = -0.5;

/**
 * Punkte, die eine Person zu einem Film beiträgt.
 * Rückgabe null = Veto (Film fällt raus).
 */
export function personScore(movie, memberId) {
  const s = movie.signals[memberId];
  if (s === 'down') return null;
  if (s) return SIGNAL_POINTS[s];
  // TODO (Vorhersage): hier statt MISSING_SIGNAL eine geschätzte Bewertung nutzen,
  // z. B. aus Genre-Profil oder Collaborative Filtering über fa_ratings.
  return MISSING_SIGNAL;
}

/**
 * Gesamtscore eines Pool-Films für die anwesenden Personen.
 * @param movie   Film mit signals {memberId: 'up'|'meh'|'down'}
 * @param present Array der anwesenden memberIds
 * @param watched geschaute Filme, neueste zuerst (für Fairness-Bonus)
 */
export function movieScore(movie, present, watched) {
  let pts = 0;
  for (const p of present) {
    const v = personScore(movie, p);
    if (v === null) return null;
    pts += v;
  }
  // Bonus für Filme, die schon lange im Pool liegen (max +1 nach 30 Tagen)
  const days = (Date.now() - new Date(movie.added_at).getTime()) / 864e5;
  const age = Math.min(1, Math.max(0, days / 30));
  // Fairness: wie viele Filme liefen seit dem letzten Vorschlag dieser Person? (max +1)
  let since = 0;
  for (const w of watched) { if (w.added_by === movie.added_by) break; since++; }
  const fair = Math.min(1, since * 0.25);
  return pts + age + fair;
}

export function rank(pool, present, watched) {
  return pool
    .map(m => ({ m, s: movieScore(m, present, watched) }))
    .filter(x => x.s !== null)
    .sort((a, b) => b.s - a.s);
}
