import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import vectors from '../../fixtures/sync.json';
import { createHandler, MAX_BYTES, MAX_PER_FOLDER } from './sync';

const STORAGE = 'https://storage.test/zone';
const PASSWORD = 'storage-password';
const SITE = 'https://leikkipuistokartta.fi';
const TOKEN = 'A'.repeat(43);
const hex = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const NAME = hex(TOKEN);
const FILE = `/${NAME.slice(0, 2)}/${NAME}`;
const bytes = (text: string) => new TextEncoder().encode(text);
const etag = (text: string) => `"${hex(text)}"`;

/** The storage zone's files, by path. */
let files: Map<string, Uint8Array>;
/** The calls made to storage, such as "GET /ab/". */
let calls: string[];
/** Answers a call in place of the fake storage. */
let intercept: ((method: string, path: string) => Response | undefined) | undefined;
let handler: (request: Request) => Promise<Response>;

/** Bunny's storage API, as far as the script uses it. */
const storage: typeof fetch = async (input, init) => {
  const { method, headers, url } = new Request(input, init);
  const path = url.slice(STORAGE.length);
  calls.push(`${method} ${path}`);
  expect(url.startsWith(`${STORAGE}/`)).toBe(true);
  expect(headers.get('AccessKey')).toBe(PASSWORD);
  const answered = intercept?.(method, path);
  if (answered) return answered;
  if (path.endsWith('/')) {
    const inside = [...files.keys()].filter((file) => file.startsWith(path));
    return Response.json(inside.map((file) => ({ ObjectName: file.slice(path.length) })));
  }
  if (method === 'PUT') {
    const body = init?.body as Uint8Array;
    expect(headers.get('Checksum')).toBe(hex(body).toUpperCase());
    files.set(path, body.slice());
    return new Response(null, { status: 201 });
  }
  const file = files.get(path);
  if (!file) return new Response('{"HttpCode":404}', { status: 404 });
  if (method === 'DELETE') files.delete(path);
  return new Response(method === 'GET' ? file.slice() : null);
};

beforeEach(() => {
  files = new Map();
  calls = [];
  intercept = undefined;
  handler = createHandler({ storageUrl: STORAGE, storagePassword: PASSWORD, fetch: storage });
});

afterEach(() => vi.restoreAllMocks());

/** A request as the app sends it. A header of null is left out. */
function send(
  method: string,
  headers: Record<string, string | null> = {},
  body?: BodyInit,
  path = '/v1/copy',
): Promise<Response> {
  const all = { Origin: SITE, Authorization: `Bearer ${TOKEN}`, ...headers };
  const sent = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null);
  const init = { method, headers: sent, body, duplex: 'half' };
  return handler(new Request(`https://sync.test${path}`, init as RequestInit));
}

const create = (text: string) => send('PUT', { 'If-None-Match': '*' }, bytes(text));

