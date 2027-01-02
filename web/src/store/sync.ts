// Sync between browsers (docs/sync-plan.md): keeps the visits and edits here and in the
// encrypted copy on the sync server the same. Off until the user turns it on.
//
// What the copy holds always gets merged into this browser before the browser writes the copy,
// and each write names the copy it replaces. So nothing that only the copy has is lost, whoever
// writes meanwhile. The browser remembers the copy it last matched (KnownCopy in
// src/store/db.ts), and with it can tell without reading the copy whether it has changes to
// write.

import { effect, signal } from '@preact/signals';
import { edits, sync, visits } from '../state';
import { type Imported, makeBackup } from './backup';
import type { KnownCopy, SyncOn } from './db';
import {
  mergeSynced,
  readStored,
  readSync,
  type Stored,
  saveSync,
  storage,
  updateSync,
} from './local';
import { deriveSecrets, newCode, readCode, type Secrets, sha256 } from './sync-code';
import { makeCopy, readCopy } from './sync-copy';
import { deleteCopy, getCopy, putCopy, syncAvailable } from './sync-server';

const LOCK = 'playgrounder-sync';
/** How long a sync waits for another tab's. */
const LOCK_WAIT_MS = 60_000;
/** How long after the last change it goes to the server. */
const CHANGE_WAIT_MS = 2000;
/** Rounds of reading, merging and writing while other browsers keep changing the copy. */
const MAX_ROUNDS = 4;
/** A copy in use is written again when this old, because one not written for a year expires. */
const REWRITE_MS = 30 * 86_400_000;

/**
 * Why the last attempt didn't work:
 * - 'failed': no answer, or not one from the server. The next attempt may work;
 * - 'too-large': this browser's data doesn't fit in a copy;
 * - 'full': the server takes no more copies, when turning sync on;
 * - 'newer': a newer version of the app wrote the copy. Sync waits for a reload, which loads it;
 * - 'invalid': the copy is damaged. It is never overwritten, and sync waits for a reload.
 */
export type SyncProblem = 'failed' | 'too-large' | 'full' | 'newer' | 'invalid';

/** Undefined when the last attempt worked. */
export const syncProblem = signal<SyncProblem | undefined>(undefined);
export const syncing = signal(false);

/** The code whose copy this tab can't read, and so leaves alone until a reload. */
let unreadable: string | undefined;

/** 'all' also reads the copy. 'changes' only writes this browser's changes, if it has any. */
type Mode = 'all' | 'changes';
let running: Promise<void> | undefined;
let next: Mode | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Syncs now, and again when the page is shown, when the browser comes back online and after
 * each change. Call it once the playgrounds have loaded, or failed to: edits they have caught
 * up with are then left out of what comes from the copy.
 */
export function startSyncing(): void {
  if (!syncAvailable()) return;
  addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
    // The page may not run again, so a change doesn't wait.
    else if (timer !== undefined) void syncNow('changes');
  });
  let started = false;
  effect(() => {
    // Not before the browser's own data has loaded, nor while it can't be stored.
    if (storage.value !== 'ready') return;
    void visits.value;
    void edits.value;
    if (!started) void syncNow();
    else if (isOn()) {
      clearTimeout(timer);
      timer = setTimeout(() => void syncNow('changes'), CHANGE_WAIT_MS);
    }
    started = true;
  });
}

/** Syncs, if sync is on. During a sync, another follows it. */
export function syncNow(mode: Mode = 'all'): Promise<void> {
  // It takes the changes that waited, too.
  clearTimeout(timer);
  timer = undefined;
  if (running) {
    if (next !== 'all') next = mode;
    return running;
  }
  running = (async () => {
    for (let now: Mode | undefined = mode; now; now = next) {
      next = undefined;
      await attempt(now);
    }
    // At once, or a call made before this settles would wait for a sync that never comes.
    running = undefined;
  })();
  return running;
}

