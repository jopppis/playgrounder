// The backup file (docs/data.md): the user's own data, exported to a file and imported again,
// in this browser or another one. An import keeps, for each playground, the newer of the two
// copies, so a merge never loses the latest change.

import { cleanNote, isVisited, newer, today, tombstone, type Visit } from './visits';

export const FORMAT = 'playgrounder-backup';
/** Goes up only for a change that older versions of the app can't read. */
export const VERSION = 1;

/** Larger files are not backups. 10,000 visits take about 1.5 MB. */
const MAX_BYTES = 10_000_000;

/** A reminder shows once this many playgrounds have changed since the last backup. */
export const REMIND_CHANGES = 10;
/** Or once a change has gone this many days without one. */
export const REMIND_DAYS = 14;

const DAY_MS = 86_400_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface Backup {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  visits: Visit[];
  /** Plan step 23 adds the edits. */
  edits: never[];
  /** Empty: the filters, the base map and the map view belong to the browser. */
  settings: Record<string, never>;
}

/** What an import takes from a backup file. */
export interface Imported {
  exportedAt: string;
  visits: Visit[];
}

/** The backup of these visits, tombstones included, sorted by playground. */
export function makeBackup(visits: Iterable<Visit>, exportedAt: string): Backup {
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt,
    visits: [...visits].sort((a, b) => a.playgroundId - b.playgroundId),
    edits: [],
    settings: {},
  };
}

/** playgrounder-backup-2026-12-09.json */
export function backupName(day: string): string {
  return `${FORMAT}-${day}.json`;
}

/**
 * Reads a backup file, or says why it can't: 'newer' when a newer version of the app made it.
 * The visits come out as the app stores them: times in one format, dates sorted without
 * repeats, and notes trimmed. Anything wrong in the file rejects all of it, so an import never
 * takes part of a damaged file.
 */
export async function readBackupFile(file: Blob): Promise<Imported | 'invalid' | 'newer'> {
  if (file.size > MAX_BYTES) return 'invalid';
  try {
    return readBackup(await file.text());
  } catch (error) {
    console.error(error);
    return 'invalid';
  }
}

export function readBackup(text: string): Imported | 'invalid' | 'newer' {
  try {
    const file = JSON.parse(text) as Record<string, unknown> | null;
    check(file?.format === FORMAT && Number.isInteger(file.version) && Number(file.version) >= 1);
    if (Number(file.version) > VERSION) return 'newer';
    check(Array.isArray(file.visits));
    const visits = new Map<number, Visit>();
    for (const record of file.visits) {
      const visit = readVisit(record);
      visits.set(visit.playgroundId, newer(visits.get(visit.playgroundId), visit));
    }
    return { exportedAt: time(file.exportedAt), visits: [...visits.values()] };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof Invalid) return 'invalid';
    throw error;
  }
}

function readVisit(value: unknown): Visit {
  check(typeof value === 'object' && value !== null);
  const { playgroundId, dates, rating, note, updatedAt, deleted } = value as Record<
    string,
    unknown
  >;
  check(Number.isSafeInteger(playgroundId) && Number(playgroundId) > 0);
  const id = playgroundId as number;
  if (deleted === true) return tombstone(id, time(updatedAt));
  check(Array.isArray(dates) && dates.length > 0 && dates.every(isDay));
  check(rating === undefined || [1, 2, 3, 4, 5].includes(rating as number));
  check(note === undefined || typeof note === 'string');
  const cleaned = cleanNote((note as string | undefined) ?? '');
  return {
    playgroundId: id,
    dates: [...new Set(dates as string[])].sort(),
    ...(rating !== undefined && { rating: rating as number }),
    ...(cleaned && { note: cleaned }),
    updatedAt: time(updatedAt),
  };
}

class Invalid extends Error {}

function check(ok: boolean): asserts ok {
  if (!ok) throw new Invalid();
}

/** A time as the app writes it, ISO 8601 in UTC with milliseconds, so that times compare as text. */
function time(value: unknown): string {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  check(!Number.isNaN(ms));
  return new Date(ms).toISOString();
}

/** A real day as YYYY-MM-DD. */
function isDay(value: unknown): boolean {
  return typeof value === 'string' && DAY.test(value) && time(value).startsWith(value);
}

/** What an import would change in this browser, for the user to confirm. */
export interface ImportSummary {
  added: number;
  updated: number;
  removed: number;
  /** Visits that differ in the backup, but this browser's copy is newer, so it stays. */
  kept: number;
}

export function summarizeImport(
  current: ReadonlyMap<number, Visit>,
  incoming: readonly Visit[],
): ImportSummary {
  const summary = { added: 0, updated: 0, removed: 0, kept: 0 };
  for (const visit of incoming) {
    const own = current.get(visit.playgroundId);
    if (own && same(own, visit)) continue;
    if (newer(own, visit) !== visit) summary.kept += 1;
    else if (!isVisited(visit)) summary.removed += isVisited(own) ? 1 : 0;
    else if (isVisited(own)) summary.updated += 1;
    else summary.added += 1;
  }
  return summary;
}

/** Whether two copies of a record say the same, whenever they were written. */
function same(a: Visit, b: Visit): boolean {
  return (
    a.deleted === b.deleted &&
    a.rating === b.rating &&
    a.note === b.note &&
    a.dates.join() === b.dates.join()
  );
}

/**
 * How many playgrounds' records changed since the last backup, and whether to remind the user
 * to make one. Before the first backup, a removed visit isn't counted: there's nothing to lose.
 */
export function backupState(
  visits: Iterable<Visit>,
  lastBackupAt: string | undefined,
  now: Date,
): { unsaved: number; due: boolean } {
  let unsaved = 0;
  let oldest: string | undefined;
  for (const visit of visits) {
    if (lastBackupAt === undefined ? visit.deleted : visit.updatedAt <= lastBackupAt) continue;
    unsaved += 1;
    if (oldest === undefined || visit.updatedAt < oldest) oldest = visit.updatedAt;
  }
  const due =
    unsaved >= REMIND_CHANGES ||
    (oldest !== undefined && now.getTime() - Date.parse(oldest) >= REMIND_DAYS * DAY_MS);
  return { unsaved, due };
}

/** Whole days in Finnish time from a moment to now: 0 for today, 1 for yesterday. */
export function daysSince(moment: string, now: Date): number {
  const then = today(new Date(moment));
  return Math.round((Date.parse(today(now)) - Date.parse(then)) / DAY_MS);
}
