/**
 * IMG-007, IMG-008: where the metadata sit in a JPEG (application segments,
 * comments), a PNG (chunks) and a WebP (RIFF chunks) — read into one model
 * and written back around the untouched bytes of the pixels.
 */
import { unzlibSync, zlibSync } from 'fflate';
import { MetadataError, concat, crc32, fromLatin1, isLatin1, latin1, startsWith, text, utf8 } from './bytes';
import { buildIptc, parseIptc, type Dataset } from './iptc';
import { buildTiff, parseTiff, type Tiff } from './exif';
import { buildXmp, parseXmp, type Xmp } from './xmp';
import type { PictureFormat } from './types';

export interface PngText {
  keyword: string;
  value: string;
  kind: 'tEXt' | 'zTXt' | 'iTXt';
  compressed?: boolean;
  lang?: string;
  translated?: string;
}

/** A block of data listed as a whole and only removed: an unknown segment, Photoshop resources, a time stamp. */
export interface OtherBlock {
  id: string;
  name: string;
  value: string;
  group: 'other' | 'thumbnail';
  removed?: boolean;
}

export interface Model {
  format: PictureFormat;
  tiff?: Tiff;
  xmp?: Xmp;
  iptc: Dataset[];
  /** IPTC changed: Photoshop's digest of it is dropped. */
  iptcChanged?: boolean;
  texts: PngText[];
  comments: string[];
  others: OtherBlock[];
  /** Writes the picture with the model as it is now. */
  build(): Uint8Array;
}

const EXIF_ID = 'Exif\0\0';
const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0';
const XMP_EXT_ID = 'http://ns.adobe.com/xmp/extension/\0';
const PS_ID = 'Photoshop 3.0\0';
const XMP_KEYWORD = 'XML:com.adobe.xmp';

export function detect(b: Uint8Array): PictureFormat | undefined {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (startsWith(b, '\x89PNG\r\n\x1a\n')) return 'png';
  if (startsWith(b, 'RIFF') && startsWith(b, 'WEBP', 8)) return 'webp';
  return undefined;
}

export function parse(b: Uint8Array): Model {
  const format = detect(b);
  if (format === 'jpeg') return parseJpeg(b);
  if (format === 'png') return parsePng(b);
  if (format === 'webp') return parseWebp(b);
  throw new MetadataError('corrupt', 'format');
}

function safeTiff(b: Uint8Array): Tiff | undefined {
  try {
    return parseTiff(b);
  } catch {
    return undefined;
  }
}

