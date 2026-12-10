/**
 * IMG-007, IMG-008: EXIF — a TIFF structure of tagged fields in directories
 * (IFD0, the EXIF, GPS and interoperability directories, IFD1 holding the
 * thumbnail) — read, edited and written again with the byte order it had.
 */
import { MetadataError, concat, fromLatin1, latin1, text, utf8 } from './bytes';
import type { AddableField, MetaField, MetaGroup } from './types';

export type IfdName = 'ifd0' | 'exif' | 'interop' | 'gps' | 'ifd1';

export interface Entry {
  tag: number;
  type: number;
  count: number;
  /** The value's bytes, in the TIFF's byte order. */
  data: Uint8Array;
}

export interface Tiff {
  /** Little-endian ("II") or big-endian ("MM"). */
  le: boolean;
  ifds: Record<IfdName, Entry[]>;
  /** The JPEG thumbnail of IFD1. */
  thumbnail?: Uint8Array;
}

const BYTE = 1;
const ASCII = 2;
const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;
const UNDEFINED = 7;
const SRATIONAL = 10;
/** Size of one value of each type (1 to 12). */
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

const POINTER: Record<number, IfdName> = { 0x8769: 'exif', 0x8825: 'gps' };
const INTEROP_POINTER = 0xa005;
const THUMB_OFFSET = 0x0201;
const THUMB_LENGTH = 0x0202;
export const ORIENTATION = 0x0112;

const NAMES: Record<IfdName, Record<number, string>> = {
  ifd0: {
    0x0100: 'ImageWidth', 0x0101: 'ImageHeight', 0x0102: 'BitsPerSample', 0x0103: 'Compression', 0x0106: 'PhotometricInterpretation',
    0x010e: 'ImageDescription', 0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0115: 'SamplesPerPixel',
    0x011a: 'XResolution', 0x011b: 'YResolution', 0x011c: 'PlanarConfiguration', 0x0128: 'ResolutionUnit', 0x0131: 'Software',
    0x0132: 'ModifyDate', 0x013b: 'Artist', 0x013e: 'WhitePoint', 0x013f: 'PrimaryChromaticities', 0x0211: 'YCbCrCoefficients',
    0x0212: 'YCbCrSubSampling', 0x0213: 'YCbCrPositioning', 0x0214: 'ReferenceBlackWhite', 0x4746: 'Rating', 0x4749: 'RatingPercent',
    0x8298: 'Copyright', 0x9c9b: 'XPTitle', 0x9c9c: 'XPComment', 0x9c9d: 'XPAuthor', 0x9c9e: 'XPKeywords', 0x9c9f: 'XPSubject',
    0xc4a5: 'PrintIM',
  },
  exif: {
    0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8822: 'ExposureProgram', 0x8827: 'ISO', 0x8830: 'SensitivityType',
    0x8832: 'RecommendedExposureIndex', 0x9000: 'ExifVersion', 0x9003: 'DateTimeOriginal', 0x9004: 'CreateDate',
    0x9010: 'OffsetTime', 0x9011: 'OffsetTimeOriginal', 0x9012: 'OffsetTimeDigitized', 0x9101: 'ComponentsConfiguration',
    0x9102: 'CompressedBitsPerPixel', 0x9201: 'ShutterSpeedValue', 0x9202: 'ApertureValue', 0x9203: 'BrightnessValue',
    0x9204: 'ExposureCompensation', 0x9205: 'MaxApertureValue', 0x9206: 'SubjectDistance', 0x9207: 'MeteringMode',
    0x9208: 'LightSource', 0x9209: 'Flash', 0x920a: 'FocalLength', 0x9214: 'SubjectArea', 0x927c: 'MakerNote',
    0x9286: 'UserComment', 0x9290: 'SubSecTime', 0x9291: 'SubSecTimeOriginal', 0x9292: 'SubSecTimeDigitized',
    0xa000: 'FlashpixVersion', 0xa001: 'ColorSpace', 0xa002: 'ExifImageWidth', 0xa003: 'ExifImageHeight',
    0xa20e: 'FocalPlaneXResolution', 0xa20f: 'FocalPlaneYResolution', 0xa210: 'FocalPlaneResolutionUnit',
    0xa217: 'SensingMethod', 0xa300: 'FileSource', 0xa301: 'SceneType', 0xa401: 'CustomRendered', 0xa402: 'ExposureMode',
    0xa403: 'WhiteBalance', 0xa404: 'DigitalZoomRatio', 0xa405: 'FocalLengthIn35mmFormat', 0xa406: 'SceneCaptureType',
    0xa407: 'GainControl', 0xa408: 'Contrast', 0xa409: 'Saturation', 0xa40a: 'Sharpness', 0xa40c: 'SubjectDistanceRange',
    0xa420: 'ImageUniqueID', 0xa430: 'OwnerName', 0xa431: 'SerialNumber', 0xa432: 'LensInfo', 0xa433: 'LensMake',
    0xa434: 'LensModel', 0xa435: 'LensSerialNumber',
  },
  interop: { 0x0001: 'InteropIndex', 0x0002: 'InteropVersion' },
  gps: {
    0x00: 'GPSVersionID', 0x01: 'GPSLatitudeRef', 0x02: 'GPSLatitude', 0x03: 'GPSLongitudeRef', 0x04: 'GPSLongitude',
    0x05: 'GPSAltitudeRef', 0x06: 'GPSAltitude', 0x07: 'GPSTimeStamp', 0x08: 'GPSSatellites', 0x09: 'GPSStatus',
    0x0a: 'GPSMeasureMode', 0x0b: 'GPSDOP', 0x0c: 'GPSSpeedRef', 0x0d: 'GPSSpeed', 0x0e: 'GPSTrackRef', 0x0f: 'GPSTrack',
    0x10: 'GPSImgDirectionRef', 0x11: 'GPSImgDirection', 0x12: 'GPSMapDatum', 0x13: 'GPSDestLatitudeRef',
    0x14: 'GPSDestLatitude', 0x15: 'GPSDestLongitudeRef', 0x16: 'GPSDestLongitude', 0x17: 'GPSDestBearingRef',
    0x18: 'GPSDestBearing', 0x19: 'GPSDestDistanceRef', 0x1a: 'GPSDestDistance', 0x1b: 'GPSProcessingMethod',
    0x1c: 'GPSAreaInformation', 0x1d: 'GPSDateStamp', 0x1e: 'GPSDifferential', 0x1f: 'GPSHPositioningError',
  },
  ifd1: {},
};

