import { describe, expect, it } from 'vitest';
import {
  backupName,
  backupState,
  daysSince,
  makeBackup,
  REMIND_CHANGES,
  readBackup,
  reminderClosed,
  summarizeImport,
} from './backup';
import { type Edit, editTombstone, FIRST_ADDED_ID } from './edits';
import { tombstone, type Visit } from './visits';

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-02-01T09:00:00.000Z';
const T3 = '2026-03-01T09:00:00.000Z';

const visit = (playgroundId: number, updatedAt: string, more: Partial<Visit> = {}): Visit => ({
  playgroundId,
  dates: ['2026-01-01'],
  updatedAt,
  ...more,
});

/** A backup file's text with these visits. */
const file = (visits: unknown[], more: object = {}) =>
  JSON.stringify({
    format: 'playgrounder-backup',
    version: 1,
    exportedAt: T3,
    visits,
    edits: [],
    settings: {},
    ...more,
  });

describe('makeBackup', () => {
  it('holds every visit, removed ones too, by playground', () => {
    const removed = tombstone(2, T2);
    expect(makeBackup([visit(9, T1), removed, visit(5, T3)], [], T3)).toEqual({
      format: 'playgrounder-backup',
      version: 1,
      exportedAt: T3,
      visits: [removed, visit(5, T3), visit(9, T1)],
      edits: [],
      settings: {},
    });
  });

  it('reads back what it wrote', () => {
    const visits = [visit(1, T1, { rating: 4, note: 'Hyvä' }), tombstone(2, T2)];
    expect(readBackup(JSON.stringify(makeBackup(visits, [], T3)))).toEqual({
      exportedAt: T3,
      visits,
      edits: [],
    });
  });

  it('names the file by day', () => {
    expect(backupName('2026-12-09')).toBe('leikkipuistokartta-backup-2026-12-09.json');
  });
});

describe('readBackup', () => {
  it('reads the file pg import-legacy --backup writes', () => {
    const legacy = `{
      "format": "playgrounder-backup",
      "version": 1,
      "exportedAt": "2026-12-08T06:34:16.086Z",
      "visits": [
        {
          "playgroundId": 9,
          "dates": ["2025-02-24"],
          "rating": 4,
          "note": "Hyvä hiekkalaatikko",
          "updatedAt": "2025-03-17T05:15:14.673Z"
        }
      ],
      "edits": [],
      "settings": {}
    }`;
    expect(readBackup(legacy)).toEqual({
      exportedAt: '2026-12-08T06:34:16.086Z',
      visits: [
        {
          playgroundId: 9,
          dates: ['2025-02-24'],
          rating: 4,
          note: 'Hyvä hiekkalaatikko',
          updatedAt: '2025-03-17T05:15:14.673Z',
        },
      ],
      edits: [],
    });
  });

  it('tidies the visits as the app stores them', () => {
    const read = readBackup(
      file([
        // Another way to write a time, so that times still compare as text.
        {
          playgroundId: 1,
          dates: ['2026-02-01', '2026-01-01', '2026-02-01'],
          updatedAt: '2026-01-01T11:00:00+02:00',
        },
        { playgroundId: 2, dates: ['2026-01-01'], note: `  ${'x'.repeat(1200)}`, updatedAt: T1 },
        { playgroundId: 3, dates: ['2026-01-01'], note: '   ', updatedAt: T1 },
        // A removed visit keeps nothing but its time.
        { playgroundId: 4, dates: ['2026-01-01'], rating: 3, updatedAt: T2, deleted: true },
        // The same playground twice: the newer stays.
        { playgroundId: 5, dates: ['2026-01-01'], updatedAt: T2 },
        { playgroundId: 5, dates: ['2026-01-02'], updatedAt: T1 },
        { playgroundId: 6, dates: ['2026-01-01'], updatedAt: T1, unknown: 'ignored' },
      ]),
    );
    expect(read).toEqual({
      exportedAt: T3,
      visits: [
        { playgroundId: 1, dates: ['2026-01-01', '2026-02-01'], updatedAt: T1 },
        { playgroundId: 2, dates: ['2026-01-01'], note: 'x'.repeat(1000), updatedAt: T1 },
        { playgroundId: 3, dates: ['2026-01-01'], updatedAt: T1 },
        tombstone(4, T2),
        { playgroundId: 5, dates: ['2026-01-01'], updatedAt: T2 },
        { playgroundId: 6, dates: ['2026-01-01'], updatedAt: T1 },
      ],
      edits: [],
    });
  });

  it.each([
    ['not JSON', '{'],
    ['not an object', '[]'],
    ['another format', file([], { format: 'something-else' })],
    ['no version', file([], { version: undefined })],
    ['a version as text', file([], { version: '1' })],
    ['version 0', file([], { version: 0 })],
    ['no visits', file([], { visits: undefined })],
    ['no export time', file([], { exportedAt: undefined })],
    ['a visit that is not an object', file([null])],
    ['a playground id as text', file([{ ...visit(1, T1), playgroundId: '1' }])],
    ['a playground id of 0', file([visit(0, T1)])],
    ['a fractional playground id', file([visit(1.5, T1)])],
    ['no dates', file([{ ...visit(1, T1), dates: [] }])],
    ['a date in another format', file([{ ...visit(1, T1), dates: ['1.1.2026'] }])],
    ['a day that does not exist', file([{ ...visit(1, T1), dates: ['2026-02-30'] }])],
    ['a rating of 6', file([visit(1, T1, { rating: 6 })])],
    ['a rating of 4.5', file([visit(1, T1, { rating: 4.5 })])],
    ['a note that is not text', file([{ ...visit(1, T1), note: 5 }])],
    ['no time', file([{ ...visit(1, T1), updatedAt: undefined }])],
    ['a time that is not one', file([visit(1, 'yesterday')])],
  ])('rejects a file with %s', (_, text) => {
    expect(readBackup(text)).toBe('invalid');
  });

  it('says when a newer version of the app made the file', () => {
    expect(readBackup(file([], { version: 2 }))).toBe('newer');
  });
});

