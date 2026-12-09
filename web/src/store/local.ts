// The user's own data in the browser: loads it into the app state and saves changes.
//
// A change shows at once and is written in the background. The write makes the change again
// to the stored record, so it keeps what this tab hasn't loaded yet or another tab changed.
// Other tabs of the app get each change too.

import { signal } from '@preact/signals';
import { lastBackupAt, visits } from '../state';
import { type Database, openDatabase, type Settings } from './db';
import {
  newer,
  sameVisit,
  today,
  tombstone,
  type Visit,
  withDay,
  withNote,
  withoutDay,
  withRating,
} from './visits';

/** 'failed' when the browser can't store data, so changes last only until the page closes. */
export const storage = signal<'loading' | 'ready' | 'failed'>('loading');

let database: Promise<Database> | undefined;
let persistAsked = false;
const channel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('playgrounder-visits') : undefined;
channel?.addEventListener('message', (event: MessageEvent<Visit>) => takeVisits([event.data]));
// A channel of its own, because tabs of older versions take every message on the first one as
// a visit.
const clearChannel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('playgrounder-cleared') : undefined;
clearChannel?.addEventListener('message', forgetAll);

/**
 * Loads the visits and the time of the last backup into the app state, and returns the saved
 * settings.
 */
export async function loadLocal(): Promise<Settings> {
  try {
    const [saved, keys, values] = await withDatabase((db) =>
      Promise.all([db.getAll('visits'), db.getAllKeys('settings'), db.getAll('settings')]),
    );
    // Changes made or received while loading may be newer than what was read.
    const loaded = new Map(visits.peek());
    for (const visit of saved) {
      loaded.set(visit.playgroundId, newer(loaded.get(visit.playgroundId), visit));
    }
    visits.value = loaded;
    const settings = Object.fromEntries(keys.map((key, i) => [key, values[i]])) as Settings;
    const backedUp = settings.lastBackupAt;
    if (typeof backedUp === 'string' && backedUp > (lastBackupAt.peek() ?? '')) {
      lastBackupAt.value = backedUp;
    }
    storage.value = 'ready';
    return settings;
  } catch (error) {
    console.error(error);
    storage.value = 'failed';
    return {};
  }
}

/** Records a visit to a playground, today unless another day is given. */
export function recordVisit(playgroundId: number, day = today()): Promise<void> {
  void persist();
  return changeVisit(playgroundId, (visit) => withDay(visit, playgroundId, day, now()));
}

/** Removes the visit to a playground, with its dates, rating and note. */
export function removeVisit(playgroundId: number): Promise<void> {
  return changeVisit(playgroundId, () => tombstone(playgroundId, now()));
}

/** Removes one day from a visit. A visit keeps its last day. */
export function removeVisitDay(playgroundId: number, day: string): Promise<void> {
  return changeVisit(playgroundId, (visit) => withoutDay(visit, day, now()));
}

/** Rates a visited playground 1 to 5, or removes the rating. */
export function setRating(playgroundId: number, rating: number | undefined): Promise<void> {
  return changeVisit(playgroundId, (visit) => withRating(visit, rating, now()));
}

/** Sets the note of a visited playground. A blank note removes it. */
export function setNote(playgroundId: number, note: string): Promise<void> {
  return changeVisit(playgroundId, (visit) => withNote(visit, note, now()));
}

/**
 * Imports visits from a backup. For each playground, the newer of the two copies stays. The
 * write compares with the stored records, which another tab may have changed since this one
 * loaded them.
 */
export async function importVisits(incoming: readonly Visit[]): Promise<void> {
  // A browser restored from a backup may not record a visit for a long time.
  void persist();
  const own = visits.peek();
  takeVisits(incoming);
  try {
    const [kept, written] = await withDatabase(async (db) => {
      const transaction = db.transaction('visits', 'readwrite');
      const kept: Visit[] = [];
      const written: Visit[] = [];
      await Promise.all([
        ...incoming.map(async (visit) => {
          const stored = await transaction.store.get(visit.playgroundId);
          // With nothing stored, this tab's copy is one an earlier write failed to store.
          const newest = newer(stored ?? own.get(visit.playgroundId), visit);
          kept.push(newest);
          // Also unchanged when the same file is imported again.
          if (stored && stored.updatedAt === newest.updatedAt && sameVisit(stored, newest)) {
            return;
          }
          written.push(newest);
          await transaction.store.put(newest);
        }),
        transaction.done,
      ]);
      return [kept, written];
    });
    // A stored copy newer than the backup's, such as one another tab wrote, shows instead.
    takeVisits(kept);
    for (const visit of written) channel?.postMessage(visit);
    if (storage.peek() === 'failed') await loadLocal();
  } catch (error) {
    console.error(error);
    storage.value = 'failed';
  }
}