/** Fields a picture may be given: their directory, tag and type. */
const ADDABLE: [IfdName, number, number][] = [
  ['ifd0', 0x010e, ASCII], ['ifd0', 0x013b, ASCII], ['ifd0', 0x8298, ASCII], ['exif', 0x9003, ASCII], ['exif', 0x9004, ASCII],
  ['exif', 0x9011, ASCII], ['ifd0', 0x0132, ASCII], ['ifd0', 0x010f, ASCII], ['ifd0', 0x0110, ASCII], ['ifd0', 0x0131, ASCII],
  ['ifd0', ORIENTATION, SHORT], ['ifd0', 0x4746, SHORT], ['ifd0', 0x9c9b, BYTE], ['ifd0', 0x9c9c, BYTE], ['ifd0', 0x9c9d, BYTE],
  ['ifd0', 0x9c9e, BYTE], ['ifd0', 0x9c9f, BYTE], ['exif', 0x9286, UNDEFINED], ['exif', 0xa430, ASCII], ['exif', 0xa431, ASCII],
  ['exif', 0xa433, ASCII], ['exif', 0xa434, ASCII], ['exif', 0xa420, ASCII], ['gps', 0x06, RATIONAL], ['gps', 0x1d, ASCII],
  ['gps', 0x07, RATIONAL], ['gps', 0x11, RATIONAL], ['gps', 0x12, ASCII],
];

/** Text kept in BYTE fields as UCS-2 (Windows). */
const XP = new Set([0x9c9b, 0x9c9c, 0x9c9d, 0x9c9e, 0x9c9f]);
/** UNDEFINED fields starting with an 8-byte character code. */
const CODED: Record<string, true> = { 'exif:9286': true, 'gps:001b': true, 'gps:001c': true };
/** UNDEFINED fields holding four ASCII characters. */
const VERSION: Record<string, true> = { 'exif:9000': true, 'exif:a000': true, 'interop:0002': true };
const MAKER_NOTE = 'exif:927c';

