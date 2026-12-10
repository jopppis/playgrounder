import { describe, expect, it } from 'vitest';
import type { Playground } from '../data';
import type { Visit } from '../store/visits';
import {
  dropEmptyMunicipality,
  filterPlaygrounds,
  isFiltered,
  matchesOwn,
  matchesPlace,
  readFilters,
  withSearchedMunicipality,
} from './filters';

function playground(id: number, properties: Partial<Playground['properties']> = {}): Playground {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [24.9, 60.2] },
    properties: { name: `Puisto ${id}`, municipality: '091', source: 'osm', rev: 1, ...properties },
  };
}

function visit(playgroundId: number, extra: Partial<Visit> = {}): Visit {
  return { playgroundId, dates: ['2026-06-01'], updatedAt: '2026-06-01T10:00:00.000Z', ...extra };
}

describe('matchesPlace', () => {
  it('passes everything without filters', () => {
    expect(matchesPlace(playground(1, { name: undefined }), {})).toBe(true);
  });

  it('keeps supervised playgrounds, not unknown ones', () => {
    const filters = { supervised: true } as const;
    expect(matchesPlace(playground(1, { supervised: true }), filters)).toBe(true);
    expect(matchesPlace(playground(2, { supervised: false }), filters)).toBe(false);
    expect(matchesPlace(playground(3), filters)).toBe(false);
  });

  it('needs every chosen feature', () => {
    const filters = readFilters({ features: ['slide', 'swings'] });
    expect(matchesPlace(playground(1, { features: ['slide', 'swings', 'toilets'] }), filters)).toBe(
      true,
    );
    expect(matchesPlace(playground(2, { features: ['slide'] }), filters)).toBe(false);
    expect(matchesPlace(playground(3), filters)).toBe(false);
  });

  it('filters by municipality, source and name', () => {
    expect(matchesPlace(playground(1), { municipality: '049' })).toBe(false);
    expect(matchesPlace(playground(1), { municipality: '091' })).toBe(true);
    expect(matchesPlace(playground(1), { source: 'municipality' })).toBe(false);
    expect(matchesPlace(playground(1), { source: 'osm' })).toBe(true);
    expect(matchesPlace(playground(1, { name: undefined }), { hideUnnamed: true })).toBe(false);
    expect(matchesPlace(playground(1), { hideUnnamed: true })).toBe(true);
  });
});

describe('matchesOwn', () => {
  it('keeps visited or unvisited playgrounds', () => {
    const removed = visit(1, { dates: [], deleted: true });
    expect(matchesOwn(visit(1), { visited: true })).toBe(true);
    expect(matchesOwn(undefined, { visited: true })).toBe(false);
    expect(matchesOwn(removed, { visited: true })).toBe(false);
    expect(matchesOwn(removed, { visited: false })).toBe(true);
    expect(matchesOwn(visit(1), { visited: false })).toBe(false);
  });

  it('keeps ratings of at least the chosen stars', () => {
    expect(matchesOwn(visit(1, { rating: 4 }), { rating: 4 })).toBe(true);
    expect(matchesOwn(visit(1, { rating: 5 }), { rating: 4 })).toBe(true);
    expect(matchesOwn(visit(1, { rating: 3 }), { rating: 4 })).toBe(false);
    expect(matchesOwn(visit(1), { rating: 1 })).toBe(false);
    expect(matchesOwn(undefined, { rating: 1 })).toBe(false);
  });

  it('keeps playgrounds without a rating', () => {
    expect(matchesOwn(visit(1), { rating: 'none' })).toBe(true);
    expect(matchesOwn(undefined, { rating: 'none' })).toBe(true);
    expect(matchesOwn(visit(1, { rating: 2 }), { rating: 'none' })).toBe(false);
  });
});

describe('filterPlaygrounds', () => {
  const all = [playground(1), playground(2, { supervised: true }), playground(3)];
  const visits = new Map([[2, visit(2, { rating: 5 })]]);

  it('returns the same list without filters', () => {
    expect(filterPlaygrounds(all, {}, visits)).toBe(all);
  });

  it('applies every filter', () => {
    const ids = (filters: object) =>
      filterPlaygrounds(all, readFilters(filters), visits).map((p) => p.id);
    expect(ids({ visited: false })).toEqual([1, 3]);
    expect(ids({ rating: 4, supervised: true })).toEqual([2]);
    expect(ids({ visited: false, supervised: true })).toEqual([]);
  });
});

describe('dropEmptyMunicipality', () => {
  const all = [playground(1), playground(2, { municipality: '049' })];

  it('keeps a municipality with playgrounds, and the same object', () => {
    const filters = { municipality: '049', hideUnnamed: true } as const;
    expect(dropEmptyMunicipality(filters, all)).toBe(filters);
    expect(dropEmptyMunicipality({}, all)).toEqual({});
  });

  it('drops a municipality without playgrounds and keeps the other filters', () => {
    expect(dropEmptyMunicipality({ municipality: '092', hideUnnamed: true }, all)).toEqual({
      hideUnnamed: true,
    });
  });
});

describe('withSearchedMunicipality', () => {
  it('moves a municipality filter to the chosen municipality and keeps the other filters', () => {
    expect(withSearchedMunicipality({ municipality: '049', visited: false }, '092')).toEqual({
      municipality: '092',
      visited: false,
    });
  });

  it('adds no municipality filter, and leaves one for the chosen municipality', () => {
    const none = { visited: false };
    const same = { municipality: '092' };
    expect(withSearchedMunicipality(none, '092')).toBe(none);
    expect(withSearchedMunicipality(same, '092')).toBe(same);
  });
});

describe('readFilters', () => {
  it('keeps valid filters', () => {
    const filters = {
      visited: false,
      rating: 'none',
      supervised: true,
      features: ['slide'],
      municipality: '091',
      source: 'manual',
      hideUnnamed: true,
    };
    expect(readFilters(filters)).toEqual(filters);
    expect(readFilters({ rating: 3 })).toEqual({ rating: 3 });
  });

  it('leaves out filters that are off', () => {
    expect(
      readFilters({
        visited: undefined,
        rating: undefined,
        supervised: false,
        features: [],
        municipality: undefined,
        hideUnnamed: false,
      }),
    ).toEqual({});
    expect(isFiltered(readFilters({ supervised: false }))).toBe(false);
  });

  it('drops what it does not know', () => {
    expect(readFilters(null)).toEqual({});
    expect(readFilters('x')).toEqual({});
    expect(
      readFilters({
        visited: 'yes',
        rating: 7,
        supervised: 'true',
        features: ['slide', 'trampoline', 3],
        municipality: 'Helsinki',
        source: 'community',
        hideUnnamed: 1,
        shade: true,
      }),
    ).toEqual({ features: ['slide'] });
  });
});
