import type { LayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import fixture from '../../e2e/fixtures/playgrounds.json';
import { parsePlaygrounds } from '../data';
import { labelFilter, playgroundBounds, playgroundLayers, toSourceData } from './playgrounds';

const { features } = parsePlaygrounds(fixture, 'fixture');

describe('playgroundBounds', () => {
  it('boxes the playgrounds of one municipality', () => {
    // 2 and 3 are in Helsinki.
    expect(playgroundBounds(features, '091')).toEqual([24.930758, 60.254466, 24.987552, 60.267291]);
    // A single playground is a point.
    expect(playgroundBounds(features, '049')).toEqual([24.778303, 60.23195, 24.778303, 60.23195]);
    expect(playgroundBounds(features, '092')).toBeUndefined();
  });
});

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
      properties: { visited: true, name: 'Leikkipuisto Soihtu' },
    });
  });

  it('leaves the name out of an unnamed playground', () => {
    const [first] = features;
    if (!first) throw new Error('No playgrounds in the fixture');
    const unnamed = { ...first, properties: { ...first.properties, name: undefined } };
    expect(toSourceData([unnamed], new Set()).features[0]?.properties).toEqual({
      visited: false,
    });
  });
});

describe('playgroundLayers', () => {
  const ids = (layers: LayerSpecification[]) => layers.map((l) => l.id);

  it('draws clusters, their counts, single playgrounds and the open one, bottom to top', () => {
    expect(ids(playgroundLayers('light', true))).toEqual([
      'playground-clusters',
      'playground-cluster-badges',
      'playground-cluster-counts',
      'playground-labels',
      'playground-points',
      'playground-selected-label',
      'playground-selected-halo',
      'playground-selected',
    ]);
  });

  it('leaves out the counts and names without glyphs to draw them', () => {
    expect(ids(playgroundLayers('light', false))).toEqual([
      'playground-clusters',
      'playground-cluster-badges',
      'playground-points',
      'playground-selected-halo',
      'playground-selected',
    ]);
  });

  it('sets visited playgrounds apart by their marker, with unvisited and unnamed ones on top', () => {
    const points = playgroundLayers('light', true).find((l) => l.id === 'playground-points');
    // Unvisited: a yellow disc. Visited: a blue one with a green badge (src/map/markers.ts).
    expect(points?.layout).toMatchObject({
      'icon-image': ['case', expect.anything(), 'playground-visited', 'playground'],
      'symbol-sort-key': ['+', ['case', expect.anything(), 0, 2], ['case', ['has', 'name'], 0, 1]],
    });
  });

  it('names the named playgrounds from close in, except the open one, which has its own', () => {
    const layer = (id: string) => playgroundLayers('dark', true).find((l) => l.id === id);
    expect(layer('playground-labels')).toMatchObject({
      minzoom: 14,
      filter: labelFilter(undefined),
      layout: { 'text-field': ['get', 'name'] },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#121212' },
    });
    expect(labelFilter(7)).toEqual([
      'all',
      ['!', ['has', 'point_count']],
      ['has', 'name'],
      ['!=', ['id'], 7],
    ]);
    expect(layer('playground-selected-label')).toMatchObject({
      source: 'playgrounds-selected',
      filter: ['has', 'name'],
    });
  });

  it('badges the clusters whose playgrounds are all visited', () => {
    const badges = playgroundLayers('light', true).find(
      (l) => l.id === 'playground-cluster-badges',
    );
    expect(badges).toMatchObject({
      filter: ['all', ['has', 'point_count'], expect.anything()],
      layout: { 'icon-image': 'playground-visited-badge' },
    });
  });

  it('shrinks unnamed playgrounds, and the markers as the map zooms out', () => {
    const layer = (id: string) => playgroundLayers('light', true).find((l) => l.id === id);
    // An unnamed playground's marker is 0.75 times a named one's.
    const size = (zoomed: number, scale: number) => [
      'case',
      ['has', 'name'],
      zoomed * 1 * scale,
      zoomed * 0.75 * scale,
    ];
    const byZoom = (scale: number) => [
      'interpolate',
      ['linear'],
      ['zoom'],
      12,
      size(0.8, scale),
      15,
      size(1, scale),
    ];
    expect(layer('playground-points')?.layout).toMatchObject({ 'icon-size': byZoom(1) });
    // The open one is 1.35 times the others, and its halo 3 px around it.
    expect(layer('playground-selected')?.layout).toMatchObject({ 'icon-size': byZoom(1.35) });
    const halo = layer('playground-selected-halo')?.paint as Record<string, unknown>;
    const radius = (zoomed: number, share: number) => 20 * zoomed * share * 1.35 + 3;
    expect(halo['circle-radius']).toEqual([
      'interpolate',
      ['linear'],
      ['zoom'],
      12,
      ['case', ['has', 'name'], radius(0.8, 1), radius(0.8, 0.75)],
      15,
      ['case', ['has', 'name'], radius(1, 1), radius(1, 0.75)],
    ]);
  });

  it('matches the theme', () => {
    const halo = (theme: 'light' | 'dark') =>
      playgroundLayers(theme, true).find((l) => l.id === 'playground-selected-halo')?.paint;
    expect(halo('light')).toMatchObject({ 'circle-color': '#1a1a1a' });
    expect(halo('dark')).toMatchObject({ 'circle-color': '#ffffff' });
  });

  it('draws clusters yellow, or blue once visited, edged with ink on the light map', () => {
    const layer = (theme: 'light' | 'dark', id: string) =>
      playgroundLayers(theme, true).find((l) => l.id === id)?.paint;
    expect(layer('light', 'playground-clusters')).toMatchObject({
      'circle-color': ['case', expect.anything(), '#fec601', '#1468d7'],
      'circle-stroke-color': '#0f2a4d',
    });
    expect(layer('dark', 'playground-clusters')).toMatchObject({
      'circle-stroke-color': '#121212',
    });
    // Ink on the yellow, white on the blue and green.
    expect(layer('light', 'playground-cluster-counts')).toMatchObject({
      'text-color': ['case', expect.anything(), '#0f2a4d', '#ffffff'],
    });
  });
});
