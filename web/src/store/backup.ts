// The backup file (docs/data.md): the user's own data, exported to a file and imported again,
// in this browser or another one. An import keeps, for each playground, the newer of the two
// copies, so a merge never loses the latest change.

import type { Point } from '../data';
import {
  cleanName,
  type Edit,
  editTombstone,
  FIRST_ADDED_ID,
  type Op,
  type Patch,
  type ReviewChange,
  reviewUrls,
  toPoint,
} from './edits';
import { cleanNote, isVisited, newer, sameVisit, today, tombstone, type Visit } from './visits';

export const FORMAT = 'playgrounder-backup';
/** Goes up only for a change that older versions of the app can't read. */
export const VERSION = 1;

/** Larger files are not backups. 10,000 visits take about 1.5 MB. */
export const MAX_BYTES = 10_000_000;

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
  edits: Edit[];
  /** Empty: the filters, the base map and the map view belong to the browser. */
  settings: Record<string, never>;
}

/** What an import takes from a backup file. */
export interface Imported {
  exportedAt: string;
  visits: Visit[];
  edits: Edit[];
}

/** The backup of these visits and edits, tombstones included, sorted by playground. */
export function makeBackup(
  visits: Iterable<Visit>,
  edits: Iterable<Edit>,
  exportedAt: string,
): Backup {
  const byPlayground = (a: { playgroundId: number }, b: { playgroundId: number }) =>
    a.playgroundId - b.playgroundId;
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt,
    visits: [...visits].sort(byPlayground),
    edits: [...edits].sort(byPlayground),
    settings: {},
  };
}

/** leikkipuistokartta-backup-2026-12-09.json. The name is the site's; FORMAT inside stays. */
export function backupName(day: string): string {
  return `leikkipuistokartta-backup-${day}.json`;
}

/**
 * Reads a backup file, or says why it can't: 'newer' when a newer version of the app made it.
 * The visits and edits come out as the app stores them: times in one format, dates sorted
 * without repeats, and notes and names trimmed. Anything wrong in the file rejects all of it,
 * so an import never takes part of a damaged file.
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
    check(Array.isArray(file.edits));
    const edits = new Map<number, Edit>();
    for (const record of file.edits) {
      const edit = readEdit(record);
      if (edit) edits.set(edit.playgroundId, newer(edits.get(edit.playgroundId), edit));
    }
    return {
      exportedAt: time(file.exportedAt),
      visits: [...visits.values()],
      edits: [...edits.values()],
    };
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

/** An edit, or undefined for an update that changes nothing this version knows of. */
function readEdit(value: unknown): Edit | undefined {
  check(typeof value === 'object' && value !== null);
  const { playgroundId, op, baseRev, patch, updatedAt, deleted } = value as Record<string, unknown>;
  check(Number.isSafeInteger(playgroundId) && Number(playgroundId) > 0);
  check(op === 'add' || op === 'update' || op === 'delete');
  check(Number.isSafeInteger(baseRev) && Number(baseRev) >= 0);
  const id = playgroundId as number;
  if (deleted === true) return editTombstone(id, baseRev as number, time(updatedAt));
  const edit = {
    playgroundId: id,
    op: op as Op,
    baseRev: baseRev as number,
    updatedAt: time(updatedAt),
  };
  if (op === 'delete') return { ...edit, patch: {} };
  const read = readPatch(patch);
  if (op === 'update') return Object.keys(read).length > 0 ? { ...edit, patch: read } : undefined;
  // An add sets fields rather than removing them, and its id is one the browser chose.
  check(id >= FIRST_ADDED_ID && read.geometry !== undefined);
  const { name, supervised, reviews } = read;
  return {
    ...edit,
    patch: {
      geometry: read.geometry,
      ...(typeof name === 'string' && { name }),
      ...(typeof supervised === 'boolean' && { supervised }),
      ...(reviews && reviews.add.length > 0 && { reviews: { add: reviews.add, remove: [] } }),
    },
  };
}

/** The fields of a patch, in the order the app writes them. Fields it doesn't know are left out. */
function readPatch(value: unknown): Patch {
  check(typeof value === 'object' && value !== null);
  const { geometry, name, supervised, reviews } = value as Record<string, unknown>;
  const patch: Patch = {};
  if (geometry !== undefined) patch.geometry = readPoint(geometry);
  if (name !== undefined) {
    check(name === null || typeof name === 'string');
    patch.name = name === null ? null : (cleanName(name) ?? null);
  }
  if (supervised !== undefined) {
    check(supervised === null || typeof supervised === 'boolean');
    patch.supervised = supervised;
  }
  if (reviews !== undefined) patch.reviews = readReviewChange(reviews);
  return patch;
}

