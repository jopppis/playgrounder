// The app's sync (src/store/sync.ts) against the real script, sync.ts, on a fake storage zone.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Playground } from '../src/data';
import { type Backup, type Imported, makeBackup } from '../src/store/backup';
import type { SyncOn } from '../src/store/db';
import type { Edit } from '../src/store/edits';
import { deriveSecrets } from '../src/store/sync-code';
import { makeCopy, readCopy } from '../src/store/sync-copy';
import { tombstone, type Visit } from '../src/store/visits';
import { createHandler } from './sync';

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-02-01T09:00:00.000Z';
const T3 = '2026-03-01T09:00:00.000Z';
const DAY_MS = 86_400_000;

/** The one file in the fake storage zone. The tests use one code at a time. */
let file: Uint8Array | undefined;
/** The requests to the script and their answers, such as "GET 304". */
let requests: string[];
/** Runs before the script gets a request, and may answer in its place. */
let before: ((method: string) => Promise<Response | undefined> | Response | undefined) | undefined;
/** Runs when the script has answered. */
let after: ((method: string) => Promise<void>) | undefined;

const handler = createHandler({
  storageUrl: 'https://storage.test/zone',
  storagePassword: 'x',
  fetch: async (url, init) => {
    if (String(url).endsWith('/')) return Response.json([]);
    if (init?.method === 'PUT') file = (init.body as Uint8Array).slice();
    else if (!file) return new Response(null, { status: 404 });
    else if (init?.method === 'DELETE') file = undefined;
    return new Response(file?.slice());
  },
});

const server: typeof fetch = async (input, init) => {
  const method = init?.method ?? 'GET';
  const headers = { ...init?.headers, Origin: 'https://leikkipuistokartta.fi' };
  const answer =
    (await before?.(method)) ??
    (await handler(new Request(String(input), { method, headers, body: init?.body })));
  requests.push(`${method} ${answer.status}`);
  await after?.(method);
  return answer;
};

interface Browser {
  indexedDB: IDBFactory;
  local: typeof import('../src/store/local');
  sync: typeof import('../src/store/sync');
  state: typeof import('../src/state');
}

const channels: BroadcastChannel[] = [];

/** Opens the app in a browser, or a new tab of it. */
async function open(tab?: Browser): Promise<Browser> {
  const indexedDB = tab?.indexedDB ?? new IDBFactory();
  vi.stubGlobal('indexedDB', indexedDB);
  // Other browsers don't hear this one's tabs, and each test closes its channels.
  const id = names.get(indexedDB) ?? names.set(indexedDB, `${names.size}`).get(indexedDB);
  vi.stubGlobal(
    'BroadcastChannel',
    class extends RealChannel {
      constructor(name: string) {
        super(`${id} ${name}`);
        channels.push(this);
      }
    },
  );
  vi.resetModules();
  const state = await import('../src/state');
  const local = await import('../src/store/local');
  const sync = await import('../src/store/sync');
  await local.loadLocal();
  return { indexedDB, local, sync, state };
}
const RealChannel = BroadcastChannel;
const names = new Map<IDBFactory, string>();

