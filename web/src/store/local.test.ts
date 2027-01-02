import 'fake-indexeddb/auto';
import { forceCloseDatabase, IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Playground } from '../data';
import { openDatabase } from './db';
import { type Edit, editTombstone, FIRST_ADDED_ID, fieldsOf } from './edits';
import { tombstone, type Visit } from './visits';

// Each test runs like a fresh page: its own database, module state and channels to other tabs.
let local: typeof import('./local');
let state: typeof import('../state');

const channels: BroadcastChannel[] = [];
class TestChannel extends BroadcastChannel {
  constructor(name: string) {
    super(name);
    channels.push(this);
  }
}

/** Starts the app again, on the same database. */
async function start() {
  vi.resetModules();
  state = await import('../state');
  local = await import('./local');
}

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', TestChannel);
  await start();
});

afterEach(() => {
  for (const channel of channels.splice(0)) channel.close();
  vi.unstubAllGlobals();
});

/** What a fresh start of the app would read. */
async function stored(playgroundId: number): Promise<Visit | undefined> {
  const db = await openDatabase();
  const visit = await db.get('visits', playgroundId);
  db.close();
  return visit;
}

/** Stores visits as an earlier session would have. */
async function store(...records: Visit[]): Promise<void> {
  const db = await openDatabase();
  for (const record of records) await db.put('visits', record);
  db.close();
}

/** The database connections opened from now on, in order. */
function watchConnections(): IDBDatabase[] {
  const connections: IDBDatabase[] = [];
  const open = indexedDB.open.bind(indexedDB);
  vi.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
    const request = open(name, version);
    request.addEventListener('success', () => connections.push(request.result));
    return request;
  });
  return connections;
}

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-02-01T09:00:00.000Z';
const T3 = '2026-03-01T09:00:00.000Z';
const LONG_AGO = '2000-01-01T00:00:00.000Z';

