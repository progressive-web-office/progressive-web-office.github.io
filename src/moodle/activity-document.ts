/** TEACH-010. Only a native package can cross the read-only activity boundary. */
import type { ZipEntries } from '../core/zip';
import { readNative } from '../document/mdz-reader';
import type { RichDocument } from '../document/model';
import { readPackage } from '../pseudo/package/zip';
import { MAX_PACKAGE, readActivityPackage, type ActivityRequest } from './activity-read';

const limits = { entries: 512, entryBytes: MAX_PACKAGE, totalBytes: 32 * 1024 * 1024 };

export function parseActivityPackage(bytes: Uint8Array): RichDocument {
  if (bytes.length > MAX_PACKAGE) throw new Error('Moodle package exceeds size limit');
  const files: ZipEntries = Object.create(null);
  for (const { name, data } of readPackage(bytes, { used: 0 }, limits)) files[name] = data;
  return readNative(files, true);
}

export async function readActivityDocument(cmid: number, request: ActivityRequest) {
  const { bytes, revision } = await readActivityPackage(cmid, request);
  return { revision, document: parseActivityPackage(bytes) };
}