/**
 * Deletes the user's data from this browser: the visits with their tombstones, the edits and
 * the time of the last backup. The other settings stay. Other tabs forget it too, so they
 * don't store a visit again with its next change.
 */
export async function clearLocal(): Promise<void> {
  forgetAll();
  try {
    await withDatabase(async (db) => {
      const transaction = db.transaction(['visits', 'edits', 'settings'], 'readwrite');
      await Promise.all([
        transaction.objectStore('visits').clear(),
        transaction.objectStore('edits').clear(),
        transaction.objectStore('settings').delete('lastBackupAt'),
        transaction.done,
      ]);
    });
    clearChannel?.postMessage(null);
    if (storage.peek() === 'failed') await loadLocal();
  } catch (error) {
    console.error(error);
    storage.value = 'failed';
  }
}

function forgetAll(): void {
  visits.value = new Map();
  lastBackupAt.value = undefined;
}

/** Records that the user's data is in a backup made at this time. */
export function setLastBackup(at: string): Promise<void> {
  lastBackupAt.value = at;
  return saveSetting('lastBackupAt', at);
}

export async function saveSetting<K extends keyof Settings>(
  key: K,
  value: Settings[K],
): Promise<void> {
  try {
    await withDatabase((db) => db.put('settings', value, key));
  } catch (error) {
    console.error(error);
  }
}

/**
 * Changes a playground's visit. The change shows at once, made to this tab's copy. The write
 * makes it to the stored record in one transaction, so it keeps dates, a rating or a note that
 * this tab hasn't loaded yet, or that another tab added. With nothing stored, it makes it to
 * this tab's copy, which an earlier write failed to store, so the copy is stored now. A change
 * that returns undefined has nothing to change in that copy.
 */
async function changeVisit(
  playgroundId: number,
  change: (visit: Visit | undefined) => Visit | undefined,
): Promise<void> {
  const own = visits.peek().get(playgroundId);
  const shown = change(own);
  if (shown) takeVisits([shown]);
  try {
    const [changed, stored] = await withDatabase(async (db) => {
      const transaction = db.transaction('visits', 'readwrite');
      const stored = await transaction.store.get(playgroundId);
      const changed = change(stored ?? own);
      await Promise.all([changed && transaction.store.put(changed), transaction.done]);
      return [changed, stored] as const;
    });
    if (changed) {
      takeVisits([changed]);
      channel?.postMessage(changed);
    } else if (shown && stored) {
      // The stored copy had nothing to change, such as a visit another tab removed: show it
      // instead of the change.
      visits.value = new Map(visits.peek()).set(playgroundId, stored);
    }
    // The database works again: load what this tab missed.
    if (storage.peek() === 'failed') await loadLocal();
  } catch (error) {
    console.error(error);
    storage.value = 'failed';
  }
}

/** Puts visits into the app state, except where the state has a newer copy. */
function takeVisits(list: readonly Visit[]): void {
  let next: Map<number, Visit> | undefined;
  for (const visit of list) {
    const current = (next ?? visits.peek()).get(visit.playgroundId);
    if (newer(current, visit) === visit) {
      next ??= new Map(visits.peek());
      next.set(visit.playgroundId, visit);
    }
  }
  if (next) visits.value = next;
}

/** Runs fn with the database. After a failure, the next call opens the database again. */
async function withDatabase<T>(fn: (db: Database) => Promise<T>): Promise<T> {
  const connection = connect();
  try {
    return await fn(await connection);
  } catch (error) {
    // The browser may have closed the connection.
    forget(connection);
    throw error;
  }
}

function connect(): Promise<Database> {
  if (database) return database;
  const connection: Promise<Database> = openDatabase({
    // A newer version of the app wants to change the schema. This tab runs the old code, so
    // it loads the new one.
    onBlocking: () => globalThis.location?.reload(),
    onTerminated: () => forget(connection),
  });
  database = connection;
  return connection;
}

/** Drops a connection, so that the next call to connect() opens a new one. */
function forget(connection: Promise<Database>): void {
  if (database !== connection) return;
  database = undefined;
  void connection.then(
    (db) => db.close(),
    () => {},
  );
}

/**
 * Asks the browser to keep the data when it runs short of space (plan decision 5). Asked with
 * the first visit or import, because browsers grant it to sites the user has done something on.
 */
async function persist(): Promise<void> {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch (error) {
    console.error(error);
  }
}

function now(): string {
  return new Date().toISOString();
}
