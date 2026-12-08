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

describe('playgroundCount', () => {
  it('groups thousands and says one playground', () => {
    const count = t('playgroundCount');
    expect(count(6688)).toBe('6 688 leikkipaikkaa');
    expect(count(1)).toBe('1 leikkipaikka');
    expect(count(0)).toBe('0 leikkipaikkaa');
  });
});
