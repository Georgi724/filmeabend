// Filmfiguren fürs Profilbild (TMDB). Nur für eingeloggte Mitglieder (verify_jwt).
//   cast:   { tmdb_id }             → Rollen mit Figurennamen und Schauspieler-ID
//   scenes: { tmdb_id, person_id }  → Szenen aus diesem Film, auf denen die Figur markiert ist,
//                                     Porträts der Darstellerin / des Darstellers, alle Szenen des Films
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const IMG = 'https://image.tmdb.org/t/p/';

async function tmdbGet(path: string, key: string, params: Record<string, string> = {}) {
  const isToken = key.startsWith('eyJ');
  const u = new URL('https://api.themoviedb.org/3' + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  if (!isToken) u.searchParams.set('api_key', key);
  const r = await fetch(u, { headers: isToken ? { Authorization: `Bearer ${key}` } : {} });
  if (!r.ok) throw new Error('TMDB ' + r.status);
  return r.json();
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const key = Deno.env.get('TMDB_API_KEY');
  if (!key) return json({ error: 'no_tmdb_key' });
  let body: any = {};
  try { body = await req.json(); } catch { /* leer */ }
  const movie = Number(body.tmdb_id);
  if (!Number.isInteger(movie)) return json({ error: 'bad' }, 400);
  try {
    if (body.action === 'cast') {
      const d = await tmdbGet(`/movie/${movie}/credits`, key, { language: 'de-DE' });
      const cast = (d.cast || []).filter((c: any) => c.character).slice(0, 24).map((c: any) => ({
        person_id: c.id, character: String(c.character).split(' / ')[0].replace(/\s*\(.*?\)\s*/g, '').trim(), actor: c.name,
        photo: c.profile_path ? IMG + 'w185' + c.profile_path : null,
      }));
      return json({ cast });
    }
    if (body.action === 'scenes') {
      const person = Number(body.person_id);
      // Markierte Bilder der Person, nur aus diesem Film (bis zu 5 Seiten durchsuchen)
      const tagged: string[] = [];
      if (Number.isInteger(person)) {
        for (let page = 1; page <= 5; page++) {
          const t = await tmdbGet(`/person/${person}/tagged_images`, key, { page: String(page) }).catch(() => null);
          if (!t) break;
          for (const x of t.results || []) if (x.media && x.media.id === movie && x.media_type === 'movie' && x.image_type !== 'poster') tagged.push(IMG + 'w780' + x.file_path);
          if (page >= (t.total_pages || 1)) break;
        }
      }
      // Porträts der Schauspielerin / des Schauspielers
      const pp = Number.isInteger(person) ? await tmdbGet(`/person/${person}/images`, key).catch(() => null) : null;
      const portraits = ((pp && pp.profiles) || []).sort((a: any, b: any) => (b.vote_average || 0) - (a.vote_average || 0)).slice(0, 8).map((x: any) => IMG + 'w342' + x.file_path);
      const imgs = await tmdbGet(`/movie/${movie}/images`, key, { include_image_language: 'null' });
      const all = (imgs.backdrops || []).sort((a: any, b: any) => (b.vote_average || 0) - (a.vote_average || 0)).slice(0, 30).map((x: any) => IMG + 'w780' + x.file_path);
      return json({ tagged: [...new Set(tagged)], portraits, scenes: all.filter((u: string) => !tagged.includes(u)) });
    }
    return json({ error: 'unknown' }, 400);
  } catch (e) { return json({ error: String(e) }, 502); }
});