describe('GET', () => {
  it('gives the copy with its ETag', async () => {
    files.set(FILE, bytes('copy'));
    const response = await send('GET');
    expect(response.status).toBe(200);
    expect(response.headers.get('ETag')).toBe(etag('copy'));
    expect(response.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(await response.text()).toBe('copy');
  });

  it.each([etag('copy'), `W/${etag('copy')}`])(
    'answers 304 when the browser has it, by %s',
    async (known) => {
      files.set(FILE, bytes('copy'));
      const response = await send('GET', { 'If-None-Match': known });
      expect(response.status).toBe(304);
      expect(response.headers.get('ETag')).toBe(etag('copy'));
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
      expect(await response.text()).toBe('');
    },
  );

  it('gives the copy when the browser has an older one', async () => {
    files.set(FILE, bytes('copy'));
    expect((await send('GET', { 'If-None-Match': etag('older') })).status).toBe(200);
  });

  it('answers 404 without a copy, and never gives another token’s', async () => {
    files.set(FILE, bytes('copy'));
    const other = { Authorization: `Bearer ${'B'.repeat(43)}` };
    const response = await send('GET', other);
    expect(response.status).toBe(404);
    // The app stops syncing on these words.
    expect(await response.text()).toBe('No copy');
  });
});

describe('PUT', () => {
  it('creates a copy under the hash of the token', async () => {
    const response = await create('copy');
    expect(response.status).toBe(201);
    expect(response.headers.get('ETag')).toBe(etag('copy'));
    expect([...files.keys()]).toEqual([FILE]);
    expect(await (await send('GET')).text()).toBe('copy');
  });

  it.each(vectors.codes)('files the token of $code as the test vectors do', async (vector) => {
    const headers = { 'If-None-Match': '*', Authorization: `Bearer ${vector.token}` };
    expect((await send('PUT', headers, bytes('copy'))).status).toBe(201);
    expect([...files.keys()]).toEqual([`/${vector.name.slice(0, 2)}/${vector.name}`]);
  });

  it("doesn't create one over another", async () => {
    await create('first');
    expect((await create('second')).status).toBe(412);
    expect(files.get(FILE)).toEqual(bytes('first'));
  });

  it('replaces the copy the browser read', async () => {
    await create('first');
    const response = await send('PUT', { 'If-Match': etag('first') }, bytes('second'));
    expect(response.status).toBe(200);
    expect(response.headers.get('ETag')).toBe(etag('second'));
    expect(files.get(FILE)).toEqual(bytes('second'));
  });

  it("doesn't replace a copy that changed, or was deleted", async () => {
    await create('newer');
    const replace = () => send('PUT', { 'If-Match': etag('first') }, bytes('second'));
    expect((await replace()).status).toBe(412);
    expect(files.get(FILE)).toEqual(bytes('newer'));
    files.clear();
    expect((await replace()).status).toBe(412);
    expect(files.size).toBe(0);
  });

  it.each([
    ['no condition', {}],
    ['If-Match: *', { 'If-Match': '*' }],
    ['an ETag that is not ours', { 'If-Match': '"abc"' }],
    ['an ETag in If-None-Match', { 'If-None-Match': etag('first') }],
    ['both conditions', { 'If-Match': etag('first'), 'If-None-Match': '*' }],
  ])('refuses %s before it calls storage', async (_, headers) => {
    expect((await send('PUT', headers, bytes('copy'))).status).toBe(428);
    expect(calls).toEqual([]);
  });

  it('takes 1 MiB and no more', async () => {
    expect(MAX_BYTES).toBe(vectors.maxCopyBytes);
    const put = (size: number) => send('PUT', { 'If-None-Match': '*' }, new Uint8Array(size));
    expect((await put(MAX_BYTES + 1)).status).toBe(413);
    expect(calls).toEqual([]);
    expect((await put(MAX_BYTES)).status).toBe(201);
  });

  it('refuses a larger body by its Content-Length, before it reads it', async () => {
    const pull = vi.fn();
    const body = new ReadableStream({ pull }, { highWaterMark: 0 });
    const headers = { 'If-None-Match': '*', 'Content-Length': String(MAX_BYTES + 1) };
    expect((await send('PUT', headers, body)).status).toBe(413);
    expect(pull).not.toHaveBeenCalled();
  });

  it('stops reading a body without a Content-Length once it is too large', async () => {
    let sent = 0;
    const body = new ReadableStream({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(MAX_BYTES / 4));
      },
    });
    expect((await send('PUT', { 'If-None-Match': '*' }, body)).status).toBe(413);
    expect(sent).toBeLessThan(10);
    expect(calls).toEqual([]);
  });

  it('refuses an empty body', async () => {
    expect((await send('PUT', { 'If-None-Match': '*' })).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refuses a new copy when its folder is full, but still replaces one', async () => {
    const fill = (count: number) => {
      for (let i = 0; i < count; i++) files.set(`/${NAME.slice(0, 2)}/${i}`, bytes('x'));
    };
    fill(MAX_PER_FOLDER);
    expect((await create('copy')).status).toBe(507);
    expect(files.has(FILE)).toBe(false);

    files.clear();
    fill(MAX_PER_FOLDER - 1);
    expect((await create('copy')).status).toBe(201);
    const replaced = await send('PUT', { 'If-Match': etag('copy') }, bytes('new'));
    expect(replaced.status).toBe(200);
  });

  it('creates the first copy in a folder that storage does not know', async () => {
    intercept = (_, path) => (path.endsWith('/') ? new Response(null, { status: 404 }) : undefined);
    expect((await create('copy')).status).toBe(201);
  });
});

