// The map's filters (plan step 21). They hide playgrounds from the map and are saved in the
// browser. Some look at the playground, others at the user's own visit.

import { FEATURES, type Feature, type Playground, type Source } from '../data';
import { isVisited, type Visit } from '../store/visits';

/** Every filter is left out when it is off. */
export interface Filters {
  /** Only visited playgrounds (true) or only unvisited ones (false). */
  visited?: boolean;
  /** Only those the user rated at least this many stars, or 'none' for those without a rating. */
  rating?: number | 'none';
  /** Only those with supervised activities. */
  supervised?: true;
  /** Only those with all of these features. */
  features?: Feature[];
  /** Only those in this municipality, by code. */
  municipality?: string;
  source?: Source;
  /** Leaves out playgrounds without a name. */
  hideUnnamed?: true;
}

export const SOURCES: readonly Source[] = ['municipality', 'osm', 'manual'];

/** Whether a playground passes the filters that look at the playground itself. */
export function matchesPlace(playground: Playground, filters: Filters): boolean {
  const p = playground.properties;
  return (
    (!filters.supervised || p.supervised === true) &&
    (filters.features ?? []).every((feature) => p.features?.includes(feature)) &&
    (filters.municipality === undefined || p.municipality === filters.municipality) &&
    (filters.source === undefined || p.source === filters.source) &&
    (!filters.hideUnnamed || p.name !== undefined)
  );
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
  if (!isFiltered(filters)) return playgrounds;
  return playgrounds.filter(
    (p) => matchesPlace(p, filters) && matchesOwn(visits.get(p.id), filters),
  );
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

export function isFiltered(filters: Filters): boolean {
  return Object.keys(filters).length > 0;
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
  if (Array.isArray(v.features)) {
    const features = FEATURES.filter((feature) => (v.features as unknown[]).includes(feature));
    if (features.length > 0) filters.features = features;
  }
  if (typeof v.municipality === 'string' && /^\d{3}$/.test(v.municipality)) {
    filters.municipality = v.municipality;
  }
  if (SOURCES.includes(v.source as Source)) filters.source = v.source as Source;
  if (v.hideUnnamed === true) filters.hideUnnamed = true;
  return filters;
}
