import type { CatalogCategory, CinemaSettings, VRAnimeItem } from './types.ts';

const TMDB_API_KEY = 'a46c50a0ccb1bafe2b15665df7fad7e1';
const IMG_POSTER = 'https://image.tmdb.org/t/p/w500';
const IMG_BACKDROP = 'https://image.tmdb.org/t/p/w1280';

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function readParentSettings(): CinemaSettings {
  const settings = safeParseJson<Record<string, unknown>>(localStorage.getItem('chl.settings.v1'), {});
  const accent =
    typeof settings['accent'] === 'string' && /^#[0-9a-f]{3,8}$/i.test(settings['accent'])
      ? settings['accent']
      : '#ff69b4';
  const idProvider =
    settings['idProvider'] === 'liteanime' || settings['liteAnimeEnabled'] === true
      ? 'liteanime'
      : 'tmdb';
  return { accent, idProvider };
}

function normalizeItem(raw: Record<string, unknown>, category: CatalogCategory): VRAnimeItem | null {
  const idVal = raw['tmdb_id'] ?? raw['id'];
  if (idVal === undefined || idVal === null || String(idVal).trim() === '') return null;
  const mediaType =
    raw['media_type'] === 'movie' || raw['type'] === 'movie' || (!raw['first_air_date'] && Boolean(raw['release_date']))
      ? 'movie'
      : 'tv';
  const title = String(raw['title'] || raw['name'] || raw['original_name'] || raw['original_title'] || '').trim();
  if (!title) return null;

  const dateStr = String(raw['first_air_date'] || raw['release_date'] || raw['year'] || '').trim();
  const year = dateStr.length >= 4 ? dateStr.slice(0, 4) : '';
  const vote = typeof raw['vote_average'] === 'number' && raw['vote_average'] > 0
    ? raw['vote_average'].toFixed(1)
    : typeof raw['rating'] === 'string'
      ? raw['rating']
      : '';

  const posterPath = typeof raw['poster_path'] === 'string' ? raw['poster_path'] : '';
  const backdropPath = typeof raw['backdrop_path'] === 'string' ? raw['backdrop_path'] : '';
  const posterUrl =
    typeof raw['poster'] === 'string' && raw['poster'].startsWith('http')
      ? raw['poster']
      : posterPath
        ? posterPath.startsWith('http')
          ? posterPath
          : `${IMG_POSTER}${posterPath}`
        : '';
  const backdropUrl =
    typeof raw['backdrop'] === 'string' && raw['backdrop'].startsWith('http')
      ? raw['backdrop']
      : backdropPath
        ? backdropPath.startsWith('http')
          ? backdropPath
          : `${IMG_BACKDROP}${backdropPath}`
        : posterUrl;

  const tmdbRaw = raw['tmdb_id'] ?? raw['id'];
  const tmdbMatch = String(tmdbRaw ?? '').match(/\d+/);

  return {
    id: `${mediaType}:${String(idVal)}`,
    tmdbId: tmdbMatch ? tmdbMatch[0] : undefined,
    mediaType,
    title,
    year,
    rating: vote,
    overview: String(raw['overview'] || '').trim(),
    posterUrl,
    backdropUrl,
    category,
    season: typeof raw['season'] === 'number' ? raw['season'] : typeof raw['s'] === 'number' ? raw['s'] : 1,
    episode: typeof raw['episode'] === 'number' ? raw['episode'] : typeof raw['ep'] === 'number' ? raw['ep'] : typeof raw['e'] === 'number' ? raw['e'] : 1,
    trailerKey: typeof raw['trailerKey'] === 'string' ? raw['trailerKey'] : undefined,
  };
}

function readContinueItems(): VRAnimeItem[] {
  const raw = safeParseJson<unknown>(localStorage.getItem('continue.v3'), []);
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
  const items: VRAnimeItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const item = normalizeItem(entry as Record<string, unknown>, 'continue');
    if (item) items.push(item);
  }
  return items.slice(0, 24);
}

