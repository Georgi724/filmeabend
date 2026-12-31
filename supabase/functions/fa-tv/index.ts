// Serien aus TMDB: Suche (search) und Staffeln einer Serie (details). Nur für eingeloggte Mitglieder (verify_jwt).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const IMG = (p: string | null, w = 'w342') => p ? `https://image.tmdb.org/t/p/${w}${p}` : null;
const yr = (d: string | null) => d ? Number(d.slice(0, 4)) || null : null;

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
  if (!key) return json({ error: 'no_tmdb_key' }, 500);
  let body: any = {};
  try { body = await req.json(); } catch { /* leer */ }
  try {
    if (body.action === 'search') {
      const q = String(body.q || '').trim().slice(0, 80);
      if (q.length < 2) return json({ results: [] });
      const d = await tmdbGet('/search/tv', key, { query: q, language: 'de-DE', include_adult: 'false' });
      return json({ results: (d.results || []).slice(0, 12).map((r: any) => ({
        tmdb_id: r.id, title: r.name, year: yr(r.first_air_date), poster: IMG(r.poster_path), overview: (r.overview || '').slice(0, 220),
      })) });
    }
    if (body.action === 'details') {
      const id = Number(body.tmdb_id);
      if (!Number.isInteger(id)) return json({ error: 'bad' }, 400);
      const d = await tmdbGet('/tv/' + id, key, { language: 'de-DE' });
      const seasons = (d.seasons || []).filter((s: any) => s.season_number > 0).map((s: any) => ({
        n: s.season_number, name: s.name, episodes: s.episode_count || null, year: yr(s.air_date), poster: IMG(s.poster_path),
      }));
      return json({ tmdb_id: d.id, title: d.name, year: yr(d.first_air_date), end_year: d.in_production ? null : yr(d.last_air_date),
        poster: IMG(d.poster_path), seasons });
    }
    return json({ error: 'unknown' }, 400);
  } catch (e) {
    return json({ error: String(e) }, 502);
  }
});
