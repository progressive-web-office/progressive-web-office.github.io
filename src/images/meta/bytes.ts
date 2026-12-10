/**
 * IMG-007, IMG-008: small helpers over the bytes of a picture.
 */

/** A value that does not fit a field, or a picture that cannot be written back. */
export class MetadataError extends Error {
  constructor(
    /** i18n key under `meta.error.` */
    readonly code: 'value' | 'keyword' | 'tooLarge' | 'corrupt',
    detail = '',
  ) {
    super(detail || code);
    this.name = 'MetadataError';
  }
}

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const latin1 = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');
export const fromLatin1 = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
export const isLatin1 = (s: string): boolean => [...s].every((c) => c.charCodeAt(0) < 256);

/** UTF-8 when it is valid, Latin-1 otherwise (old writers). */
export function text(b: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return latin1(b);
  }
}

export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

export function startsWith(b: Uint8Array, s: string, at = 0): boolean {
  if (b.length < at + s.length) return false;
  for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
  return true;
}

let table: Uint32Array | undefined;

/** CRC-32 of PNG chunks. */
export function crc32(b: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of b) crc = table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
