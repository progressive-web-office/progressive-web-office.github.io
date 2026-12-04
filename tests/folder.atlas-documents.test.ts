import { describe, expect, it } from 'vitest';
import { readMarkdown } from '../src/document/markdown-reader';
import { writeDocument } from '../src/document/io';
import { emptyPresentation, textShape } from '../src/slides/model';
import { writePresentation } from '../src/slides/io';
import { newWorkbook } from '../src/sheet/model';
import { writeWorkbook } from '../src/sheet/io';
import { writeZip } from '../src/core/zip';
import { epubUnits, htmlUnits, plainUnits, readDocumentText, rtfUnits, type PdfPages } from '../src/folder/atlas/documents';
import { documentPassages, passageNote, passageQuery, passagesOf, sha256Hex } from '../src/folder/atlas/passages';
import { documentReport, isDocumentName, readDocuments } from '../src/folder/atlas/documents-window';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const MD = '# Climate\n\nThe climate of the coast is mild in winter and warm in summer.\n\n## Rain\n\nIt rains mostly in the autumn, between October and December.\n\n| Month | Rain |\n|---|---|\n| October | heavy |\n\n```\ncode is left out\n```\n\n# Economy\n\nFishing and tourism give work to most of the people.\n\nOk.\n';
const texts = (units: { text: string; level?: number }[]): string[] => units.map((u) => (u.level ? `${'#'.repeat(u.level)} ${u.text}` : u.text));

describe('ATLAS-024 the text of documents of every format, read as PWO reads them', () => {
  it('reads Markdown, DOCX and ODT as their headings and paragraphs, a row of a table as one, code left out', async () => {
    const expected = ['# Climate', 'The climate of the coast is mild in winter and warm in summer.', '## Rain', 'It rains mostly in the autumn, between October and December.', 'Month · Rain', 'October · heavy', '# Economy', 'Fishing and tourism give work to most of the people.', 'Ok.'];
    const md = await readDocumentText('notes/coast.md', enc(MD));
    expect(md!.title).toBe('coast');
    expect(texts(md!.units)).toEqual(expected);
    expect(md!.units[1]!.place).toEqual({ kind: 'block', index: 1 });
    for (const format of ['docx', 'odt'] as const) {
      const doc = await readDocumentText(`coast.${format}`, writeDocument(readMarkdown(MD), format));
      expect(texts(doc!.units)).toEqual(expected);
    }
  });

  it('reads the slides of a presentation, each slide a heading, and the text cells of a workbook, row by row', async () => {
    const pres = emptyPresentation();
    const para = (text: string) => ({ type: 'paragraph' as const, style: 'normal' as const, runs: [{ text }] });
    pres.slides = [{ shapes: [textShape('Harbour', { x: 0, y: 0, width: 100, height: 50, paragraphs: [para('Harbour'), para('Boats leave at dawn for the fishing grounds.')] })], notes: 'Say the hour.' }];
    for (const format of ['pptx', 'odp'] as const) {
      const doc = await readDocumentText(`talk.${format}`, writePresentation(pres, format));
      expect(texts(doc!.units)).toEqual(['# Harbour', 'Boats leave at dawn for the fishing grounds.', 'Say the hour.']);
      expect(doc!.units[1]!.place).toEqual({ kind: 'slide', index: 0 });
    }
    const wb = newWorkbook();
    const sheet = wb.sheets[0]!;
    sheet.cells.set('0,0', { value: 'Town' });
    sheet.cells.set('0,1', { value: 'Comment' });
    sheet.cells.set('1,0', { value: 'Sète' });
    sheet.cells.set('1,1', { value: 'A port on the sea' });
    sheet.cells.set('1,2', { value: 42 });
    const xlsx = await readDocumentText('towns.xlsx', writeWorkbook(wb, 'xlsx', 0));
    expect(texts(xlsx!.units)).toEqual([`# ${sheet.name}`, 'Town · Comment', 'Sète · A port on the sea']);
    expect(xlsx!.units[2]!.place).toEqual({ kind: 'sheet', name: sheet.name, row: 2 });
    const csv = await readDocumentText('towns.csv', enc('Town,Comment\nSète,A port on the sea\n'));
    expect(texts(csv!.units).slice(1)).toEqual(['Town · Comment', 'Sète · A port on the sea']);
  });

  it('reads HTML, RTF, EPUB and plain text; a PDF by its pages, its lines joined; a scanned PDF as such', async () => {
    expect(texts(htmlUnits('<h1>Title</h1><p>One <b>paragraph</b>.</p><ul><li><p>An item.</p></li></ul><table><tr><td>a</td><td>b</td></tr></table><pre>x</pre>'))).toEqual(['# Title', 'One paragraph.', 'An item.', 'a · b']);
    expect(texts(rtfUnits('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 Caf\\\'e9 au lait.\\par Second \\b paragraph\\b0.\\par}'))).toEqual(['Café au lait.', 'Second paragraph.']);
    expect(texts(plainUnits('First line\nsame paragraph.\n\nSecond.\n'))).toEqual(['First line same paragraph.', 'Second.']);
    const epub = writeZip([
      { path: 'mimetype', data: enc('application/epub+zip') },
      { path: 'META-INF/container.xml', data: enc('<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>') },
      { path: 'OEBPS/book.opf', data: enc('<package><manifest><item id="c1" href="one.xhtml"/><item id="c2" href="two.xhtml"/></manifest><spine><itemref idref="c2"/><itemref idref="c1"/></spine></package>') },
      { path: 'OEBPS/one.xhtml', data: enc('<html><body><h1>One</h1><p>First chapter.</p></body></html>') },
      { path: 'OEBPS/two.xhtml', data: enc('<html><body><h1>Two</h1><p>Read first.</p></body></html>') },
    ]);
    expect(texts(epubUnits(epub))).toEqual(['# Two', 'Read first.', '# One', 'First chapter.']);
    const pdf: PdfPages = async () => ({ pages: [['The sea is calm to-', 'day, and the boats are out.', 'Short'], []] });
    const read = await readDocumentText('report.pdf', enc('%PDF-1.7\n'), pdf);
    expect(texts(read!.units)).toEqual(['# Page 1', 'The sea is calm today, and the boats are out.', 'Short', '# Page 2']);
    const scanned = await readDocumentText('scan.pdf', enc('%PDF-1.7\n'), async () => ({ pages: [[''], ['']] }));
    expect(scanned).toMatchObject({ scanned: true, units: [] });
    // Source code and pictures have no paragraphs to read.
    expect(await readDocumentText('main.py', enc('print(1)\n'))).toBeNull();
    expect(isDocumentName('a/b/Report.DOCX')).toBe(true);
    expect(isDocumentName('photo.png')).toBe(false);
  });
});

