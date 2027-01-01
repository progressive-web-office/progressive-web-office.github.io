/**
 * PSEUDO-032: a ZIP reader for untrusted packages. The central directory is
 * read first (entry count, names, flags), then each entry is inflated in
 * chunks while its real size is counted, so that a zip bomb or a lying header
 * is refused before it fills the memory.
 */
import { Inflate, zipSync, type Zippable } from 'fflate';
import { crc32 } from '../../images/meta/bytes';
import { LIMITS, Refusal } from '../limits';

export interface PackageEntry {
  name: string;
  data: Uint8Array;
  /** Stored without compression in the source (kept so for `mimetype`). */
  stored: boolean;
}

/** Bytes counted across a package and the packages inside it. */
export interface Budget {
  used: number;
}

interface CentralEntry {
  name: string;
  flags: number;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
  checksum: number;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const CHUNK = 64 * 1024;

export function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** An entry name that stays inside the package. */
export function safeEntryName(name: string): boolean {
  if (!name || name.includes('\0') || name.includes('\\')) return false;
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return false;
  return !name.split('/').some((seg) => seg === '..');
}

/** Strict packages are single-disk archives with complete local headers (TEACH-010). */
export interface StrictPackageLimits {
  entries: number;
  entryBytes: number;
  totalBytes: number;
}

function centralDirectory(bytes: Uint8Array, strict?: StrictPackageLimits) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end of central directory record is in the last 64 KiB + 22 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Refusal('not-a-package', 'no end of central directory');
  const count = view.getUint16(eocd + 10, true);
  const offset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || offset === 0xffffffff) throw new Refusal('not-a-package', 'ZIP64 is not supported');
  if (strict && (view.getUint32(eocd + 4, true) !== 0 || view.getUint16(eocd + 8, true) !== count ||
      offset + view.getUint32(eocd + 12, true) !== eocd || eocd + 22 + view.getUint16(eocd + 20, true) !== bytes.length)) {
    throw new Refusal('not-a-package', 'inconsistent central directory');
  }
  if (count > (strict ?? LIMITS).entries) throw new Refusal('too-many-entries', String(count));
  const entries: CentralEntry[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: !!strict, ignoreBOM: !!strict });
  let at = offset;
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL) throw new Refusal('not-a-package', 'bad central directory');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const localOffset = view.getUint32(at + 42, true);
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) throw new Refusal('not-a-package', 'ZIP64 is not supported');
    if (strict && (view.getUint16(at + 34, true) !== 0 || at + 46 + nameLength + extraLength + commentLength > eocd)) {
      throw new Refusal('not-a-package', 'invalid central entry');
    }
    const checksum = view.getUint32(at + 16, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, checksum, flags, method, compressedSize, size, localOffset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  if (strict && at !== eocd) throw new Refusal('not-a-package', 'invalid central directory size');
  return { entries, offset };
}

function inflateCounted(data: Uint8Array, name: string, declared: number, budget: Budget, chunkSize: number): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const inflate = new Inflate((chunk) => {
    total += chunk.length;
    budget.used += chunk.length;
    if (total > LIMITS.entryBytes) throw new Refusal('entry-too-large', name);
    if (budget.used > LIMITS.totalBytes) throw new Refusal('too-large-uncompressed', name);
    if (total > declared) throw new Refusal('size-mismatch', name);
    if (total > LIMITS.ratioFrom && total > LIMITS.ratio * Math.max(1, data.length)) throw new Refusal('ratio', name);
    chunks.push(chunk);
  });
  for (let i = 0; i < data.length; i += chunkSize) inflate.push(data.subarray(i, i + chunkSize), i + chunkSize >= data.length);
  if (data.length === 0) inflate.push(new Uint8Array(0), true);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

