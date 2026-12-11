import { describe, expect, it } from 'vitest';
import type { Playground } from '../data';
import { nearestFirst } from './nearest';

function playground(id: number, lon: number, lat: number) {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: { municipality: '091', source: 'osm', rev: 1 },
  } satisfies Playground;
}

describe('nearestFirst', () => {
  it('sorts the playgrounds by their distance from the point', () => {
    const playgrounds = [
      playground(1, 24.78, 60.23),
      playground(2, 24.93, 60.25),
      playground(3, 24.99, 60.3),
      playground(4, 24.94, 60.17),
    ];
    const near = nearestFirst(playgrounds, [24.94, 60.17]);
    expect(near.map((n) => n.playground.id)).toEqual([4, 2, 1, 3]);
    expect(near[0]?.km).toBe(0);
    // 0.08 degrees north is about 8.9 km.
    expect(near[1]?.km).toBeCloseTo(8.9, 1);
  });

  it('leaves the list it gets as it was', () => {
    const playgrounds = [playground(1, 25, 61), playground(2, 25, 60)];
    expect(nearestFirst(playgrounds, [25, 60]).map((n) => n.playground.id)).toEqual([2, 1]);
    expect(playgrounds.map((p) => p.id)).toEqual([1, 2]);
  });
});
