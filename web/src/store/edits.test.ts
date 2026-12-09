import { describe, expect, it } from 'vitest';
import type { Playground, PlaygroundData, PlaygroundProperties } from '../data';
import {
  addEdit,
  applyEdits,
  type ChangeFeature,
  type ChangesFile,
  changedFields,
  changesName,
  cleanName,
  deleteEdit,
  type Edit,
  FIRST_ADDED_ID,
  fieldsOf,
  isSettled,
  makeChanges,
  NAME_MAX_LENGTH,
  newIssueUrl,
  newPlaygroundId,
  pendingEdits,
  updateEdit,
} from './edits';

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-02-01T09:00:00.000Z';
const T3 = '2026-03-01T09:00:00.000Z';

const playground = (
  id: number,
  coordinates: [number, number],
  properties: Partial<PlaygroundProperties> = {},
): Playground => ({
  type: 'Feature',
  id,
  geometry: { type: 'Point', coordinates },
  properties: { municipality: '091', source: 'osm', rev: 1, ...properties },
});

const data = (...features: Playground[]): PlaygroundData => ({
  type: 'FeatureCollection',
  features,
  municipalities: {},
});

const byId = (...edits: Edit[]) => new Map(edits.map((e) => [e.playgroundId, e]));

describe('updateEdit', () => {
  const tahti = playground(1, [24.93, 60.17], {
    name: 'Tähti',
    supervised: true,
    features: ['swings', 'slide'],
    rev: 3,
  });

  it('is undefined when nothing changes', () => {
    expect(updateEdit(tahti, fieldsOf(tahti), T1)).toBeUndefined();
    // Closer than 6 decimals, about 10 cm.
    const nudged: [number, number] = [24.93000004, 60.16999996];
    expect(updateEdit(tahti, { ...fieldsOf(tahti), coordinates: nudged }, T1)).toBeUndefined();
  });

  it('holds only the changed fields, from the playground’s rev', () => {
    const wanted = { ...fieldsOf(tahti), name: 'Uusi', features: ['sandpit'] };
    expect(updateEdit(tahti, wanted, T1)).toEqual({
      playgroundId: 1,
      op: 'update',
      baseRev: 3,
      patch: { name: 'Uusi', features: ['sandpit'] },
      updatedAt: T1,
    });
  });

  it('rounds a move to 6 decimals', () => {
    const wanted = {
      ...fieldsOf(tahti),
      coordinates: [24.9305123456, 60.1702044444] as [number, number],
    };
    expect(updateEdit(tahti, wanted, T1)?.patch).toEqual({
      geometry: { type: 'Point', coordinates: [24.930512, 60.170204] },
    });
  });

  it('removes a name and the supervised state with null, and features with an empty list', () => {
    const wanted = { coordinates: tahti.geometry.coordinates, features: [] };
    expect(updateEdit(tahti, wanted, T1)?.patch).toEqual({
      name: null,
      supervised: null,
      features: [],
    });
  });
});

describe('addEdit and deleteEdit', () => {
  it('add only the fields that are set', () => {
    expect(addEdit(FIRST_ADDED_ID, { coordinates: [24.9, 60.1], features: [] }, T1)).toEqual({
      playgroundId: FIRST_ADDED_ID,
      op: 'add',
      baseRev: 0,
      patch: { geometry: { type: 'Point', coordinates: [24.9, 60.1] } },
      updatedAt: T1,
    });
    const full = { coordinates: [24.9, 60.1] as [number, number], name: 'A', supervised: false };
    expect(addEdit(FIRST_ADDED_ID, { ...full, features: ['slide'] }, T1).patch).toEqual({
      geometry: { type: 'Point', coordinates: [24.9, 60.1] },
      name: 'A',
      supervised: false,
      features: ['slide'],
    });
  });

  it('delete from the playground’s rev', () => {
    expect(deleteEdit(playground(4, [24.9, 60.1], { rev: 7 }), T1)).toEqual({
      playgroundId: 4,
      op: 'delete',
      baseRev: 7,
      patch: {},
      updatedAt: T1,
    });
  });
});

describe('isSettled', () => {
  const published = playground(1, [24.9, 60.1], { rev: 2 });
  const update: Edit = {
    playgroundId: 1,
    op: 'update',
    baseRev: 2,
    patch: { name: 'A' },
    updatedAt: T1,
  };

  it('settles an add once the playground is published', () => {
    const add = addEdit(1, { coordinates: [24.9, 60.1], features: [] }, T1);
    expect(isSettled(add, undefined)).toBe(false);
    expect(isSettled(add, published)).toBe(true);
  });

  it('settles a change or a delete once the playground has a newer rev, or is gone', () => {
    for (const edit of [update, { ...update, op: 'delete' as const, patch: {} }]) {
      expect(isSettled(edit, published)).toBe(false);
      expect(
        isSettled(edit, { ...published, properties: { ...published.properties, rev: 3 } }),
      ).toBe(true);
      expect(isSettled(edit, undefined)).toBe(true);
    }
  });
});

describe('applyEdits', () => {
  const one = playground(1, [24.9, 60.1], { name: 'Yksi', municipality: '049' });
  const two = playground(2, [25.5, 61.5], { name: 'Kaksi', municipality: '837' });

  it('returns the published playgrounds as they are without edits', () => {
    const published = data(one, two);
    expect(applyEdits(published, new Map())).toBe(published.features);
  });

  it('gives an added playground the municipality of the nearest one, until pg build', () => {
    const add = addEdit(FIRST_ADDED_ID, { coordinates: [25.4, 61.4], features: [] }, T1);
    const [, , added] = applyEdits(data(one, two), byId(add));
    expect(added).toEqual({
      type: 'Feature',
      id: FIRST_ADDED_ID,
      geometry: { type: 'Point', coordinates: [25.4, 61.4] },
      properties: { municipality: '837', source: 'manual', rev: 0 },
    });
  });

  it('leaves out settled edits', () => {
    const newer = { ...one, properties: { ...one.properties, rev: 2 } };
    const edits = byId(
      { playgroundId: 1, op: 'delete', baseRev: 1, patch: {}, updatedAt: T1 },
      // Merged: the published file has it.
      addEdit(2, { coordinates: [25, 61], features: [] }, T1),
    );
    expect(applyEdits(data(newer, two), edits)).toEqual([newer, two]);
  });
});

