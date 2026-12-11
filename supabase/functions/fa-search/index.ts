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

async function tmdbGet(path: string, key: string, params: Record<string, string> = {}) {
  const isToken = key.startsWith('eyJ');
  const u = new URL('https://api.themoviedb.org/3' + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  if (!isToken) u.searchParams.set('api_key', key);
  const r = await fetch(u, { headers: isToken ? { Authorization: `Bearer ${key}` } : {} });
  if (!r.ok) throw new Error('TMDB ' + r.status);
  return r.json();
}

const mapTmdb = (m: any): Movie => ({
  ext_id: 'tmdb:' + m.id,
  tmdb_id: m.id,
  title: m.title || m.original_title,
  year: m.release_date ? Number(m.release_date.slice(0, 4)) : null,
  genre: TMDB_GENRES[m.genre_ids?.[0]] ?? m.genres?.[0]?.name ?? null,
  poster: m.poster_path ? 'https://image.tmdb.org/t/p/w342' + m.poster_path : null,
  overview: m.overview || null,
});

async function tmdb(q: string, key: string): Promise<Movie[]> {
  const d = await tmdbGet('/search/movie', key, { query: q, language: 'de-DE', include_adult: 'false', region: 'DE' });
  return (d.results || [])
    .sort((a: any, b: any) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 10).map(mapTmdb);
}

// Bestes TMDB-Match für einen Titel (+ Jahr), um ältere Einträge nachzurüsten
async function tmdbMatch(title: string, year: number | null, key: string): Promise<Movie | null> {
  const p: Record<string, string> = { query: title, language: 'de-DE', include_adult: 'false' };
  if (year) p.year = String(year);
  let d = await tmdbGet('/search/movie', key, p);
  if (!d.results?.length && year) d = await tmdbGet('/search/movie', key, { query: title, language: 'de-DE', include_adult: 'false' });
  const best = (d.results || []).sort((a: any, b: any) => (b.popularity || 0) - (a.popularity || 0))[0];
  return best ? mapTmdb(best) : null;
}

// Details + wo der Film in Deutschland läuft (Daten von JustWatch über TMDB)
async function tmdbDetails(id: number, key: string) {
  const d = await tmdbGet('/movie/' + id, key, { language: 'de-DE', append_to_response: 'watch/providers' });
  const de = d['watch/providers']?.results?.DE || {};
  const prov = (list: any[] = []) => list
    .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
    .map(p => ({ name: p.provider_name, logo: p.logo_path ? 'https://image.tmdb.org/t/p/w92' + p.logo_path : null }));
  return {
    tmdb_id: d.id,
    title: d.title,
    year: d.release_date ? Number(d.release_date.slice(0, 4)) : null,
    runtime: d.runtime || null,
    genre: d.genres?.[0]?.name || null,
    genres: (d.genres || []).map((g: any) => g.name),
    genre_ids: (d.genres || []).map((g: any) => g.id),
    tmdb_rating: d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
    poster: d.poster_path ? 'https://image.tmdb.org/t/p/w342' + d.poster_path : null,
    overview: d.overview || null,
    providers: { link: de.link || null, flatrate: prov(de.flatrate), free: prov([...(de.free || []), ...(de.ads || [])]), rent: prov(de.rent), buy: prov(de.buy) },
  };
}

// Systemvorschläge: TMDB-Empfehlungen zu den am besten bewerteten Filmen der Gruppe
async function tmdbRecommend(seeds: { tmdb_id: number; weight: number; title: string }[], exclude: number[], key: string, limit = 12) {
  const ex = new Set(exclude.map(Number));
  const top = seeds.filter(s => s.tmdb_id).sort((a, b) => b.weight - a.weight).slice(0, 8);
  const lists = await Promise.all(top.map(s =>
    tmdbGet(`/movie/${s.tmdb_id}/recommendations`, key, { language: 'de-DE', page: '1' }).then(d => ({ s, res: d.results || [] })).catch(() => ({ s, res: [] }))));
  const agg = new Map<number, { m: any; score: number; best: number; reason: string }>();
  for (const { s, res } of lists) {
    res.forEach((m: any, i: number) => {
      if (ex.has(m.id) || m.adult || !m.poster_path || (m.vote_count || 0) < 150) return;
      const c = s.weight * (1 - i / 40);
      const cur = agg.get(m.id) || { m, score: 0, best: 0, reason: s.title };
      cur.score += c;
      if (c > cur.best) { cur.best = c; cur.reason = s.title; }
      agg.set(m.id, cur);
    });
  }
  return [...agg.values()]
    .map(x => ({ ...x, score: x.score * (0.6 + (x.m.vote_average || 6) / 25) }))
    .sort((a, b) => b.score - a.score).slice(0, limit)
    .map(x => ({ ...mapTmdb(x.m), reason: x.reason, score: Math.round(x.score * 100) / 100 }));
}

// Kandidaten für Systemvorschläge aus mehreren Quellen
async function tmdbCandidates(body: any, key: string) {
  const ex = new Set((body.exclude || []).map(Number));
  const out = new Map<number, any>();
  const add = (m: any, source: string, reason: string, allowKnown = false) => {
    if (!m || (!allowKnown && ex.has(m.id)) || m.adult || !m.poster_path) return;
    const cur = out.get(m.id);
    if (cur) { cur.hits++; if (source === 'franchise') { cur.source = source; cur.reason = reason; } return; }
    out.set(m.id, {
      ...mapTmdb(m), genre_ids: m.genre_ids || (m.genres || []).map((g: any) => g.id),
      tmdb_rating: m.vote_average ? Math.round(m.vote_average * 10) / 10 : null,
      votes: m.vote_count || 0, source, reason, hits: 1,
    });
  };
  const seeds = (body.seeds || []).slice(0, 16);
  // 1) Ähnliche Filme zu euren Lieblingsfilmen
  await Promise.all(seeds.map((s: any) => tmdbGet(`/movie/${s.tmdb_id}/recommendations`, key, { language: 'de-DE' })
    .then(d => (d.results || []).slice(0, 12).forEach((m: any) => { if ((m.vote_count || 0) >= 150) add(m, 'similar', 'Ähnlich wie ' + s.title); }))
    .catch(() => {})));
  // 2) Nächster Teil von Reihen, die ihr gut fandet
  await Promise.all((body.franchise || []).slice(0, 10).map(async (id: number) => {
    try {
      const d = await tmdbGet('/movie/' + id, key, { language: 'de-DE' });
      if (!d.belongs_to_collection) return;
      const c = await tmdbGet('/collection/' + d.belongs_to_collection.id, key, { language: 'de-DE' });
      const now = new Date().toISOString().slice(0, 10);
      const parts = (c.parts || []).filter((p: any) => p.release_date && p.release_date <= now).sort((a: any, b: any) => a.release_date.localeCompare(b.release_date));
      const seen = new Set((body.watched || []).map(Number));
      const next = parts.find((p: any) => !seen.has(p.id));
      if (next) add(next, 'franchise', 'Nächster Teil der Reihe', true);
    } catch { /* ignore */ }
  }));
  // 3) Sehr gut bewertete Filme in euren stärksten Genres
  const gs: number[] = (body.genres || []).slice(0, 3);
  // Animation, Doku, TV-Filme und Musik nur, wenn ihr das Genre selbst mögt
  const without = [16, 99, 10770, 10402].filter(g => !gs.includes(g)).join(',');
  await Promise.all(gs.map((g: number) =>
    tmdbGet('/discover/movie', key, { language: 'de-DE', with_genres: String(g), without_genres: without, 'vote_average.gte': '7', 'vote_count.gte': '3000', sort_by: 'vote_average.desc', page: String(1 + Math.floor(Math.random() * 3)) })
      .then(d => (d.results || []).slice(0, 10).forEach((m: any) => add(m, 'genre', 'Top-Film im Genre ' + (TMDB_GENRES[g] || ''))))
      .catch(() => {})));
  return [...out.values()];
}

// Viele Titel (z. B. aus Letterboxd) auf einmal TMDB zuordnen
async function tmdbMatchMany(items: any[], key: string) {
  const out: any[] = [];
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const it = items[i++];
      try {
        const p: Record<string, string> = { query: String(it.title || '').slice(0, 120), include_adult: 'false' };
        if (it.year) p.year = String(it.year);
        let d = await tmdbGet('/search/movie', key, p);
        let r = (d.results || [])[0];
        if (!r && it.year) { d = await tmdbGet('/search/movie', key, { query: p.query, include_adult: 'false' }); r = (d.results || [])[0]; }
        out.push(r ? { k: it.k, tmdb_id: r.id, genre_ids: r.genre_ids || [], year: r.release_date ? Number(r.release_date.slice(0, 4)) : (it.year || null) } : { k: it.k, tmdb_id: null });
      } catch { out.push({ k: it.k, tmdb_id: null }); }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return out;
}

// Bekannte Filme quer durch Genres und Jahrzehnte zum Kalibrieren des Geschmacksprofils
async function tmdbCalibration(body: any, key: string) {
  const ex = new Set((body.exclude || []).map(Number));
  const genres = [28, 35, 18, 27, 878, 53, 12, 10749, 80, 14, 16, 9648];
  const eras = [['1980-01-01', '1999-12-31'], ['2000-01-01', '2012-12-31'], ['2013-01-01', '2026-12-31']];
  const picks = new Map<number, any>();
  await Promise.all(genres.map(async (g, i) => {
    const [from, to] = eras[i % eras.length];
    try {
      const d = await tmdbGet('/discover/movie', key, { language: 'de-DE', with_genres: String(g), 'vote_count.gte': '8000', sort_by: 'popularity.desc', 'primary_release_date.gte': from, 'primary_release_date.lte': to, page: '1' });
      const list = (d.results || []).filter((m: any) => !ex.has(m.id) && m.poster_path && !picks.has(m.id));
      for (const m of list.sort(() => Math.random() - 0.5).slice(0, 2)) picks.set(m.id, { ...mapTmdb(m), genre_ids: m.genre_ids || [] });
    } catch { /* ignore */ }
  }));
  return [...picks.values()].sort(() => Math.random() - 0.5);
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
  let body: any = {};
  if (req.method === 'POST') { try { body = await req.json(); } catch { /* ignore */ } }
  const key = Deno.env.get('TMDB_API_KEY');

  if (body.action === 'details' || body.action === 'match' || body.action === 'recommend' || body.action === 'candidates' || body.action === 'matchMany' || body.action === 'calibration') {
    if (!key) return json({ error: 'no_tmdb_key' }, 200);
    try {
      if (body.action === 'calibration') return json({ results: await tmdbCalibration(body, key) });
      if (body.action === 'matchMany') return json({ results: await tmdbMatchMany((body.items || []).slice(0, 60), key) });
      if (body.action === 'candidates') return json({ results: await tmdbCandidates(body, key) });
      if (body.action === 'recommend') return json({ results: await tmdbRecommend(body.seeds || [], body.exclude || [], key, Math.min(30, Number(body.limit) || 12)) });
      if (body.action === 'details') return json(await tmdbDetails(Number(body.tmdb_id), key));
      const m = await tmdbMatch(String(body.title || '').slice(0, 120), Number(body.year) || null, key);
      if (!m) return json({ match: null });
      return json({ match: m, details: await tmdbDetails(m.tmdb_id!, key) });
    } catch (e) { return json({ error: String(e) }, 502); }
  }

  let q = String(body.q || new URL(req.url).searchParams.get('q') || '').trim().slice(0, 100);
  if (q.length < 2) return json({ source: null, results: [] });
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