beforeEach(() => {
  file = undefined;
  requests = [];
  before = undefined;
  after = undefined;
  vi.stubGlobal('fetch', server);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  for (const channel of channels.splice(0)) channel.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const visit = (playgroundId: number, updatedAt: string, more: Partial<Visit> = {}): Visit => ({
  playgroundId,
  dates: ['2026-01-01'],
  updatedAt,
  ...more,
});
const edit = (playgroundId: number, updatedAt: string, name = 'Uusi'): Edit => ({
  playgroundId,
  op: 'update',
  baseRev: 1,
  patch: { name },
  updatedAt,
});

const setting = (browser: Browser) => browser.state.sync.value as SyncOn;
const visited = (browser: Browser) => [...browser.state.visitedIds.value].sort((a, b) => a - b);
const add = (browser: Browser, ...visits: Visit[]) =>
  browser.local.importBackup({ visits, edits: [] });

/** What is in the synced copy. */
async function copy(browser: Browser): Promise<Imported> {
  if (!file) throw new Error('no copy');
  const read = await readCopy((await deriveSecrets(setting(browser).code)).key, file.slice());
  if (typeof read === 'string') throw new Error(read);
  return read;
}
const copied = async (browser: Browser) => (await copy(browser)).visits.map((v) => v.playgroundId);

/** Writes the copy as another browser would. */
async function write(code: string, backup: Backup): Promise<void> {
  const made = await makeCopy((await deriveSecrets(code)).key, backup);
  if (made === 'too-large') throw new Error(made);
  file = made;
}

async function join(browser: Browser, code: string): Promise<void> {
  const preview = await browser.sync.previewJoin(code);
  if (typeof preview === 'string') throw new Error(preview);
  await browser.sync.joinSync(preview);
}

/** Two browsers that sync, with visits 1 and 2. */
async function pair(): Promise<[Browser, Browser]> {
  const a = await open();
  await add(a, visit(1, T1));
  await a.sync.turnOnSync();
  const b = await open();
  await add(b, visit(2, T1));
  await join(b, setting(a).code);
  await a.sync.syncNow();
  requests = [];
  return [a, b];
}

describe('while off', () => {
  it('sends nothing', async () => {
    const a = await open();
    await add(a, visit(1, T1));
    await a.sync.syncNow();
    expect(requests).toEqual([]);
  });
});

describe('turning on', () => {
  it('writes a copy of this browser’s data', async () => {
    const a = await open();
    await add(a, visit(1, T1), tombstone(2, T1));
    expect(await a.sync.turnOnSync()).toBeUndefined();
    expect(requests).toEqual(['PUT 201']);
    expect((await copy(a)).visits).toEqual([visit(1, T1), tombstone(2, T1)]);
    expect(setting(a)).toMatchObject({ syncedAt: expect.any(String), copy: { visits: 2 } });
    // Nothing has changed since.
    await a.sync.syncNow();
    expect(requests).toEqual(['PUT 201', 'GET 304']);
  });

  it('stays off when the server can’t take the copy', async () => {
    const a = await open();
    before = () => new Response(null, { status: 507 });
    expect(await a.sync.turnOnSync()).toBe('full');
    before = () => new Response(null, { status: 429 });
    expect(await a.sync.turnOnSync()).toBe('failed');
    before = () => Promise.reject(new TypeError('offline'));
    expect(await a.sync.turnOnSync()).toBe('failed');
    expect(a.state.sync.value).toBeUndefined();
  });
});

describe('joining', () => {
  it('shows the copy first, then combines it with this browser’s data', async () => {
    const a = await open();
    await add(a, visit(1, T1));
    await a.sync.turnOnSync();
    const b = await open();
    await add(b, visit(2, T1));

    const preview = await b.sync.previewJoin(` ${setting(a).code.toLowerCase()} `);
    expect(preview).toMatchObject({ code: setting(a).code, copy: { visits: [visit(1, T1)] } });
    expect(b.state.sync.value).toBeUndefined();
    expect(visited(b)).toEqual([2]);

    requests = [];
    await b.sync.joinSync(preview as Exclude<typeof preview, string>);
    expect(requests).toEqual(['GET 200', 'PUT 200']);
    expect(visited(b)).toEqual([1, 2]);
    expect(await copied(b)).toEqual([1, 2]);
    await a.sync.syncNow();
    expect(visited(a)).toEqual([1, 2]);
  });

  it('refuses a text that isn’t a code, and a code without a copy', async () => {
    const a = await open();
    expect(await a.sync.previewJoin('hello')).toBe('no-code');
    expect(requests).toEqual([]);
    expect(await a.sync.previewJoin('00000-00000-00000-00000-000000')).toBe('none');
  });

  it('can’t join with a copy it can’t read', async () => {
    const a = await open();
    await a.sync.turnOnSync();
    (file as Uint8Array)[20] = ((file as Uint8Array)[20] as number) ^ 1;
    const b = await open();
    expect(await b.sync.previewJoin(setting(a).code)).toBe('invalid');
  });
});

describe('syncing', () => {
  it('asks for the copy and writes nothing when neither side has changed', async () => {
    const [a, b] = await pair();
    await a.sync.syncNow();
    await b.sync.syncNow();
    await a.sync.syncNow('changes');
    expect(requests).toEqual(['GET 304', 'GET 304']);
  });

  it('carries visits, removals, edits and discarded edits both ways', async () => {
    const [a, b] = await pair();
    await a.local.removeVisit(1);
    await a.local.importBackup({ visits: [], edits: [edit(7, T1), edit(8, T1)] });
    await a.sync.syncNow();
    // With its changes written over the copy it knew, A is up to date without reading it.
    expect(requests).toEqual(['PUT 200']);

    await b.sync.syncNow();
    expect(visited(b)).toEqual([2]);
    expect([...b.state.edits.value.keys()]).toEqual([7, 8]);
    await b.local.discardEdits([7]);
    await b.local.setRating(2, 5);
    await b.sync.syncNow();
    await a.sync.syncNow();
    expect(a.state.edits.value.get(7)).toMatchObject({ deleted: true });
    expect(a.state.visits.value.get(2)).toMatchObject({ rating: 5 });
    expect(a.state.visits.value).toEqual(b.state.visits.value);
    expect(a.state.edits.value).toEqual(b.state.edits.value);
  });

  it('sends old visits from an imported backup, though nothing in them is recent', async () => {
    const [a, b] = await pair();
    await add(a, visit(3, '2020-01-01T00:00:00.000Z'));
    await a.sync.syncNow('changes');
    await b.sync.syncNow();
    expect(visited(b)).toEqual([1, 2, 3]);
  });

  it('keeps the newer of two changes to one playground', async () => {
    const [a, b] = await pair();
    await add(a, visit(1, T2, { rating: 2 }));
    await add(b, visit(1, T3, { rating: 3 }));
    await b.sync.syncNow();
    await a.sync.syncNow();
    expect(a.state.visits.value.get(1)?.rating).toBe(3);
    expect((await copy(a)).visits[0]?.rating).toBe(3);
  });

  it('merges what another browser wrote meanwhile, and loses neither change', async () => {
    const [a, b] = await pair();
    const { code } = setting(a);
    await add(a, visit(3, T2));
    let others = 10;
    before = async (method) => {
      if (method !== 'PUT' || others >= 12) return undefined;
      const now = (await copy(a)).visits;
      await write(code, makeBackup([...now, visit(others++, T2)], [], T2));
      return undefined;
    };
    await a.sync.syncNow();
    expect(requests).toEqual(['PUT 412', 'GET 200', 'PUT 412', 'GET 200', 'PUT 200']);
    expect(await copied(a)).toEqual([1, 2, 3, 10, 11]);
    await b.sync.syncNow();
    expect(visited(b)).toEqual([1, 2, 3, 10, 11]);
  });

  it('gives up for now when others keep writing, and sends the change later', async () => {
    const [a] = await pair();
    const { code } = setting(a);
    await add(a, visit(3, T2));
    let count = 0;
    before = async (method) => {
      if (method === 'PUT') {
        count += 1;
        await write(code, makeBackup([visit(1, T1), visit(2, T1)], [], T2));
      }
      return undefined;
    };
    await a.sync.syncNow();
    expect(count).toBe(4);
    expect(a.sync.syncProblem.value).toBe('failed');
    before = undefined;
    await a.sync.syncNow();
    expect(a.sync.syncProblem.value).toBeUndefined();
    expect(await copied(a)).toEqual([1, 2, 3]);
  });

  it('carries on after an answer that never arrived', async () => {
    const [a, b] = await pair();
    await add(a, visit(3, T2));
    after = (method) => (method === 'PUT' ? Promise.reject(new TypeError()) : Promise.resolve());
    await a.sync.syncNow();
    expect(a.sync.syncProblem.value).toBe('failed');
    after = undefined;
    await a.sync.syncNow();
    // The server had taken it.
    expect(requests).toEqual(['PUT 200', 'PUT 412', 'GET 200']);
    expect(a.sync.syncProblem.value).toBeUndefined();
    await b.sync.syncNow();
    expect(visited(b)).toEqual([1, 2, 3]);
  });

  it('writes a copy again when it is 30 days old', async () => {
    const [a] = await pair();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 29 * DAY_MS });
    await a.sync.syncNow();
    vi.setSystemTime(Date.now() + 2 * DAY_MS);
    await a.sync.syncNow();
    await a.sync.syncNow();
    expect(requests).toEqual(['GET 304', 'PUT 200', 'GET 304']);
    expect(Date.parse((await copy(a)).exportedAt)).toBe(Date.now());
  });

  it('leaves out edits the published playgrounds have caught up with', async () => {
    const [a, b] = await pair();
    await a.local.importBackup({ visits: [], edits: [edit(7, T1), edit(8, T1)] });
    await a.sync.syncNow();
    const published = (id: number, rev: number): Playground => ({
      type: 'Feature',
      id,
      geometry: { type: 'Point', coordinates: [24.9, 60.2] },
      properties: { municipality: '091', source: 'osm', rev },
    });
    b.state.master.value = {
      type: 'FeatureCollection',
      features: [published(7, 2), published(8, 1)],
      municipalities: {},
    };
    requests = [];
    await b.sync.syncNow();
    expect([...b.state.edits.value.keys()]).toEqual([8]);
    // B writes no copy without it, or it and A, whose playgrounds are older, would take turns.
    expect(requests).toEqual(['GET 200']);
  });

  it('runs once more when asked during a sync', async () => {
    const [a] = await pair();
    await Promise.all([a.sync.syncNow(), a.sync.syncNow(), a.sync.syncNow('changes')]);
    expect(requests).toEqual(['GET 304', 'GET 304']);
  });

  it('keeps the tabs of a browser the same', async () => {
    const [a, b] = await pair();
    const tab = await open(a);
    await add(b, visit(3, T2));
    await b.sync.syncNow();
    requests = [];
    await Promise.all([a.sync.syncNow(), tab.sync.syncNow()]);
    // The second finds that the first has read the copy.
    expect(requests).toEqual(['GET 200', 'GET 304']);
    await vi.waitFor(() => expect(visited(tab)).toEqual([1, 2, 3]));
    await vi.waitFor(() => expect(visited(a)).toEqual([1, 2, 3]));
  });
});

