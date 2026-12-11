// Filmreihen (TMDB-Collections) zu den geschauten Filmen, mit allen Teilen. Nur für eingeloggte Mitglieder (verify_jwt).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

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
  const ids: number[] = (body.ids || []).map(Number).filter(Number.isInteger).slice(0, 120);
  const cols = new Map<number, string>();
  for (let i = 0; i < ids.length; i += 20) {
    await Promise.all(ids.slice(i, i + 20).map(id => tmdbGet('/movie/' + id, key, { language: 'de-DE' })
      .then(d => { if (d.belongs_to_collection) cols.set(d.belongs_to_collection.id, d.belongs_to_collection.name); })
      .catch(() => {})));
  }
  const now = new Date().toISOString().slice(0, 10);
  const out: any[] = [];
  await Promise.all([...cols].map(([cid, name]) => tmdbGet('/collection/' + cid, key, { language: 'de-DE' }).then(c => {
    const parts = (c.parts || []).filter((p: any) => p.release_date && !p.adult)
      .sort((a: any, b: any) => a.release_date.localeCompare(b.release_date))
      .map((p: any) => ({
        tmdb_id: p.id, ext_id: 'tmdb:' + p.id, title: p.title || p.original_title,
        year: Number(p.release_date.slice(0, 4)), release_date: p.release_date, released: p.release_date <= now,
        poster: p.poster_path ? 'https://image.tmdb.org/t/p/w342' + p.poster_path : null,
        overview: p.overview || null, genre_ids: p.genre_ids || [],
        tmdb_rating: p.vote_average ? Math.round(p.vote_average * 10) / 10 : null,
      }));
    if (parts.length >= 2) out.push({ id: cid, name: c.name || name, parts });
  }).catch(() => {})));
  return json({ results: out });
});
