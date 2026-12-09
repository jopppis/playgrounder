import { describe, expect, it } from 'vitest';
import fixture from '../e2e/fixtures/playgrounds.json';
import { parsePlaygrounds } from './data';

describe('parsePlaygrounds', () => {
  it('reads a playground file', () => {
    const data = parsePlaygrounds(fixture, 'fixture');
    expect(data.features.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(data.municipalities['091']?.fi).toBe('Helsinki');
  });

  it('refuses anything else', () => {
    for (const json of [null, [], {}, { type: 'FeatureCollection', features: [] }]) {
      expect(() => parsePlaygrounds(json, 'x.json'), JSON.stringify(json)).toThrow(
        'x.json is not a playground file',
      );
    }
  });
});
