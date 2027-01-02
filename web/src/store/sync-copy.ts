// The synced copy, as the server stores it: a backup (src/store/backup.ts), compressed with
// gzip and encrypted with the key of the sync code. Its bytes are a format byte, the 12 bytes
// of the IV, and AES-GCM's ciphertext with its tag at the end.

import { type Backup, type Imported, MAX_BYTES, readBackup } from './backup';

/** The format byte. A later format gets a higher one. */
const FORMAT = 1;
const IV_BYTES = 12;

/** The largest copy the server takes, 1 MiB (web/sync/sync.ts). */
export const MAX_COPY_BYTES = 1024 * 1024;

/**
 * The copy of a backup, or 'too-large' when the server wouldn't take it or readCopy read it.
 * Each has a new random IV, as AES-GCM needs: never the same one twice with the same key.
 */
export async function makeCopy(
  key: CryptoKey,
  backup: Backup,
): Promise<Uint8Array<ArrayBuffer> | 'too-large'> {
  const json = new Blob([JSON.stringify(backup)]);
  if (json.size > MAX_BYTES) return 'too-large';
  const compressed = json.stream().pipeThrough(new CompressionStream('gzip'));
  const plain = await new Response(compressed).arrayBuffer();
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  const size = 1 + IV_BYTES + encrypted.byteLength;
  if (size > MAX_COPY_BYTES) return 'too-large';
  const copy = new Uint8Array(size);
  copy[0] = FORMAT;
  copy.set(iv, 1);
  copy.set(new Uint8Array(encrypted), 1 + IV_BYTES);
  return copy;
}

/**
 * Reads a copy, or says why it can't: 'newer' when a newer version of the app made it, and
 * 'invalid' when it is damaged or another code's. Neither may be overwritten.
 */
export async function readCopy(
  key: CryptoKey,
  copy: Uint8Array<ArrayBuffer>,
): Promise<Imported | 'invalid' | 'newer'> {
  const format = copy[0];
  if (format === undefined || format < FORMAT) return 'invalid';
  if (format > FORMAT) return 'newer';
  const iv = copy.subarray(1, 1 + IV_BYTES);
  const encrypted = copy.subarray(1 + IV_BYTES);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, encrypted);
    const text = await decompress(plain);
    return text === undefined ? 'invalid' : readBackup(text);
  } catch (error) {
    // AES-GCM's tag or the gzip data is wrong.
    console.error(error);
    return 'invalid';
  }
}

/**
 * The text of gzip data, or undefined once it is over MAX_BYTES: a small copy from someone
 * else's code could hold more than the browser has memory for.
 */
async function decompress(data: ArrayBuffer): Promise<string | undefined> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
}
