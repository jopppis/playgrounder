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

// The changes below apply only to a visit, not to a removed one, and return undefined when
// there is nothing to change. A rating or note arriving after the visit was removed, such as
// from another tab, then doesn't bring the visit back.

/** The visit without one of its days. Its last day stays: removing that removes the visit. */
export function withoutDay(
  visit: Visit | undefined,
  day: string,
  updatedAt: string,
): Visit | undefined {
  if (!isVisited(visit)) return undefined;
  const current = visit as Visit;
  const dates = current.dates.filter((d) => d !== day);
  if (dates.length === current.dates.length || dates.length === 0) return undefined;
  return { ...current, dates, updatedAt };
}

/** The visit with a rating of 1 to 5, or without one. */
export function withRating(
  visit: Visit | undefined,
  rating: number | undefined,
  updatedAt: string,
): Visit | undefined {
  if (!isVisited(visit) || visit?.rating === rating) return undefined;
  const { rating: _, ...rest } = visit as Visit;
  return rating === undefined ? { ...rest, updatedAt } : { ...rest, rating, updatedAt };
}

/** The longest note, counted as the note field's maxlength counts it. */
export const NOTE_MAX_LENGTH = 1000;

/** A note as the app stores it: trimmed and cut to NOTE_MAX_LENGTH. Blank means none. */
export function cleanNote(note: string): string {
  return note.trim().slice(0, NOTE_MAX_LENGTH).trimEnd();
}

/** The visit with a note, cut to NOTE_MAX_LENGTH, or without one when the note is blank. */
export function withNote(
  visit: Visit | undefined,
  note: string,
  updatedAt: string,
): Visit | undefined {
  const trimmed = cleanNote(note);
  if (!isVisited(visit) || (visit?.note ?? '') === trimmed) return undefined;
  const { note: _, ...rest } = visit as Visit;
  return trimmed ? { ...rest, note: trimmed, updatedAt } : { ...rest, updatedAt };
}

/**
 * What removing a visit would lose besides a single visit today, which the user may have just
 * marked by mistake: other days, a rating or a note. Empty when there is nothing to ask about.
 */
export function removalLoss(
  visit: Visit | undefined,
  day: string,
): { days: number; rating: boolean; note: boolean } | undefined {
  if (!isVisited(visit)) return undefined;
  const { dates, rating, note } = visit as Visit;
  const onlyToday = dates.length === 1 && dates[0] === day;
  if (onlyToday && rating === undefined && !note) return undefined;
  return { days: dates.length, rating: rating !== undefined, note: Boolean(note) };
}

/** The tombstone of a removed visit. */
export function tombstone(playgroundId: number, updatedAt: string): Visit {
  return { playgroundId, dates: [], updatedAt, deleted: true };
}

/** Whether two copies of a playground's record say the same, whenever they were written. */
export function sameVisit(a: Visit, b: Visit): boolean {
  return (
    a.deleted === b.deleted &&
    a.rating === b.rating &&
    a.note === b.note &&
    a.dates.join() === b.dates.join()
  );
}

/**
 * Which of two copies of a playground's record, a visit or an edit, to keep: the newer by
 * updatedAt, and the incoming one on a tie.
 */
export function newer<T extends { updatedAt: string }>(current: T | undefined, incoming: T): T {
  return current !== undefined && current.updatedAt > incoming.updatedAt ? current : incoming;
}
