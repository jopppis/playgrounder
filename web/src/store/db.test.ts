import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, type Migration, openDatabase } from './db';

let count = 0;
const freshName = () => `test-${++count}`;

describe('openDatabase', () => {
  it('creates the newest version with its stores', async () => {
    const db = await openDatabase({ name: freshName() });
    expect(db.version).toBe(2);
    expect([...db.objectStoreNames].sort()).toEqual(['edits', 'settings', 'visits']);
    const edits = db.transaction('edits').store;
    expect(edits.keyPath).toBe('playgroundId');
    expect([...edits.indexNames]).toEqual([]);
    db.close();
  });

  it('keys the edits by playground from version 2, and keeps the visits', async () => {
    const name = freshName();
    const v1 = await openDatabase({ name, migrations: MIGRATIONS.slice(0, 1) });
    const visit = { playgroundId: 7, dates: ['2026-05-01'], updatedAt: '2026-05-01T10:00:00.000Z' };
    await v1.put('visits', visit);
    v1.close();

    const v2 = await openDatabase({ name });
    expect(v2.version).toBe(2);
    expect(v2.transaction('edits').store.keyPath).toBe('playgroundId');
    expect(await v2.get('visits', 7)).toEqual(visit);
    v2.close();
  });

  it('runs only the migrations a database lacks, and keeps its data', async () => {
    const name = freshName();
    const v1 = await openDatabase({ name, migrations: MIGRATIONS.slice(0, 1) });
    const visit = { playgroundId: 7, dates: ['2026-05-01'], updatedAt: '2026-05-01T10:00:00.000Z' };
    await v1.put('visits', visit);
    v1.close();

    const ran: string[] = [];
    const first: Migration = (db, transaction) => {
      ran.push('1');
      MIGRATIONS[0]?.(db, transaction);
    };
    // A later version can read and rewrite records through the upgrade transaction.
    const second: Migration = (_db, transaction) => {
      ran.push('2');
      const visits = transaction.objectStore('visits');
      void visits.get(7).then((v) => v && visits.put({ ...v, note: 'migrated' }));
    };
    const v2 = await openDatabase({ name, migrations: [first, second] });
    expect(ran).toEqual(['2']);
    expect(v2.version).toBe(2);
    expect(await v2.get('visits', 7)).toEqual({ ...visit, note: 'migrated' });
    v2.close();
  });

  it('lets a newer version open in another tab', async () => {
    const name = freshName();
    let blocking = 0;
    const old = await openDatabase({ name, onBlocking: () => blocking++ });
    // This only resolves once the old connection has closed.
    const newer = await openDatabase({ name, migrations: [...MIGRATIONS, () => {}] });
    expect(blocking).toBe(1);
    expect(newer.version).toBe(MIGRATIONS.length + 1);
    await expect(old.get('visits', 1)).rejects.toThrow();
    newer.close();
  });
});
