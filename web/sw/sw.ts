// The service worker (plan step 24). The app opens offline, with the playgrounds it last had.
//
// - The page and /data/manifest.json come from the network while it answers, so an online
//   visitor always gets the newest version. Offline they come from the cache.
// - The build's assets and the playground file have a hash in their names, so a cached copy
//   is always the right one. They come from the cache first.
// - Everything else, such as the base map, is left to the browser's HTTP cache. The base map's
//   tiles are read in byte ranges, which the Cache API can't store.
//
// vite.config.ts builds this file as /sw.js and writes the build's asset paths into it.

/** The paths of the build's assets, such as /assets/index-1a2b3c.js. */
declare const __ASSETS__: string[];

const sw = self as unknown as ServiceWorkerGlobalScope;

// Each cache holds one copy per path. A lookup ignores the Vary header, which would tell a
// script the page fetched with an Origin header from the same script stored without one.

/** The page and the build's assets. */
const APP = 'app';
/** The manifest and the playground file it names. */
const DATA = 'data';

const PAGE = '/';
const MANIFEST = '/data/manifest.json';
const PLAYGROUNDS = /^\/data\/playgrounds\.[^/]+\.json$/;
const ASSETS: readonly string[] = __ASSETS__;

sw.addEventListener('install', (event) => {
  event.waitUntil(install());
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(activate());
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== sw.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, APP, PAGE));
  } else if (url.pathname === MANIFEST) {
    event.respondWith(networkFirst(request, DATA, MANIFEST));
  } else if (ASSETS.includes(url.pathname)) {
    event.respondWith(cacheFirst(request, APP));
  } else if (PLAYGROUNDS.test(url.pathname)) {
    event.respondWith(cacheFirst(request, DATA, PLAYGROUNDS));
  }
});

/** Stores the app and its data. The new version takes over at once, without a reload. */
async function install(): Promise<void> {
  const cache = await caches.open(APP);
  // A stored asset is the same file, because its name has a hash of its content.
  const stored = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
  await cache.addAll(ASSETS.filter((path) => !stored.has(path)));
  await cache.add(new Request(PAGE, { cache: 'no-cache' }));
  // The page fetched the data before this worker ran. Without it the app still opens.
  await storeData().catch(() => undefined);
  await sw.skipWaiting();
}

/** Drops the assets of earlier builds. A page of one still open gets them from the network. */
async function activate(): Promise<void> {
  const cache = await caches.open(APP);
  const keep = new Set([PAGE, ...ASSETS]);
  for (const request of await cache.keys()) {
    if (!keep.has(new URL(request.url).pathname)) await cache.delete(request);
  }
  await sw.clients.claim();
}

/** The manifest and the playground file it names. */
async function storeData(): Promise<void> {
  const response = await networkFirst(new Request(MANIFEST, { cache: 'no-cache' }), DATA, MANIFEST);
  const manifest = (await response.json()) as { playgrounds?: { url?: string } };
  const url = manifest.playgrounds?.url;
  if (url) await cacheFirst(new Request(url), DATA, PLAYGROUNDS);
}

/** From the network, which also updates the cache, and from the cache when that fails. */
async function networkFirst(request: Request, cacheName: string, key: string): Promise<Response> {
  try {
    const response = await fetch(request);
    if (response.ok) await (await caches.open(cacheName)).put(key, response.clone());
    return response;
  } catch (error) {
    const cached = await caches.match(key, { cacheName, ignoreVary: true });
    if (cached) return cached;
    throw error;
  }
}

/** From the cache, or from the network into the cache. A new file replaces the ones `replaces` matches. */
async function cacheFirst(
  request: Request,
  cacheName: string,
  replaces?: RegExp,
): Promise<Response> {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    if (replaces) {
      for (const old of await cache.keys()) {
        if (replaces.test(new URL(old.url).pathname)) await cache.delete(old);
      }
    }
    await cache.put(request, response.clone());
  }
  return response;
}
