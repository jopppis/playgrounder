// The user's own data in the browser: loads it into the app state and saves changes.
//
// A change shows at once and is written in the background. The write makes a change to a
// visit again to the stored record, so it keeps what this tab hasn't loaded yet or another tab
// changed. Other tabs of the app get each change too.

import { signal } from '@preact/signals';
import { edits, lastBackupAt, master, masterById, playgroundsById, visits } from '../state';
import { type Database, openDatabase, type Settings } from './db';
import {
  addEdit,
  deleteEdit,
  type Edit,
  editTombstone,
  type Fields,
  isSettled,
  newPlaygroundId,
  updateEdit,
} from './edits';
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
 * A playground's edit, or none when the edit is deleted without a tombstone, as a settled one is.
 */
interface EditChange {
  playgroundId: number;
  edit?: Edit;
}
const editChannel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('playgrounder-edits') : undefined;
editChannel?.addEventListener('message', (event: MessageEvent<EditChange>) =>
  takeEdits([event.data]),
);

/**
 * Loads the visits, the edits and the time of the last backup into the app state, and returns
 * the saved settings.
 */
export async function loadLocal(): Promise<Settings> {
  try {
    const [saved, savedEdits, keys, values] = await withDatabase((db) =>
      Promise.all([
        db.getAll('visits'),
        db.getAll('edits'),
        db.getAllKeys('settings'),
        db.getAll('settings'),
      ]),
    );
    // Changes made or received while loading may be newer than what was read.
    const loaded = new Map(visits.peek());
    for (const visit of saved) {
      loaded.set(visit.playgroundId, newer(loaded.get(visit.playgroundId), visit));
    }
    visits.value = loaded;
    takeEdits(savedEdits.map((edit) => ({ playgroundId: edit.playgroundId, edit })));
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
 * Imports the visits and edits of a backup. For each playground, the newer of the two copies
 * stays. The write compares with the stored records, which another tab may have changed since
 * this one loaded them.
 */
export async function importBackup(incoming: {
  visits: readonly Visit[];
  edits: readonly Edit[];
}): Promise<void> {
  // A browser restored from a backup may not record a visit for a long time.
  void persist();
  const own = visits.peek();
  const ownEdits = edits.peek();
  takeVisits(incoming.visits);
  takeEdits(incoming.edits.map((edit) => ({ playgroundId: edit.playgroundId, edit })));
  try {
    const [kept, written, keptEdits, writtenEdits] = await withDatabase(async (db) => {
      const transaction = db.transaction(['visits', 'edits'], 'readwrite');
      const visitStore = transaction.objectStore('visits');
      const editStore = transaction.objectStore('edits');
      const kept: Visit[] = [];
      const written: Visit[] = [];
      const keptEdits: Edit[] = [];
      const writtenEdits: Edit[] = [];
      await Promise.all([
        ...incoming.visits.map(async (visit) => {
          const stored = await visitStore.get(visit.playgroundId);
          // With nothing stored, this tab's copy is one an earlier write failed to store.
          const newest = newer(stored ?? own.get(visit.playgroundId), visit);
          kept.push(newest);
          // Also unchanged when the same file is imported again.
          if (stored && stored.updatedAt === newest.updatedAt && sameVisit(stored, newest)) {
            return;
          }
          written.push(newest);
          await visitStore.put(newest);
        }),
        ...incoming.edits.map(async (edit) => {
          const stored = await editStore.get(edit.playgroundId);
          const newest = newer(stored ?? ownEdits.get(edit.playgroundId), edit);
          keptEdits.push(newest);
          if (stored && stored.updatedAt === newest.updatedAt) return;
          writtenEdits.push(newest);
          await editStore.put(newest);
        }),
        transaction.done,
      ]);
      return [kept, written, keptEdits, writtenEdits];
    });
    // A stored copy newer than the backup's, such as one another tab wrote, shows instead.
    takeVisits(kept);
    takeEdits(keptEdits.map((edit) => ({ playgroundId: edit.playgroundId, edit })));
    for (const visit of written) channel?.postMessage(visit);
    for (const edit of writtenEdits) {
      editChannel?.postMessage({ playgroundId: edit.playgroundId, edit });
    }
    if (storage.peek() === 'failed') await loadLocal();
  } catch (error) {
    console.error(error);
    storage.value = 'failed';
  }
}

/**
 * Changes a playground's name, supervised state or place. A published playground gets an edit
 * with the fields that differ from it. When nothing does, the edit it had is discarded. An
 * added one gets a new add.
 */
export function changePlayground(playgroundId: number, wanted: Fields): Promise<void> {
  const published = masterById.peek().get(playgroundId);
  const at = editTime(playgroundId);
  const edit = published ? updateEdit(published, wanted, at) : addEdit(playgroundId, wanted, at);
  return edit ? writeEdits([{ playgroundId, edit }]) : discardEdits([playgroundId]);
}

/** Adds a playground and returns its id. */
export function addPlayground(wanted: Fields): number {
  const id = newPlaygroundId((id) => playgroundsById.peek().has(id) || edits.peek().has(id));
  void writeEdits([{ playgroundId: id, edit: addEdit(id, wanted, now()) }]);
  return id;
}

/** Deletes a published playground, which leaves a delete edit, or discards an added one. */
export function deletePlayground(playgroundId: number): Promise<void> {
  const published = masterById.peek().get(playgroundId);
  if (!published) return discardEdits([playgroundId]);
  return writeEdits([{ playgroundId, edit: deleteEdit(published, editTime(playgroundId)) }]);
}

/**
 * Discards the edits of these playgrounds, which then show as published. Each leaves a
 * tombstone. A playground without an edit gets none.
 */
export async function discardEdits(playgroundIds: readonly number[]): Promise<void> {
  const published = masterById.peek();
  const changes: EditChange[] = [];
  for (const playgroundId of playgroundIds) {
    const own = edits.peek().get(playgroundId);
    if (!own || own.deleted) continue;
    const baseRev = published.get(playgroundId)?.properties.rev ?? own.baseRev;
    const edit = editTombstone(playgroundId, baseRev, editTime(playgroundId));
    changes.push({ playgroundId, edit });
  }
  if (changes.length > 0) await writeEdits(changes);
}

/**
 * Deletes the edits the published playgrounds have caught up with (isSettled in
 * src/store/edits.ts). They leave no tombstones, because every browser settles them the same
 * way. Does nothing until the playgrounds have loaded.
 */
export function dropSettledEdits(): Promise<void> | undefined {
  if (!master.peek()) return undefined;
  const published = masterById.peek();
  const settled = [...edits.peek().values()]
    .filter((edit) => isSettled(edit, published.get(edit.playgroundId)))
    .map(({ playgroundId }) => ({ playgroundId }));
  return settled.length > 0 ? writeEdits(settled) : undefined;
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
  edits.value = new Map();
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

/**
 * Stores edits, or deletes them where an EditChange has none. The change shows at once. Each
 * write replaces the playground's whole edit, which this tab made from what it shows.
 */
async function writeEdits(changes: readonly EditChange[]): Promise<void> {
  if (changes.some((change) => change.edit)) void persist();
  takeEdits(changes);
  try {
    await withDatabase(async (db) => {
      const transaction = db.transaction('edits', 'readwrite');
      await Promise.all([
        ...changes.map(({ playgroundId, edit }) =>
          edit ? transaction.store.put(edit) : transaction.store.delete(playgroundId),
        ),
        transaction.done,
      ]);
    });
    for (const change of changes) editChannel?.postMessage(change);
    if (storage.peek() === 'failed') await loadLocal();
  } catch (error) {
    console.error(error);
    storage.value = 'failed';
  }
}

/** Puts edits into the app state, except where the state has a newer copy, or removes them. */
function takeEdits(changes: readonly EditChange[]): void {
  if (changes.length === 0) return;
  const next = new Map(edits.peek());
  for (const { playgroundId, edit } of changes) {
    if (edit) next.set(playgroundId, newer(next.get(playgroundId), edit));
    else next.delete(playgroundId);
  }
  edits.value = next;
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
 * Asks the browser to keep the data when it runs short of space. Asked with
 * the first visit, edit or import, because browsers grant it to sites the user has done
 * something on.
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

/**
 * The time for a change to a playground's edit: now, or just after the edit it replaces, when
 * that came from a device whose clock runs ahead. The change would otherwise lose to it.
 */
function editTime(playgroundId: number): string {
  const own = edits.peek().get(playgroundId);
  const after = own ? Date.parse(own.updatedAt) + 1 : 0;
  return new Date(Math.max(Date.now(), after)).toISOString();
}

function now(): string {
  return new Date().toISOString();
}