describe('a bad answer', () => {
  const html = () =>
    new Response('<html>', {
      headers: { 'Content-Type': 'text/html', ETag: `"${'a'.repeat(64)}"` },
    });
  it.each([
    ['a web page', html],
    ['a 404 that isn’t the script’s', () => new Response('Not found', { status: 404 })],
    ['a block', () => new Response(null, { status: 403 })],
    ['too many requests', () => new Response(null, { status: 429 })],
    ['failed storage', () => new Response('Storage failed', { status: 502 })],
    ['no connection', () => Promise.reject(new TypeError('offline'))],
  ])('such as %s changes nothing, and the next sync works', async (_, answer) => {
    const [a] = await pair();
    await add(a, visit(3, T2));
    const was = setting(a);
    // First to the write, then to a read.
    before = answer;
    await a.sync.syncNow();
    expect(a.sync.syncProblem.value).toBe('failed');
    before = (method) => (method === 'GET' ? answer() : new Response(null, { status: 412 }));
    await a.sync.syncNow();
    expect(a.sync.syncProblem.value).toBe('failed');
    expect(setting(a)).toEqual(was);
    expect(visited(a)).toEqual([1, 2, 3]);

    before = undefined;
    await a.sync.syncNow();
    expect(a.sync.syncProblem.value).toBeUndefined();
    expect(await copied(a)).toEqual([1, 2, 3]);
  });
});

