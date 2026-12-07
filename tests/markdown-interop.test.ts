import { spawnSync } from 'node:child_process';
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
    links?: { reference: string; label: string }[];
    images?: { path: string; alt: string; resolved: boolean; asset?: string }[];
  };
  expectedReadError: null;
  losses: { description: string; sourceOnly: string }[];
  openDecisions: string[];
}
const corpus: { version: string; decisions: Record<string, string>; cases: Example[] } =
  JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));

interface InspectionExample {
  source: Record<string, unknown> | null;
  afterPwoExport?: Record<string, unknown>;
}
const inspection: Record<string, InspectionExample> =
  JSON.parse(readFileSync('tests/fixtures/ardoisix-inspect.json', 'utf8'));

function observe(doc: RichDocument) {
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
    links: runs.flatMap(r => 'text' in r && r.link && !r.link.startsWith('wiki:')
      ? [{ reference: r.link, label: r.text }] : []),
    images: runs.flatMap(r => {
      if (!('image' in r)) return [];
      const data = doc.resources.get(r.image)?.data;
      return [{ path: r.src, alt: r.alt ?? '', resolved: data !== undefined, bytes: data }];
    }),
  };
}

function loadCase(sample: Example) {
  const source = readFileSync(join(root, sample.input), 'utf8');
  const assets = new Map((sample.assets ?? []).map(({ path, mediaType }) => [path, {
    data: new Uint8Array(readFileSync(join(root, path))), mediaType, name: path.split('/').pop()!,
  }]));
  const resolveImage = (reference: string) => assets.get(posix.join(posix.dirname(sample.input), reference));
  const options = { keepImageLinks: true, resolveImage };
  const images = (sample.expected.images ?? []).map(({ asset, ...image }) => {
    const bytes = asset === undefined ? undefined : assets.get(asset)?.data;
    expect(bytes !== undefined, image.path).toBe(image.resolved);
    return { ...image, bytes };
  });
  const expected = { wikiLinks: [], links: [], ...sample.expected, images };
  return { source, options, expected };
}

describe('DOC-043 NOTE-001 FOLDER-005 MD-018 shared Markdown interoperability corpus', () => {
  it('identifies each example and its open decisions', () => {
    expect(corpus.version).toBe('1.2.0');
    expect(corpus.cases.length).toBeGreaterThan(0);
    expect(Object.keys(inspection).sort()).toEqual(corpus.cases.map(c => c.id).sort());
    expect(new Set(corpus.cases.map(c => c.id)).size).toBe(corpus.cases.length);
    for (const c of corpus.cases) {
      for (const id of c.openDecisions) expect(Object.hasOwn(corpus.decisions, id)).toBe(true);
    }
  });

  it('distinguishes adjacent integer identifiers beyond the JavaScript safe range', () => {
    const raw = '[9007199254740992,9007199254740993,"9007199254740993",7]';
    expect(parseInspection(raw)).toEqual([9007199254740992n, 9007199254740993n, '9007199254740993', 7]);
  });

  it.each(corpus.cases)('$id imports and reimports the declared observations', sample => {
    const { source, options, expected } = loadCase(sample);
    expect(sample.expectedReadError).toBeNull();
    const doc = readMarkdown(source, options);
    const exported = writeMarkdown(doc);
    for (const imported of [doc, readMarkdown(exported, options)]) {
      expect(observe(imported)).toEqual(expected);
    }
    for (const loss of sample.losses) {
      expect(source, loss.description).toContain(loss.sourceOnly);
      expect(exported, loss.description).not.toContain(loss.sourceOnly);
    }
  });

  it.each(corpus.cases.filter(c => c.assets?.length))('$id keeps references when the exported note travels alone', sample => {
    const { source, options, expected } = loadCase(sample);
    const exported = writeMarkdown(readMarkdown(source, options));
    const standalone = readMarkdown(exported);
    expect(observe(standalone)).toEqual({
      ...expected,
      images: expected.images.map(image => ({ ...image, resolved: false, bytes: undefined })),
    });
  });
});

const ardoisix = process.env.ARDOISIX_BIN;
type RefusalCode = 'invalid_frontmatter' | 'unsupported_frontmatter' | 'invalid_utf8' | 'input_too_large';

