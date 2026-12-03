/**
 * ATLAS-024, ATLAS-025: the text of a document of any format PWO reads, as
 * ordered units — headings and paragraphs, each with its place in the
 * document — read with the reader PWO opens the format with. The document is
 * never modified.
 */
import { detectFormat, type DocumentFormat } from '../../core/format';
import { readZip, readZipText } from '../../core/zip';
import { isTextRun, type Block, type RichDocument } from '../../document/model';
import { parseKey } from '../../sheet/address';
import { t } from '../../i18n';

/** Where a unit is in its document, to open it there. */
export type Place =
  | { kind: 'block'; index: number }
  | { kind: 'slide'; index: number }
  | { kind: 'sheet'; name: string; row: number }
  | { kind: 'page'; index: number }
  | { kind: 'line'; index: number }
  | { kind: 'chapter'; index: number; block: number };

/** A heading (with its level) or a paragraph. */
export interface TextUnitAt {
  text: string;
  level?: number;
  place: Place;
}

export interface DocumentText {
  path: string;
  title: string;
  units: TextUnitAt[];
  /** A PDF without a layer of text (scanned): nothing to read. */
  scanned?: boolean;
}

/** A PDF opened for its text (pdf.js), injected in tests. */
export type PdfPages = (bytes: Uint8Array) => Promise<{ pages: string[][]; close?: () => Promise<void> }>;

const appPdfPages: PdfPages = async (bytes) => {
  const { appPdfLoader, pageLines } = await import('../../pseudo/formats/pdf-text');
  const { doc, close } = await appPdfLoader(bytes);
  const pages: string[][] = [];
  for (let n = 1; n <= doc.numPages; n++) pages.push(pageLines((await (await doc.getPage(n)).getTextContent()).items));
  return { pages, ...(close ? { close } : {}) };
};

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const titleOf = (path: string): string => nameOf(path).replace(/\.[^.]+$/, '') || nameOf(path);
const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
const extensionOf = (path: string): string => (/\.([^./]+)$/.exec(path)?.[1] ?? '').toLowerCase();

/** The units of a rich document: its headings and paragraphs, a row of a table as one paragraph. */
export function richUnits(doc: RichDocument, chapter?: number): TextUnitAt[] {
  const out: TextUnitAt[] = [];
  const at = (index: number): Place => (chapter === undefined ? { kind: 'block', index } : { kind: 'chapter', index: chapter, block: index });
  const text = (b: Block): string => (b.type === 'paragraph' ? b.runs.map((r) => (isTextRun(r) ? r.text : '')).join('') : '');
  doc.blocks.forEach((b, index) => {
    if (b.type === 'paragraph') {
      if (b.style === 'code') return;
      const s = clean(text(b));
      if (!s) return;
      const level = /^h([1-6])$/.exec(b.style)?.[1];
      out.push({ text: s, ...(level ? { level: Number(level) } : {}), place: at(index) });
    } else if (b.type === 'table') {
      for (const row of b.rows) {
        const s = row.map((c) => clean(c.blocks.map(text).join(' '))).filter(Boolean).join(' · ');
        if (s) out.push({ text: s, place: at(index) });
      }
    }
  });
  return out;
}

