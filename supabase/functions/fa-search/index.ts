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

// Schlüsselloser Fallback: Wikipedia (Poster via pageimages der englischen WP, deutscher Titel via langlinks).
// Sucht erst in der englischen, dann zusätzlich in der deutschen Wikipedia (für deutsche Titel).
const UA = { 'User-Agent': 'Filmabend/1.0 (https://github.com/Georgi724/filmeabend)' };
const NOT_FILM = /\b(series|franchise|soundtrack|score|album|song|novel|character|director|actor|actress|festival|video game|filmreihe|schauspieler|regisseur|roman|computerspiel)\b/i;

async function wp(lang: string, params: Record<string, string>) {
  const u = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  for (const [k, v] of Object.entries({ action: 'query', format: 'json', formatversion: '2', ...params })) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: UA });
  if (!r.ok) throw new Error('Wikipedia ' + r.status);
  return (await r.json()).query?.pages || [];
}

const EN_PROPS = { prop: 'pageimages|description|langlinks|pageprops', piprop: 'thumbnail', pithumbsize: '400', pilicense: 'any', lllang: 'de', lllimit: 'max', ppprop: 'wikibase_item' };

function toMovie(pg: any): Movie | null {
  const desc = String(pg.description || '');
  if (!/\bfilm\b/i.test(desc) || NOT_FILM.test(desc) || /\((soundtrack|score|album)\)/i.test(pg.title)) return null;
  const ym = desc.match(/\b(18|19|20)\d{2}\b/);
  const de = pg.langlinks?.[0]?.title as string | undefined;
  return {
    ext_id: 'wd:' + (pg.pageprops?.wikibase_item || pg.pageid),
    tmdb_id: null,
    title: (de || pg.title).replace(/\s*\((\d{4}\s*)?(film|Film)[^)]*\)\s*$/, ''),
    year: ym ? Number(ym[0]) : null,
    genre: null,
    poster: pg.thumbnail?.source || null,
    overview: desc || null,
  };
}

async function wikipediaDe(q: string): Promise<Movie[]> {
  // Deutsche Wikipedia durchsuchen, Poster über die verknüpften englischen Artikel holen
  const de = (await wp('de', { generator: 'search', gsrsearch: q, gsrnamespace: '0', gsrlimit: '10', prop: 'langlinks|description', lllang: 'en', lllimit: 'max' }))
    .sort((a: any, b: any) => a.index - b.index)
    .filter((pg: any) => /film/i.test(String(pg.description || '')) && !NOT_FILM.test(String(pg.description || '')) && pg.langlinks?.[0]?.title);
  if (!de.length) return [];
  const enTitles = de.map((pg: any) => pg.langlinks[0].title);
  const pages = await wp('en', { titles: enTitles.join('|'), ...EN_PROPS });
  const byTitle = new Map(pages.map((pg: any) => [pg.title, pg]));
  return enTitles.map((t: string) => byTitle.get(t) ? toMovie(byTitle.get(t)) : null).filter(Boolean) as Movie[];
}

async function wikipedia(q: string): Promise<Movie[]> {
  const [enRaw, de] = await Promise.all([
    wp('en', { generator: 'search', gsrsearch: q + ' film', gsrnamespace: '0', gsrlimit: '15', ...EN_PROPS }),
    wikipediaDe(q).catch(() => [] as Movie[]),
  ]);
  const en = enRaw.sort((a: any, b: any) => a.index - b.index).map(toMovie).filter(Boolean) as Movie[];
  const seen = new Set<string>();
  const all: Movie[] = [];
  // abwechselnd mischen, damit beide Sprachen vorne vertreten sind
  for (let i = 0; i < Math.max(en.length, de.length); i++) for (const m of [en[i], de[i]]) if (m && !seen.has(m.ext_id)) { seen.add(m.ext_id); all.push(m); }
  // Titel, die den Suchbegriff enthalten, nach vorne
  const ql = q.toLowerCase();
  return all.map((m, i) => ({ m, i, hit: m.title.toLowerCase().includes(ql) ? 0 : 1 }))
    .sort((a, b) => a.hit - b.hit || a.i - b.i).map(x => x.m).slice(0, 10);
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