const hex4 = (n: number): string => n.toString(16).padStart(4, '0');
export const fieldId = (ifd: IfdName, tag: number): string => `${ifd}:${hex4(tag)}`;
const groupOf = (ifd: IfdName): MetaGroup => (ifd === 'gps' ? 'gps' : ifd === 'ifd1' ? 'thumbnail' : 'exif');
export const tagName = (ifd: IfdName, tag: number): string => NAMES[ifd][tag] ?? `Tag0x${hex4(tag)}`;

export const POSITION_ID = 'gps:position';
export const THUMBNAIL_ID = 'thumbnail:image';

// ---------------------------------------------------------------- reading

export function parseTiff(b: Uint8Array): Tiff {
  if (b.length < 8) throw new MetadataError('corrupt', 'TIFF header');
  const le = b[0] === 0x49 && b[1] === 0x49;
  if (!le && !(b[0] === 0x4d && b[1] === 0x4d)) throw new MetadataError('corrupt', 'TIFF byte order');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = (o: number): number => dv.getUint16(o, le);
  const u32 = (o: number): number => dv.getUint32(o, le);
  if (u16(2) !== 42) throw new MetadataError('corrupt', 'TIFF magic');
  const seen = new Set<number>();
  const tiff: Tiff = { le, ifds: { ifd0: [], exif: [], interop: [], gps: [], ifd1: [] } };

  const readIfd = (offset: number, name: IfdName): number => {
    if (!offset || seen.has(offset) || offset + 2 > b.length) return 0;
    seen.add(offset);
    const n = u16(offset);
    if (offset + 2 + n * 12 + 4 > b.length) throw new MetadataError('corrupt', 'IFD outside the data');
    const subs: [number, IfdName][] = [];
    let thumbOffset = -1;
    let thumbLength = -1;
    let strips = false;
    for (let i = 0; i < n; i++) {
      const e = offset + 2 + i * 12;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      const size = SIZE[type];
      if (!size) continue;
      const total = size * count;
      const at = total > 4 ? u32(e + 8) : e + 8;
      if (at + total > b.length) continue;
      const data = b.slice(at, at + total);
      const num = (): number => (type === SHORT ? u16(e + 8) : u32(e + 8));
      if (name === 'ifd0' && POINTER[tag]) subs.push([num(), POINTER[tag]!]);
      else if (name === 'exif' && tag === INTEROP_POINTER) subs.push([num(), 'interop']);
      else if (name === 'ifd1' && tag === THUMB_OFFSET) thumbOffset = num();
      else if (name === 'ifd1' && tag === THUMB_LENGTH) thumbLength = num();
      else {
        if (name === 'ifd1' && (tag === 0x0111 || tag === 0x0117)) strips = true;
        tiff.ifds[name].push({ tag, type, count, data });
      }
    }
    for (const [at, sub] of subs) readIfd(at, sub);
    if (name === 'ifd1') {
      // Only JPEG thumbnails are kept; a thumbnail in strips is dropped with IFD1.
      if (!strips && thumbOffset > 0 && thumbLength > 0 && thumbOffset + thumbLength <= b.length) tiff.thumbnail = b.slice(thumbOffset, thumbOffset + thumbLength);
      else tiff.ifds.ifd1 = [];
    }
    return u32(offset + 2 + n * 12);
  };
  const next = readIfd(u32(4), 'ifd0');
  readIfd(next, 'ifd1');
  return tiff;
}

function numbers(e: Entry, le: boolean): number[] {
  const dv = new DataView(e.data.buffer, e.data.byteOffset, e.data.byteLength);
  const out: number[] = [];
  for (let i = 0; i < e.count; i++) {
    switch (e.type) {
      case 1: case 7: out.push(dv.getUint8(i)); break;
      case 6: out.push(dv.getInt8(i)); break;
      case 3: out.push(dv.getUint16(i * 2, le)); break;
      case 8: out.push(dv.getInt16(i * 2, le)); break;
      case 4: out.push(dv.getUint32(i * 4, le)); break;
      case 9: out.push(dv.getInt32(i * 4, le)); break;
      case 5: out.push(dv.getUint32(i * 8, le), dv.getUint32(i * 8 + 4, le)); break;
      case 10: out.push(dv.getInt32(i * 8, le), dv.getInt32(i * 8 + 4, le)); break;
      case 11: out.push(dv.getFloat32(i * 4, le)); break;
      case 12: out.push(dv.getFloat64(i * 8, le)); break;
    }
  }
  return out;
}

const hex = (b: Uint8Array): string => Array.from(b, (c) => c.toString(16).padStart(2, '0')).join(' ');

