import { describe, expect, it } from 'vitest';
import fixture from '../../e2e/fixtures/playgrounds.json';
import { parsePlaygrounds } from '../data';
import type { Visit } from '../store/visits';
import { distance } from './geo';
import { byYear, municipalityAt, nearest, progress } from './stats';

// 1: Espoo, 2 and 3: Helsinki.
const data = parsePlaygrounds(fixture, 'fixture');

describe('progress', () => {
  it('counts visited playgrounds in total and per municipality', () => {
    const { all, byMunicipality } = progress(data.features, new Set([3, 99]));
    expect(all).toEqual({ visited: 1, total: 3 });
    expect(Object.fromEntries(byMunicipality)).toEqual({
      '049': { visited: 0, total: 1 },
      '091': { visited: 1, total: 2 },
    });
  });
});

describe('byYear', () => {
  const visit = (playgroundId: number, dates: string[], deleted?: true): Visit => ({
    playgroundId,
    dates,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...(deleted && { deleted }),
  });

  it('counts visit days and first visits per year, newest first', () => {
    expect(
      byYear([
        visit(1, ['2025-05-01', '2026-03-01', '2026-04-01']),
        visit(2, ['2026-06-01']),
        visit(3, [], true),
      ]),
    ).toEqual([
      { year: '2026', visits: 3, firsts: 1 },
      { year: '2025', visits: 1, firsts: 1 },
    ]);
  });

  it('is empty without visits', () => {
    expect(byYear([])).toEqual([]);
  });
});

describe('nearest', () => {
  it('finds the nearest playground that passes', () => {
    const soihtu = [24.930758, 60.254466] as const;
    expect(nearest(data.features, soihtu)?.id).toBe(2);
    expect(nearest(data.features, soihtu, (p) => p.id !== 2)?.id).toBe(3);
    expect(nearest(data.features, soihtu, () => false)).toBeUndefined();
  });
});

describe('municipalityAt', () => {
  it('names the municipality of the nearest playground', () => {
    expect(municipalityAt(data, [24.95, 60.25])).toBe('091');
    expect(municipalityAt(data, [24.7, 60.2])).toBe('049');
  });

  it('names none outside its bounding box', () => {
    // Out at sea south of Helsinki.
    expect(municipalityAt(data, [24.95, 59.9])).toBeUndefined();
  });
});

describe('distance', () => {
  it('measures kilometres', () => {
    // Helsinki to Tampere is about 160 km.
    expect(distance([24.94, 60.17], [23.76, 61.5])).toBeCloseTo(160, -1);
  });
});
