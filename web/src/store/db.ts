// The browser database (plan decision 5). docs/data.md describes it.
//
// To change the schema, add a migration to the end of MIGRATIONS. Never edit one that has
// shipped: browsers that ran it won't run it again.

import {
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  openDB,
  type StoreNames,
} from 'idb';
import type { View } from '../hash';
import type { Base } from '../map/style';
import type { Filters } from '../sidebar/filters';
import type { Visit } from './visits';

export const DB_NAME = 'playgrounder';

/** A change to the playground data made in the browser. Plan step 23 fills in the details. */
export interface Edit {
  id: string;
  playgroundId: number;
  op: 'add' | 'update' | 'move' | 'delete';
  /** The master rev the edit started from. */
  baseRev: number;
  patch: Record<string, unknown>;
  updatedAt: string;
}

/** The settings store holds one record per key. */
export interface Settings {
  base?: Base;
  /** The last map view, for a start without a view in the URL. */
  view?: View;
  /** The filters on the map. readFilters drops what this version doesn't know. */
  filters?: Filters;
  /** When the user last exported a backup (plan step 22). */
  lastBackupAt?: string;
}

export interface Schema extends DBSchema {
  visits: { key: number; value: Visit };
  edits: { key: string; value: Edit; indexes: { playgroundId: number } };
  settings: { key: keyof Settings; value: Settings[keyof Settings] };
}

export type Database = IDBPDatabase<Schema>;
export type Migration = (
  db: Database,
  transaction: IDBPTransaction<Schema, StoreNames<Schema>[], 'versionchange'>,
) => void;

/** Migration i takes the database from version i to version i + 1. */
export const MIGRATIONS: Migration[] = [
  // Version 1.
  (db) => {
    db.createObjectStore('visits', { keyPath: 'playgroundId' });
    db.createObjectStore('edits', { keyPath: 'id' }).createIndex('playgroundId', 'playgroundId');
    db.createObjectStore('settings');
  },
];

export interface OpenOptions {
  name?: string;
  migrations?: Migration[];
  /** Another tab runs a newer schema and waits for this one to close the database. */
  onBlocking?: () => void;
  /** The browser closed the connection, such as when the user cleared the site's data. */
  onTerminated?: () => void;
}

/** Opens the database, migrating it to the newest version first. */
export function openDatabase(options: OpenOptions = {}): Promise<Database> {
  const { name = DB_NAME, migrations = MIGRATIONS, onBlocking, onTerminated } = options;
  return openDB<Schema>(name, migrations.length, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      for (const migrate of migrations.slice(oldVersion)) migrate(db, transaction);
    },
    blocking(_currentVersion, _blockedVersion, event) {
      (event.target as IDBDatabase).close();
      onBlocking?.();
    },
    terminated: onTerminated,
  });
}
