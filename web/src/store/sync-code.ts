// The sync code: 128 random bits that the user carries from browser to browser. The browser
// derives two values from it: the key, which encrypts the synced copy and never leaves the
// browser, and the token, which names the copy to the server. docs/sync-plan.md has the design.
//
// The derivation must never change: a copy can only be found and read with the same values.
// fixtures/sync.json holds test vectors.

/** Crockford's base32: no I, L, O or U. */
const DIGITS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_BYTES = 16;
/** 26 digits hold 130 bits, so the first two are 0 and the first digit is at most 7. */
const CODE = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

export interface Secrets {
  /** Encrypts and decrypts the copy. It can't be exported. */
  key: CryptoKey;
  /** 32 bytes in base64url, 43 characters. */
  token: string;
}

/** A new random code, as the app shows and stores it: 01234-56789-ABCDE-FGHJK-MNPQRS. */
export function newCode(): string {
  let value = 0n;
  for (const byte of crypto.getRandomValues(new Uint8Array(CODE_BYTES))) {
    value = (value << 8n) | BigInt(byte);
  }
  let digits = '';
  for (let i = 0; i < 26; i++) {
    digits = DIGITS.charAt(Number(value & 31n)) + digits;
    value >>= 5n;
  }
  return group(digits);
}

/**
 * The code in a text that a person typed or pasted, as newCode writes it, or undefined when it
 * isn't one. Case, spaces and hyphens don't matter, and I and L count as 1 and O as 0.
 */
export function readCode(text: string): string | undefined {
  const digits = text
    // Any dash, because a phone or a word processor may change the hyphens.
    .replace(/[\s\p{Pd}]/gu, '')
    .toUpperCase()
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  return CODE.test(digits) ? group(digits) : undefined;
}

/** The key and the token of a code from newCode or readCode. */
export async function deriveSecrets(code: string): Promise<Secrets> {
  const secret = await crypto.subtle.importKey('raw', codeBytes(code), 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);
  const aes = { name: 'AES-GCM', length: 256 };
  const [key, token] = await Promise.all([
    crypto.subtle.deriveKey(hkdf('key'), secret, aes, false, ['encrypt', 'decrypt']),
    crypto.subtle.deriveBits(hkdf('token'), secret, 256),
  ]);
  return { key, token: base64Url(new Uint8Array(token)) };
}

/** The code is random already, so it needs no salt. `info` keeps the two values apart. */
function hkdf(purpose: 'key' | 'token'): HkdfParams {
  const info = new TextEncoder().encode(`playgrounder-sync ${purpose}`);
  return { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info };
}

/** SHA-256 in lower-case hex. */
export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function codeBytes(code: string): Uint8Array<ArrayBuffer> {
  let value = 0n;
  for (const digit of code.replaceAll('-', '')) {
    value = (value << 5n) | BigInt(DIGITS.indexOf(digit));
  }
  const bytes = new Uint8Array(CODE_BYTES);
  for (let i = CODE_BYTES - 1; i >= 0; i--) {
    bytes[i] = Number(value & 255n);
    value >>= 8n;
  }
  return bytes;
}

function group(digits: string): string {
  return digits.replace(/^(.{5})(.{5})(.{5})(.{5})/, '$1-$2-$3-$4-');
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}
