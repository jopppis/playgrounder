// The user's progress: visited playgrounds out of all, in Finland and per municipality, and
// visits per year (plan step 21).

import type { Playground, PlaygroundData } from '../data';
import { isVisited, type Visit } from '../store/visits';
import { distance, type LonLat } from './geo';

export interface Progress {
  visited: number;
  total: number;
}

/** Visited playgrounds out of all, in total and per municipality code. */
export function progress(
  playgrounds: readonly Playground[],
  visited: ReadonlySet<number>,
): { all: Progress; byMunicipality: Map<string, Progress> } {
  const all = { visited: 0, total: 0 };
  const byMunicipality = new Map<string, Progress>();
  for (const playground of playgrounds) {
    const code = playground.properties.municipality;
    const place = byMunicipality.get(code) ?? { visited: 0, total: 0 };
    byMunicipality.set(code, place);
    const seen = visited.has(playground.id) ? 1 : 0;
    all.total += 1;
    all.visited += seen;
    place.total += 1;
    place.visited += seen;
  }
  return { all, byMunicipality };
}

export interface YearStats {
  year: string;
  /** Visits: one per playground and day, so two playgrounds on one day are two. */
  visits: number;
  /** Playgrounds visited for the first time. */
  firsts: number;
}

/** Visits per year, newest year first. Visits to playgrounds no longer on the map count too. */
export function byYear(visits: Iterable<Visit>): YearStats[] {
  const years = new Map<string, YearStats>();
  for (const visit of visits) {
    if (!isVisited(visit)) continue;
    visit.dates.forEach((day, i) => {
      const year = day.slice(0, 4);
      const stats = years.get(year) ?? { year, visits: 0, firsts: 0 };
      years.set(year, stats);
      stats.visits += 1;
      // The dates are sorted, so the first is the first visit.
      if (i === 0) stats.firsts += 1;
    });
  }
  return [...years.values()].sort((a, b) => b.year.localeCompare(a.year));
}

/** The playground nearest to a point, of those that `accept` takes. */
export function nearest(
  playgrounds: readonly Playground[],
  from: LonLat,
  accept: (playground: Playground) => boolean = () => true,
): Playground | undefined {
  let best: Playground | undefined;
  let bestDistance = Infinity;
  for (const playground of playgrounds) {
    if (!accept(playground)) continue;
    const d = distance(from, playground.geometry.coordinates);
    if (d < bestDistance) [best, bestDistance] = [playground, d];
  }
  return best;
}

/**
 * The municipality at a point, by its code: the municipality of the nearest playground, if the
 * point is inside that municipality's bounding box. Out at sea or abroad, there is none.
 */
export function municipalityAt(data: PlaygroundData, point: LonLat): string | undefined {
  const code = nearest(data.features, point)?.properties.municipality;
  const bbox = code === undefined ? undefined : data.municipalities[code]?.bbox;
  if (!bbox) return undefined;
  const [west, south, east, north] = bbox;
  const [lon, lat] = point;
  return lon >= west && lon <= east && lat >= south && lat <= north ? code : undefined;
}
