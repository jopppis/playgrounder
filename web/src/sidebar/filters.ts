// The map's filters. They hide playgrounds from the map and are saved in the
// browser. Some look at the playground, others at the user's own visit.

import { type Playground, REVIEW_SITES, type Source } from '../data';
import { isVisited, type Visit } from '../store/visits';

/** Every filter is left out when it is off. */
export interface Filters {
  /** Only visited playgrounds (true) or only unvisited ones (false). */
  visited?: boolean;
  /** Only those the user rated at least this many stars, or 'none' for those without a rating. */
  rating?: number | 'none';
  /** Only those with supervised activities. */
  supervised?: true;
  /** Only those with a review on another site (true), or on this one, such as pientensuomi. */
  reviewed?: true | string;
  /** Only those in this municipality, by code. */
  municipality?: string;
  source?: Source;
  /**
   * Which playgrounds without a name show: all of them, or none. Left out, the unnamed
   * OpenStreetMap playgrounds in municipalities with open data don't show, unless the user
   * visited them. There the municipality's data lists its playgrounds.
   */
  unnamed?: 'all' | 'none';
}

export const SOURCES: readonly Source[] = ['municipality', 'osm', 'manual'];

/** Whether a playground passes the filters that look at the playground itself. */
export function matchesPlace(playground: Playground, filters: Filters): boolean {
  const p = playground.properties;
  return (
    (!filters.supervised || p.supervised === true) &&
    (filters.reviewed === undefined ||
      (p.reviews ?? []).some((r) => filters.reviewed === true || r.site === filters.reviewed)) &&
    (filters.municipality === undefined || p.municipality === filters.municipality) &&
    (filters.source === undefined || p.source === filters.source)
  );
}

/** The municipalities with open data: those where some playground comes from the municipality. */
export function openDataMunicipalities(playgrounds: readonly Playground[]): Set<string> {
  const codes = new Set<string>();
  for (const p of playgrounds) {
    if (p.properties.source === 'municipality') codes.add(p.properties.municipality);
  }
  return codes;
}

/** Whether a playground passes the filter on unnamed playgrounds. */
export function matchesUnnamed(
  playground: Playground,
  visit: Visit | undefined,
  filters: Filters,
  openData: ReadonlySet<string>,
): boolean {
  const p = playground.properties;
  if (p.name !== undefined || filters.unnamed === 'all') return true;
  if (filters.unnamed === 'none') return false;
  return p.source !== 'osm' || !openData.has(p.municipality) || isVisited(visit);
}

/** Whether the user's visit to a playground passes the filters on visits and ratings. */
export function matchesOwn(visit: Visit | undefined, filters: Filters): boolean {
  const visited = isVisited(visit);
  if (filters.visited !== undefined && visited !== filters.visited) return false;
  const rating = visited ? visit?.rating : undefined;
  if (filters.rating === 'none') return rating === undefined;
  return filters.rating === undefined || (rating ?? 0) >= filters.rating;
}

/** The playgrounds that pass the filters. */
export function filterPlaygrounds(
  playgrounds: readonly Playground[],
  filters: Filters,
  visits: ReadonlyMap<number, Visit>,
): readonly Playground[] {
  const openData = openDataMunicipalities(playgrounds);
  return playgrounds.filter((p) => {
    const visit = visits.get(p.id);
    return (
      matchesPlace(p, filters) &&
      matchesOwn(visit, filters) &&
      matchesUnnamed(p, visit, filters, openData)
    );
  });
}

/**
 * The filters that set which playgrounds there are to filter: the choice to show all unnamed
 * playgrounds. Without it, the unnamed ones that the default leaves out don't count.
 */
export function baseFilters(filters: Filters): Filters {
  return filters.unnamed === 'all' ? { unnamed: 'all' } : {};
}

/**
 * The filters without a municipality that has no playgrounds, such as one whose playgrounds
 * have all been removed since the filter was saved. They are the same object when it has some.
 */
export function dropEmptyMunicipality(
  filters: Filters,
  playgrounds: readonly Playground[],
): Filters {
  const code = filters.municipality;
  if (code === undefined || playgrounds.some((p) => p.properties.municipality === code)) {
    return filters;
  }
  const { municipality: _, ...rest } = filters;
  return rest;
}

/**
 * The filters once the user chooses a municipality in the search. A filter for another
 * municipality moves to the chosen one, which would otherwise show no playgrounds. Without a
 * municipality filter they stay as they are: the search doesn't add one. They are the same
 * object when nothing changes.
 */
export function withSearchedMunicipality(filters: Filters, municipality: string): Filters {
  const current = filters.municipality;
  return current === undefined || current === municipality ? filters : { ...filters, municipality };
}

/**
 * How many filters are on: those that leave out some of the playgrounds that the counts count.
 * Showing every unnamed playground isn't one, since it only adds some.
 */
export function filterCount(filters: Filters): number {
  return Object.keys(filters).filter((key) => key !== 'unnamed' || filters.unnamed === 'none')
    .length;
}

export function isFiltered(filters: Filters): boolean {
  return filterCount(filters) > 0;
}

/**
 * The filters in a stored or changed value, with the ones that are off left out. Anything this
 * version doesn't know is dropped, such as a filter saved by a newer version.
 */
export function readFilters(value: unknown): Filters {
  if (typeof value !== 'object' || value === null) return {};
  const v = value as Record<string, unknown>;
  const filters: Filters = {};
  if (typeof v.visited === 'boolean') filters.visited = v.visited;
  if (v.rating === 'none' || [1, 2, 3, 4, 5].includes(v.rating as number)) {
    filters.rating = v.rating as number | 'none';
  }
  if (v.supervised === true) filters.supervised = true;
  if (
    v.reviewed === true ||
    (typeof v.reviewed === 'string' && Object.hasOwn(REVIEW_SITES, v.reviewed))
  ) {
    filters.reviewed = v.reviewed;
  }
  if (typeof v.municipality === 'string' && /^\d{3}$/.test(v.municipality)) {
    filters.municipality = v.municipality;
  }
  if (SOURCES.includes(v.source as Source)) filters.source = v.source as Source;
  if (v.unnamed === 'all' || v.unnamed === 'none') filters.unnamed = v.unnamed;
  // Saved before the choice had three options.
  else if (v.hideUnnamed === true) filters.unnamed = 'none';
  return filters;
}