describe('DELETE', () => {
  it('deletes the copy, and only it', async () => {
    await create('copy');
    files.set('/00/other', bytes('x'));
    expect((await send('DELETE')).status).toBe(204);
    expect([...files.keys()]).toEqual(['/00/other']);
    expect((await send('DELETE')).status).toBe(404);
  });
});

describe('any request', () => {
  it.each([
    ['another path', 404, 'GET', {}, '/v1/copy/'],
    ['the root', 404, 'GET', {}, '/'],
    ['another origin', 403, 'GET', { Origin: 'https://example.com' }, undefined],
    ['no origin', 403, 'GET', { Origin: null }, undefined],
    ['another method', 405, 'POST', {}, undefined],
    ['no token', 401, 'GET', { Authorization: null }, undefined],
    ['a short token', 401, 'DELETE', { Authorization: 'Bearer abc' }, undefined],
    ['a token with other characters', 401, 'GET', { Authorization: `Bearer ${'.'.repeat(43)}` }],
    ['a long token', 401, 'GET', { Authorization: `Bearer ${'A'.repeat(44)}` }],
  ] as [string, number, string, Record<string, string | null>, string?][])(
    'is refused with %s: %i, before storage is called',
    async (_, status, method, headers, path) => {
      const response = await send(method, headers, undefined, path);
      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(calls).toEqual([]);
    },
  );

  it.each([SITE, 'https://next.leikkipuistokartta.fi', 'http://localhost:5173'])(
    'may come from %s',
    async (origin) => {
      const asked = { Origin: origin, Authorization: null, 'Access-Control-Request-Method': 'PUT' };
      const preflight = await send('OPTIONS', asked);
      expect(preflight.status).toBe(204);
      expect(Object.fromEntries(preflight.headers)).toMatchObject({
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET, PUT, DELETE',
        'access-control-allow-headers': 'Authorization, Content-Type, If-Match, If-None-Match',
        'access-control-max-age': '7200',
        vary: 'Origin',
      });
      // The app can read errors and the ETag too.
      const missing = await send('GET', { Origin: origin });
      expect(missing.status).toBe(404);
      expect(missing.headers.get('Access-Control-Allow-Origin')).toBe(origin);
      expect(missing.headers.get('Access-Control-Expose-Headers')).toBe('ETag');
    },
  );

  it('gives another origin no CORS headers', async () => {
    const response = await send('OPTIONS', { Origin: 'https://example.com', Authorization: null });
    expect(response.status).toBe(403);
    expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
  });
});

describe('when storage fails', () => {
  it.each([
    ['refuses the password', () => new Response(null, { status: 401 })],
    ['has an error', () => new Response(null, { status: 500 })],
    ['redirects', () => new Response(null, { status: 302, headers: { Location: '/x' } })],
    [
      'cannot be reached',
      () => {
        throw new TypeError(`failed: ${STORAGE}${FILE}`);
      },
    ],
  ])('and it %s, answers 502 and logs neither the name nor the token', async (_, fail) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    intercept = fail;
    for (const response of [await send('GET'), await create('copy'), await send('DELETE')]) {
      expect(response.status).toBe(502);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
    }
    expect(files.size).toBe(0);
    const logged = log.mock.calls.flat().join('\n');
    expect(logged).toContain('storage GET');
    expect(logged).not.toContain(NAME);
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain(PASSWORD);
  });

  it('creates nothing when it can’t count the copies, or the write fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    intercept = (_, path) => (path.endsWith('/') ? Response.json({ Message: 'x' }) : undefined);
    expect((await create('copy')).status).toBe(502);
    intercept = (method) => (method === 'PUT' ? new Response(null, { status: 400 }) : undefined);
    expect((await create('copy')).status).toBe(502);
    expect(files.size).toBe(0);
  });
});