describe('pendingEdits and makeChanges', () => {
  const one = playground(1, [24.9, 60.1]);
  const two = playground(2, [24.8, 60.2], { rev: 4 });
  const published = new Map([one, two].map((p) => [p.id, p]));
  const move: Edit = {
    playgroundId: 2,
    op: 'update',
    baseRev: 4,
    patch: { geometry: { type: 'Point', coordinates: [24.81, 60.2] } },
    updatedAt: T1,
  };
  const remove = deleteEdit(one, T3);
  const add = addEdit(FIRST_ADDED_ID, { coordinates: [24.7, 60.3], features: [] }, T2);
  // pg apply-changes has merged it.
  const settled: Edit = { ...move, playgroundId: 1, baseRev: 0 };

  it('lists the pending edits, newest first', () => {
    expect(pendingEdits([move, add, remove, settled], published)).toEqual([remove, add, move]);
  });

  it('writes the pending edits by playground, each where it is after the change', () => {
    const feature = ({ playgroundId, ...properties }: Edit, coordinates: [number, number]) =>
      ({
        type: 'Feature',
        id: playgroundId,
        geometry: { type: 'Point', coordinates },
        properties,
      }) satisfies ChangeFeature;
    expect(makeChanges([add, move, settled, remove], published, T3)).toEqual({
      type: 'FeatureCollection',
      format: 'playgrounder-changes',
      version: 1,
      exportedAt: T3,
      features: [
        feature(remove, [24.9, 60.1]),
        feature(move, [24.81, 60.2]),
        feature(add, [24.7, 60.3]),
      ],
    });
  });

  it('names the file by day', () => {
    expect(changesName('2026-12-09')).toBe('playgrounder-changes-2026-12-09.json');
  });

  it('links to a new GitHub issue with its title and text filled in', () => {
    expect(newIssueUrl('Muutoksia leikkipaikkoihin', 'Liitä tähän\n')).toBe(
      'https://github.com/jopppis/playgrounder/issues/new?title=Muutoksia+leikkipaikkoihin&body=Liit%C3%A4+t%C3%A4h%C3%A4n%0A',
    );
  });
});

describe('the rest', () => {
  it('lists the changed fields in the app’s order', () => {
    const edit: Edit = {
      playgroundId: 1,
      op: 'update',
      baseRev: 1,
      patch: { features: [], name: 'A', geometry: { type: 'Point', coordinates: [24, 60] } },
      updatedAt: T1,
    };
    expect(changedFields(edit)).toEqual(['geometry', 'name', 'features']);
  });

  it('trims and cuts names, and takes a blank one as none', () => {
    expect(cleanName('  Puisto  ')).toBe('Puisto');
    expect(cleanName('   ')).toBeUndefined();
    expect(cleanName('x'.repeat(NAME_MAX_LENGTH + 5))).toHaveLength(NAME_MAX_LENGTH);
  });

  it('picks a new id from 1,000,000,000 up that is not taken', () => {
    const randoms = [0, 0.5, 0.999999999999];
    const taken = new Set([FIRST_ADDED_ID]);
    expect(
      newPlaygroundId(
        (id) => taken.has(id),
        () => randoms.shift() ?? 0,
      ),
    ).toBe(5_500_000_000);
    expect(
      newPlaygroundId(
        () => false,
        () => 0.999999999999,
      ),
    ).toBeLessThan(10_000_000_000);
  });
});

/** A shared case (fixtures/changes/README.md). */
interface Case {
  master: { features: { id: number; geometry: Playground['geometry']; properties: object }[] };
  changes: ChangesFile;
  expected: { features: unknown[] };
}

const cases = import.meta.glob<Case>('../../../fixtures/changes/*.json', {
  eager: true,
  import: 'default',
});

describe('the cases shared with pg apply-changes', () => {
  it('are found', () => {
    expect(Object.keys(cases).length).toBeGreaterThanOrEqual(3);
  });

  describe.each(Object.entries(cases))('%s', (_, { master, changes, expected }) => {
    const published = master.features.map(
      (feature) =>
        ({
          type: 'Feature',
          ...feature,
          properties: { municipality: '091', ...feature.properties },
        }) as Playground,
    );
    const edits = byId(
      ...changes.features.map(({ id, properties }) => ({ playgroundId: id, ...properties })),
    );

    it('gives the expected playgrounds', () => {
      const shown = applyEdits(data(...published), edits)
        .sort((a, b) => a.id - b.id)
        .map(({ id, geometry, properties: { name, source, supervised, features } }) => ({
          type: 'Feature',
          id,
          geometry,
          properties: {
            ...(name !== undefined && { name }),
            source,
            ...(supervised !== undefined && { supervised }),
            ...(features !== undefined && { features }),
          },
        }));
      expect(shown).toEqual(expected.features);
    });

    it('is the file the app writes', () => {
      const byPlayground = new Map(published.map((p) => [p.id, p]));
      expect(makeChanges(edits.values(), byPlayground, changes.exportedAt)).toEqual(changes);
    });
  });
});