describe('summarizeImport', () => {
  it('counts what would change in this browser', () => {
    const own = new Map<number, Visit>([
      [1, visit(1, T1)],
      [2, visit(2, T1)],
      [3, visit(3, T2)],
      [4, tombstone(4, T2)],
      [5, visit(5, T1)],
      [6, visit(6, T1)],
      [8, tombstone(8, T1)],
    ]);
    const incoming = [
      // New, and new again over a removed visit.
      visit(10, T1),
      visit(8, T2),
      // Updated.
      visit(1, T2, { rating: 5 }),
      // Removed.
      tombstone(2, T2),
      // This browser's copy is newer.
      visit(3, T1, { rating: 1 }),
      // This browser removed the visit later.
      visit(4, T1),
      // The same as this browser's, whenever written.
      visit(5, T3),
      { ...visit(6, T1) },
      // Removed, and not here.
      tombstone(9, T2),
    ];
    expect(summarizeImport(own, new Map(), { visits: incoming, edits: [] })).toEqual({
      added: 2,
      updated: 1,
      removed: 1,
      kept: 1,
      stayRemoved: 1,
      edits: 0,
    });
  });
});

describe('backupState', () => {
  const now = new Date('2026-03-10T12:00:00.000Z');
  const many = (count: number, updatedAt: string) =>
    Array.from({ length: count }, (_, i) => visit(i + 1, updatedAt));

  it('counts the playgrounds changed since the last backup', () => {
    const visits = [visit(1, T1), visit(2, T3), tombstone(3, T3)];
    expect(backupState(visits, [], T2, now)).toEqual({ unsaved: 2, due: false });
    expect(backupState(visits, [], T3, now)).toEqual({ unsaved: 0, due: false });
  });

  it("before the first backup, doesn't count removed visits", () => {
    expect(backupState([visit(1, T3), tombstone(2, T3)], [], undefined, now).unsaved).toBe(1);
  });

  it('is due after enough changes', () => {
    expect(backupState(many(REMIND_CHANGES - 1, T3), [], undefined, now).due).toBe(false);
    expect(backupState(many(REMIND_CHANGES, T3), [], undefined, now).due).toBe(true);
    expect(backupState(many(REMIND_CHANGES, T3), [], T2, now).due).toBe(true);
  });

  it('is due once a change has waited two weeks', () => {
    const at = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
    expect(backupState([visit(1, at(13))], [], undefined, now).due).toBe(false);
    expect(backupState([visit(1, at(14))], [], undefined, now).due).toBe(true);
    expect(backupState([visit(1, at(14))], [], at(15), now).due).toBe(true);
    expect(backupState([visit(1, at(14))], [], at(14), now).due).toBe(false);
  });
});