async function fetchTmdbList(endpoint: string, params: Record<string, string>, category: CatalogCategory): Promise<VRAnimeItem[]> {
  const url = new URL(`https://api.themoviedb.org/3/${endpoint}`);
  url.searchParams.set('api_key', TMDB_API_KEY);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const resp = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
  if (!resp.ok) throw new Error(`TMDB ${resp.status}`);
  const data = (await resp.json()) as { results?: Record<string, unknown>[] };
  const results = Array.isArray(data.results) ? data.results : [];
  const mapped: VRAnimeItem[] = [];
  for (const row of results) {
    const item = normalizeItem(row, category);
    if (item) mapped.push(item);
  }
  return mapped;
}

export async function loadInitialCatalog(): Promise<VRAnimeItem[]> {
  const continueItems = readContinueItems();
  const [featured, trending, movies] = await Promise.all([
    fetchTmdbList(
      'discover/tv',
      { with_keywords: '210024', with_genres: '16', sort_by: 'popularity.desc', page: '1' },
      'featured',
    ).catch(() => [] as VRAnimeItem[]),
    fetchTmdbList(
      'discover/tv',
      { with_genres: '16', with_original_language: 'ja', sort_by: 'vote_count.desc', page: '1' },
      'trending',
    ).catch(() => [] as VRAnimeItem[]),
    fetchTmdbList(
      'discover/movie',
      { with_genres: '16', with_original_language: 'ja', sort_by: 'popularity.desc', page: '1' },
      'movies',
    ).catch(() => [] as VRAnimeItem[]),
  ]);

  const seen = new Set<string>();
  const combined: VRAnimeItem[] = [];

  for (const list of [continueItems, featured, trending, movies]) {
    for (const item of list) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }
  }

  return combined;
}

export async function searchAnimeCatalog(query: string): Promise<VRAnimeItem[]> {
  const q = query.trim();
  if (!q) return [];
  const [tv, movies] = await Promise.all([
    fetchTmdbList('search/tv', { query: q, page: '1' }, 'featured').catch(() => [] as VRAnimeItem[]),
    fetchTmdbList('search/movie', { query: q, page: '1' }, 'movies').catch(() => [] as VRAnimeItem[]),
  ]);
  const animeOnly = [...tv, ...movies].filter((item) => Boolean(item.posterUrl || item.backdropUrl));
  return animeOnly.slice(0, 24);
}

const trailerCache = new Map<string, string | null>();

export async function fetchTrailerKey(item: VRAnimeItem): Promise<string | null> {
  if (item.trailerKey) return item.trailerKey;
  if (trailerCache.has(item.id)) return trailerCache.get(item.id) ?? null;
  if (!item.tmdbId) return null;

  try {
    const endpoint = item.mediaType === 'movie' ? `movie/${item.tmdbId}/videos` : `tv/${item.tmdbId}/videos`;
    const url = new URL(`https://api.themoviedb.org/3/${endpoint}`);
    url.searchParams.set('api_key', TMDB_API_KEY);
    const resp = await fetch(url.toString());
    if (!resp.ok) {
      trailerCache.set(item.id, null);
      return null;
    }
    const data = (await resp.json()) as {
      results?: { site?: string; type?: string; key?: string; official?: boolean }[];
    };
    const list = Array.isArray(data.results) ? data.results : [];
    const yt = list.filter((v) => v.site === 'YouTube' && typeof v.key === 'string' && v.key.length > 4);
    const best =
      yt.find((v) => v.type === 'Trailer' && v.official) ||
      yt.find((v) => v.type === 'Trailer') ||
      yt.find((v) => v.type === 'Teaser') ||
      yt[0];
    const key = best?.key ?? null;
    trailerCache.set(item.id, key);
    return key;
  } catch {
    trailerCache.set(item.id, null);
    return null;
  }
}

export function mergeParentHeroShows(existing: VRAnimeItem[], rawShows: unknown[]): VRAnimeItem[] {
  const seen = new Set(existing.map((x) => x.id));
  const prepended: VRAnimeItem[] = [];
  for (const raw of rawShows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = normalizeItem(raw as Record<string, unknown>, 'featured');
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      prepended.push(item);
    }
  }
  return [...prepended, ...existing];
}