describe('the local store', () => {
  it('starts empty', async () => {
    expect(await local.loadLocal()).toEqual({});
    expect(local.storage.value).toBe('ready');
    expect(state.visits.value.size).toBe(0);
  });

  it('records visits and asks once for persistent storage', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persisted: async () => false, persist } });

    await local.recordVisit(12, '2026-06-01');
    await local.recordVisit(12, '2025-05-20');
    await local.recordVisit(13, '2026-06-02');

    expect(persist).toHaveBeenCalledTimes(1);
    expect([...state.visitedIds.value]).toEqual([12, 13]);
    expect(await stored(12)).toMatchObject({
      playgroundId: 12,
      dates: ['2025-05-20', '2026-06-01'],
    });
  });

  it('removes a visit, leaving a tombstone', async () => {
    await store({ playgroundId: 13, dates: ['2026-06-02'], rating: 4, updatedAt: T1 });
    await local.loadLocal();

    await local.removeVisit(13);

    expect(state.visitedIds.value.size).toBe(0);
    expect(await stored(13)).toEqual({
      playgroundId: 13,
      dates: [],
      updatedAt: expect.any(String),
      deleted: true,
    });
  });

  it('rates, notes and removes days', async () => {
    await local.recordVisit(7, '2026-06-01');
    await local.recordVisit(7, '2026-06-08');
    await local.setRating(7, 4);
    await local.setNote(7, 'Varjoisa');
    await local.removeVisitDay(7, '2026-06-01');

    const expected = { playgroundId: 7, dates: ['2026-06-08'], rating: 4, note: 'Varjoisa' };
    expect(state.visits.value.get(7)).toMatchObject(expected);
    expect(await stored(7)).toMatchObject(expected);

    await local.setRating(7, undefined);
    await local.setNote(7, '');
    expect(await stored(7)).toEqual({
      playgroundId: 7,
      dates: ['2026-06-08'],
      updatedAt: expect.any(String),
    });
  });

  it("doesn't bring back a visit another tab removed", async () => {
    await local.recordVisit(8, '2026-06-01');
    // Another tab removes it, and this tab hasn't heard yet.
    await store(tombstone(8, new Date().toISOString()));

    await local.setRating(8, 5);

    expect(state.visitedIds.value.has(8)).toBe(false);
    expect(await stored(8)).toMatchObject({ deleted: true });
  });

  it('loads what it saved', async () => {
    await local.saveSetting('base', 'aerial');
    await local.saveSetting('view', { zoom: 12, lat: 61.5, lon: 23.76 });
    await local.recordVisit(12, '2026-06-01');
    await local.recordVisit(13, '2026-06-02');
    await local.removeVisit(13);

    await start();

    expect(await local.loadLocal()).toEqual({
      base: 'aerial',
      view: { zoom: 12, lat: 61.5, lon: 23.76 },
    });
    expect([...state.visits.value.keys()]).toEqual([12, 13]);
    expect([...state.visitedIds.value]).toEqual([12]);
  });

  it('builds on the stored visit before the visits have loaded', async () => {
    const earlier = { playgroundId: 5, dates: ['2025-08-10'], rating: 4, note: 'Hyvä' };
    await store({ ...earlier, updatedAt: T1 });

    const recording = local.recordVisit(5, '2026-06-01');
    // It shows at once, made to what the tab has.
    expect(state.visits.value.get(5)?.dates).toEqual(['2026-06-01']);
    await recording;

    const expected = { ...earlier, dates: ['2025-08-10', '2026-06-01'] };
    expect(await stored(5)).toMatchObject(expected);
    expect(state.visits.value.get(5)).toMatchObject(expected);
    // Loading afterwards keeps the newer copy.
    await local.loadLocal();
    expect(state.visits.value.get(5)).toMatchObject(expected);
  });

  it('keeps changes made while it loads, unless the stored copy is newer', async () => {
    await store(
      { playgroundId: 1, dates: ['2026-01-01'], updatedAt: T1 },
      { playgroundId: 2, dates: ['2026-03-01'], updatedAt: T3 },
    );
    const changed = (playgroundId: number) => ({
      playgroundId,
      dates: ['2026-02-01'],
      updatedAt: T2,
    });
    state.visits.value = new Map([
      [1, changed(1)],
      [2, changed(2)],
    ]);

    await local.loadLocal();

    expect(state.visits.value.get(1)?.dates).toEqual(['2026-02-01']);
    expect(state.visits.value.get(2)?.dates).toEqual(['2026-03-01']);
  });

  it('takes changes made in another tab, unless it has a newer copy', async () => {
    await local.recordVisit(21, '2026-06-04');
    const otherTab = new BroadcastChannel('playgrounder-visits');
    otherTab.postMessage({ playgroundId: 20, dates: ['2026-06-03'], updatedAt: T1 });
    // Older than the visit this tab just recorded.
    otherTab.postMessage({ playgroundId: 21, dates: [], updatedAt: LONG_AGO, deleted: true });
    await vi.waitFor(() => expect(state.visitedIds.value.has(20)).toBe(true));
    expect(state.visitedIds.value.has(21)).toBe(true);
  });

  it('opens the database again when the browser closes it', async () => {
    const connections = watchConnections();
    await local.loadLocal();
    const [first] = connections;
    if (!first) throw new Error('no connection');
    const closed = new Promise((resolve) => first.addEventListener('close', resolve));
    // The package's type for the argument is the class, not an instance.
    forceCloseDatabase(first as unknown as typeof IDBDatabase);
    await closed;

    await local.recordVisit(1, '2026-06-01');

    expect(connections).toHaveLength(2);
    expect(local.storage.value).toBe('ready');
    expect(await stored(1)).toMatchObject({ dates: ['2026-06-01'] });
  });

  it('opens the database again after a failed write, and loads what it missed', async () => {
    const connections = watchConnections();
    await local.loadLocal();
    // Closed without telling the app, so the next write fails.
    connections[0]?.close();

    await local.recordVisit(1, '2026-06-01');
    expect(local.storage.value).toBe('failed');
    expect(state.visitedIds.value.has(1)).toBe(true);

    // Meanwhile, another tab records a visit.
    await store({ playgroundId: 3, dates: ['2026-06-01'], updatedAt: T1 });
    await local.recordVisit(2, '2026-06-01');

    expect(local.storage.value).toBe('ready');
    expect([...state.visitedIds.value]).toEqual([1, 2, 3]);
    expect(await stored(1)).toBeUndefined();
    expect(await stored(2)).toMatchObject({ dates: ['2026-06-01'] });
  });

  it('stores a visit whose write failed with its next change', async () => {
    const connections = watchConnections();
    await local.loadLocal();
    // Closed without telling the app, so the next write fails.
    const failNextWrite = () => connections.at(-1)?.close();

    failNextWrite();
    await local.recordVisit(1, '2026-06-01');
    expect(local.storage.value).toBe('failed');
    await local.setRating(1, 4);
    expect(state.visits.value.get(1)).toMatchObject({ dates: ['2026-06-01'], rating: 4 });

    failNextWrite();
    await local.recordVisit(2, '2026-06-01');
    expect(local.storage.value).toBe('failed');
    await local.recordVisit(2, '2026-06-08');
    expect(state.visits.value.get(2)).toMatchObject({ dates: ['2026-06-01', '2026-06-08'] });

    expect(local.storage.value).toBe('ready');
    expect(await stored(1)).toMatchObject({ dates: ['2026-06-01'], rating: 4 });
    expect(await stored(2)).toMatchObject({ dates: ['2026-06-01', '2026-06-08'] });
  });

  it('imports a backup, keeping the newer copy of each visit', async () => {
    await store(
      { playgroundId: 1, dates: ['2026-01-01'], updatedAt: T1 },
      { playgroundId: 2, dates: ['2026-01-01'], rating: 5, updatedAt: T3 },
    );
    await local.loadLocal();
    // Another tab removes visit 1 after this one loaded it, and this tab hasn't heard yet.
    await store(tombstone(1, T3));
    const otherTab = new BroadcastChannel('playgrounder-visits');
    const heard: Visit[] = [];
    otherTab.addEventListener('message', (event: MessageEvent<Visit>) => heard.push(event.data));

    await local.importBackup({
      visits: [
        { playgroundId: 1, dates: ['2026-01-01', '2026-01-08'], updatedAt: T2 },
        { playgroundId: 2, dates: ['2026-01-01'], rating: 1, updatedAt: T2 },
        { playgroundId: 3, dates: ['2026-02-01'], updatedAt: T2 },
      ],
      edits: [],
    });

    // The stored removal is newer than the backup's visit, and so is this browser's rating.
    expect(await stored(1)).toEqual(tombstone(1, T3));
    expect(await stored(2)).toMatchObject({ rating: 5 });
    expect(await stored(3)).toMatchObject({ dates: ['2026-02-01'] });
    // The tab shows the same.
    expect(state.visits.value.get(1)).toEqual(tombstone(1, T3));
    expect(state.visits.value.get(2)).toMatchObject({ rating: 5 });
    expect(state.visits.value.get(3)).toMatchObject({ dates: ['2026-02-01'] });
    // Other tabs hear of what was stored.
    await vi.waitFor(() => expect(heard.map((v) => v.playgroundId)).toEqual([3]));
  });

  it('asks for persistent storage when a backup is imported', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persisted: async () => false, persist } });
    await local.loadLocal();

    await local.importBackup({
      visits: [{ playgroundId: 1, dates: ['2026-01-01'], updatedAt: T1 }],
      edits: [],
    });

    expect(persist).toHaveBeenCalledOnce();
  });

  it('writes nothing when the same backup is imported again', async () => {
    const file = [
      { playgroundId: 1, dates: ['2026-01-01'], rating: 3, updatedAt: T1 },
      tombstone(2, T2),
    ];
    await local.loadLocal();
    await local.importBackup({ visits: file, edits: [] });
    const otherTab = new BroadcastChannel('playgrounder-visits');
    const heard = vi.fn();
    otherTab.addEventListener('message', heard);

    await local.importBackup({ visits: file.map((visit) => ({ ...visit })), edits: [] });
    // A message sent by the second import would arrive by now.
    await local.recordVisit(3, '2026-06-01');
    await vi.waitFor(() => expect(heard).toHaveBeenCalled());

    expect(heard.mock.calls.map(([event]) => event.data.playgroundId)).toEqual([3]);
    expect(await stored(1)).toEqual(file[0]);
  });

  it('loads the time of the last backup and keeps the newest', async () => {
    const db = await openDatabase();
    await db.put('settings', T2, 'lastBackupAt');
    db.close();

    await local.loadLocal();
    expect(state.lastBackupAt.value).toBe(T2);

    await local.setLastBackup(T3);
    await local.loadLocal();
    expect(state.lastBackupAt.value).toBe(T3);

    await start();
    state.lastBackupAt.value = '2027-01-01T00:00:00.000Z';
    await local.loadLocal();
    expect(state.lastBackupAt.value).toBe('2027-01-01T00:00:00.000Z');
  });

  it('deletes the visits, edits and time of the last backup, and keeps the other settings', async () => {
    await store({ playgroundId: 1, dates: ['2026-01-01'], updatedAt: T1 }, tombstone(2, T2));
    const db = await openDatabase();
    await db.put('edits', { playgroundId: 1, op: 'delete', baseRev: 1, patch: {}, updatedAt: T1 });
    await db.put('settings', T2, 'lastBackupAt');
    await db.put('settings', 'aerial', 'base');
    db.close();
    await local.loadLocal();
    const otherTab = new BroadcastChannel('playgrounder-cleared');
    const heard = vi.fn();
    otherTab.addEventListener('message', heard);

    await local.clearLocal();

    expect(state.visits.value.size).toBe(0);
    expect(state.edits.value.size).toBe(0);
    expect(state.lastBackupAt.value).toBeUndefined();
    expect(await stored(1)).toBeUndefined();
    expect(await stored(2)).toBeUndefined();
    await start();
    expect(await local.loadLocal()).toEqual({ base: 'aerial' });
    const reopened = await openDatabase();
    expect(await reopened.count('edits')).toBe(0);
    reopened.close();
    await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce());
  });

  it('forgets everything when another tab deletes it', async () => {
    await local.recordVisit(1, '2026-06-01');
    state.lastBackupAt.value = T1;

    new BroadcastChannel('playgrounder-cleared').postMessage(null);

    await vi.waitFor(() => expect(state.visits.value.size).toBe(0));
    expect(state.lastBackupAt.value).toBeUndefined();
  });
});