describe('a copy that can’t be read', () => {
  it.each(['newer', 'invalid'] as const)('because it is %s is left alone', async (problem) => {
    const [a] = await pair();
    const backup = makeBackup([visit(9, T3)], [], T3);
    await write(setting(a).code, problem === 'newer' ? { ...backup, version: 2 } : backup);
    if (problem === 'invalid') (file as Uint8Array)[20] = 0;
    if (problem === 'invalid') (file as Uint8Array)[21] = 0;
    const there = (file as Uint8Array).slice();
    await add(a, visit(3, T2));

    await a.sync.syncNow();
    expect(a.sync.syncProblem.value).toBe(problem);
    requests = [];
    await a.sync.syncNow();
    expect(requests).toEqual([]);
    expect(a.sync.syncProblem.value).toBe(problem);
    expect(file).toEqual(there);
    expect(visited(a)).toEqual([1, 2, 3]);

    // A reload tries again.
    const reloaded = await open(a);
    await reloaded.sync.syncNow();
    expect(reloaded.sync.syncProblem.value).toBe(problem);
    expect(file).toEqual(there);
  });
});

describe('turning off', () => {
  it('stops this browser and leaves the data and the copy', async () => {
    const [a, b] = await pair();
    await a.sync.stopSync();
    await a.sync.syncNow();
    expect(a.state.sync.value).toBeUndefined();
    expect(visited(a)).toEqual([1, 2]);
    expect(requests).toEqual([]);
    await b.sync.syncNow();
    expect(requests).toEqual(['GET 304']);
  });

  it('during a write stays off', async () => {
    const [a] = await pair();
    await add(a, visit(3, T2));
    after = async () => {
      await a.sync.stopSync();
    };
    await a.sync.syncNow();
    expect(requests).toEqual(['PUT 200']);
    expect(a.state.sync.value).toBeUndefined();
    expect((await open(a)).state.sync.value).toBeUndefined();
  });

  it('deletes the copy, which stops the others with their data kept', async () => {
    const [a, b] = await pair();
    expect(await a.sync.deleteSynced()).toBeUndefined();
    expect(file).toBeUndefined();
    expect(a.state.sync.value).toBeUndefined();

    // Even with a change to send, B doesn't make the copy again.
    await add(b, visit(3, T2));
    await b.sync.syncNow();
    expect(file).toBeUndefined();
    expect(b.state.sync.value).toEqual({ gone: true });
    expect(visited(b)).toEqual([1, 2, 3]);
    expect((await open(b)).state.sync.value).toEqual({ gone: true });
    // Turning it on again makes a new copy.
    expect(await b.sync.turnOnSync()).toBeUndefined();
    expect(await copied(b)).toEqual([1, 2, 3]);
  });

  it('stays on when the copy couldn’t be deleted', async () => {
    const [a] = await pair();
    before = () => new Response(null, { status: 502 });
    expect(await a.sync.deleteSynced()).toBe('failed');
    expect(setting(a).code).toBeDefined();
  });
});

