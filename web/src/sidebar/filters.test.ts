import { describe, expect, it } from 'vitest';
import type { Playground } from '../data';
import type { Visit } from '../store/visits';
import {
  dropEmptyMunicipality,
  filterCount,
  filterPlaygrounds,
  isFiltered,
  matchesOwn,
  matchesPlace,
  matchesUnnamed,
  openDataMunicipalities,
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

  it('keeps playgrounds with a review on another site', () => {
    const filters = { reviewed: true } as const;
    const reviews = [{ site: 'tampereenleikkipaikat', url: 'https://tampereenleikkipaikat.fi/a/' }];
    expect(matchesPlace(playground(1, { reviews }), filters)).toBe(true);
    expect(matchesPlace(playground(2, { reviews: [] }), filters)).toBe(false);
    expect(matchesPlace(playground(3), filters)).toBe(false);
  });

  it('keeps playgrounds with a review on the chosen site', () => {
    const reviews = [
      { site: 'pientensuomi', url: 'https://pientensuomi.fi/kohde/a' },
      { site: 'sandis', url: 'https://www.sandis.co/location/1/a' },
    ];
    expect(matchesPlace(playground(1, { reviews }), { reviewed: 'pientensuomi' })).toBe(true);
    expect(matchesPlace(playground(1, { reviews }), { reviewed: 'sandis' })).toBe(true);
    expect(matchesPlace(playground(1, { reviews }), { reviewed: 'pientenhelsinki' })).toBe(false);
    expect(matchesPlace(playground(2), { reviewed: 'sandis' })).toBe(false);
  });

  it('filters by municipality, source and name', () => {
    expect(matchesPlace(playground(1), { municipality: '049' })).toBe(false);
    expect(matchesPlace(playground(1), { municipality: '091' })).toBe(true);
    expect(matchesPlace(playground(1), { source: 'municipality' })).toBe(false);
    expect(matchesPlace(playground(1), { source: 'osm' })).toBe(true);
  });
});

describe('matchesUnnamed', () => {
  const openData = new Set(['091']);
  const unnamed = (properties: Partial<Playground['properties']> = {}) =>
    playground(1, { name: undefined, ...properties });

  it('passes named playgrounds whatever the choice', () => {
    for (const filters of [{}, { unnamed: 'all' }, { unnamed: 'none' }] as const) {
      expect(matchesUnnamed(playground(1), undefined, filters, openData)).toBe(true);
    }
  });

  it('by default leaves out unnamed OSM playgrounds where there is open data', () => {
    expect(matchesUnnamed(unnamed(), undefined, {}, openData)).toBe(false);
    expect(matchesUnnamed(unnamed({ municipality: '049' }), undefined, {}, openData)).toBe(true);
    expect(matchesUnnamed(unnamed({ source: 'municipality' }), undefined, {}, openData)).toBe(true);
    expect(matchesUnnamed(unnamed({ source: 'manual' }), undefined, {}, openData)).toBe(true);
  });

  it('by default keeps those the user visited', () => {
    expect(matchesUnnamed(unnamed(), visit(1), {}, openData)).toBe(true);
    const removed: Visit = { ...visit(1), dates: [], deleted: true };
    expect(matchesUnnamed(unnamed(), removed, {}, openData)).toBe(false);
  });

  it('passes all unnamed playgrounds, or none', () => {
    expect(matchesUnnamed(unnamed(), undefined, { unnamed: 'all' }, openData)).toBe(true);
    const none = { unnamed: 'none' } as const;
    expect(matchesUnnamed(unnamed({ municipality: '049' }), undefined, none, openData)).toBe(false);
    expect(matchesUnnamed(unnamed({ source: 'manual' }), visit(1), none, openData)).toBe(false);
  });
});

describe('openDataMunicipalities', () => {
  it('lists the municipalities with a playground from the municipality', () => {
    const all = [
      playground(1, { municipality: '049' }),
      playground(2, { municipality: '091', source: 'municipality' }),
      playground(3, { municipality: '092', source: 'manual' }),
    ];
    expect(openDataMunicipalities(all)).toEqual(new Set(['091']));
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

  it('passes every playground without filters', () => {
    expect(filterPlaygrounds(all, {}, visits)).toEqual(all);
  });

  it('leaves out unnamed OSM playgrounds where there is open data, unless all show', () => {
    const more = [
      ...all,
      playground(4, { source: 'municipality' }),
      playground(5, { name: undefined }),
      playground(6, { name: undefined, municipality: '049' }),
    ];
    const ids = (filters: object) =>
      filterPlaygrounds(more, readFilters(filters), visits).map((p) => p.id);
    expect(ids({})).toEqual([1, 2, 3, 4, 6]);
    expect(ids({ unnamed: 'all' })).toEqual([1, 2, 3, 4, 5, 6]);
    expect(ids({ unnamed: 'none' })).toEqual([1, 2, 3, 4]);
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
    const filters = { municipality: '049', unnamed: 'none' } as const;
    expect(dropEmptyMunicipality(filters, all)).toBe(filters);
    expect(dropEmptyMunicipality({}, all)).toEqual({});
  });

  it('drops a municipality without playgrounds and keeps the other filters', () => {
    expect(dropEmptyMunicipality({ municipality: '092', unnamed: 'none' }, all)).toEqual({
      unnamed: 'none',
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
      reviewed: true,
      municipality: '091',
      source: 'manual',
      unnamed: 'all',
    };
    expect(readFilters(filters)).toEqual(filters);
    expect(readFilters({ rating: 3 })).toEqual({ rating: 3 });
    expect(readFilters({ reviewed: 'pientensuomi' })).toEqual({ reviewed: 'pientensuomi' });
  });

  it('reads the old filter that hid unnamed playgrounds', () => {
    expect(readFilters({ hideUnnamed: true })).toEqual({ unnamed: 'none' });
    expect(readFilters({ hideUnnamed: true, unnamed: 'all' })).toEqual({ unnamed: 'all' });
  });

  it('leaves out filters that are off', () => {
    expect(
      readFilters({
        visited: undefined,
        rating: undefined,
        supervised: false,
        municipality: undefined,
        unnamed: undefined,
        hideUnnamed: false,
      }),
    ).toEqual({});
    expect(isFiltered(readFilters({ supervised: false }))).toBe(false);
  });

  it('counts showing every unnamed playground as no filter', () => {
    expect(isFiltered({ unnamed: 'all' })).toBe(false);
    expect(isFiltered({ unnamed: 'none' })).toBe(true);
    expect(isFiltered({ unnamed: 'all', supervised: true })).toBe(true);
    expect(filterCount({ unnamed: 'all', supervised: true })).toBe(1);
    expect(filterCount({ unnamed: 'none', supervised: true })).toBe(2);
  });

  it('drops what it does not know', () => {
    expect(readFilters(null)).toEqual({});
    expect(readFilters('x')).toEqual({});
    expect(readFilters({ reviewed: 'uusisivusto' })).toEqual({});
    expect(readFilters({ reviewed: 'toString' })).toEqual({});
    expect(
      readFilters({
        visited: 'yes',
        rating: 7,
        supervised: 'true',
        reviewed: 1,
        features: ['slide', 'trampoline', 3],
        municipality: 'Helsinki',
        source: 'community',
        unnamed: 'some',
        hideUnnamed: 1,
        shade: true,
      }),
    ).toEqual({});
  });
});