/** Links to add and remove, only on the review sites and stored as the app stores them. */
function readReviewChange(value: unknown): ReviewChange {
  check(typeof value === 'object' && value !== null);
  const { add, remove } = value as Record<string, unknown>;
  const change = { add: readReviewUrls(add), remove: readReviewUrls(remove) };
  check(change.add.length > 0 || change.remove.length > 0);
  return change;
}

function readReviewUrls(value: unknown): string[] {
  check(Array.isArray(value) && value.every((url) => typeof url === 'string'));
  const urls = reviewUrls(value as string[]);
  check(urls.length === (value as string[]).length);
  return urls;
}

function readPoint(value: unknown): Point {
  check(typeof value === 'object' && value !== null);
  const { type, coordinates } = value as Record<string, unknown>;
  check(type === 'Point' && Array.isArray(coordinates) && coordinates.length === 2);
  const [lon, lat] = coordinates as unknown[];
  check(typeof lon === 'number' && Math.abs(lon) <= 180);
  check(typeof lat === 'number' && Math.abs(lat) <= 90);
  return toPoint([lon, lat]);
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
  /** Visits in the backup that this browser removed later, so they don't come back. */
  stayRemoved: number;
  /**
   * Edits to playgrounds that are new to this browser or newer than its own, and this browser's
   * edits that the backup discards.
   */
  edits: number;
}

export function summarizeImport(
  current: ReadonlyMap<number, Visit>,
  currentEdits: ReadonlyMap<number, Edit>,
  incoming: Pick<Imported, 'visits' | 'edits'>,
): ImportSummary {
  const summary = { added: 0, updated: 0, removed: 0, kept: 0, stayRemoved: 0, edits: 0 };
  for (const edit of incoming.edits) {
    const own = currentEdits.get(edit.playgroundId);
    if (edit.deleted && (own === undefined || own.deleted)) continue;
    if (own === undefined || edit.updatedAt > own.updatedAt) summary.edits += 1;
  }
  for (const visit of incoming.visits) {
    const own = current.get(visit.playgroundId);
    if (own && sameVisit(own, visit)) continue;
    if (newer(own, visit) !== visit) {
      if (isVisited(own)) summary.kept += 1;
      else summary.stayRemoved += 1;
    } else if (!isVisited(visit)) summary.removed += isVisited(own) ? 1 : 0;
    else if (isVisited(own)) summary.updated += 1;
    else summary.added += 1;
  }
  return summary;
}

/**
 * How many visits and edits changed since the last backup, and whether to remind the user to
 * make one. Before the first backup, a removed visit isn't counted: there's nothing to lose. A
 * discarded edit never is.
 */
export function backupState(
  visits: Iterable<Visit>,
  edits: Iterable<Edit>,
  lastBackupAt: string | undefined,
  now: Date,
): { unsaved: number; due: boolean } {
  let unsaved = 0;
  let oldest: string | undefined;
  for (const record of [...visits, ...[...edits].filter((edit) => !edit.deleted)]) {
    const removed = 'deleted' in record && record.deleted;
    if (lastBackupAt === undefined ? removed : record.updatedAt <= lastBackupAt) continue;
    unsaved += 1;
    if (oldest === undefined || record.updatedAt < oldest) oldest = record.updatedAt;
  }
  const due =
    unsaved >= REMIND_CHANGES ||
    (oldest !== undefined && now.getTime() - Date.parse(oldest) >= REMIND_DAYS * DAY_MS);
  return { unsaved, due };
}

/**
 * Whether the user closed the reminder to make a backup since the last one. Closing it records
 * the time of the last backup, '' before the first, so it shows again after the next backup.
 */
export function reminderClosed(
  closedAt: string | undefined,
  lastBackupAt: string | undefined,
): boolean {
  return closedAt !== undefined && closedAt === (lastBackupAt ?? '');
}

/** Whole days in Finnish time from a moment to now: 0 for today, 1 for yesterday. */
export function daysSince(moment: string, now: Date): number {
  const then = today(new Date(moment));
  return Math.round((Date.parse(today(now)) - Date.parse(then)) / DAY_MS);
}
