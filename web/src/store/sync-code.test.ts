import { afterEach, describe, expect, it, vi } from 'vitest';
import vectors from '../../../fixtures/sync.json';
import { deriveSecrets, newCode, readCode } from './sync-code';

afterEach(() => vi.restoreAllMocks());

const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));

describe('newCode', () => {
  it.each(vectors.codes)('writes the bytes $bytes as $code', ({ bytes, code }) => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      (array as Uint8Array).set(fromHex(bytes));
      return array;
    });
    expect(newCode()).toBe(code);
  });

  it('makes a different code each time, which readCode reads', () => {
    const codes = Array.from({ length: 100 }, newCode);
    expect(new Set(codes).size).toBe(100);
    expect(codes.map(readCode)).toEqual(codes);
  });
});

describe('readCode', () => {
  const code = '4Z5HG-XG2VY-8PHWH-W0XBS-X95D3C';

  it.each([
    ['without hyphens', '4Z5HGXG2VY8PHWHW0XBSX95D3C'],
    ['in lower case', '4z5hg-xg2vy-8phwh-w0xbs-x95d3c'],
    ['with spaces and a line break', ' 4Z5HG XG2VY 8PHWH\nW0XBS X95D3C\n'],
    ['with dashes in place of hyphens', '4Z5HG–XG2VY—8PHWH‑W0XBS-X95D3C'],
    ['with O for 0', '4Z5HG-XG2VY-8PHWH-WoXBS-X95D3C'],
  ])('reads a code %s', (_, text) => {
    expect(readCode(text)).toBe(code);
  });

  it('takes I and L as 1', () => {
    expect(readCode('iIlL1-00000-00000-00000-00000O')).toBe('11111-00000-00000-00000-000000');
  });

  it.each([
    ['nothing', ''],
    ['a digit too few', code.slice(0, -1)],
    ['a digit too many', `${code}0`],
    ['a U', code.replace('X', 'U')],
    ['another character', code.replace('X', '!')],
    ['more than 128 bits', `8${code.slice(1)}`],
  ])('refuses %s', (_, text) => {
    expect(readCode(text)).toBeUndefined();
  });
});

describe('deriveSecrets', () => {
  // sync-copy.test.ts checks the keys, by reading the vectors' copies with them.
  it.each(vectors.codes)('derives the token of $code', async ({ code, token }) => {
    expect((await deriveSecrets(code)).token).toBe(token);
  });

  it('gives a key that can’t be exported', async () => {
    const { key } = await deriveSecrets(newCode());
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });
});