function ucs2(b: Uint8Array, le: boolean): string {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(le ? b[i]! | (b[i + 1]! << 8) : (b[i]! << 8) | b[i + 1]!);
  return s.replace(/\0+$/, '');
}

/** The text of a field, as edited. */
function valueText(ifd: IfdName, e: Entry, le: boolean): { value: string; editable: boolean } {
  const key = fieldId(ifd, e.tag);
  if (e.type === ASCII) return { value: text(e.data).replace(/\0+$/, '').replace(/\0/g, '\n'), editable: true };
  if (ifd === 'ifd0' && XP.has(e.tag)) return { value: ucs2(e.data, true), editable: true };
  if (CODED[key] && e.type === UNDEFINED) {
    const code = latin1(e.data.slice(0, 8));
    const rest = e.data.slice(8);
    const value = code.startsWith('UNICODE') ? ucs2(rest, le) : text(rest);
    return { value: value.replace(/[\0 ]+$/, ''), editable: true };
  }
  if (VERSION[key] && e.type === UNDEFINED) return { value: latin1(e.data), editable: true };
  if (key === MAKER_NOTE) return { value: `${e.data.length} B`, editable: false };
  if (e.type === UNDEFINED) return e.data.length > 64 ? { value: `${e.data.length} B`, editable: false } : { value: hex(e.data), editable: true };
  const n = numbers(e, le);
  if (e.type === RATIONAL || e.type === SRATIONAL) {
    const parts: string[] = [];
    for (let i = 0; i < n.length; i += 2) parts.push(`${n[i]}/${n[i + 1]}`);
    return { value: parts.join(' '), editable: true };
  }
  if (e.count > 64) return { value: `${e.data.length} B`, editable: false };
  return { value: n.join(' '), editable: true };
}

/** Degrees from the three rationals of a latitude or longitude. */
function degrees(e: Entry | undefined, le: boolean): number | undefined {
  if (!e || (e.type !== RATIONAL && e.type !== SRATIONAL)) return undefined;
  const n = numbers(e, le);
  let deg = 0;
  for (let i = 0; i < n.length && i < 6; i += 2) if (n[i + 1]) deg += n[i]! / n[i + 1]! / 60 ** (i / 2);
  return deg;
}

const decimal = (x: number): string => String(Number(x.toFixed(6)));

/** Its GPS position as decimal coordinates, when it has one. */
function position(t: Tiff): string | undefined {
  const gps = t.ifds.gps;
  const find = (tag: number): Entry | undefined => gps.find((e) => e.tag === tag);
  const lat = degrees(find(0x02), t.le);
  const lon = degrees(find(0x04), t.le);
  if (lat === undefined || lon === undefined) return undefined;
  const latRef = latin1(find(0x01)?.data ?? new Uint8Array()).charAt(0);
  const lonRef = latin1(find(0x03)?.data ?? new Uint8Array()).charAt(0);
  return `${decimal(latRef === 'S' ? -lat : lat)}, ${decimal(lonRef === 'W' ? -lon : lon)}`;
}

export function tiffFields(t: Tiff): MetaField[] {
  const out: MetaField[] = [];
  const where = position(t);
  if (where) out.push({ group: 'gps', id: POSITION_ID, name: 'GPSPosition', value: where, editable: true });
  for (const ifd of ['ifd0', 'exif', 'interop', 'gps'] as const) {
    for (const e of t.ifds[ifd]) out.push({ group: groupOf(ifd), id: fieldId(ifd, e.tag), name: tagName(ifd, e.tag), ...valueText(ifd, e, t.le) });
  }
  if (t.thumbnail) out.push({ group: 'thumbnail', id: THUMBNAIL_ID, name: 'ThumbnailImage', value: `JPEG, ${t.thumbnail.length} B`, editable: false });
  return out;
}

export function tiffAddable(t: Tiff | undefined): AddableField[] {
  const has = (ifd: IfdName, tag: number): boolean => !!t?.ifds[ifd].some((e) => e.tag === tag);
  const out: AddableField[] = [];
  if (!t || !position(t)) out.push({ group: 'gps', id: POSITION_ID, name: 'GPSPosition' });
  for (const [ifd, tag] of ADDABLE) if (!has(ifd, tag)) out.push({ group: groupOf(ifd), id: fieldId(ifd, tag), name: tagName(ifd, tag) });
  return out;
}

