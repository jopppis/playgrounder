import type { LayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import fixture from '../../e2e/fixtures/playgrounds.json';
import { parsePlaygrounds } from '../data';
import { playgroundLayers, toSourceData } from './playgrounds';

const { features } = parsePlaygrounds(fixture, 'fixture');

describe('toSourceData', () => {
  it('marks the visited playgrounds and keeps only what the map draws', () => {
    const data = toSourceData(features, new Set([2]));
    expect(data.features.map((f) => [f.id, f.properties.visited])).toEqual([
      [1, false],
      [2, true],
      [3, false],
    ]);
    expect(data.features[1]).toEqual({
      type: 'Feature',
      id: 2,
      geometry: features[1]?.geometry,
      properties: { visited: true },
    });
  });
});

describe('playgroundLayers', () => {
  const ids = (layers: LayerSpecification[]) => layers.map((l) => l.id);

  it('draws clusters, their counts, single playgrounds and the open one, bottom to top', () => {
    expect(ids(playgroundLayers('light', true))).toEqual([
      'playground-clusters',
      'playground-cluster-counts',
      'playground-points',
      'playground-selected-halo',
      'playground-selected',
    ]);
  });

  it('leaves out the counts without glyphs to draw them', () => {
    expect(ids(playgroundLayers('light', false))).not.toContain('playground-cluster-counts');
  });

  it('sets visited playgrounds apart by fill, not only colour', () => {
    const points = playgroundLayers('light', true).find((l) => l.id === 'playground-points');
    // Unvisited: filled with the accent. Visited: filled with the map's ground, an accent ring.
    expect(points?.paint).toMatchObject({
      'circle-color': ['case', expect.anything(), '#ffffff', '#4a90e2'],
      'circle-stroke-color': ['case', expect.anything(), '#4a90e2', '#ffffff'],
    });
  });

  it('matches the theme', () => {
    const halo = (theme: 'light' | 'dark') =>
      playgroundLayers(theme, true).find((l) => l.id === 'playground-selected-halo')?.paint;
    expect(halo('light')).toMatchObject({ 'circle-color': '#1a1a1a' });
    expect(halo('dark')).toMatchObject({ 'circle-color': '#ffffff' });
  });
});
