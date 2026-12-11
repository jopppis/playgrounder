// The playgrounds on the map, nearest to a point first, for the sidebar's list.

import type { Playground } from '../data';
import { distance, type LonLat } from './geo';

export interface Near {
  playground: Playground;
  /** How far from the point, in kilometres. */
  km: number;
}

/** The playgrounds by their distance from a point, nearest first. */
export function nearestFirst(playgrounds: readonly Playground[], from: LonLat): Near[] {
  return playgrounds
    .map((playground) => ({ playground, km: distance(from, playground.geometry.coordinates) }))
    .sort((a, b) => a.km - b.km);
}
