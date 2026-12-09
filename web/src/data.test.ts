import { describe, expect, it } from 'vitest';
import fixture from '../e2e/fixtures/playgrounds.json';
import { parsePlaygrounds } from './data';
import { t } from './i18n';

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

describe('onMap', () => {
  it('groups thousands and says one playground', () => {
    const onMap = t('onMap');
    expect(onMap(6688, 6688)).toBe('Kartalla 6 688 leikkipaikkaa');
    expect(onMap(1, 1)).toBe('Kartalla 1 leikkipaikka');
    expect(onMap(0, 0)).toBe('Kartalla 0 leikkipaikkaa');
    expect(onMap(12, 6688)).toBe('Kartalla 12 / 6 688 leikkipaikkaa');
  });
});