describe('ATLAS-025, ATLAS-026 passages: documents, sections and paragraphs', () => {
  it('divides a document into sections with their path of headings, and paragraphs long enough to mean something', async () => {
    const doc = (await readDocumentText('notes/coast.md', enc(`Before any heading, a first paragraph here.\n\n${MD}`)))!;
    const sha = await sha256Hex(enc(MD));
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    const p = documentPassages(doc, sha);
    expect(p.document).toMatchObject({ id: sha, kind: 'document', title: 'coast', path: 'notes/coast.md' });
    expect(p.sections.map((s) => [s.id, s.title, s.headings])).toEqual([
      [`${sha}#s0`, 'coast', []],
      [`${sha}#s1`, 'Climate', ['Climate']],
      [`${sha}#s2`, 'Rain', ['Climate', 'Rain']],
      [`${sha}#s3`, 'Economy', ['Economy']],
    ]);
    // "Ok." is too short; the rows of the table count as paragraphs when long enough.
    expect(p.paragraphs.map((x) => x.text)).toEqual(['Before any heading, a first paragraph here.', 'The climate of the coast is mild in winter and warm in summer.', 'It rains mostly in the autumn, between October and December.', 'Fishing and tourism give work to most of the people.']);
    expect(p.paragraphs[2]!.headings).toEqual(['Climate', 'Rain']);
    expect(passagesOf([p], 'sections')).toHaveLength(4);
    // An item of semantic-atlas: coloured by its document, its headings as context.
    const note = passageNote(p.paragraphs[2]!);
    expect(note).toMatchObject({ id: `${sha}#p2`, folder: 'notes/coast.md', properties: { document: 'coast', section: 'Climate › Rain' } });
    expect(note.sections).toEqual([{ kind: 'heading', start: 0, end: note.text.length, heading: 'Climate › Rain', level: 1 }]);
    // Opened at a passage by its first words.
    expect(passageQuery(p.paragraphs[1]!)).toBe('The climate of the coast is mild in winter and warm in');
    expect(passageQuery(p.sections[2]!)).toBe('Rain');
    expect(passageQuery(p.document)).toBeUndefined();
  });

  it('reads documents with progress, setting apart what it cannot read; the same content, the same identifiers (ATLAS-030)', async () => {
    const progress: number[] = [];
    const r = await readDocuments([
      { path: 'a.md', bytes: async () => enc(MD) },
      { path: 'copy/a.md', bytes: async () => enc(MD) },
      { path: 'b.bin', bytes: async () => new Uint8Array([0, 1, 2, 255]) },
      { path: 'gone.md', bytes: async () => Promise.reject(new Error('gone')) },
    ], (done) => progress.push(done));
    expect(r.docs.map((d) => d.document.path)).toEqual(['a.md', 'copy/a.md']);
    expect(r.docs[0]!.document.id).toBe(r.docs[1]!.document.id);
    expect(r.unreadable).toEqual(['b.bin', 'gone.md']);
    expect(progress).toEqual([0, 1, 2, 3, 4]);
    // A document larger than PWO opens is named as such; up to that size, a large document is read.
    const sized = await readDocuments([{ path: 'big.md', bytes: async () => enc(MD) }], () => undefined, undefined, 10);
    expect(sized).toMatchObject({ docs: [], tooLarge: ['big.md'], unreadable: [] });
  });
});

