// Search by playground name and municipality, ignoring case and accents (plan step 21).

import type { Playground, PlaygroundData } from '../data';
import { distance, type LonLat } from './geo';

/**
 * Lower case without accents, so that "tahtimo" finds "Tähtimö", and words separated by single
 * spaces, so that "ala malmi" finds "Ala-Malmi".
 */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface SearchIndex {
  playgrounds: { playground: Playground; name: string; text: string }[];
  municipalities: { code: string; names: string[] }[];
}

/**
 * Folds every name once, so that each search only compares. It leaves out municipalities
 * without playgrounds.
 */
export function buildIndex(data: PlaygroundData): SearchIndex {
  const entries = Object.entries(data.municipalities);
  const places = new Map(entries.map(([code, m]) => [code, fold(`${m.fi} ${m.sv}`)]));
  const used = new Set(data.features.map((p) => p.properties.municipality));
  return {
    playgrounds: data.features.map((playground) => {
      const name = fold(playground.properties.name ?? '');
      const place = places.get(playground.properties.municipality) ?? '';
      return { playground, name, text: `${name} ${place}` };
    }),
    municipalities: entries
      .filter(([code]) => used.has(code))
      .sort(([, a], [, b]) => a.fi.localeCompare(b.fi, 'fi'))
      .map(([code, m]) => ({ code, names: [fold(m.fi), fold(m.sv)] })),
  };
}

export interface SearchResults {
  /**
   * The codes of municipalities with playgrounds whose Finnish or Swedish name starts with the
   * query.
   */
  municipalities: string[];
  /** The best matching playgrounds, at most the limit. */
  playgrounds: Playground[];
  /** How many playgrounds match. */
  total: number;
}

/**
 * Finds the playgrounds where each word of the query is part of the name or the municipality's
 * name. First come those whose name starts with the query, then those where each word starts a
 * word, then the rest, such as "puisto" in "Leikkipuisto". Within each group, the nearest to
 * `from` come first.
 */
export function search(
  index: SearchIndex,
  query: string,
  from: LonLat,
  limit: number,
): SearchResults {
  const folded = fold(query);
  if (!folded) return { municipalities: [], playgrounds: [], total: 0 };
  const words = folded.split(' ');
  const hits: { playground: Playground; rank: number; distance: number }[] = [];
  for (const { playground, name, text } of index.playgrounds) {
    if (!words.every((word) => text.includes(word))) continue;
    const startsWords = words.every((word) => text.startsWith(word) || text.includes(` ${word}`));
    const rank = name.startsWith(folded) ? 0 : startsWords ? 1 : 2;
    hits.push({ playground, rank, distance: distance(from, playground.geometry.coordinates) });
  }
  hits.sort((a, b) => a.rank - b.rank || a.distance - b.distance);
  return {
    municipalities: index.municipalities
      .filter(({ names }) => names.some((name) => name.startsWith(folded)))
      .map(({ code }) => code),
    playgrounds: hits.slice(0, limit).map((hit) => hit.playground),
    total: hits.length,
  };
}
