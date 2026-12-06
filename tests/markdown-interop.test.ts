import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readMarkdown } from '../src/document/markdown-reader';
import { writeMarkdown } from '../src/document/markdown-writer';
import type { RichDocument } from '../src/document/model';
import { readProperties } from '../src/document/note-properties';

const root = 'tests/fixtures/markdown-interop';
interface Example {
  id: string;
  input: string;
  assets?: { path: string; mediaType: string }[];
  expected: {
    properties: Record<string, unknown>;
    paragraphs: string[];
    wikiLinks?: { reference: string; label: string }[];
    images?: { path: string; alt: string; resolved: boolean }[];
  };
  expectedReadError: null;
  losses: { description: string; sourceOnly: string }[];
  openDecisions: string[];
}
const corpus: { version: string; decisions: Record<string, string>; cases: Example[] } =
  JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));

function observe(doc: RichDocument, assetBytes: (path: string) => Uint8Array | undefined) {
  const extra = doc.extras?.frontMatter;
  const properties = Object.fromEntries(readProperties(doc.meta, typeof extra === 'string' ? extra : '')
    .filter(p => p.key)
    .map(({ key, value }) => [key, value.kind === 'list' ? { kind: 'list', items: value.items } : value]));
  const paragraphs = doc.blocks.filter(b => b.type === 'paragraph');
  const runs = paragraphs.flatMap(p => p.runs);
  return {
    properties,
    paragraphs: paragraphs.map(p => p.runs.map(r => 'text' in r ? r.text : '').join('')),
    wikiLinks: runs.flatMap(r => 'text' in r && r.link?.startsWith('wiki:')
      ? [{ reference: r.link.slice(5), label: r.text }] : []),
    images: runs.flatMap(r => {
      if (!('image' in r)) return [];
      const data = doc.resources.get(r.image)?.data;
      expect(data).toEqual(assetBytes(r.src ?? ''));
      return [{ path: r.src, alt: r.alt ?? '', resolved: data !== undefined }];
    }),
  };
}

describe('DOC-043 NOTE-001 FOLDER-005 MD-018 shared Markdown interoperability corpus', () => {
  it('identifies each example and its open decisions', () => {
    expect(corpus.version).toBe('1.0.0');
    expect(corpus.cases.length).toBeGreaterThan(0);
    expect(new Set(corpus.cases.map(c => c.id)).size).toBe(corpus.cases.length);
    for (const c of corpus.cases) {
      for (const id of c.openDecisions) expect(Object.hasOwn(corpus.decisions, id)).toBe(true);
    }
  });

  it.each(corpus.cases)('$id imports and reimports the declared observations', sample => {
    const source = readFileSync(join(root, sample.input), 'utf8');
    const assets = new Map((sample.assets ?? []).map(({ path, mediaType }) => [path, {
      data: new Uint8Array(readFileSync(join(root, path))), mediaType, name: path.split('/').pop()!,
    }]));
    const resolveImage = (reference: string) => assets.get(posix.join(posix.dirname(sample.input), reference));
    const options = { keepImageLinks: true, resolveImage };
    expect(sample.expectedReadError).toBeNull();
    const doc = readMarkdown(source, options);
    const exported = writeMarkdown(doc);
    const expected = { wikiLinks: [], images: [], ...sample.expected };
    for (const imported of [doc, readMarkdown(exported, options)]) {
      expect(observe(imported, path => resolveImage(path)?.data)).toEqual(expected);
    }
    for (const loss of sample.losses) {
      expect(source, loss.description).toContain(loss.sourceOnly);
      expect(exported, loss.description).not.toContain(loss.sourceOnly);
    }
  });
});
