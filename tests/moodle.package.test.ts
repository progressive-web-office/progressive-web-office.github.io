import { describe, expect, it } from 'vitest';
import { writeZip, type ZipEntryInput } from '../src/core/zip';
import { writeMdz } from '../src/document/mdz-writer';
import { writeMarkdown } from '../src/document/markdown-writer';
import { readMarkdown } from '../src/document/markdown-reader';
import { parseActivityPackage, readActivityDocument } from '../src/moodle/activity-document';

const manifest = { version: '1.1.0', title: 'Géométrie' };
const base = [{ path: 'manifest.json', data: JSON.stringify(manifest) }, { path: 'index.md', data: '# Quiz' }];
const archive = (...extra: ZipEntryInput[]) => writeZip([...base, ...extra]);
const revision = 'ab'.repeat(16);
function adapter(bytes: Uint8Array, actions: string[]) {
  return async (_: RequestInfo | URL, init?: RequestInit) => {
    const { action } = JSON.parse(String(init?.body));
    actions.push(action);
    return Response.json(action === 'context' ? { sesskey: 's', canPublish: true }
      : { revision, content: Buffer.from(bytes).toString('base64') });
  };
}

describe('TEACH-010 Moodle activity packages', () => {
  it('TEACH-010 reads a native package once, preserving code as text and the revision', async () => {
    const actions: string[] = [];
    const source = '# Géométrie\n\n```js\nthrow new Error("never run")\n```\n';
    const result = await readActivityDocument(4, adapter(writeMdz(readMarkdown(source)), actions));
    expect(result.revision).toBe(revision);
    expect(writeMarkdown(result.document)).toContain('throw new Error("never run")');
    expect(actions).toEqual(['context', 'read']);
  });

  it('TEACH-010 refuses a plain ZIP and never publishes on failure', async () => {
    const actions: string[] = [];
    await expect(readActivityDocument(4, adapter(writeZip([base[1]!]), actions))).rejects.toThrow(/manifest/);
    expect(actions).toEqual(['context', 'read']);
  });

  it.each(['../x', 'C:/x', '/x', 'a\\b', 'a//b', './x', 'a/../x', 'a/./b', '__proto__/x', 'a\0b', 'INDEX.md'])(
    'TEACH-010 refuses unsafe or ambiguous path %s', path => {
      expect(() => parseActivityPackage(archive({ path, data: 'x' }))).toThrow(/unsafe|duplicate/);
    });

  it('TEACH-010 rejects Unicode aliases, too many files and incomplete ZIPs', () => {
    expect(() => parseActivityPackage(archive({ path: 'é', data: '' }, { path: 'e\u0301', data: '' }))).toThrow(/duplicate/);
    expect(() => parseActivityPackage(archive(...Array.from({ length: 511 }, (_, i) => ({ path: String(i), data: '', store: true }))))).toThrow(/entries/);
    expect(() => parseActivityPackage(archive().slice(0, -1))).toThrow();
    expect(() => parseActivityPackage(new Uint8Array(8 * 1024 * 1024 + 1))).toThrow(/limit/);
  });

  it('TEACH-010 preflights later entries before trying to inflate the first', () => {
    const bytes = archive({ path: '../forbidden', data: 'x' });
    bytes[30 + 'manifest.json'.length] = 7; // invalid deflate block
    expect(() => parseActivityPackage(bytes)).toThrow(/unsafe/);
  });

  it('TEACH-010 checks local headers, compression, checksums and declared and actual sizes', () => {
    const bytes = archive();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const central = view.getUint32(bytes.length - 6, true);
    for (const pos of [6, 8, 14, 18, 22, 30, central + 42, bytes.length - 10]) {
      const bad = bytes.slice();
      bad[pos] = bad[pos]! ^ 1;
      expect(() => parseActivityPackage(bad)).toThrow();
    }
    function both(local: number, directory: number, value: number) {
      const copy = bytes.slice();
      const v = new DataView(copy.buffer);
      for (const pos of [local, central + directory]) v.setUint32(pos, value, true);
      return copy;
    }
    expect(() => parseActivityPackage(both(14, 16, 0))).toThrow(/checksum/i);
    expect(() => parseActivityPackage(both(22, 24, 1))).toThrow(/size/);
    expect(() => parseActivityPackage(both(22, 24, 9 * 1024 * 1024))).toThrow(/large/);
    expect(() => parseActivityPackage(both(22, 24, 2 * 1024 * 1024))).toThrow(/ratio/);
  });

  it('TEACH-010 caps the total advertised output before any decompression', () => {
    // Five plausible 7 MiB advertisements, each within the individual size and ratio limits.
    const bytes = archive(...Array.from({ length: 5 }, (_, i) => ({ path: 'asset-' + i, data: new Uint8Array(80_000), store: true })));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    let at = view.getUint32(bytes.length - 6, true);
    for (let i = 0; i < 7; i++) {
      if (i >= 2) {
        const local = view.getUint32(at + 42, true);
        view.setUint16(at + 10, 8, true);
        view.setUint16(local + 8, 8, true);
        view.setUint32(at + 24, 7 * 1024 * 1024, true);
        view.setUint32(local + 22, 7 * 1024 * 1024, true);
      }
      at += 46 + view.getUint16(at + 28, true);
    }
    expect(() => parseActivityPackage(bytes)).toThrow(/too-large-uncompressed/);
  });

  it('TEACH-010 requires native UTF-8 text, a valid manifest and its assets', () => {
    const pack = (json: string | Uint8Array, md: string | Uint8Array = 'Quiz') =>
      writeZip([{ path: 'manifest.json', data: json }, { path: 'index.md', data: md }]);
    expect(() => parseActivityPackage(pack('{}'))).toThrow(/version/);
    expect(() => parseActivityPackage(pack('{'))).toThrow(/JSON/);
    expect(() => parseActivityPackage(writeZip([base[0]!]))).toThrow(/index/);
    for (const bad of [new Uint8Array([0xff]), 'title\0']) {
      expect(() => parseActivityPackage(pack(bad))).toThrow();
      expect(() => parseActivityPackage(pack(JSON.stringify(manifest), bad))).toThrow();
    }
    const assets = [{ id: 'a', type: 'image', path: 'assets/a.png' }];
    expect(() => parseActivityPackage(pack(JSON.stringify({ ...manifest, assets })))).toThrow(/asset/);
    expect(parseActivityPackage(archive({ path: 'assets/été.txt', data: 'note', store: true })).meta.title).toBe(manifest.title);
  });
});