// ---------------------------------------------------------------- editing

export const emptyTiff = (): Tiff => ({ le: true, ifds: { ifd0: [], exif: [], interop: [], gps: [], ifd1: [] } });

function parseId(id: string): [IfdName, number] {
  const [ifd, tag] = id.split(':');
  if (!ifd || !(ifd in NAMES) || !tag || !/^[0-9a-f]{4}$/.test(tag)) throw new MetadataError('value', id);
  return [ifd as IfdName, parseInt(tag, 16)];
}

function writer(count: number, size: number): [Uint8Array, DataView] {
  const data = new Uint8Array(count * size);
  return [data, new DataView(data.buffer)];
}

function encodeUcs2(s: string, le: boolean, nul: boolean): Uint8Array {
  const chars = [...s].flatMap((c) => {
    const code = c.codePointAt(0)!;
    return code > 0xffff ? [0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff)] : [code];
  });
  if (nul) chars.push(0);
  const [data, dv] = writer(chars.length, 2);
  chars.forEach((c, i) => dv.setUint16(i * 2, c, le));
  return data;
}

/** A rational from `3/4`, `0.75` or `8`. */
function toFraction(token: string, signed: boolean): [number, number] {
  const max = signed ? 0x7fffffff : 0xffffffff;
  const m = /^(-?\d+)\/(\d+)$/.exec(token);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (!b || Math.abs(a) > max || b > max || (!signed && a < 0)) throw new MetadataError('value', token);
    return [a, b];
  }
  if (!/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(token)) throw new MetadataError('value', token);
  const x = Number(token);
  if (!signed && x < 0) throw new MetadataError('value', token);
  let d = 1;
  while (d < 1e6 && Math.abs(Math.round(x * d) - x * d) > 1e-9) d *= 10;
  const n = Math.round(x * d);
  if (Math.abs(n) > max) throw new MetadataError('value', token);
  return [n, d];
}

const RANGES: Record<number, [number, number]> = { 1: [0, 0xff], 6: [-0x80, 0x7f], 3: [0, 0xffff], 8: [-0x8000, 0x7fff], 4: [0, 0xffffffff], 9: [-0x80000000, 0x7fffffff], 7: [0, 0xff] };

/** The entry holding `value`, of the type of the field. */
function encode(ifd: IfdName, tag: number, type: number, value: string, le: boolean): Entry {
  const key = fieldId(ifd, tag);
  if (type === ASCII) {
    const data = concat([utf8(value.replace(/\n/g, '\0')), new Uint8Array([0])]);
    return { tag, type, count: data.length, data };
  }
  if (ifd === 'ifd0' && XP.has(tag)) {
    const data = encodeUcs2(value, true, true);
    return { tag, type: BYTE, count: data.length, data };
  }
  if (CODED[key]) {
    const plain = /^[\x00-\x7f]*$/.test(value);
    const data = concat([fromLatin1(plain ? 'ASCII\0\0\0' : 'UNICODE\0'), plain ? utf8(value) : encodeUcs2(value, le, false)]);
    return { tag, type: UNDEFINED, count: data.length, data };
  }
  if (VERSION[key]) {
    if (!/^[\x20-\x7e]{4}$/.test(value)) throw new MetadataError('value', value);
    return { tag, type: UNDEFINED, count: 4, data: fromLatin1(value) };
  }
  const tokens = value.trim().split(/[\s,]+/).filter(Boolean);
  if (!tokens.length) throw new MetadataError('value', value);
  if (type === RATIONAL || type === SRATIONAL) {
    const [data, dv] = writer(tokens.length, 8);
    tokens.forEach((tk, i) => {
      const [a, b] = toFraction(tk, type === SRATIONAL);
      if (type === SRATIONAL) dv.setInt32(i * 8, a, le);
      else dv.setUint32(i * 8, a, le);
      dv.setUint32(i * 8 + 4, b, le);
    });
    return { tag, type, count: tokens.length, data };
  }
  if (type === 11 || type === 12) {
    const [data, dv] = writer(tokens.length, SIZE[type]!);
    tokens.forEach((tk, i) => {
      const x = Number(tk);
      if (!Number.isFinite(x)) throw new MetadataError('value', tk);
      if (type === 11) dv.setFloat32(i * 4, x, le);
      else dv.setFloat64(i * 8, x, le);
    });
    return { tag, type, count: tokens.length, data };
  }
  const range = RANGES[type];
  if (!range) throw new MetadataError('value', value);
  const ints = tokens.map((tk) => (type === UNDEFINED ? parseInt(tk, 16) : /^-?\d+$/.test(tk) ? Number(tk) : NaN));
  if (ints.some((x, i) => !Number.isInteger(x) || x < range[0] || x > range[1] || (type === UNDEFINED && !/^[0-9a-f]{1,2}$/i.test(tokens[i]!)))) throw new MetadataError('value', value);
  const [data, dv] = writer(ints.length, SIZE[type]!);
  ints.forEach((x, i) => {
    switch (type) {
      case 1: case 7: dv.setUint8(i, x); break;
      case 6: dv.setInt8(i, x); break;
      case 3: dv.setUint16(i * 2, x, le); break;
      case 8: dv.setInt16(i * 2, x, le); break;
      case 4: dv.setUint32(i * 4, x, le); break;
      case 9: dv.setInt32(i * 4, x, le); break;
    }
  });
  return { tag, type, count: ints.length, data };
}