const be16 = (n: number): Uint8Array => new Uint8Array([n >> 8, n & 0xff]);
const be32 = (n: number): Uint8Array => new Uint8Array([n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
const le32 = (n: number): Uint8Array => new Uint8Array([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24]);

// ---------------------------------------------------------------- JPEG

interface Segment {
  marker: number;
  data: Uint8Array;
}

interface PsResource {
  id: number;
  name: Uint8Array;
  data: Uint8Array;
}

function parsePhotoshop(b: Uint8Array): PsResource[] {
  const out: PsResource[] = [];
  let i = PS_ID.length;
  while (i + 12 <= b.length && startsWith(b, '8BIM', i)) {
    const id = (b[i + 4]! << 8) | b[i + 5]!;
    const nameLen = b[i + 6]!;
    const nameEnd = i + 6 + ((nameLen + 2) & ~1);
    const size = ((b[nameEnd]! << 24) | (b[nameEnd + 1]! << 16) | (b[nameEnd + 2]! << 8) | b[nameEnd + 3]!) >>> 0;
    const at = nameEnd + 4;
    if (at + size > b.length) break;
    out.push({ id, name: b.slice(i + 6, nameEnd), data: b.slice(at, at + size) });
    i = at + size + (size & 1);
  }
  return out;
}

function buildPhotoshop(list: PsResource[]): Uint8Array {
  return concat([
    fromLatin1(PS_ID),
    ...list.map((r) => concat([fromLatin1('8BIM'), be16(r.id), r.name, be32(r.data.length), r.data, new Uint8Array(r.data.length & 1)])),
  ]);
}

const PS_THUMBNAILS = new Set([0x0409, 0x040c]);
const PS_IPTC = 0x0404;
const PS_DIGEST = 0x0425;
/** Kept as they are: JFIF, the colour profile, Adobe's colour transform. */
const isStructural = (s: Segment): boolean =>
  (s.marker === 0xe0 && (startsWith(s.data, 'JFIF\0') || startsWith(s.data, 'JFXX\0'))) || (s.marker === 0xe2 && startsWith(s.data, 'ICC_PROFILE\0')) || (s.marker === 0xee && startsWith(s.data, 'Adobe'));

function segment(marker: number, data: Uint8Array): Uint8Array {
  if (data.length > 65533) throw new MetadataError('tooLarge', marker.toString(16));
  return concat([new Uint8Array([0xff, marker]), be16(data.length + 2), data]);
}

function parseJpeg(b: Uint8Array): Model {
  const segments: Segment[] = [];
  let i = 2;
  let rest = b.length;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw new MetadataError('corrupt', 'JPEG marker');
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) {
      rest = i;
      break;
    }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (len < 2 || i + 2 + len > b.length) throw new MetadataError('corrupt', 'JPEG segment');
    segments.push({ marker, data: b.slice(i + 4, i + 2 + len) });
    i += 2 + len;
  }
  const tail = b.slice(rest);
  const model: Model = { format: 'jpeg', iptc: [], texts: [], comments: [], others: [], build: () => new Uint8Array() };
  let ps: PsResource[] | undefined;
  const xmpExt: Segment[] = [];
  const kept: (Segment | 'meta')[] = [];
  const otherSegments = new Map<string, Segment>();
  for (const s of segments) {
    if (s.marker === 0xe1 && startsWith(s.data, EXIF_ID) && !model.tiff) {
      model.tiff = safeTiff(s.data.slice(EXIF_ID.length));
      if (!model.tiff) kept.push(s);
    } else if (s.marker === 0xe1 && startsWith(s.data, XMP_ID) && !model.xmp) model.xmp = parseXmp(text(s.data.slice(XMP_ID.length)));
    else if (s.marker === 0xe1 && startsWith(s.data, XMP_EXT_ID)) xmpExt.push(s);
    else if (s.marker === 0xed && startsWith(s.data, PS_ID) && !ps) ps = parsePhotoshop(s.data);
    else if (s.marker === 0xfe) model.comments.push(text(s.data));
    else if (s.marker >= 0xe0 && s.marker <= 0xef && !isStructural(s)) {
      const id = `app:${otherSegments.size}`;
      const ident = latin1(s.data.slice(0, 32)).split('\0')[0]!.replace(/[^\x20-\x7e]/g, '');
      otherSegments.set(id, s);
      model.others.push({ id, name: `APP${s.marker - 0xe0}${ident ? ` (${ident})` : ''}`, value: `${s.data.length} B`, group: 'other' });
      kept.push(s);
    } else kept.push(s);
  }
  // Metadata go after the leading JFIF segment.
  let first = 0;
  while (first < kept.length && (kept[first] as Segment).marker === 0xe0 && isStructural(kept[first] as Segment)) first++;
  kept.splice(first, 0, 'meta');
  if (ps) {
    model.iptc = parseIptc(ps.find((r) => r.id === PS_IPTC)?.data ?? new Uint8Array());
    if (ps.some((r) => PS_THUMBNAILS.has(r.id))) model.others.push({ id: 'ps:thumbnail', name: 'PhotoshopThumbnail', value: 'JPEG', group: 'thumbnail' });
    const rest = ps.filter((r) => r.id !== PS_IPTC && r.id !== PS_DIGEST && !PS_THUMBNAILS.has(r.id));
    if (rest.length) model.others.push({ id: 'ps:other', name: 'PhotoshopResources', value: String(rest.length), group: 'other' });
  }
  model.build = () => {
    const removed = (id: string): boolean => !!model.others.find((o) => o.id === id)?.removed;
    const meta: Uint8Array[] = [];
    const tiff = model.tiff && buildTiff(model.tiff);
    if (tiff) meta.push(segment(0xe1, concat([fromLatin1(EXIF_ID), tiff])));
    const xmp = model.xmp && buildXmp(model.xmp);
    if (xmp) {
      meta.push(segment(0xe1, concat([fromLatin1(XMP_ID), utf8(xmp)])));
      for (const s of xmpExt) meta.push(segment(s.marker, s.data));
    }
    if (ps || model.iptc.length) {
      const iptc = buildIptc(model.iptc);
      const resources = (ps ?? []).filter((r) => {
        if (r.id === PS_IPTC) return false;
        if (r.id === PS_DIGEST) return !model.iptcChanged;
        if (PS_THUMBNAILS.has(r.id)) return !removed('ps:thumbnail');
        return !removed('ps:other');
      });
      if (iptc) {
        const at = (ps ?? []).findIndex((r) => r.id === PS_IPTC);
        const r = { id: PS_IPTC, name: new Uint8Array([0, 0]), data: iptc };
        resources.splice(at < 0 ? resources.length : Math.min(at, resources.length), 0, r);
      }
      if (resources.length) meta.push(segment(0xed, buildPhotoshop(resources)));
    }
    for (const c of model.comments) meta.push(segment(0xfe, utf8(c)));
    const parts: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
    for (const k of kept) {
      if (k === 'meta') parts.push(...meta);
      else {
        const id = [...otherSegments].find(([, s]) => s === k)?.[0];
        if (id && removed(id)) continue;
        parts.push(segment(k.marker, k.data));
      }
    }
    parts.push(tail);
    return concat(parts);
  };
  return model;
}

