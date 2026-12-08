import { describe, expect, it } from 'vitest';
import { isVisited, newer, today, tombstone, withDay } from './visits';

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