function put(t: Tiff, ifd: IfdName, entry: Entry): void {
  const list = t.ifds[ifd];
  const at = list.findIndex((e) => e.tag === entry.tag);
  if (at >= 0) list[at] = entry;
  else list.push(entry);
}

/** Three rationals: degrees, minutes, seconds (to a ten-thousandth). */
function dms(value: number, le: boolean): Uint8Array {
  const total = Math.round(Math.abs(value) * 3600 * 10000);
  const deg = Math.floor(total / 36000000);
  const min = Math.floor((total - deg * 36000000) / 600000);
  const sec = total - deg * 36000000 - min * 600000;
  const [data, dv] = writer(3, 8);
  [[deg, 1], [min, 1], [sec, 10000]].forEach(([a, b], i) => {
    dv.setUint32(i * 8, a!, le);
    dv.setUint32(i * 8 + 4, b!, le);
  });
  return data;
}

function setPosition(t: Tiff, value: string): void {
  const parts = value.trim().split(/[\s,;]+/).filter(Boolean);
  const [lat, lon] = parts.map(Number);
  if (parts.length !== 2 || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat!) > 90 || Math.abs(lon!) > 180) throw new MetadataError('value', value);
  if (!t.ifds.gps.some((e) => e.tag === 0)) put(t, 'gps', { tag: 0, type: BYTE, count: 4, data: new Uint8Array([2, 3, 0, 0]) });
  put(t, 'gps', { tag: 0x01, type: ASCII, count: 2, data: fromLatin1(lat! < 0 ? 'S\0' : 'N\0') });
  put(t, 'gps', { tag: 0x02, type: RATIONAL, count: 3, data: dms(lat!, t.le) });
  put(t, 'gps', { tag: 0x03, type: ASCII, count: 2, data: fromLatin1(lon! < 0 ? 'W\0' : 'E\0') });
  put(t, 'gps', { tag: 0x04, type: RATIONAL, count: 3, data: dms(lon!, t.le) });
}

export function tiffSet(t: Tiff, id: string, value: string): void {
  if (id === POSITION_ID) return setPosition(t, value);
  const [ifd, tag] = parseId(id);
  if (ifd === 'ifd1') throw new MetadataError('value', id);
  const existing = t.ifds[ifd].find((e) => e.tag === tag);
  const type = existing?.type ?? ADDABLE.find(([i, tg]) => i === ifd && tg === tag)?.[2];
  if (type === undefined) throw new MetadataError('value', id);
  if (existing && !valueText(ifd, existing, t.le).editable) throw new MetadataError('value', id);
  put(t, ifd, encode(ifd, tag, type, value, t.le));
}

export function tiffRemove(t: Tiff, id: string): void {
  if (id === POSITION_ID) {
    t.ifds.gps = t.ifds.gps.filter((e) => e.tag < 1 || e.tag > 4);
    return;
  }
  if (id === THUMBNAIL_ID) {
    t.thumbnail = undefined;
    t.ifds.ifd1 = [];
    return;
  }
  const [ifd, tag] = parseId(id);
  t.ifds[ifd] = t.ifds[ifd].filter((e) => e.tag !== tag);
}

