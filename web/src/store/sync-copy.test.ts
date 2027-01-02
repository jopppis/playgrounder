import { beforeEach, describe, expect, it, vi } from 'vitest';
import vectors from '../../../fixtures/sync.json';
import { type Backup, MAX_BYTES, makeBackup } from './backup';
import { deriveSecrets, newCode } from './sync-code';
import { MAX_COPY_BYTES, makeCopy, readCopy } from './sync-copy';
import type { Visit } from './visits';

const T1 = '2027-01-01T09:00:00.000Z';
const { exportedAt, visits, edits } = vectors.backup;
const expected = { exportedAt, visits, edits };
const backup = vectors.backup as Backup;
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

let key: CryptoKey;

beforeEach(async () => {
  // readCopy logs why a copy is invalid.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  key = (await deriveSecrets(newCode())).key;
});

async function copyOf(data: Backup): Promise<Uint8Array<ArrayBuffer>> {
  const copy = await makeCopy(key, data);
  if (copy === 'too-large') throw new Error('too large');
  return copy;
}

/** A copy that holds this, which makeCopy may not write. */
async function encrypt(plain: BlobPart, gzip = true): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([plain]).stream();
  const data = gzip ? stream.pipeThrough(new CompressionStream('gzip')) : stream;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    await new Response(data).arrayBuffer(),
  );
  return new Uint8Array([1, ...iv, ...new Uint8Array(sealed)]);
}

describe('a copy', () => {
  it.each(vectors.codes)('of $code from the test vectors can be read', async ({ code, copy }) => {
    const secrets = await deriveSecrets(code);
    expect(await readCopy(secrets.key, fromBase64(copy))).toEqual(expected);
  });

  it('reads back as it was written', async () => {
    expect(await readCopy(key, await copyOf(backup))).toEqual(expected);
  });

  it('differs each time, with an IV of its own', async () => {
    const [a, b] = [await copyOf(backup), await copyOf(backup)];
    expect(a[0]).toBe(1);
    expect(a.slice(1, 13)).not.toEqual(b.slice(1, 13));
    expect(a.slice(13)).not.toEqual(b.slice(13));
  });

  it('can’t be read with another code', async () => {
    const other = await deriveSecrets(newCode());
    expect(await readCopy(other.key, await copyOf(backup))).toBe('invalid');
  });

  it('is invalid with any byte changed or the end missing', async () => {
    const copy = await copyOf(backup);
    for (const at of [1, 12, 13, 40, copy.length - 1]) {
      const changed = copy.slice();
      changed[at] = (changed[at] as number) ^ 1;
      expect(await readCopy(key, changed)).toBe('invalid');
    }
    for (const length of [0, 1, 13, 28, copy.length - 1]) {
      expect(await readCopy(key, copy.slice(0, length))).toBe('invalid');
    }
  });

  it('is newer when its format or its backup is', async () => {
    const copy = await copyOf(backup);
    copy[0] = 2;
    expect(await readCopy(key, copy)).toBe('newer');
    copy[0] = 0;
    expect(await readCopy(key, copy)).toBe('invalid');
    expect(await readCopy(key, await encrypt(JSON.stringify({ ...backup, version: 2 })))).toBe(
      'newer',
    );
  });

  it('is invalid when it holds something else', async () => {
    expect(await readCopy(key, await encrypt('{}'))).toBe('invalid');
    expect(await readCopy(key, await encrypt(JSON.stringify(backup), false))).toBe('invalid');
  });

  it('is invalid when a small copy unpacks to more than a backup may hold', async () => {
    const bomb = await encrypt(new Uint8Array(MAX_BYTES + 1));
    expect(bomb.length).toBeLessThan(MAX_COPY_BYTES);
    expect(await readCopy(key, bomb)).toBe('invalid');
  });
});

describe('the size limit', () => {
  const many = (count: number, note: () => string) =>
    makeBackup(
      Array.from(
        { length: count },
        (_, i): Visit => ({
          playgroundId: i + 1,
          dates: ['2026-06-01'],
          note: note(),
          updatedAt: T1,
        }),
      ),
      [],
      T1,
    );
  /** Text that gzip can't make much smaller. */
  const noise = () =>
    btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(700)))).slice(0, 900);

  it('is the server’s', () => {
    expect(MAX_COPY_BYTES).toBe(vectors.maxCopyBytes);
  });

  it('leaves room for 10,000 visits with notes', async () => {
    const copy = await copyOf(many(10_000, () => noise().slice(0, 40)));
    expect(copy.length).toBeLessThan(MAX_COPY_BYTES);
  });

  it('refuses a copy the server wouldn’t take', async () => {
    expect(await makeCopy(key, many(2000, noise))).toBe('too-large');
  });

  it('refuses a copy that readCopy wouldn’t unpack', async () => {
    expect(
      await makeCopy(
        key,
        many(11_000, () => 'x'.repeat(1000)),
      ),
    ).toBe('too-large');
  });
});
