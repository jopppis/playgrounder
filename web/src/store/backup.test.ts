import { describe, expect, it } from 'vitest';
import {
  backupName,
  backupState,
  daysSince,
  makeBackup,
  REMIND_CHANGES,
  readBackup,
  summarizeImport,
} from './backup';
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
    expect(makeBackup([visit(9, T1), removed, visit(5, T3)], T3)).toEqual({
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
    expect(readBackup(JSON.stringify(makeBackup(visits, T3)))).toEqual({ exportedAt: T3, visits });
  });

  it('names the file by day', () => {
    expect(backupName('2026-12-09')).toBe('playgrounder-backup-2026-12-09.json');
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
    expect(summarizeImport(own, incoming)).toEqual({
      added: 2,
      updated: 1,
      removed: 1,
      kept: 1,
      stayRemoved: 1,
    });
  });
});

describe('backupState', () => {
  const now = new Date('2026-03-10T12:00:00.000Z');
  const many = (count: number, updatedAt: string) =>
    Array.from({ length: count }, (_, i) => visit(i + 1, updatedAt));

  it('counts the playgrounds changed since the last backup', () => {
    const visits = [visit(1, T1), visit(2, T3), tombstone(3, T3)];
    expect(backupState(visits, T2, now)).toEqual({ unsaved: 2, due: false });
    expect(backupState(visits, T3, now)).toEqual({ unsaved: 0, due: false });
  });

  it("before the first backup, doesn't count removed visits", () => {
    expect(backupState([visit(1, T3), tombstone(2, T3)], undefined, now).unsaved).toBe(1);
  });

  it('is due after enough changes', () => {
    expect(backupState(many(REMIND_CHANGES - 1, T3), undefined, now).due).toBe(false);
    expect(backupState(many(REMIND_CHANGES, T3), undefined, now).due).toBe(true);
    expect(backupState(many(REMIND_CHANGES, T3), T2, now).due).toBe(true);
  });

  it('is due once a change has waited two weeks', () => {
    const at = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
    expect(backupState([visit(1, at(13))], undefined, now).due).toBe(false);
    expect(backupState([visit(1, at(14))], undefined, now).due).toBe(true);
    expect(backupState([visit(1, at(14))], at(15), now).due).toBe(true);
    expect(backupState([visit(1, at(14))], at(14), now).due).toBe(false);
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