async function attempt(mode: Mode): Promise<void> {
  if (!isOn() || storage.peek() !== 'ready') return;
  syncing.value = true;
  try {
    const signal = AbortSignal.timeout(LOCK_WAIT_MS);
    // One tab at a time.
    const problem = await navigator.locks.request(LOCK, { signal }, () => exchange(mode));
    if (problem !== 'unchanged') syncProblem.value = problem;
  } catch (error) {
    console.error(error);
    syncProblem.value = 'failed';
  } finally {
    syncing.value = false;
  }
}

/** One sync. Returns its problem, or 'unchanged' when it asked the server nothing. */
async function exchange(mode: Mode): Promise<SyncProblem | 'unchanged' | undefined> {
  const setting = await readSync();
  if (!setting || !('code' in setting)) return 'unchanged';
  const { code } = setting;
  if (code === unreadable) return 'unchanged';
  const { key, token } = await secretsOf(code);
  let known = setting.copy;
  /** The copy just read, which the next round merges. */
  let read: (Imported & { etag: string }) | undefined;
  /** Whether the server has said what the copy is now. */
  let current = false;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const stored = await mergeSynced(code, read ?? { visits: [], edits: [] });
    // Turned off meanwhile.
    if (!stored) return undefined;
    const digest = await digestOf(stored);
    if (read) {
      const clean = !hasMore(stored, read);
      known = {
        etag: read.etag,
        writtenAt: read.exportedAt,
        digest: clean ? digest : '',
        visits: stored.visits.length,
      };
      read = undefined;
    }
    // A visit never goes, as a removed one leaves a tombstone. If some have gone, such as
    // deleted by a tab with a version of the app from before sync, this browser no longer has
    // all that the copy has, so it has to read that again before it may write.
    if (known && stored.visits.length < known.visits) known = undefined;

    const old = known && Date.now() - Date.parse(known.writtenAt) > REWRITE_MS;
    if (known && (known.digest !== digest || old)) {
      const exportedAt = new Date().toISOString();
      const copy = await makeCopy(key, makeBackup(stored.visits, stored.edits, exportedAt));
      if (copy === 'too-large') return 'too-large';
      const put = await putCopy(token, copy, known.etag);
      if (typeof put === 'object') {
        const written = { etag: put.etag, writtenAt: exportedAt, digest };
        await finish(code, { ...written, visits: stored.visits.length });
        return undefined;
      }
      if (put !== 'changed') return 'failed';
      current = false;
    } else if (known && current) {
      await finish(code, known);
      return undefined;
    } else if (known && mode === 'changes') return 'unchanged';

    const got = await getCopy(token, known?.etag);
    if (got === 'failed') return 'failed';
    if (got === 'none') {
      await updateSync(code, { gone: true });
      return undefined;
    }
    current = true;
    if (got === 'unchanged') continue;
    const copy = await readCopy(key, got.bytes);
    if (typeof copy === 'string') {
      unreadable = code;
      return copy;
    }
    read = { ...copy, etag: got.etag };
  }
  // Other browsers wrote each time. Those changes are merged here, and ours wait.
  return 'failed';
}

function finish(code: string, copy: KnownCopy): Promise<void> {
  return updateSync(code, { code, copy, syncedAt: new Date().toISOString() });
}

/** Whether this browser has a record that the copy lacks or has an older version of. */
function hasMore(stored: Stored, copy: Pick<Imported, 'visits' | 'edits'>): boolean {
  return lacks(copy.visits, stored.visits) || lacks(copy.edits, stored.edits);
}

interface Dated {
  playgroundId: number;
  updatedAt: string;
}

function lacks(copy: readonly Dated[], stored: readonly Dated[]): boolean {
  const times = new Map(copy.map((record) => [record.playgroundId, record.updatedAt]));
  return stored.some((record) => record.updatedAt > (times.get(record.playgroundId) ?? ''));
}

