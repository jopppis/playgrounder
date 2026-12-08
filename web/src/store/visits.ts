// The user's visits: one record per playground, the same shape as in the backup file
// (docs/data.md). Removing a visit leaves a tombstone, so a merge with an older copy, such as
// a backup or another device, doesn't bring it back.

export interface Visit {
  playgroundId: number;
  /** The days of the visits in Finnish time, YYYY-MM-DD, sorted, without repeats. */
  dates: string[];
  /** 1 to 5. */
  rating?: number;
  note?: string;
  /** When the record last changed, as an ISO 8601 time in UTC. */
  updatedAt: string;
  /** A tombstone: the visit was removed. It then has no dates, rating or note. */
  deleted?: true;
}

export function isVisited(visit: Visit | undefined): boolean {
  return visit !== undefined && !visit.deleted;
}

/** Today in Finnish time, as YYYY-MM-DD. */
export function today(now = new Date()): string {
  // Swedish formats dates as YYYY-MM-DD.
  return now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Helsinki' });
}

/** The record with a visit on this day added. It keeps the rating and note of a current visit. */
export function withDay(
  visit: Visit | undefined,
  playgroundId: number,
  day: string,
  updatedAt: string,
): Visit {
  if (!isVisited(visit)) return { playgroundId, dates: [day], updatedAt };
  const current = visit as Visit;
  const dates = [...new Set([...current.dates, day])].sort();
  return { ...current, dates, updatedAt };
}

/** The tombstone of a removed visit. */
export function tombstone(playgroundId: number, updatedAt: string): Visit {
  return { playgroundId, dates: [], updatedAt, deleted: true };
}

/**
 * Which of two copies of a playground's record to keep: the newer by updatedAt, and the
 * incoming one on a tie.
 */
export function newer(current: Visit | undefined, incoming: Visit): Visit {
  return current !== undefined && current.updatedAt > incoming.updatedAt ? current : incoming;
}