// ---------------------------------------------------------------- PNG

interface Chunk {
  type: string;
  data: Uint8Array;
}

function pngChunk(c: Chunk): Uint8Array {
  const body = concat([fromLatin1(c.type), c.data]);
  return concat([be32(c.data.length), body, be32(crc32(body))]);
}

function readText(c: Chunk): PngText | undefined {
  const d = c.data;
  const nul = d.indexOf(0);
  if (nul < 1) return undefined;
  const keyword = latin1(d.slice(0, nul));
  try {
    if (c.type === 'tEXt') return { keyword, value: latin1(d.slice(nul + 1)), kind: 'tEXt' };
    if (c.type === 'zTXt') return { keyword, value: latin1(unzlibSync(d.slice(nul + 2))), kind: 'zTXt' };
    const compressed = d[nul + 1] === 1;
    const langEnd = d.indexOf(0, nul + 3);
    const transEnd = d.indexOf(0, langEnd + 1);
    if (langEnd < 0 || transEnd < 0) return undefined;
    const body = d.slice(transEnd + 1);
    return {
      keyword,
      value: new TextDecoder().decode(compressed ? unzlibSync(body) : body),
      kind: 'iTXt',
      compressed,
      lang: latin1(d.slice(nul + 3, langEnd)),
      translated: new TextDecoder().decode(d.slice(langEnd + 1, transEnd)),
    };
  } catch {
    return undefined;
  }
}

function writeText(t: PngText): Chunk {
  const key = fromLatin1(t.keyword + '\0');
  if (t.kind !== 'iTXt' && isLatin1(t.value)) {
    if (t.kind === 'zTXt') return { type: 'zTXt', data: concat([key, new Uint8Array([0]), zlibSync(fromLatin1(t.value))]) };
    return { type: 'tEXt', data: concat([key, fromLatin1(t.value)]) };
  }
  const body = t.compressed ? zlibSync(utf8(t.value)) : utf8(t.value);
  return { type: 'iTXt', data: concat([key, new Uint8Array([t.compressed ? 1 : 0, 0]), fromLatin1(t.lang ?? ''), new Uint8Array([0]), utf8(t.translated ?? ''), new Uint8Array([0]), body]) };
}

function parsePng(b: Uint8Array): Model {
  const chunks: Chunk[] = [];
  for (let i = 8; i + 12 <= b.length; ) {
    const n = ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
    if (i + 12 + n > b.length) throw new MetadataError('corrupt', 'PNG chunk');
    chunks.push({ type: latin1(b.slice(i + 4, i + 8)), data: b.slice(i + 8, i + 8 + n) });
    i += 12 + n;
  }
  const model: Model = { format: 'png', iptc: [], texts: [], comments: [], others: [], build: () => new Uint8Array() };
  const kept: Chunk[] = [];
  let time: Chunk | undefined;
  for (const c of chunks) {
    if (c.type === 'eXIf' && !model.tiff) {
      model.tiff = safeTiff(c.data);
      if (!model.tiff) kept.push(c);
    } else if (c.type === 'tEXt' || c.type === 'zTXt' || c.type === 'iTXt') {
      const t = readText(c);
      if (!t) kept.push(c);
      else if (t.keyword === XMP_KEYWORD && !model.xmp) model.xmp = parseXmp(t.value);
      else model.texts.push(t);
    } else if (c.type === 'tIME' && c.data.length === 7) {
      time = c;
      const d = c.data;
      const p = (n: number): string => String(n).padStart(2, '0');
      model.others.push({ id: 'png:tIME', name: 'ModifyDate', value: `${(d[0]! << 8) | d[1]!}-${p(d[2]!)}-${p(d[3]!)} ${p(d[4]!)}:${p(d[5]!)}:${p(d[6]!)} UTC`, group: 'other' });
    } else kept.push(c);
  }
  model.build = () => {
    const meta: Chunk[] = [];
    const tiff = model.tiff && buildTiff(model.tiff);
    if (tiff) meta.push({ type: 'eXIf', data: tiff });
    for (const t of model.texts) meta.push(writeText(t));
    const xmp = model.xmp && buildXmp(model.xmp);
    if (xmp) meta.push(writeText({ keyword: XMP_KEYWORD, value: xmp, kind: 'iTXt' }));
    if (time && !model.others.find((o) => o.id === 'png:tIME')?.removed) meta.push(time);
    const at = kept.findIndex((c) => c.type === 'IDAT' || c.type === 'fcTL');
    const order = [...kept.slice(0, at < 0 ? kept.length : at), ...meta, ...kept.slice(at < 0 ? kept.length : at)];
    return concat([b.slice(0, 8), ...order.map(pngChunk)]);
  };
  return model;
}