/** The SHA-256 of the visits and edits, which are in the order of their ids. */
function digestOf({ visits, edits }: Stored): Promise<string> {
  return sha256(new TextEncoder().encode(JSON.stringify([visits, edits])));
}

/** Turns sync on with a new code and a new copy of this browser's data. */
export function turnOnSync(): Promise<SyncProblem | undefined> {
  return changing(async () => {
    if (isOn()) return undefined;
    const code = newCode();
    const { key, token } = await secretsOf(code);
    const stored = await readStored();
    const writtenAt = new Date().toISOString();
    const copy = await makeCopy(key, makeBackup(stored.visits, stored.edits, writtenAt));
    if (copy === 'too-large') return 'too-large';
    const put = await putCopy(token, copy);
    if (typeof put === 'string') return put === 'full' ? 'full' : 'failed';
    const digest = await digestOf(stored);
    const known = { etag: put.etag, writtenAt, digest, visits: stored.visits.length };
    // Only now, so that sync that is on always has a copy.
    await saveSync({ code, copy: known, syncedAt: writtenAt });
    return undefined;
  });
}

/** What a code's copy holds, for the user to see before joining. */
export interface JoinPreview {
  code: string;
  copy: Imported;
}

/**
 * Reads the copy of a code that the user typed or pasted, without changing anything here.
 * 'no-code' when the text isn't a code, and 'none' when the code has no copy.
 */
export async function previewJoin(
  text: string,
): Promise<JoinPreview | 'no-code' | 'none' | 'failed' | 'newer' | 'invalid'> {
  const code = readCode(text);
  if (code === undefined) return 'no-code';
  const { key, token } = await secretsOf(code);
  const got = await getCopy(token);
  // Without an ETag, the server doesn't answer 'unchanged'.
  if (got === 'none' || got === 'failed' || got === 'unchanged') {
    return got === 'none' ? 'none' : 'failed';
  }
  const copy = await readCopy(key, got.bytes);
  return typeof copy === 'string' ? copy : { code, copy };
}

/** Turns sync on with the code of a preview, and syncs. */
export async function joinSync({ code }: JoinPreview): Promise<void> {
  if (isOn()) return;
  unreadable = undefined;
  // Without a known copy, the sync reads the copy and merges it before it writes.
  await saveSync({ code });
  await syncNow();
}

/** Turns sync off in this browser. The data and the copy stay. */
export async function stopSync(): Promise<void> {
  await saveSync(undefined);
  syncProblem.value = undefined;
}

/** Deletes the copy, then turns sync off in this browser. Other browsers find the copy gone. */
export function deleteSynced(): Promise<SyncProblem | undefined> {
  return changing(async () => {
    const setting = sync.peek();
    if (!setting || !('code' in setting)) return undefined;
    const { token } = await secretsOf(setting.code);
    if ((await deleteCopy(token)) === 'failed') return 'failed';
    await stopSync();
    return undefined;
  });
}

/** Runs what turns sync on or off, with no sync going on. Returns its problem. */
async function changing(
  fn: () => Promise<SyncProblem | undefined>,
): Promise<SyncProblem | undefined> {
  try {
    const signal = AbortSignal.timeout(LOCK_WAIT_MS);
    const problem = await navigator.locks.request(LOCK, { signal }, fn);
    if (problem === undefined) syncProblem.value = undefined;
    return problem;
  } catch (error) {
    console.error(error);
    return 'failed';
  }
}

function isOn(): boolean {
  const setting: SyncOn | object | undefined = sync.peek();
  return setting !== undefined && 'code' in setting;
}

let derived: { code: string; secrets: Promise<Secrets> } | undefined;

/** The key and token of a code, derived once. */
function secretsOf(code: string): Promise<Secrets> {
  if (derived?.code !== code) derived = { code, secrets: deriveSecrets(code) };
  return derived.secrets;
}