/** The units of plain text: paragraphs between blank lines. */
export function plainUnits(text: string): TextUnitAt[] {
  const out: TextUnitAt[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let start = -1;
  let buf: string[] = [];
  const flush = (): void => {
    const s = clean(buf.join(' '));
    if (s) out.push({ text: s, place: { kind: 'line', index: start } });
    buf = [];
    start = -1;
  };
  lines.forEach((line, i) => {
    if (!line.trim()) return flush();
    if (start < 0) start = i;
    buf.push(line);
  });
  flush();
  return out;
}

/** The units of HTML (or XHTML): its headings, paragraphs, items and rows. */
export function htmlUnits(html: string, chapter?: number): TextUnitAt[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: TextUnitAt[] = [];
  let index = 0;
  const place = (): Place => (chapter === undefined ? { kind: 'block', index } : { kind: 'chapter', index: chapter, block: index });
  for (const el of Array.from(doc.body?.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, tr, blockquote, dt, dd, figcaption, pre') ?? [])) {
    // The innermost blocks only: a paragraph inside an item is read once.
    if (el.querySelector('p, li, tr, blockquote, h1, h2, h3, h4, h5, h6') && !/^H[1-6]$/.test(el.tagName)) continue;
    if (el.tagName === 'PRE') continue;
    const s = clean(el.tagName === 'TR' ? Array.from(el.children).map((c) => c.textContent ?? '').filter((x) => x.trim()).join(' · ') : (el.textContent ?? ''));
    if (!s) continue;
    const level = /^H([1-6])$/.exec(el.tagName)?.[1];
    out.push({ text: s, ...(level ? { level: Number(level) } : {}), place: place() });
    index++;
  }
  return out;
}

/** RTF is ASCII with escapes (Windows-1252), sometimes saved as UTF-8. */
function decodeRtf(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** The units of RTF: its paragraphs, the control words left out. */
export function rtfUnits(rtf: string): TextUnitAt[] {
  let depth = 0;
  let skip = -1;
  let s = '';
  for (let i = 0; i < rtf.length; i++) {
    const c = rtf[i]!;
    if (c === '{') {
      depth++;
      // Destinations not shown: fonts, colours, styles, pictures, information…
      if (skip < 0 && /^\{\\(\*|fonttbl|colortbl|stylesheet|info|pict|header|footer|listtable|listoverridetable)/.test(rtf.slice(i, i + 20))) skip = depth;
      continue;
    }
    if (c === '}') {
      if (skip === depth) skip = -1;
      depth--;
      continue;
    }
    if (c === '\\') {
      const m = /^\\([a-z]+)(-?\d+)? ?|^\\'([0-9a-f]{2})|^\\([\\{}])/i.exec(rtf.slice(i));
      if (!m) continue;
      i += m[0].length - 1;
      if (skip >= 0) continue;
      if (m[3]) s += new TextDecoder('windows-1252').decode(new Uint8Array([parseInt(m[3], 16)]));
      else if (m[4]) s += m[4];
      else if (m[1] === 'par' || m[1] === 'line') s += '\n\n';
      else if (m[1] === 'tab') s += ' ';
      else if (m[1] === 'u' && m[2]) {
        s += String.fromCharCode((Number(m[2]) + 65536) % 65536);
        if (rtf[i + 1] === '?') i++;
      }
      continue;
    }
    if (skip < 0 && c !== '\r' && c !== '\n') s += c;
  }
  return plainUnits(s);
}

/** The units of an EPUB: its chapters in the order of reading. */
export function epubUnits(bytes: Uint8Array): TextUnitAt[] {
  const zip = readZip(bytes);
  const container = readZipText(zip, 'META-INF/container.xml') ?? '';
  const opfPath = /full-path="([^"]+)"/.exec(container)?.[1];
  if (!opfPath) return [];
  const opf = new DOMParser().parseFromString(readZipText(zip, opfPath) ?? '', 'application/xml');
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const items = new Map(Array.from(opf.getElementsByTagName('item')).map((i) => [i.getAttribute('id') ?? '', i.getAttribute('href') ?? '']));
  const out: TextUnitAt[] = [];
  Array.from(opf.getElementsByTagName('itemref')).forEach((ref, chapter) => {
    const href = items.get(ref.getAttribute('idref') ?? '');
    const html = href ? readZipText(zip, base + decodeURIComponent(href)) : undefined;
    if (html) out.push(...htmlUnits(html, chapter));
  });
  return out;
}

/** The units of a PDF: a heading for each page, its lines joined into paragraphs. */
async function pdfUnits(bytes: Uint8Array, pdfPages: PdfPages): Promise<{ units: TextUnitAt[]; scanned: boolean }> {
  const { pages, close } = await pdfPages(bytes);
  try {
    const out: TextUnitAt[] = [];
    let chars = 0;
    pages.forEach((lines, index) => {
      out.push({ text: t('atlas.page', { n: index + 1 }), level: 1, place: { kind: 'page', index } });
      let buf = '';
      for (const raw of lines) {
        const line = clean(raw);
        chars += line.length;
        if (!line) continue;
        // A word cut at the end of a line is joined again.
        buf = buf.endsWith('-') ? buf.slice(0, -1) + line : buf ? `${buf} ${line}` : line;
        if (/[.!?:;»"”)]$/.test(line) || buf.length > 700) {
          out.push({ text: buf, place: { kind: 'page', index } });
          buf = '';
        }
      }
      if (buf) out.push({ text: buf, place: { kind: 'page', index } });
    });
    return { units: out, scanned: pages.length > 0 && chars < 20 * pages.length };
  } finally {
    await close?.();
  }
}

/** The units of a presentation: a heading for each slide (its first line), then its texts and notes. */
async function slideUnits(format: 'pptx' | 'odp', bytes: Uint8Array): Promise<TextUnitAt[]> {
  const { readPresentation } = await import('../../slides/io');
  const out: TextUnitAt[] = [];
  readPresentation(format, bytes).slides.forEach((slide, index) => {
    const texts = slide.shapes.flatMap((s) => s.paragraphs.map((p) => clean(p.runs.map((r) => (isTextRun(r) ? r.text : '')).join('')))).filter(Boolean);
    out.push({ text: texts[0] ?? t('atlas.slide', { n: index + 1 }), level: 1, place: { kind: 'slide', index } });
    for (const s of texts.slice(1)) out.push({ text: s, place: { kind: 'slide', index } });
    if (slide.notes?.trim()) out.push({ text: clean(slide.notes), place: { kind: 'slide', index } });
  });
  return out;
}

/** The units of a workbook: a heading for each sheet, then each row holding text, as one paragraph. */
async function sheetUnits(format: 'xlsx' | 'ods' | 'csv', bytes: Uint8Array, path: string): Promise<TextUnitAt[]> {
  const { readWorkbook } = await import('../../sheet/io');
  const out: TextUnitAt[] = [];
  for (const sheet of readWorkbook(format, bytes, titleOf(path)).sheets) {
    const rows = new Map<number, { col: number; text: string }[]>();
    for (const [ref, cell] of sheet.cells) {
      // Numbers have no meaning to read: only the cells of text.
      if (typeof cell.value !== 'string' || !/\p{L}/u.test(cell.value)) continue;
      // Keys are "row,col", from 0; the row is said from 1, as in the sheet.
      const [r, col] = parseKey(ref);
      const row = r + 1;
      rows.set(row, [...(rows.get(row) ?? []), { col, text: clean(cell.value) }]);
    }
    if (!rows.size) continue;
    out.push({ text: sheet.name, level: 1, place: { kind: 'sheet', name: sheet.name, row: 0 } });
    for (const [row, cells] of [...rows].sort((a, b) => a[0] - b[0])) out.push({ text: cells.sort((a, b) => a.col - b.col).map((c) => c.text).join(' · '), place: { kind: 'sheet', name: sheet.name, row } });
  }
  return out;
}

const RICH: readonly DocumentFormat[] = ['docx', 'odt', 'md', 'mdz', 'tex', 'texzip', 'jl', 'marimo'];

/** ATLAS-024: the text of a document, or null when PWO reads no text in it (a picture, a database…). */
export async function readDocumentText(path: string, bytes: Uint8Array, pdfPages: PdfPages = appPdfPages): Promise<DocumentText | null> {
  const title = titleOf(path);
  const ext = extensionOf(path);
  const head = new TextDecoder().decode(bytes.subarray(0, 8));
  if (head.startsWith('{\\rtf')) return { path, title, units: rtfUnits(decodeRtf(bytes)) };
  if (ext === 'epub') return { path, title, units: epubUnits(bytes) };
  const format = detectFormat(path, bytes);
  if (!format) return null;
  if ((RICH as readonly string[]).includes(format)) {
    const { readDocument } = await import('../../document/io');
    return { path, title, units: richUnits(await readDocument(format as Parameters<typeof readDocument>[0], bytes)) };
  }
  if (format === 'pptx' || format === 'odp') return { path, title, units: await slideUnits(format, bytes) };
  if (format === 'xlsx' || format === 'ods' || format === 'csv') return { path, title, units: await sheetUnits(format, bytes, path) };
  if (format === 'pdf') {
    const { units, scanned } = await pdfUnits(bytes, pdfPages);
    return { path, title, units: scanned ? [] : units, ...(scanned ? { scanned: true } : {}) };
  }
  if (format === 'text') {
    const text = new TextDecoder().decode(bytes);
    if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return { path, title, units: htmlUnits(text) };
    // Source code and data have no paragraphs to read.
    if (!['txt', 'text', 'rst', 'adoc', 'asciidoc', 'org', 'nfo', 'log'].includes(ext) && !/^(readme|license|licence|copying|authors|changelog|install|news|todo)$/i.test(nameOf(path))) return null;
    return { path, title, units: plainUnits(text) };
  }
  return null;
}