/** A PNG keyword: 1 to 79 Latin-1 printable characters, no leading, trailing or double space. */
export const validKeyword = (k: string): boolean => /^[\x21-\x7e\xa1-\xff]([\x20-\x7e\xa1-\xff]{0,77}[\x21-\x7e\xa1-\xff])?$/.test(k) && !k.includes('  ') && k !== XMP_KEYWORD;

// ---------------------------------------------------------------- WebP

function parseWebp(b: Uint8Array): Model {
  const chunks: Chunk[] = [];
  for (let i = 12; i + 8 <= b.length; ) {
    const n = (b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | (b[i + 7]! << 24)) >>> 0;
    if (i + 8 + n > b.length) throw new MetadataError('corrupt', 'WebP chunk');
    chunks.push({ type: latin1(b.slice(i, i + 4)), data: b.slice(i + 8, i + 8 + n) });
    i += 8 + n + (n & 1);
  }
  const model: Model = { format: 'webp', iptc: [], texts: [], comments: [], others: [], build: () => new Uint8Array() };
  const kept: Chunk[] = [];
  for (const c of chunks) {
    if (c.type === 'EXIF' && !model.tiff) {
      model.tiff = safeTiff(startsWith(c.data, EXIF_ID) ? c.data.slice(EXIF_ID.length) : c.data);
      if (!model.tiff) kept.push(c);
    } else if (c.type === 'XMP ' && !model.xmp) model.xmp = parseXmp(text(c.data));
    else kept.push(c);
  }
  model.build = () => {
    const tiff = model.tiff && buildTiff(model.tiff);
    const xmp = model.xmp && buildXmp(model.xmp);
    let list = kept.slice();
    if ((tiff || xmp) && list[0]?.type !== 'VP8X') list = [{ type: 'VP8X', data: vp8x(list) }, ...list];
    if (list[0]?.type === 'VP8X') {
      const data = list[0].data.slice();
      data[0] = (data[0]! & ~0x0c) | (tiff ? 0x08 : 0) | (xmp ? 0x04 : 0);
      list[0] = { type: 'VP8X', data };
    }
    if (tiff) list.push({ type: 'EXIF', data: tiff });
    if (xmp) list.push({ type: 'XMP ', data: utf8(xmp) });
    const body = concat(list.map((c) => concat([fromLatin1(c.type), le32(c.data.length), c.data, new Uint8Array(c.data.length & 1)])));
    return concat([fromLatin1('RIFF'), le32(body.length + 4), fromLatin1('WEBP'), body]);
  };
  return model;
}

/** The extended header of a simple WebP: its canvas size, and whether it has alpha. */
function vp8x(chunks: Chunk[]): Uint8Array {
  const image = chunks.find((c) => c.type === 'VP8 ' || c.type === 'VP8L');
  if (!image) throw new MetadataError('corrupt', 'WebP image');
  const d = image.data;
  let w: number;
  let h: number;
  let alpha = false;
  if (image.type === 'VP8 ') {
    w = (d[6]! | (d[7]! << 8)) & 0x3fff;
    h = (d[8]! | (d[9]! << 8)) & 0x3fff;
  } else {
    const bits = (d[1]! | (d[2]! << 8) | (d[3]! << 16) | (d[4]! << 24)) >>> 0;
    w = (bits & 0x3fff) + 1;
    h = ((bits >>> 14) & 0x3fff) + 1;
    alpha = ((bits >>> 28) & 1) === 1;
  }
  const out = new Uint8Array(10);
  out[0] = alpha ? 0x10 : 0;
  out.set([(w - 1) & 0xff, ((w - 1) >> 8) & 0xff, ((w - 1) >> 16) & 0xff], 4);
  out.set([(h - 1) & 0xff, ((h - 1) >> 8) & 0xff, ((h - 1) >> 16) & 0xff], 7);
  return out;
}
