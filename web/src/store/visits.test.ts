import { describe, expect, it } from 'vitest';
import {
  isVisited,
  NOTE_MAX_LENGTH,
  newer,
  removalLoss,
  today,
  tombstone,
  withDay,
  withNote,
  withoutDay,
  withRating,
} from './visits';

const T1 = '2026-06-01T09:00:00.000Z';
const T2 = '2026-06-02T09:00:00.000Z';

describe('today', () => {
  it('is the day in Finland', () => {
    // 21:30 UTC is 00:30 the next day in Finnish summer time, and 23:30 in winter.
    expect(today(new Date('2026-06-30T21:30:00Z'))).toBe('2026-07-01');
    expect(today(new Date('2026-12-31T21:30:00Z'))).toBe('2026-12-31');
  });
});

describe('withDay', () => {
  it('starts a visit', () => {
    expect(withDay(undefined, 5, '2026-06-01', T1)).toEqual({
      playgroundId: 5,
      dates: ['2026-06-01'],
      updatedAt: T1,
    });
  });

  it('adds a day in order, once, and keeps the rating and note', () => {
    const visit = {
      playgroundId: 5,
      dates: ['2026-06-01'],
      rating: 4,
      note: 'Hyvä',
      updatedAt: T1,
    };
    const later = withDay(visit, 5, '2025-08-10', T2);
    expect(later).toEqual({ ...visit, dates: ['2025-08-10', '2026-06-01'], updatedAt: T2 });
    expect(withDay(later, 5, '2026-06-01', T2).dates).toEqual(['2025-08-10', '2026-06-01']);
  });

  it('starts over after a removal', () => {
    expect(withDay(tombstone(5, T1), 5, '2026-06-02', T2)).toEqual({
      playgroundId: 5,
      dates: ['2026-06-02'],
      updatedAt: T2,
    });
  });
});

const VISIT = {
  playgroundId: 5,
  dates: ['2025-08-10', '2026-06-01'],
  rating: 4,
  note: 'Hyvä',
  updatedAt: T1,
};

describe('withoutDay', () => {
  it('removes a day', () => {
    expect(withoutDay(VISIT, '2025-08-10', T2)).toEqual({
      ...VISIT,
      dates: ['2026-06-01'],
      updatedAt: T2,
    });
  });

  it('keeps the last day, and changes nothing for a day not there', () => {
    const one = { playgroundId: 5, dates: ['2026-06-01'], updatedAt: T1 };
    expect(withoutDay(one, '2026-06-01', T2)).toBeUndefined();
    expect(withoutDay(VISIT, '2024-01-01', T2)).toBeUndefined();
  });
});

describe('withRating and withNote', () => {
  it('set and remove the rating', () => {
    expect(withRating(VISIT, 2, T2)).toEqual({ ...VISIT, rating: 2, updatedAt: T2 });
    const { rating: _, ...unrated } = VISIT;
    expect(withRating(VISIT, undefined, T2)).toEqual({ ...unrated, updatedAt: T2 });
    expect(withRating(VISIT, 4, T2)).toBeUndefined();
  });

  it('set the note, trimmed, and remove a blank one', () => {
    expect(withNote(VISIT, ' Varjoisa \n', T2)).toEqual({
      ...VISIT,
      note: 'Varjoisa',
      updatedAt: T2,
    });
    const { note: _, ...plain } = VISIT;
    expect(withNote(VISIT, '  ', T2)).toEqual({ ...plain, updatedAt: T2 });
    expect(withNote(VISIT, 'Hyvä ', T2)).toBeUndefined();
    expect(withNote(plain, '', T2)).toBeUndefined();
  });

  it('cut a long note', () => {
    const note = `${'a'.repeat(NOTE_MAX_LENGTH - 1)} b`;
    expect(withNote(VISIT, note, T2)?.note).toBe('a'.repeat(NOTE_MAX_LENGTH - 1));
  });

  it('change nothing without a visit', () => {
    for (const visit of [undefined, tombstone(5, T1)]) {
      expect(withRating(visit, 3, T2)).toBeUndefined();
      expect(withNote(visit, 'Hyvä', T2)).toBeUndefined();
      expect(withoutDay(visit, '2026-06-01', T2)).toBeUndefined();
    }
  });
});

describe('removalLoss', () => {
  it('is nothing for a single visit today', () => {
    const visit = withDay(undefined, 5, '2026-06-01', T1);
    expect(removalLoss(visit, '2026-06-01')).toBeUndefined();
    expect(removalLoss(undefined, '2026-06-01')).toBeUndefined();
  });

  it('counts other days, the rating and the note', () => {
    expect(removalLoss(VISIT, '2026-06-01')).toEqual({ days: 2, rating: true, note: true });
    const earlier = withDay(undefined, 5, '2026-05-01', T1);
    expect(removalLoss(earlier, '2026-06-01')).toEqual({ days: 1, rating: false, note: false });
  });
});

describe('tombstone', () => {
  it('is a removed visit', () => {
    expect(tombstone(5, T1)).toEqual({ playgroundId: 5, dates: [], updatedAt: T1, deleted: true });
    expect(isVisited(tombstone(5, T1))).toBe(false);
    expect(isVisited(undefined)).toBe(false);
    expect(isVisited(withDay(undefined, 5, '2026-06-01', T1))).toBe(true);
  });
});

describe('newer', () => {
  it('keeps the newer copy, and the incoming one on a tie', () => {
    const visit = withDay(undefined, 5, '2026-06-01', T1);
    const removed = tombstone(5, T2);
    expect(newer(visit, removed)).toBe(removed);
    expect(newer(removed, visit)).toBe(removed);
    const copy = { ...visit };
    expect(newer(visit, copy)).toBe(copy);
    expect(newer(undefined, visit)).toBe(visit);
  });
});