// Check the complete directory and all data ranges before inflating even the first file.
function preflight(bytes: Uint8Array, strict?: StrictPackageLimits) {
  if (!isZip(bytes)) throw new Refusal('not-a-package');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const seen = new Set<string>();
  const { entries, offset } = centralDirectory(bytes, strict);
  const files: (CentralEntry & { raw: Uint8Array })[] = [];
  let total = 0;
  let next = 0;
  if (strict) entries.sort((a, b) => a.localOffset - b.localOffset);
  for (const e of entries) {
    if (!safeEntryName(e.name) || (strict && e.name.split('/').some(part =>
      !part || part === '.' || part === '__proto__' || /[\x00-\x1f\x7f:]/.test(part)))) throw new Refusal('unsafe-name', e.name);
    const key = strict ? e.name.normalize('NFC').toLowerCase() : e.name;
    if (seen.has(key)) throw new Refusal('duplicate', e.name);
    seen.add(key);
    if (e.flags & 1) throw new Refusal('encrypted', e.name);
    if (e.name.endsWith('/')) continue;
    if (e.size > (strict ?? LIMITS).entryBytes) throw new Refusal('entry-too-large', e.name);
    if (e.method !== 0 && e.method !== 8) throw new Refusal('unsupported-compression', e.name);
    if (e.method === 0 && e.compressedSize !== e.size) throw new Refusal('size-mismatch', e.name);
    const at = e.localOffset;
    if (at + 30 > bytes.length || view.getUint32(at, true) !== LOCAL) throw new Refusal('not-a-package', `bad local header for ${e.name}`);
    if (view.getUint16(at + 6, true) & 1) throw new Refusal('encrypted', e.name);
    const length = view.getUint16(at + 26, true);
    const start = at + 30 + length + view.getUint16(at + 28, true);
    const raw = bytes.subarray(start, start + e.compressedSize);
    if (raw.length !== e.compressedSize) throw new Refusal('not-a-package', `truncated ${e.name}`);
    if (strict) {
      total += e.size;
      if (total > strict.totalBytes) throw new Refusal('too-large-uncompressed', e.name);
      if (e.size > LIMITS.ratioFrom && e.size > LIMITS.ratio * Math.max(1, raw.length)) throw new Refusal('ratio', e.name);
      // Permit UTF-8 and deflate speed flags. Reject encryption and data descriptors.
      if ((e.flags & ~(e.method === 8 ? 0x806 : 0x800)) || at !== next || start + raw.length > offset ||
          view.getUint16(at + 6, true) !== e.flags || view.getUint16(at + 8, true) !== e.method ||
          view.getUint32(at + 14, true) !== e.checksum || view.getUint32(at + 18, true) !== e.compressedSize ||
          view.getUint32(at + 22, true) !== e.size ||
          new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(at + 30, at + 30 + length)) !== e.name) {
        throw new Refusal('not-a-package', 'inconsistent local header');
      }
      next = start + raw.length;
    }
    files.push({ ...e, raw });
  }
  if (strict && next !== offset) throw new Refusal('not-a-package', 'unlisted data');
  return files;
}

/** Read a package, refusing it (Refusal) when it breaks a limit of PSEUDO-032. */
export function readPackage(bytes: Uint8Array, budget: Budget = { used: 0 }, strict?: StrictPackageLimits): PackageEntry[] {
  const out: PackageEntry[] = [];
  for (const e of preflight(bytes, strict)) {
    const { raw } = e;
    let data: Uint8Array;
    if (e.method === 0) {
      budget.used += e.size;
      if (budget.used > LIMITS.totalBytes) throw new Refusal('too-large-uncompressed', e.name);
      data = raw.slice();
    } else {
      data = inflateCounted(raw, e.name, e.size, budget, strict ? 4096 : CHUNK);
      if (data.length !== e.size) throw new Refusal('size-mismatch', e.name);
    }
    if (strict && crc32(data) !== e.checksum) throw new Refusal('not-a-package', 'checksum mismatch');
    out.push({ name: e.name, data, stored: e.method === 0 });
  }
  return out;
}

/** Write a package, entries in the given order (`mimetype` first and stored for ODF). */
export function writePackage(entries: readonly PackageEntry[]): Uint8Array {
  const files: Zippable = {};
  for (const e of entries) files[e.name] = [e.data, { level: e.stored ? 0 : 6 }];
  return zipSync(files);
}
