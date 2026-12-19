import { invoke } from '@tauri-apps/api/core';
import type {
  AnimaDexFacet,
  ArtistFacetsResponse,
  ArtistFilterParams,
  ArtistSearchResponse,
  CharacterFacetsResponse,
  CharacterFilterParams,
  CharacterSearchResponse,
  CopyrightFacetsResponse,
  CopyrightFilterParams,
  CopyrightSearchResponse
} from '../types/animadex';
import { http } from './httpClient';

export const ANIMADEX_BASE_URL = 'https://animadex.net';

export function resolveAnimadexMediaUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return rawUrl;
  }
  const cleanPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  return `${ANIMADEX_BASE_URL}${cleanPath}`;
}

async function requestAnimadex<T>(endpointUrl: string): Promise<T> {
  const isTauri =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

  if (isTauri) {
    try {
      return await invoke<T>('animadex_request', { url: endpointUrl });
    } catch (err) {
      console.warn(
        'Tauri animadex_request failed, falling back to axios:',
        err
      );
    }
  }

  const fullUrl = endpointUrl.startsWith('http')
    ? endpointUrl
    : `${ANIMADEX_BASE_URL}${endpointUrl.startsWith('/') ? endpointUrl : `/${endpointUrl}`}`;

  return await http.get<T>(fullUrl);
}

interface SearchParams {
  q?: string;
  page?: number;
  sort?: string;
  seed?: number | string;
}

function buildSearchQuery<P extends SearchParams>(
  params: P,
  multiKeys: Array<keyof P & string> = []
) {
  const query = new URLSearchParams();
  if (params.q?.trim()) query.set('q', params.q.trim());
  if (params.page && params.page > 0) query.set('page', params.page.toString());
  query.set('sort', params.sort || 'count');
  if (params.sort === 'random' && params.seed !== undefined) {
    query.set('seed', params.seed.toString());
  }
  for (const key of multiKeys) {
    const values = params[key];
    if (!Array.isArray(values)) continue;
    for (const value of values) {
      if (value) query.append(key, String(value));
    }
  }
  return query;
}

function resolveMedia<T extends { thumb_url: string; img_url?: string }>(
  item: T
): T {
  return {
    ...item,
    thumb_url: resolveAnimadexMediaUrl(item.thumb_url),
    ...(item.img_url !== undefined && {
      img_url: resolveAnimadexMediaUrl(item.img_url)
    })
  };
}

async function searchAnimadex<
  T extends { results: Array<{ thumb_url: string; img_url?: string }> }
>(kind: 'characters' | 'artists' | 'copyrights', query: URLSearchParams) {
  const res = await requestAnimadex<T>(
    `/api/${kind}/search?${query.toString()}`
  );
  return {
    ...res,
    results: (res.results || []).map((item) => resolveMedia(item))
  };
}

export function searchCharacters(
  params: CharacterFilterParams
): Promise<CharacterSearchResponse> {
  const query = buildSearchQuery(params, [
    'character',
    'copyright',
    'hair_color',
    'hair_length',
    'eye_color',
    'gender'
  ]);
  if (params.loras) query.set('loras', '1');
  return searchAnimadex<CharacterSearchResponse>('characters', query);
}

export function searchArtists(
  params: ArtistFilterParams
): Promise<ArtistSearchResponse> {
  return searchAnimadex<ArtistSearchResponse>(
    'artists',
    buildSearchQuery(params, ['artist', 'score', 'category'])
  );
}

export function searchCopyrights(
  params: CopyrightFilterParams
): Promise<CopyrightSearchResponse> {
  return searchAnimadex<CopyrightSearchResponse>(
    'copyrights',
    buildSearchQuery(params)
  );
}

export async function getCharacterFacets(): Promise<CharacterFacetsResponse> {
  return requestAnimadex<CharacterFacetsResponse>('/api/characters/facets');
}

export async function getArtistFacets(): Promise<ArtistFacetsResponse> {
  return requestAnimadex<ArtistFacetsResponse>('/api/artists/facets');
}

export async function getCopyrightFacets(): Promise<CopyrightFacetsResponse> {
  return requestAnimadex<CopyrightFacetsResponse>('/api/copyrights/facets');
}

export async function searchFacet(
  mode: 'characters' | 'artists',
  facet: string,
  searchQuery: string
): Promise<AnimaDexFacet> {
  const query = new URLSearchParams();
  if (searchQuery.trim()) {
    query.set('q', searchQuery.trim());
  }
  return requestAnimadex<AnimaDexFacet>(
    `/api/${mode}/facet/${facet}?${query.toString()}`
  );
}
