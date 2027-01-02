// The sync server: a standalone Bunny Edge Script at https://sync.leikkipuistokartta.fi that
// stores one encrypted copy of a user's data per sync code. docs/sync-plan.md has the design.
//
// It sees a token, which names the copy, and bytes it can't read. The code and the key stay in
// the user's browsers.
//
// This one file is the whole script. It imports nothing but the runtime's own process module,
// so it needs no build and loads no code from other hosts. Bunny's SDK would only call
// Bunny.v1.serve, as the end of this file does. Every version of the app in use calls it, so
// what /v1/ answers must not change: a change that would break it adds /v2/ beside it.

import process from 'node:process';

/** Part of Bunny's runtime. Undefined elsewhere, such as in the tests. */
declare const Bunny:
  | { v1: { serve(handler: (request: Request) => Promise<Response>): void } }
  | undefined;

const PATH = '/v1/copy';
/** The site, staging and the dev server. */
const ORIGINS: readonly string[] = [
  'https://leikkipuistokartta.fi',
  'https://next.leikkipuistokartta.fi',
  'http://localhost:5173',
];
/** 32 bytes in base64url. */
const TOKEN = /^Bearer ([A-Za-z0-9_-]{43})$/;
const ETAG = /^(?:W\/)?"([0-9a-f]{64})"$/;

/** The largest copy, 1 MiB. */
export const MAX_BYTES = 1024 * 1024;
/**
 * The most copies in one of the 256 folders. With MAX_BYTES, it caps the store at about 50 GB,
 * whatever anyone sends.
 */
export const MAX_PER_FOLDER = 200;
/**
 * The body of a 404 for a missing copy. The app stops syncing on it, and on no other 404
 * (src/store/sync-server.ts), so it must not change.
 */
const NO_COPY = 'No copy';
/** How long one call to storage may take. */
const STORAGE_TIMEOUT_MS = 15_000;

export interface Options {
  /** The storage zone's address in Bunny's storage API, without a slash at its end. */
  storageUrl: string;
  /** The storage zone's password. */
  storagePassword: string;
  fetch?: typeof fetch;
}

/** An answer other than the one asked for. */
class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The function that answers requests, with this storage zone. */
export function createHandler(options: Options): (request: Request) => Promise<Response> {
  const store = openStore(options);
  return async (request) => {
    const origin = request.headers.get('Origin') ?? '';
    try {
      return withHeaders(await answer(request, origin, store), origin);
    } catch (error) {
      // The log says nothing of whose request it was.
      if (!(error instanceof Refusal)) console.error(error);
      const status = error instanceof Refusal ? error.status : 500;
      const message = error instanceof Refusal ? error.message : 'Internal error';
      return withHeaders(new Response(message, { status }), origin);
    }
  };
}

async function answer(request: Request, origin: string, store: Store): Promise<Response> {
  // What needs no storage is refused before any is called.
  if (new URL(request.url).pathname !== PATH) throw new Refusal(404, 'Not found');
  // Browsers send an Origin with every request to another origin, which the app's all are.
  if (!ORIGINS.includes(origin)) throw new Refusal(403, 'Origin not allowed');
  if (request.method === 'OPTIONS') return preflight();
  if (!['GET', 'PUT', 'DELETE'].includes(request.method)) {
    throw new Refusal(405, 'Method not allowed');
  }
  const token = TOKEN.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (token === undefined) throw new Refusal(401, 'Malformed token');
  // The hash of the token's text. Storage never holds the token, so its file names can't be
  // used to call this API.
  const name = await sha256(new TextEncoder().encode(token));
  if (request.method === 'GET') return getCopy(request, name, store);
  if (request.method === 'PUT') return putCopy(request, name, store);
  return deleteCopy(name, store);
}

function preflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Methods': 'GET, PUT, DELETE',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match, If-None-Match',
      // Two hours, the longest Chromium keeps one.
      'Access-Control-Max-Age': '7200',
    },
  });
}