describe('edits in a backup', () => {
  const move: Edit = {
    playgroundId: 3,
    op: 'update',
    baseRev: 2,
    patch: { geometry: { type: 'Point', coordinates: [24.9, 60.1] }, name: null },
    updatedAt: T1,
  };
  const remove: Edit = { playgroundId: 2, op: 'delete', baseRev: 1, patch: {}, updatedAt: T2 };
  const add: Edit = {
    playgroundId: FIRST_ADDED_ID,
    op: 'add',
    baseRev: 0,
    patch: { geometry: { type: 'Point', coordinates: [24.8, 60.2] }, name: 'Uusi' },
    updatedAt: T2,
  };

  it('are written by playground and read back', () => {
    const backup = makeBackup([], [add, move, remove], T3);
    expect(backup.edits).toEqual([remove, move, add]);
    expect(readBackup(JSON.stringify(backup))).toEqual({
      exportedAt: T3,
      visits: [],
      edits: [remove, move, add],
    });
  });

  it('come out as the app stores them', () => {
    const read = readBackup(
      file([], {
        edits: [
          // A trimmed name and 6 decimals. Features, which older versions wrote, are left out.
          {
            ...move,
            patch: {
              geometry: { type: 'Point', coordinates: [24.91234567, 60.1] },
              name: '  Puisto ',
              features: ['swings', 'slide', 'swings'],
            },
          },
          // A delete keeps no fields, and an add no empty ones.
          { ...remove, patch: { name: 'x' } },
          { ...add, patch: { ...add.patch, name: ' ', supervised: null, features: [] } },
          // Only fields this version doesn't know: nothing to change.
          { playgroundId: 4, op: 'update', baseRev: 1, patch: { colour: 'red' }, updatedAt: T1 },
          // The same playground twice: the newer stays.
          { ...remove, updatedAt: T1 },
        ],
      }),
    );
    expect(read).toEqual({
      exportedAt: T3,
      visits: [],
      edits: [
        {
          ...move,
          patch: {
            geometry: { type: 'Point', coordinates: [24.912346, 60.1] },
            name: 'Puisto',
          },
        },
        remove,
        { ...add, patch: { geometry: add.patch.geometry } },
      ],
    });
  });

  it.each([
    ['an op it does not know', { ...move, op: 'move' }],
    ['an add with a published id', { ...add, playgroundId: 5 }],
    ['an add without a place', { ...add, patch: { name: 'A' } }],
    ['a negative baseRev', { ...move, baseRev: -1 }],
    [
      'a place off the globe',
      { ...move, patch: { geometry: { type: 'Point', coordinates: [200, 60] } } },
    ],
    ['a place that is not a point', { ...move, patch: { geometry: { type: 'Polygon' } } }],
    ['a name that is not text', { ...move, patch: { name: 5 } }],
    [
      'a review off the review sites',
      { ...move, patch: { reviews: { add: ['https://example.com/a/'], remove: [] } } },
    ],
    ['reviews that are a list', { ...move, patch: { reviews: ['https://www.sandis.co/a'] } }],
    ['a review change without links', { ...move, patch: { reviews: { add: [], remove: [] } } }],
    ['no time', { ...move, updatedAt: undefined }],
  ])('reject a file with %s', (_, edit) => {
    expect(readBackup(file([], { edits: [edit] }))).toBe('invalid');
  });

  it('keep the links to reviews', () => {
    const relink: Edit = {
      ...move,
      patch: { reviews: { add: ['https://www.sandis.co/location/1/a'], remove: [] } },
    };
    const unlink: Edit = {
      ...remove,
      op: 'update',
      patch: { reviews: { add: [], remove: ['https://www.sandis.co/location/1/a'] } },
    };
    const read = readBackup(JSON.stringify(makeBackup([], [relink, unlink], T3)));
    expect(read).toMatchObject({ edits: [unlink, relink] });
  });

  it('keep their tombstones, as 1.0 can read them', () => {
    const discarded = editTombstone(4, 1, T2);
    const backup = makeBackup([], [discarded, move], T3);
    expect(backup.version).toBe(1);
    expect(readBackup(JSON.stringify(backup))).toMatchObject({ edits: [move, discarded] });
    // 1.0 knows no `deleted`. It reads an update that changes nothing, and skips it.
    const { deleted: _, ...as1_0 } = discarded;
    expect(readBackup(file([], { edits: [as1_0, move] }))).toMatchObject({ edits: [move] });
    // A tombstone holds nothing else.
    const withPatch = { ...move, playgroundId: 4, baseRev: 1, updatedAt: T2, deleted: true };
    expect(readBackup(file([], { edits: [withPatch] }))).toMatchObject({ edits: [discarded] });
  });

  it('count for an import when it discards one', () => {
    const own = new Map([move, editTombstone(2, 1, T1)].map((e) => [e.playgroundId, e]));
    const count = (edit: Edit) =>
      summarizeImport(new Map(), own, { visits: [], edits: [edit] }).edits;
    expect(count(editTombstone(3, 2, T2))).toBe(1);
    // Nothing to discard: already discarded here, or never here.
    expect(count(editTombstone(2, 1, T2))).toBe(0);
    expect(count(editTombstone(9, 1, T2))).toBe(0);
  });

  it('must be in the file', () => {
    expect(readBackup(file([], { edits: undefined }))).toBe('invalid');
  });

  it('count for an import when new or newer', () => {
    const own = new Map([move, remove].map((e) => [e.playgroundId, e]));
    const incoming = [{ ...move, updatedAt: T2 }, { ...remove, updatedAt: T1 }, add];
    expect(summarizeImport(new Map(), own, { visits: [], edits: incoming }).edits).toBe(2);
  });

  it('count as changes for the reminder', () => {
    const now = new Date('2026-02-02T09:00:00.000Z');
    expect(backupState([visit(1, T2)], [move, remove], undefined, now)).toEqual({
      unsaved: 3,
      due: true,
    });
    expect(backupState([visit(1, T2)], [move, remove], T1, now)).toEqual({
      unsaved: 2,
      due: false,
    });
    // Discarded ones don't.
    expect(backupState([], [editTombstone(4, 1, T2)], T1, now).unsaved).toBe(0);
  });
});

describe('reminderClosed', () => {
  it('stays closed until the next backup', () => {
    expect(reminderClosed(undefined, undefined)).toBe(false);
    expect(reminderClosed(undefined, T1)).toBe(false);
    // Closed before the first backup.
    expect(reminderClosed('', undefined)).toBe(true);
    expect(reminderClosed('', T1)).toBe(false);
    // Closed after the backup at T1.
    expect(reminderClosed(T1, T1)).toBe(true);
    expect(reminderClosed(T1, T2)).toBe(false);
    // The data was deleted, and with it the time of the last backup.
    expect(reminderClosed(T1, undefined)).toBe(false);
  });
});

describe('daysSince', () => {
  it('counts days in Finnish time', () => {
    const now = new Date('2026-03-10T08:00:00.000Z');
    expect(daysSince('2026-03-10T00:00:00.000Z', now)).toBe(0);
    // 23:30 UTC is already the next day in Finland.
    expect(daysSince('2026-03-08T23:30:00.000Z', now)).toBe(1);
    expect(daysSince('2026-01-29T12:00:00.000Z', now)).toBe(40);
  });
});