describe('edits', () => {
  const playground = (id: number, rev: number): Playground => ({
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [24.9, 60.2] },
    properties: { name: `Puisto ${id}`, municipality: '091', source: 'osm', rev },
  });
  const one = playground(1, 2);
  const publish = (...features: Playground[]) => {
    state.master.value = { type: 'FeatureCollection', features, municipalities: {} };
  };

  async function storedEdit(playgroundId: number): Promise<Edit | undefined> {
    const db = await openDatabase();
    const edit = await db.get('edits', playgroundId);
    db.close();
    return edit;
  }

  beforeEach(() => publish(one));

  it('stores a change as the fields that differ, and loads it again', async () => {
    await local.loadLocal();
    await local.changePlayground(1, { ...fieldsOf(one), name: 'Uusi' });

    const edit = { playgroundId: 1, op: 'update', baseRev: 2, patch: { name: 'Uusi' } };
    expect(state.edits.value.get(1)).toMatchObject(edit);
    expect(state.playgroundsById.value.get(1)?.properties.name).toBe('Uusi');
    expect(await storedEdit(1)).toMatchObject(edit);
    await start();
    await local.loadLocal();
    expect(state.edits.value.get(1)).toMatchObject(edit);
  });

  it('discards the edit when a change puts the playground back as published', async () => {
    await local.loadLocal();
    await local.changePlayground(1, { ...fieldsOf(one), name: 'Uusi' });
    await local.changePlayground(1, fieldsOf(one));

    const discarded = { op: 'update', baseRev: 2, patch: {}, deleted: true };
    expect(state.edits.value.get(1)).toMatchObject(discarded);
    expect(await storedEdit(1)).toMatchObject(discarded);
    expect(state.playgroundsById.value.get(1)).toEqual(one);
  });

  it('leaves no tombstone for a playground without an edit', async () => {
    await local.loadLocal();
    await local.changePlayground(1, fieldsOf(one));
    await local.discardEdits([1]);

    expect(state.edits.value.size).toBe(0);
    expect(await storedEdit(1)).toBeUndefined();
  });

  it('keeps an edit discarded when an older backup has it', async () => {
    await local.loadLocal();
    await local.changePlayground(1, { ...fieldsOf(one), name: 'Uusi' });
    const older = state.edits.value.get(1) as Edit;
    await local.discardEdits([1]);

    await local.importBackup({ visits: [], edits: [older] });

    expect(await storedEdit(1)).toMatchObject({ deleted: true });
    expect(state.playgroundsById.value.get(1)?.properties.name).toBe('Puisto 1');
  });

  it('discards an edit when a backup has its tombstone', async () => {
    await local.loadLocal();
    await local.changePlayground(1, { ...fieldsOf(one), name: 'Uusi' });
    const removed = editTombstone(1, 2, '2100-01-01T00:00:00.000Z');

    await local.importBackup({ visits: [], edits: [removed] });

    expect(await storedEdit(1)).toEqual(removed);
    expect(state.playgroundsById.value.get(1)?.properties.name).toBe('Puisto 1');
    // A later change here still replaces it, though its time is ahead of this clock.
    await local.changePlayground(1, { ...fieldsOf(one), name: 'Uudempi' });
    expect(state.playgroundsById.value.get(1)?.properties.name).toBe('Uudempi');
    await local.discardEdits([1]);
    expect(state.playgroundsById.value.get(1)?.properties.name).toBe('Puisto 1');
  });

  it('adds a playground, and deleting it discards it', async () => {
    await local.loadLocal();
    const id = local.addPlayground({ coordinates: [24.95, 60.25], name: 'Uusi' });

    expect(id).toBeGreaterThanOrEqual(FIRST_ADDED_ID);
    expect(state.playgroundsById.value.get(id)?.properties).toMatchObject({
      name: 'Uusi',
      source: 'manual',
    });
    await vi.waitFor(async () => expect(await storedEdit(id)).toMatchObject({ op: 'add' }));

    await local.deletePlayground(id);
    expect(state.playgroundsById.value.has(id)).toBe(false);
    expect(await storedEdit(id)).toMatchObject({ op: 'update', baseRev: 0, deleted: true });
    // The published playgrounds never have it, and the tombstone stays.
    await local.dropSettledEdits();
    expect(await storedEdit(id)).toMatchObject({ deleted: true });
  });

  it('deletes a published playground with a delete edit', async () => {
    await local.loadLocal();
    await local.deletePlayground(1);

    expect(state.playgroundsById.value.has(1)).toBe(false);
    expect(await storedEdit(1)).toMatchObject({ op: 'delete', baseRev: 2, patch: {} });
  });

  it('drops the edits the published playgrounds have caught up with, once they have loaded', async () => {
    const two = playground(2, 1);
    const edits: Edit[] = [
      // Merged: the playground has a newer rev.
      { playgroundId: 1, op: 'update', baseRev: 1, patch: { name: 'A' }, updatedAt: T1 },
      // Pending.
      { playgroundId: 2, op: 'update', baseRev: 1, patch: { name: 'B' }, updatedAt: T1 },
      // Merged: published.
      {
        playgroundId: FIRST_ADDED_ID,
        op: 'add',
        baseRev: 0,
        patch: { geometry: { type: 'Point', coordinates: [24.9, 60.2] } },
        updatedAt: T1,
      },
      // Merged: gone.
      { playgroundId: 5, op: 'delete', baseRev: 1, patch: {}, updatedAt: T1 },
    ];
    const db = await openDatabase();
    for (const edit of edits) await db.put('edits', edit);
    db.close();
    state.master.value = undefined;
    await local.loadLocal();

    // Until the playgrounds load, nothing can be told.
    expect(local.dropSettledEdits()).toBeUndefined();
    expect(state.edits.value.size).toBe(4);

    publish(one, two, { ...playground(FIRST_ADDED_ID, 1) });
    await local.dropSettledEdits();
    expect([...state.edits.value.keys()]).toEqual([2]);
    await start();
    await local.loadLocal();
    expect([...state.edits.value.keys()]).toEqual([2]);
  });

  it('imports edits, keeping the newer copy of each', async () => {
    const own: Edit = { playgroundId: 1, op: 'delete', baseRev: 2, patch: {}, updatedAt: T2 };
    const db = await openDatabase();
    await db.put('edits', own);
    db.close();
    await local.loadLocal();
    const added: Edit = {
      playgroundId: FIRST_ADDED_ID,
      op: 'add',
      baseRev: 0,
      patch: { geometry: { type: 'Point', coordinates: [24.9, 60.2] } },
      updatedAt: T1,
    };

    await local.importBackup({
      visits: [],
      edits: [{ ...own, op: 'update', patch: { name: 'Vanha' }, updatedAt: T1 }, added],
    });

    expect(await storedEdit(1)).toEqual(own);
    expect(await storedEdit(FIRST_ADDED_ID)).toEqual(added);
    expect(state.edits.value.get(1)).toEqual(own);
    expect(state.edits.value.get(FIRST_ADDED_ID)).toEqual(added);
  });

  it('tells other tabs of a change, and takes theirs', async () => {
    await local.loadLocal();
    const otherTab = new BroadcastChannel('playgrounder-edits');
    const heard: unknown[] = [];
    otherTab.addEventListener('message', (event) => heard.push(event.data));

    await local.changePlayground(1, { ...fieldsOf(one), name: 'Uusi' });
    await vi.waitFor(() =>
      expect(heard).toEqual([{ playgroundId: 1, edit: expect.objectContaining({ op: 'update' }) }]),
    );

    otherTab.postMessage({ playgroundId: 1 });
    await vi.waitFor(() => expect(state.edits.value.size).toBe(0));
  });
});
