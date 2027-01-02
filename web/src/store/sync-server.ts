// Calls to the sync server, web/sync/sync.ts. Anything but the answers it is known to give is a
// failed attempt: an edge rule's block, the request limit's 429 or a captive portal's page is
// never taken for a copy, or for news that the copy is gone.

import { sha256 } from './sync-code';
import { MAX_COPY_BYTES } from './sync-copy';

const URL = 'https://sync.leikkipuistokartta.fi/v1/copy';
/** The hosts whose origins the server takes: the site, staging and the dev server. */
const HOSTS: readonly string[] = [
  'leikkipuistokartta.fi',
  'next.leikkipuistokartta.fi',
  'localhost',
];
const TIMEOUT_MS = 30_000;
/** Browsers let a page that closes finish sending at most 64 KiB. */
const MAX_KEEPALIVE_BYTES = 60_000;
const ETAG = /^(?:W\/)?"[0-9a-f]{64}"$/;

/** Whether sync works at this address and in this browser. */
export function syncAvailable(): boolean {
  return (
    HOSTS.includes(globalThis.location?.hostname) &&
    typeof CompressionStream === 'function' &&
    crypto.subtle !== undefined &&
    navigator.locks !== undefined
  );
}

export interface ServerCopy {
  etag: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** Reads the copy. 'unchanged' when it is still the one with this ETag, 'none' without one. */
export async function getCopy(
  token: string,
  etag?: string,
): Promise<ServerCopy | 'unchanged' | 'none' | 'failed'> {
  const response = await call('GET', token, etag === undefined ? {} : { 'If-None-Match': etag });
  if (!response) return 'failed';
  if (response.status === 304 && etag !== undefined) return 'unchanged';
  if (await saysNone(response)) return 'none';
  const found = readEtag(response);
  const type = response.headers.get('Content-Type');
  if (response.status !== 200 || type !== 'application/octet-stream' || !found) return 'failed';
  try {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > MAX_COPY_BYTES ? 'failed' : { etag: found, bytes };
  } catch (error) {
    console.warn(error);
    return 'failed';
  }
}

/**
 * Writes the copy over the one with this ETag, or creates it without one. Returns the new ETag,
 * 'changed' when another browser wrote or deleted the copy, or 'full' when the server takes no
 * more copies.
 */
export async function putCopy(
  token: string,
  bytes: Uint8Array<ArrayBuffer>,
  etag?: string,
): Promise<{ etag: string } | 'changed' | 'full' | 'failed'> {
  const condition: Record<string, string> =
    etag === undefined ? { 'If-None-Match': '*' } : { 'If-Match': etag };
  const headers = { ...condition, 'Content-Type': 'application/octet-stream' };
  const response = await call('PUT', token, headers, bytes);
  if (response?.status === 412) return 'changed';
  if (response?.status === 507) return 'full';
  // The ETag is the hash of the bytes the server has, which shows that it took these.
  const written = response?.ok ? readEtag(response) : undefined;
  return written?.includes(await sha256(bytes)) ? { etag: written } : 'failed';
}

/** Deletes the copy. Also done when there was none. */
export async function deleteCopy(token: string): Promise<'deleted' | 'failed'> {
  const response = await call('DELETE', token);
  if (!response) return 'failed';
  return response.status === 204 || (await saysNone(response)) ? 'deleted' : 'failed';
}

/** One request. Undefined when it gets no answer that the app may read. */
async function call(
  method: string,
  token: string,
  headers: Record<string, string> = {},
  body?: Uint8Array<ArrayBuffer>,
): Promise<Response | undefined> {
  try {
    return await fetch(URL, {
      method,
      headers: { ...headers, Authorization: `Bearer ${token}` },
      body,
      // The change made just before the page closes still goes out.
      keepalive:
        body !== undefined &&
        body.length <= MAX_KEEPALIVE_BYTES &&
        globalThis.document?.visibilityState === 'hidden',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    // Offline, out of time, or an answer without CORS headers, such as an edge rule's block.
    console.warn(error);
    return undefined;
  }
}

/** Whether the server says it has no copy, in its own words. Another 404 isn't its answer. */
async function saysNone(response: Response): Promise<boolean> {
  if (response.status !== 404) return false;
  return (await response.text().catch(() => '')) === 'No copy';
}

function readEtag(response: Response): string | undefined {
  const etag = response.headers.get('ETag');
  return etag !== null && ETAG.test(etag) ? etag : undefined;
}