describe('ATLAS-027 the passages of a document that repeat each other, and those far from the rest', () => {
  it('pairs the passages very close in meaning, once, and lists those with no close passage in their document', async () => {
    const doc = (await readDocumentText('d.md', enc('# A\n\nOne two three four five.\n\nOne two three four five again.\n\nSomething else entirely here.\n')))!;
    const p = documentPassages(doc, 'abc');
    const [a, b, c] = p.paragraphs;
    const near: Record<string, { id: string; score: number; passage: null; centile: number }[]> = {
      [a!.id]: [{ id: b!.id, score: 0.74, passage: null, centile: 95 }],
      [b!.id]: [{ id: a!.id, score: 0.74, passage: null, centile: 95 }, { id: 'other#p1', score: 0.9, passage: null, centile: 99 }],
      [c!.id]: [{ id: a!.id, score: -0.3, passage: null, centile: 17 }],
    };
    const atlas = { neighbours: async (id: string) => near[id] ?? [] } as unknown as import('../src/folder/atlas/service').FolderAtlas;
    const r = await documentReport(atlas, p.paragraphs);
    expect(r.repeats.map(([x, y]) => [x.id, y.id])).toEqual([[a!.id, b!.id]]);
    expect(r.far.map((x) => x.id)).toEqual([c!.id]);
  });
});

describe('ATLAS-033, ATLAS-034 a passage and the place of a document', () => {
  it('finds the paragraph at the cursor by its text, a part of it, or the place shown; and where to show a passage', async () => {
    const { DocumentsCollection, passageTarget } = await import('../src/folder/atlas/documents-window');
    const c = await DocumentsCollection.from([
      { path: 'notes/coast.md', bytes: async () => enc(MD) },
      { path: 'talk.md', bytes: async () => enc('# Port\n\nBoats leave at dawn for the fishing grounds.\n') },
    ], 'test');
    const coast = c.docs.find((d) => d.document.path === 'notes/coast.md')!;
    const rain = coast.paragraphs[1]!;
    // The whole paragraph, as the editor gives it, or a part of it.
    expect(c.passageAt('notes/coast.md', { text: 'It rains mostly in the autumn, between October and December.' })?.id).toBe(rain.id);
    expect(c.passageAt('notes/coast.md', { text: '  it rains mostly in the AUTUMN, between ' })?.id).toBe(rain.id);
    // A row of a table, as a sheet or a table gives it.
    expect(c.passageAt('notes/coast.md', { text: 'October · heavy' })).toBeUndefined();
    // The place shown (a page, a slide): its first paragraph.
    expect(c.passageAt('notes/coast.md', { text: '', place: rain.place })?.id).toBe(rain.id);
    // Another document of the folder is never taken.
    expect(c.passageAt('talk.md', { text: 'It rains mostly in the autumn, between October and December.' })).toBeUndefined();
    expect(passageTarget(rain)).toEqual({ text: 'It rains mostly in the autumn, between October and December.', place: rain.place });
    c.dispose();
  });
});