function runArdoisix(command: 'markdown-roundtrip' | 'markdown-inspect', input: string | Buffer, refusal: RefusalCode | null = null) {
  if (!ardoisix) throw new Error('Supply ARDOISIX_BIN to run the exchange');
  // A successful round trip at the CLI input limit writes all 8 MiB back.
  const options = { input, timeout: 10000, maxBuffer: 9 * 1024 * 1024 };
  const plain = spawnSync(ardoisix, [command], options);
  if (plain.error) throw plain.error;
  const reported = spawnSync(ardoisix, [command, '--diagnostics'], options);
  if (reported.error) throw reported.error;

  expect(reported.status).toBe(plain.status);
  expect(reported.stdout.equals(plain.stdout)).toBe(true);
  expect(JSON.parse(reported.stderr.toString('utf8'))).toEqual({
    status: refusal === null ? 'accepted' : 'rejected',
    code: refusal,
    loss_assessment: 'not_performed',
  });
  if (refusal === null) {
    expect(plain.status).toBe(0);
    expect(plain.stderr.length).toBe(0);
  } else {
    expect(plain.status).toBeGreaterThan(0);
    expect(plain.stdout.length).toBe(0);
  }
  return { stdout: plain.stdout.toString('utf8'), stderr: plain.stderr.toString('utf8') };
}

// The CLI emits i64 values as JSON numbers. Recover wide integers from their
// source digits before the rounded JavaScript Number reaches the assertion.
function parseInspection(json: string): unknown {
  return JSON.parse(json, (_key: string, value: unknown, context?: { source?: string }) => {
    if (typeof value !== 'number' || Number.isSafeInteger(value)) return value;
    if (!context?.source) throw new Error('Exact integer inspection requires JSON.parse reviver source support');
    return BigInt(context.source);
  });
}

describe.skipIf(!ardoisix)('MUST-004 / DOC-043 Markdown exchange with the local Ardoisix CLI', () => {
  it.each(corpus.cases)('$id exchanges source and PWO output', sample => {
    const { source, options, expected } = loadCase(sample);
    const fromPwo = writeMarkdown(readMarkdown(source, options));
    for (const input of [source, fromPwo]) {
      const invalid = sample.id === 'invalid-flow-list';
      const result = runArdoisix('markdown-roundtrip', input, invalid ? 'invalid_frontmatter' : null);
      if (invalid) {
        expect(result.stderr).toMatch(/invalid.*frontmatter/i);
      } else {
        expect(result.stdout).toBe(input);
        expect(observe(readMarkdown(result.stdout, options))).toEqual(expected);
      }
    }
  });

  it.each([
    { name: 'mixed YAML list', input: Buffer.from('---\nitems: [one, 2]\n---\n'), code: 'unsupported_frontmatter' },
    { name: 'invalid UTF-8', input: Buffer.from([0x61, 0xff]), code: 'invalid_utf8' },
  ] as const)('reports $name on both commands', ({ input, code }) => {
    for (const command of ['markdown-roundtrip', 'markdown-inspect'] as const) {
      runArdoisix(command, input, code);
    }
  });

  it('accepts exactly 8 MiB of UTF-8 and rejects one additional byte', () => {
    const input = 'é'.repeat(4 * 1024 * 1024);
    expect(runArdoisix('markdown-roundtrip', input).stdout).toBe(input);
    expect(parseInspection(runArdoisix('markdown-inspect', input).stdout)).toEqual({ properties: {} });
    for (const command of ['markdown-roundtrip', 'markdown-inspect'] as const) {
      runArdoisix(command, input + 'a', 'input_too_large');
    }
  });

  it('preserves signed 64-bit identifiers when inspecting a note before and after PWO export', () => {
    const source = [
      '---',
      'max: 9223372036854775807',
      'min: -9223372036854775808',
      'serials: {positive: 9007199254740993, negative: -9007199254740993}',
      "label: '9007199254740993'",
      '---', '', 'Identifiers.', '',
    ].join('\n');
    const properties = {
      max: { type: 'integer', value: 9223372036854775807n },
      min: { type: 'integer', value: -9223372036854775808n },
      serials: { type: 'flat_map', value: {
        positive: { type: 'integer', value: 9007199254740993n },
        negative: { type: 'integer', value: -9007199254740993n },
      } },
      label: { type: 'text', value: '9007199254740993' },
    };
    for (const input of [source, writeMarkdown(readMarkdown(source))]) {
      const result = runArdoisix('markdown-inspect', input);
      expect(parseInspection(result.stdout)).toEqual({ properties });
    }
  });

  it.each(corpus.cases)('$id inspects the properties of the original and the PWO export', sample => {
    const { source, options } = loadCase(sample);
    const exported = writeMarkdown(readMarkdown(source, options));
    const profile = inspection[sample.id]!;
    const stages = [
      { stage: 'source', input: source, properties: profile.source },
      { stage: 'PWO export', input: exported, properties: profile.afterPwoExport ?? profile.source },
    ];
    for (const { stage, input, properties } of stages) {
      const result = runArdoisix('markdown-inspect', input, properties === null ? 'invalid_frontmatter' : null);
      if (properties === null) {
        expect(result.stderr).toMatch(/invalid.*frontmatter/i);
      } else {
        expect(parseInspection(result.stdout), stage).toEqual({ properties });
      }
    }
  });
});