async function getCopy(request: Request, name: string, store: Store): Promise<Response> {
  const copy = await store.read(name);
  if (!copy) throw new Refusal(404, NO_COPY);
  const etag = await sha256(copy);
  const headers = { ETag: `"${etag}"` };
  if (readEtag(request.headers.get('If-None-Match')) === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(copy, {
    headers: { ...headers, 'Content-Type': 'application/octet-stream' },
  });
}

/**
 * Creates a copy, with `If-None-Match: *`, or replaces the one with the ETag in If-Match. The
 * storage API has no conditional writes, so two requests that both read the same copy before
 * either writes can lose one. That browser still has its data, and writes it at its next sync.
 */
async function putCopy(request: Request, name: string, store: Store): Promise<Response> {
  const ifMatch = request.headers.get('If-Match');
  const ifNoneMatch = request.headers.get('If-None-Match');
  const replaces = readEtag(ifMatch);
  const creates = ifMatch === null && ifNoneMatch === '*';
  if (!creates && (replaces === undefined || ifNoneMatch !== null)) {
    throw new Refusal(428, 'Needs If-Match with an ETag, or If-None-Match: *');
  }
  // Before the stored copy, so that as little time as possible passes between reading that
  // and writing.
  const body = await readBody(request);
  const etag = await sha256(body);

  const current = await store.read(name);
  if (creates) {
    if (current) throw new Refusal(412, 'A copy exists');
    if ((await store.count(name)) >= MAX_PER_FOLDER) throw new Refusal(507, 'The store is full');
  } else if (!current || (await sha256(current)) !== replaces) {
    throw new Refusal(412, 'The copy has changed');
  }
  await store.write(name, body, etag);
  return new Response(null, { status: creates ? 201 : 200, headers: { ETag: `"${etag}"` } });
}

async function deleteCopy(name: string, store: Store): Promise<Response> {
  if (!(await store.remove(name))) throw new Refusal(404, NO_COPY);
  return new Response(null, { status: 204 });
}

/** The request's body, refused as soon as it is known to be over MAX_BYTES. */
async function readBody(request: Request): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new Refusal(413, 'Over 1 MiB');
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Content-Length may be missing.
  const reader = request.body?.getReader();
  for (;;) {
    const read = await reader?.read();
    if (!read || read.done) break;
    size += read.value.length;
    if (size > MAX_BYTES) {
      await reader?.cancel();
      throw tooLarge();
    }
    chunks.push(read.value);
  }
  if (size === 0) throw new Refusal(400, 'Empty body');
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.length;
  }
  return body;
}

/** The hash in an ETag header, or undefined. A CDN may have marked the ETag weak. */
function readEtag(header: string | null): string | undefined {
  return ETAG.exec(header ?? '')?.[1];
}

/** SHA-256 in lower-case hex. */
async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The response with the headers every answer has. */
function withHeaders(response: Response, origin: string): Response {
  const { headers } = response;
  // Every copy has the same address, so a cache would give one user's to another.
  headers.set('Cache-Control', 'no-store');
  headers.set('Vary', 'Origin');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (ORIGINS.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Expose-Headers', 'ETag');
  }
  return response;
}

type Store = ReturnType<typeof openStore>;

/** The copies in the storage zone. A copy's file is in a folder of its name's first two digits. */
function openStore(options: Options) {
  const { storageUrl, storagePassword } = options;
  const folder = (name: string) => `${storageUrl}/${name.slice(0, 2)}/`;
  const file = (name: string) => `${folder(name)}${name}`;

  /** One call to the storage API. Undefined for a 404, and a Refusal for any other failure. */
  async function call(url: string, init: RequestInit = {}): Promise<Response | undefined> {
    let response: Response;
    try {
      response = await (options.fetch ?? fetch)(url, {
        ...init,
        headers: { ...init.headers, AccessKey: storagePassword },
        // Following one could send the password to another host.
        redirect: 'manual',
        signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
      });
    } catch (error) {
      console.error(`storage ${init.method ?? 'GET'}: ${(error as Error).name}`);
      throw new Refusal(502, 'Storage failed');
    }
    if (response.ok) return response;
    await response.body?.cancel();
    if (response.status === 404) return undefined;
    console.error(`storage ${init.method ?? 'GET'}: HTTP ${response.status}`);
    throw new Refusal(502, 'Storage failed');
  }

  return {
    async read(name: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
      const response = await call(file(name));
      return response && new Uint8Array(await response.arrayBuffer());
    },

    /** How many copies the folder of this name holds. */
    async count(name: string): Promise<number> {
      const response = await call(folder(name), { headers: { Accept: 'application/json' } });
      if (!response) return 0;
      const list: unknown = await response.json();
      // Without a count, there would be no cap.
      if (!Array.isArray(list)) throw new Refusal(502, 'Storage failed');
      return list.length;
    },

    async write(name: string, body: Uint8Array<ArrayBuffer>, hash: string): Promise<void> {
      const response = await call(file(name), {
        method: 'PUT',
        body,
        // Storage refuses the file if the bytes it received don't match.
        headers: { 'Content-Type': 'application/octet-stream', Checksum: hash.toUpperCase() },
      });
      if (!response) throw new Refusal(502, 'Storage failed');
    },

    /** Deletes a copy. False when there was none. */
    async remove(name: string): Promise<boolean> {
      return (await call(file(name), { method: 'DELETE' })) !== undefined;
    },
  };
}

/** A variable or secret of the script. pg sync-deploy sets them. */
function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

if (typeof Bunny !== 'undefined') {
  Bunny.v1.serve(
    createHandler({
      storageUrl: setting('STORAGE_URL'),
      storagePassword: setting('STORAGE_PASSWORD'),
    }),
  );
}
