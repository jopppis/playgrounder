import { describe, expect, it } from 'vitest';
import type { Playground, PlaygroundData } from '../data';
import { buildIndex, fold, search } from './search';

function playground(id: number, name: string | undefined, lon: number, municipality = '091') {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [lon, 60.2] },
    properties: { name, municipality, source: 'osm', rev: 1 },
  } satisfies Playground;
}

const data: PlaygroundData = {
  type: 'FeatureCollection',
  features: [
    playground(1, 'Tähtimöpuiston leikkipaikka', 24.78, '049'),
    playground(2, 'Leikkipuisto Soihtu', 24.93),
    playground(3, 'Leikkipaikka Siltalanpuisto', 24.99),
    playground(4, undefined, 24.945),
    playground(5, 'Soihtupuisto', 25.2),
    playground(6, 'Leikkipaikka Hesperianpuisto', 24.92),
  ],
  municipalities: {
    '049': { fi: 'Espoo', sv: 'Esbo', bbox: [24.5, 60.06, 24.85, 60.36] },
    '091': { fi: 'Helsinki', sv: 'Helsingfors', bbox: [24.83, 60.1, 25.25, 60.3] },
    // No playgrounds.
    '092': { fi: 'Vantaa', sv: 'Vanda', bbox: [24.83, 60.24, 25.19, 60.37] },
  },
};
const index = buildIndex(data);
const HELSINKI = [24.94, 60.17] as const;

function ids(query: string, limit = 10) {
  return search(index, query, HELSINKI, limit).playgrounds.map((p) => p.id);
}

describe('fold', () => {
  it('ignores case, accents and punctuation', () => {
    expect(fold('Tähtimö ÅLAND Café')).toBe('tahtimo aland cafe');
    expect(fold(' Ala-Malmin  puisto (itä) ')).toBe('ala malmin puisto ita');
  });
});

describe('search', () => {
  it('finds names without accents', () => {
    expect(ids('tahtimo')).toEqual([1]);
    expect(ids('TÄHTIMÖ')).toEqual([1]);
  });

  it('puts names that start with the query first, then the nearest', () => {
    // Soihtupuisto starts with the query, though Leikkipuisto Soihtu is nearer.
    expect(ids('soihtu')).toEqual([5, 2]);
    expect(ids('puisto')).toEqual([2, 6, 3, 1, 5]);
  });

  it('puts words that start a word before words inside one', () => {
    // Espoo starts a word; "esp" in Hesperianpuisto doesn't, though it is nearer.
    expect(ids('esp')).toEqual([1, 6]);
  });

  it('matches municipality names, also in Swedish', () => {
    expect(ids('esbo')).toEqual([1]);
    // Unnamed playgrounds too, nearest first.
    expect(ids('helsinki')).toEqual([4, 2, 6, 3, 5]);
  });

  it('needs every word in the name or the municipality', () => {
    expect(ids('leikkipuisto helsinki')).toEqual([2]);
    expect(ids('soihtu espoo')).toEqual([]);
  });

  it('lists municipalities whose name starts with the query', () => {
    expect(search(index, 'hel', HELSINKI, 10).municipalities).toEqual(['091']);
    expect(search(index, 'esb', HELSINKI, 10).municipalities).toEqual(['049']);
    expect(search(index, 'sinki', HELSINKI, 10).municipalities).toEqual([]);
  });

  it('leaves out municipalities without playgrounds', () => {
    expect(search(index, 'vantaa', HELSINKI, 10).municipalities).toEqual([]);
  });

  it('counts every match but returns at most the limit', () => {
    const results = search(index, 'helsinki', HELSINKI, 2);
    expect(results.total).toBe(5);
    expect(results.playgrounds.map((p) => p.id)).toEqual([4, 2]);
  });

  it('finds nothing for a blank query', () => {
    expect(search(index, '  ', HELSINKI, 10)).toEqual({
      municipalities: [],
      playgrounds: [],
      total: 0,
    });
  });
});