describe('deleting this browser’s data', () => {
  it('stops sync, so that it doesn’t come back', async () => {
    const [a] = await pair();
    const tab = await open(a);
    await a.local.clearLocal();
    await a.sync.syncNow();
    expect(a.state.sync.value).toBeUndefined();
    await vi.waitFor(() => expect(tab.state.sync.value).toBeUndefined());
    expect((await open(a)).state.sync.value).toBeUndefined();
    expect(requests).toEqual([]);
    expect(file).toBeDefined();
  });

  it.each(['GET', 'PUT'])(
    'during a %s, neither brings it back nor empties the copy',
    async (at) => {
      const [a, b] = await pair();
      await add(b, visit(3, T2));
      await b.sync.syncNow();
      await add(a, visit(4, T2));
      before = async (method) => {
        if (method === at) {
          before = undefined;
          await a.local.clearLocal();
        }
        return undefined;
      };
      await a.sync.syncNow();
      expect(a.state.sync.value).toBeUndefined();
      expect(visited(a)).toEqual([]);
      expect(visited(await open(a))).toEqual([]);
      expect((await copied(b)).slice(0, 3)).toEqual([1, 2, 3]);
    },
  );

  it('by a tab from before sync doesn’t empty the copy', async () => {
    const [a, b] = await pair();
    // It clears the visits and knows nothing of the sync setting.
    const { openDatabase } = await import('../src/store/db');
    vi.stubGlobal('indexedDB', a.indexedDB);
    const db = await openDatabase();
    await db.clear('visits');
    db.close();
    const reloaded = await open(a);
    await reloaded.sync.syncNow();
    expect(await copied(b)).toEqual([1, 2]);
    expect(visited(reloaded)).toEqual([1, 2]);
  });
});

describe('startSyncing', () => {
  /** The page, as far as sync uses it. */
  function page(hostname = 'leikkipuistokartta.fi') {
    const events = new EventTarget();
    const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('location', { hostname });
    vi.stubGlobal('document', document);
    vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
    return {
      online: () => events.dispatchEvent(new Event('online')),
      show: (visibilityState: string) => {
        document.visibilityState = visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
      },
    };
  }
  const settled = (...expected: string[]) =>
    vi.waitFor(() => expect(requests).toEqual(expected), { timeout: 4000 });

  it('syncs at the start, when shown, when online and after a change', async () => {
    const [a] = await pair();
    const { online, show } = page();
    a.sync.startSyncing();
    await settled('GET 304');
    show('hidden');
    show('visible');
    await settled('GET 304', 'GET 304');
    online();
    await settled('GET 304', 'GET 304', 'GET 304');
    requests = [];
    await vi.waitFor(() => expect(a.sync.syncing.value).toBe(false));

    // Two changes close together go in one write, and the merge itself sets off no more.
    await a.local.setRating(1, 4);
    await a.local.setRating(1, 5);
    expect(requests).toEqual([]);
    await settled('PUT 200');
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(requests).toEqual(['PUT 200']);
  }, 15_000);

  it('sends a waiting change at once when the page is hidden', async () => {
    const [a] = await pair();
    const { show } = page();
    const sent = vi.fn(server);
    vi.stubGlobal('fetch', sent);
    a.sync.startSyncing();
    await settled('GET 304');
    await vi.waitFor(() => expect(a.sync.syncing.value).toBe(false));
    await a.local.setRating(1, 4);
    const at = Date.now();
    show('hidden');
    await settled('GET 304', 'PUT 200');
    expect(Date.now() - at).toBeLessThan(1000);
    expect(sent.mock.lastCall?.[1]).toMatchObject({ method: 'PUT', keepalive: true });
  });

  it('does nothing at another address', async () => {
    const [a] = await pair();
    page('playgrounder-production.b-cdn.net');
    a.sync.startSyncing();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toEqual([]);
  });
});
