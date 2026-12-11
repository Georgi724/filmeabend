// Filmsuche für die Filmabend-App.
// Nutzt TMDB, sobald das Secret TMDB_API_KEY gesetzt ist (v3-Key oder v4-Read-Token),
// sonst die schlüssellose Wikipedia-Suche als Fallback.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const TMDB_GENRES: Record<number, string> = {
  28: 'Action', 12: 'Abenteuer', 16: 'Animation', 35: 'Komödie', 80: 'Krimi', 99: 'Doku', 18: 'Drama',
  10751: 'Familie', 14: 'Fantasy', 36: 'Historie', 27: 'Horror', 10402: 'Musik', 9648: 'Mystery',
  10749: 'Romanze', 878: 'Sci-Fi', 10770: 'TV-Film', 53: 'Thriller', 10752: 'Krieg', 37: 'Western',
};

type Movie = { ext_id: string; tmdb_id: number | null; title: string; year: number | null; genre: string | null; poster: string | null; overview: string | null };

async function tmdb(q: string, key: string): Promise<Movie[]> {
  const isToken = key.startsWith('eyJ');
  const u = new URL('https://api.themoviedb.org/3/search/movie');
  u.searchParams.set('query', q);
  u.searchParams.set('language', 'de-DE');
  u.searchParams.set('include_adult', 'false');
  if (!isToken) u.searchParams.set('api_key', key);
  const r = await fetch(u, { headers: isToken ? { Authorization: `Bearer ${key}` } : {} });
  if (!r.ok) throw new Error('TMDB ' + r.status);
  const d = await r.json();
  return (d.results || [])
    .sort((a: any, b: any) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 10)
    .map((m: any) => ({
      ext_id: 'tmdb:' + m.id,
      tmdb_id: m.id,
      title: m.title || m.original_title,
      year: m.release_date ? Number(m.release_date.slice(0, 4)) : null,
      genre: TMDB_GENRES[m.genre_ids?.[0]] ?? null,
      poster: m.poster_path ? 'https://image.tmdb.org/t/p/w342' + m.poster_path : null,
      overview: m.overview || null,
    }));
}

// Schlüsselloser Fallback: englische Wikipedia (Poster via pageimages, deutscher Titel via langlinks)
async function wikipedia(q: string): Promise<Movie[]> {
  const u = new URL('https://en.wikipedia.org/w/api.php');
  const p: Record<string, string> = {
    action: 'query', format: 'json', formatversion: '2', generator: 'search',
    gsrsearch: q + ' film', gsrnamespace: '0', gsrlimit: '15',
    prop: 'pageimages|description|langlinks|pageprops', piprop: 'thumbnail', pithumbsize: '400',
    pilicense: 'any', lllang: 'de', lllimit: 'max', ppprop: 'wikibase_item',
  };
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: { 'User-Agent': 'Filmabend/1.0 (https://github.com/Georgi724/filmeabend)' } });
  if (!r.ok) throw new Error('Wikipedia ' + r.status);
  const d = await r.json();
  const pages = (d.query?.pages || []).sort((a: any, b: any) => a.index - b.index);
  const out: Movie[] = [];
  for (const pg of pages) {
    const desc = String(pg.description || '');
    if (!/\bfilm\b/i.test(desc) || /\b(series|franchise|soundtrack|novel|character|director|actor|actress|festival)\b/i.test(desc)) continue;
    const ym = desc.match(/\b(18|19|20)\d{2}\b/);
    const de = pg.langlinks?.[0]?.title as string | undefined;
    const title = (de || pg.title).replace(/\s*\((\d{4}\s*)?(film|Film)[^)]*\)\s*$/, '');
    out.push({
      ext_id: 'wd:' + (pg.pageprops?.wikibase_item || pg.pageid),
      tmdb_id: null,
      title,
      year: ym ? Number(ym[0]) : null,
      genre: null,
      poster: pg.thumbnail?.source || null,
      overview: desc || null,
    });
    if (out.length >= 10) break;
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let q = new URL(req.url).searchParams.get('q') || '';
  if (req.method === 'POST') {
    try { q = (await req.json()).q || q; } catch { /* ignore */ }
  }
  q = String(q).trim().slice(0, 100);
  if (q.length < 2) return json({ source: null, results: [] });
  const key = Deno.env.get('TMDB_API_KEY');
  try {
    if (key) return json({ source: 'tmdb', results: await tmdb(q, key) });
    return json({ source: 'wikipedia', results: await wikipedia(q) });
  } catch (e) {
    if (key) {
      try { return json({ source: 'wikipedia', results: await wikipedia(q) }); } catch { /* fallthrough */ }
    }
    return json({ source: null, results: [], error: String(e) }, 502);
  }
});