/** Empty a group; the orientation stays when asked. */
export function tiffRemoveGroup(t: Tiff, group: MetaGroup, keepOrientation: boolean): void {
  if (group === 'gps') t.ifds.gps = [];
  if (group === 'thumbnail') tiffRemove(t, THUMBNAIL_ID);
  if (group === 'exif') {
    t.ifds.ifd0 = keepOrientation ? t.ifds.ifd0.filter((e) => e.tag === ORIENTATION) : [];
    t.ifds.exif = [];
    t.ifds.interop = [];
  }
}

export const tiffOrientation = (t: Tiff | undefined): number | undefined => {
  const e = t?.ifds.ifd0.find((x) => x.tag === ORIENTATION);
  return e ? numbers(e, t!.le)[0] : undefined;
};

// ---------------------------------------------------------------- writing

/** The TIFF bytes, or nothing when no field is left. */
export function buildTiff(t: Tiff): Uint8Array | undefined {
  const { le } = t;
  const exif = t.ifds.exif.slice();
  const ifd0 = t.ifds.ifd0.slice();
  const pointer = (tag: number): Entry => ({ tag, type: LONG, count: 1, data: new Uint8Array(4) });
  const interop = t.ifds.interop;
  if (interop.length) exif.push(pointer(INTEROP_POINTER));
  if (exif.length) ifd0.push(pointer(0x8769));
  if (t.ifds.gps.length) ifd0.push(pointer(0x8825));
  const ifd1 = t.thumbnail ? [...t.ifds.ifd1, pointer(THUMB_OFFSET), pointer(THUMB_LENGTH)] : [];
  if (!ifd0.length && !ifd1.length) return undefined;

  const order: [IfdName, Entry[]][] = (
    [
      ['ifd0', ifd0],
      ['exif', exif],
      ['interop', interop],
      ['gps', t.ifds.gps],
      ['ifd1', ifd1],
    ] as [IfdName, Entry[]][]
  ).filter(([name, list]) => name === 'ifd0' || list.length);
  const pad = (n: number): number => n + (n & 1);
  const size = (list: Entry[]): number => 2 + list.length * 12 + 4 + list.reduce((n, e) => n + (e.data.length > 4 ? pad(e.data.length) : 0), 0);
  const offsets = new Map<IfdName, number>();
  let end = 8;
  for (const [name, list] of order) {
    offsets.set(name, end);
    end += size(list);
  }
  const thumbAt = end;
  if (t.thumbnail) end += t.thumbnail.length;

  const out = new Uint8Array(end);
  const dv = new DataView(out.buffer);
  out.set(le ? [0x49, 0x49] : [0x4d, 0x4d]);
  dv.setUint16(2, 42, le);
  dv.setUint32(4, 8, le);
  const pointed: Record<number, number> = {
    0x8769: offsets.get('exif') ?? 0,
    0x8825: offsets.get('gps') ?? 0,
    [INTEROP_POINTER]: offsets.get('interop') ?? 0,
    [THUMB_OFFSET]: thumbAt,
    [THUMB_LENGTH]: t.thumbnail?.length ?? 0,
  };
  for (const [name, list] of order) {
    const at = offsets.get(name)!;
    const sorted = list.slice().sort((a, b) => a.tag - b.tag);
    let data = at + 2 + sorted.length * 12 + 4;
    dv.setUint16(at, sorted.length, le);
    sorted.forEach((e, i) => {
      const p = at + 2 + i * 12;
      dv.setUint16(p, e.tag, le);
      dv.setUint16(p + 2, e.type, le);
      dv.setUint32(p + 4, e.count, le);
      const isPointer = e.tag in pointed && e.type === LONG && e.count === 1 && ((name === 'ifd0' && POINTER[e.tag]) || (name === 'exif' && e.tag === INTEROP_POINTER) || (name === 'ifd1' && (e.tag === THUMB_OFFSET || e.tag === THUMB_LENGTH)));
      if (isPointer) dv.setUint32(p + 8, pointed[e.tag]!, le);
      else if (e.data.length <= 4) out.set(e.data, p + 8);
      else {
        dv.setUint32(p + 8, data, le);
        out.set(e.data, data);
        data += pad(e.data.length);
      }
    });
    dv.setUint32(at + 2 + sorted.length * 12, name === 'ifd0' && ifd1.length ? offsets.get('ifd1')! : 0, le);
  }
  if (t.thumbnail) out.set(t.thumbnail, thumbAt);
  return out;
}
