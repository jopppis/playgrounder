// The browser database. docs/data.md describes it.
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
import type { MapApp } from '../details/map-links';
import type { View } from '../hash';
import type { Lang } from '../i18n';
import type { Base } from '../map/style';
import type { Filters } from '../sidebar/filters';
import type { Edit } from './edits';
import type { Visit } from './visits';

export const DB_NAME = 'playgrounder';

/** Sync between browsers, once the user has turned it on (src/store/sync.ts). */
export interface SyncOn {
  /** The sync code, as readCode in src/store/sync-code.ts gives it. */
  code: string;
  /** When this browser last had an answer from the server, as an ISO 8601 time in UTC. */
  syncedAt?: string;
  /** The copy this browser last read or wrote. Everything in it is in this browser too. */
  copy?: KnownCopy;
}

export interface KnownCopy {
  etag: string;
  /** When a browser wrote it, as an ISO 8601 time in UTC. */
  writtenAt: string;
  /** The hash of this browser's visits and edits when they matched the copy. '' if they didn't. */
  digest: string;
  /** How many visits this browser had then, tombstones included. */
  visits: number;
}

/** Sync stopped because the copy was gone: another browser deleted it, or it expired. */
export interface SyncGone {
  gone: true;
}

/** The settings store holds one record per key. */
export interface Settings {
  base?: Base;
  /** The last map view, for a start without a view in the URL. */
  view?: View;
  /** The filters on the map. readFilters drops what this version doesn't know. */
  filters?: Filters;
  /** When the user last exported a backup. */
  lastBackupAt?: string;
  /** The UI language the user chose. Without it, the browser's language. */
  language?: Lang;
  /** Whether the user hid the hint to add the app to the Home Screen of an iPhone or iPad. */
  installHintHidden?: boolean;
  /**
   * The time of the last backup when the user closed the reminder to make one, '' before the
   * first. Once another backup is made, the reminder shows again when the next one is due. A
   * badge on Omat tiedot shows either way.
   */
  backupReminderClosedAt?: string;
  /** Whether the user left the panel or the sheet open. False once closed: it then starts closed. */
  sidebarOpen?: boolean;
  /** Left out while sync is off. */
  sync?: SyncOn | SyncGone;
  /** The map app the user chose. Another device may not list it. */
  mapApp?: MapApp;
}

export interface Schema extends DBSchema {
  visits: { key: number; value: Visit };
  edits: { key: number; value: Edit };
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
    // @ts-expect-error The types describe the newest version, where version 2 replaced this store.
    db.createObjectStore('edits', { keyPath: 'id' }).createIndex('playgroundId', 'playgroundId');
    db.createObjectStore('settings');
  },
  // Version 2: one edit per playground. Nothing stored edits in version 1.
  (db) => {
    db.deleteObjectStore('edits');
    db.createObjectStore('edits', { keyPath: 'playgroundId' });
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
