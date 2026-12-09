// The user's own data in the browser: loads it into the app state and saves changes.
//
// A change shows at once and is written in the background. The write makes the change again
// to the stored record, so it keeps what this tab hasn't loaded yet or another tab changed.
// Other tabs of the app get each change too.

import { signal } from '@preact/signals';
import { visits } from '../state';
import { type Database, openDatabase, type Settings } from './db';
import {
  newer,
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
channel?.addEventListener('message', (event: MessageEvent<Visit>) => takeVisit(event.data));

/** Loads the visits into the app state and returns the saved settings. */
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
    storage.value = 'ready';
    return Object.fromEntries(keys.map((key, i) => [key, values[i]])) as Settings;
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
  if (shown) takeVisit(shown);
  try {
    const [changed, stored] = await withDatabase(async (db) => {
      const transaction = db.transaction('visits', 'readwrite');
      const stored = await transaction.store.get(playgroundId);
      const changed = change(stored ?? own);
      await Promise.all([changed && transaction.store.put(changed), transaction.done]);
      return [changed, stored] as const;
    });
    if (changed) {
      takeVisit(changed);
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

/** Puts a visit into the app state, unless the state has a newer copy. */
function takeVisit(visit: Visit): void {
  const current = visits.peek().get(visit.playgroundId);
  if (newer(current, visit) === visit) {
    visits.value = new Map(visits.peek()).set(visit.playgroundId, visit);
  }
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
 * the first visit, because browsers grant it to sites the user has done something on.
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
