// Bilder zu einem Film (Poster und Szenenbilder) für Profilbilder. Nur für eingeloggte Mitglieder (verify_jwt).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const key = Deno.env.get('TMDB_API_KEY');
  if (!key) return json({ error: 'no_tmdb_key' });
  let body: any = {};
  try { body = await req.json(); } catch { /* leer */ }
  const id = Number(body.tmdb_id);
  if (!Number.isInteger(id)) return json({ error: 'bad' }, 400);
  const isToken = key.startsWith('eyJ');
  const u = new URL(`https://api.themoviedb.org/3/movie/${id}/images`);
  u.searchParams.set('include_image_language', 'de,en,null');
  if (!isToken) u.searchParams.set('api_key', key);
  const r = await fetch(u, { headers: isToken ? { Authorization: `Bearer ${key}` } : {} });
  if (!r.ok) return json({ error: 'TMDB ' + r.status }, 502);
  const d = await r.json();
  const pick = (list: any[] = [], size: string, n: number) => list
    .sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))
    .slice(0, n).map(x => `https://image.tmdb.org/t/p/${size}${x.file_path}`);
  // Szenenbilder ohne Text zuerst, dann Poster
  const scenes = pick((d.backdrops || []).filter((x: any) => !x.iso_639_1), 'w300', 24);
  const posters = pick(d.posters || [], 'w185', 12);
  return json({ scenes, posters });
});
