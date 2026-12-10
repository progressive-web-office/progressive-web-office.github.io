import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import { descriptiveEdits, keepDescriptive, MetadataError, readMetadata, writeMetadata, type MetaField, type PictureMetadata } from '../src/images/metadata';

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(`tests/fixtures/images/${name}`));
const field = (m: PictureMetadata | undefined, group: string, name: string): MetaField | undefined => m?.fields.find((f) => f.group === group && f.name === name);
const value = (m: PictureMetadata | undefined, group: string, name: string): string | undefined => field(m, group, name)?.value;
const ascii = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** The bytes that hold the pixels: what follows the first SOS of a JPEG, the IDAT chunks of a PNG, the image chunk of a WebP. */
function pixels(b: Uint8Array): string {
  const s = ascii(b);
  // The last start of scan: the thumbnail has its own.
  if (b[0] === 0xff) return s.slice(s.lastIndexOf('\xff\xda'));
  if (b[0] === 0x89) {
    let out = '';
    for (let i = 8; i < b.length; ) {
      const n = (b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!;
      if (s.slice(i + 4, i + 8) === 'IDAT') out += s.slice(i, i + 12 + n);
      i += 12 + n;
    }
    return out;
  }
  const at = s.search(/VP8[ L]/);
  const n = b[at + 4]! | (b[at + 5]! << 8) | (b[at + 6]! << 16) | (b[at + 7]! << 24);
  return s.slice(at, at + 8 + n);
}

/** A PNG chunk, its CRC included (from the specification's table-less algorithm). */
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const body = new Uint8Array([...type].map((c) => c.charCodeAt(0)).concat(Array.from(data)));
  let crc = ~0;
  for (const byte of body) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  crc = ~crc >>> 0;
  const out = new Uint8Array(12 + data.length);
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(body, 4);
  new DataView(out.buffer).setUint32(8 + data.length, crc);
  return out;
}

describe('IMG-007 the metadata of a picture are listed by group', () => {
  it('reads EXIF, GPS, the thumbnail, XMP, IPTC and the comment of a JPEG', () => {
    const m = readMetadata(fixture('photo.jpg'));
    expect(m?.format).toBe('jpeg');
    expect(value(m, 'exif', 'Make')).toBe('Pentax');
    expect(value(m, 'exif', 'Model')).toBe('K-1 Mark II');
    expect(value(m, 'exif', 'Artist')).toBe('Ada Example');
    expect(value(m, 'exif', 'Copyright')).toBe('CC BY 4.0 Ada Example');
    expect(value(m, 'exif', 'DateTimeOriginal')).toBe('2026:07:14 10:30:00');
    expect(value(m, 'exif', 'Orientation')).toBe('6');
    expect(value(m, 'exif', 'ExposureTime')).toBe('1/125');
    expect(value(m, 'exif', 'ExifVersion')).toBe('0232');
    // The position as coordinates, and its raw fields.
    expect(value(m, 'gps', 'GPSPosition')).toBe('48.8567, 2.3508');
    expect(value(m, 'gps', 'GPSLatitudeRef')).toBe('N');
    expect(field(m, 'thumbnail', 'ThumbnailImage')?.editable).toBe(false);
    expect(value(m, 'xmp', 'dc:title')).toBe('Two colours');
    expect(value(m, 'xmp', 'dc:subject')).toBe('red; blue');
    expect(value(m, 'xmp', 'xmp:Rating')).toBe('3');
    expect(value(m, 'iptc', 'Keywords')).toBe('red; blue');
    expect(value(m, 'iptc', 'City')).toBe('Orléans');
    expect(value(m, 'iptc', 'Caption-Abstract')).toBe('Deux couleurs');
    expect(value(m, 'comment', 'Comment')).toBe('Synthetic test picture');
  });

  it('reads the text chunks, EXIF and XMP of a PNG', () => {
    const m = readMetadata(fixture('photo.png'));
    expect(m?.format).toBe('png');
    expect(value(m, 'png', 'Title')).toBe('Two colours');
    expect(value(m, 'png', 'Description')).toBe('Été à Orléans');
    expect(value(m, 'png', 'Comment')).toBe('Synthetic test picture');
    expect(value(m, 'exif', 'Artist')).toBe('Ada Example');
    expect(value(m, 'gps', 'GPSPosition')).toBe('48.8567, 2.3508');
    expect(value(m, 'xmp', 'dc:creator')).toBe('Ada Example');
  });

  it('reads a compressed PNG text chunk', () => {
    const plain = fixture('plain.png');
    const text = new Uint8Array([...'Software\0\0'].map((c) => c.charCodeAt(0)).concat(Array.from(zlibSync(new TextEncoder().encode('A painter')))));
    const withZtxt = new Uint8Array([...plain.slice(0, 33), ...pngChunk('zTXt', text), ...plain.slice(33)]);
    expect(value(readMetadata(withZtxt), 'png', 'Software')).toBe('A painter');
  });

  it('reads EXIF and XMP of a WebP', () => {
    const m = readMetadata(fixture('photo.webp'));
    expect(m?.format).toBe('webp');
    expect(value(m, 'exif', 'Artist')).toBe('Ada Example');
    expect(value(m, 'gps', 'GPSPosition')).toBe('48.8567, 2.3508');
    expect(value(m, 'xmp', 'dc:title')).toBe('Two colours');
  });

  it('finds nothing in pictures without metadata, and does not read other formats', () => {
    for (const name of ['plain.jpg', 'plain.png', 'plain.webp', 'lossless.webp']) expect(readMetadata(fixture(name))?.fields).toEqual([]);
    expect(readMetadata(new TextEncoder().encode('GIF89a......'))).toBeUndefined();
  });
});

describe('IMG-008 metadata changed, added and removed without touching the pixels', () => {
  it('changes an EXIF field, the pixels untouched', () => {
    for (const name of ['photo.jpg', 'photo.png', 'photo.webp']) {
      const before = fixture(name);
      const after = writeMetadata(before, [{ op: 'set', group: 'exif', id: field(readMetadata(before), 'exif', 'Artist')!.id, value: 'Grace Example' }]);
      expect(value(readMetadata(after), 'exif', 'Artist')).toBe('Grace Example');
      expect(value(readMetadata(after), 'exif', 'DateTimeOriginal')).toBe('2026:07:14 10:30:00');
      expect(pixels(after)).toBe(pixels(before));
    }
  });

  it('adds EXIF, XMP and the GPS position to a picture that had none', () => {
    for (const name of ['plain.jpg', 'plain.png', 'plain.webp', 'lossless.webp']) {
      const before = fixture(name);
      const m0 = readMetadata(before)!;
      const add = (group: string, n: string) => m0.addable.find((a) => a.group === group && a.name === n)!;
      const after = writeMetadata(before, [
        { op: 'set', group: 'exif', id: add('exif', 'ImageDescription').id, value: 'A flag' },
        { op: 'set', group: 'exif', id: add('exif', 'DateTimeOriginal').id, value: '2026:12:01 09:00:00' },
        { op: 'set', group: 'gps', id: add('gps', 'GPSPosition').id, value: '-33.8688, 151.2093' },
        { op: 'set', group: 'xmp', id: add('xmp', 'dc:subject').id, value: 'flag; colours' },
      ]);
      const m = readMetadata(after);
      expect(value(m, 'exif', 'ImageDescription')).toBe('A flag');
      expect(value(m, 'exif', 'DateTimeOriginal')).toBe('2026:12:01 09:00:00');
      expect(value(m, 'gps', 'GPSPosition')).toBe('-33.8688, 151.2093');
      expect(value(m, 'gps', 'GPSLatitudeRef')).toBe('S');
      expect(value(m, 'xmp', 'dc:subject')).toBe('flag; colours');
      expect(pixels(after)).toBe(pixels(before));
    }
  });

  it('gives a WebP that had no extended header one, sized from its image', () => {
    const after = writeMetadata(fixture('lossless.webp'), [{ op: 'set', group: 'xmp', id: readMetadata(fixture('lossless.webp'))!.addable.find((a) => a.name === 'dc:title')!.id, value: 'Flag' }]);
    expect(ascii(after.slice(12, 16))).toBe('VP8X');
    const flags = after[20]!;
    expect(flags & 0x04).toBe(0x04);
    // Canvas width and height minus one, 24 bits each.
    expect(after[24]! | (after[25]! << 8) | (after[26]! << 16)).toBe(31);
    expect(after[27]! | (after[28]! << 8) | (after[29]! << 16)).toBe(15);
    expect(new DataView(after.buffer).getUint32(4, true)).toBe(after.length - 8);
  });

  it('changes, adds and removes XMP, IPTC, PNG text and comments', () => {
    const jpg = fixture('photo.jpg');
    const m = readMetadata(jpg)!;
    const addable = (group: string, n: string) => m.addable.find((a) => a.group === group && a.name === n)!.id;
    const out = writeMetadata(jpg, [
      { op: 'set', group: 'xmp', id: field(m, 'xmp', 'dc:title')!.id, value: 'Deux couleurs' },
      { op: 'set', group: 'xmp', id: field(m, 'xmp', 'dc:subject')!.id, value: 'rouge; bleu; drapeau' },
      { op: 'remove', group: 'xmp', id: field(m, 'xmp', 'xmp:Rating')!.id },
      { op: 'set', group: 'iptc', id: field(m, 'iptc', 'City')!.id, value: 'Paris' },
      { op: 'set', group: 'iptc', id: addable('iptc', 'Headline'), value: 'Un drapeau' },
      { op: 'remove', group: 'iptc', id: field(m, 'iptc', 'Keywords')!.id },
      { op: 'set', group: 'comment', id: field(m, 'comment', 'Comment')!.id, value: 'Changé' },
    ]);
    const n = readMetadata(out);
    expect(value(n, 'xmp', 'dc:title')).toBe('Deux couleurs');
    expect(value(n, 'xmp', 'dc:subject')).toBe('rouge; bleu; drapeau');
    expect(field(n, 'xmp', 'xmp:Rating')).toBeUndefined();
    expect(value(n, 'xmp', 'dc:creator')).toBe('Ada Example');
    expect(value(n, 'iptc', 'City')).toBe('Paris');
    expect(value(n, 'iptc', 'Headline')).toBe('Un drapeau');
    expect(field(n, 'iptc', 'Keywords')).toBeUndefined();
    expect(value(n, 'iptc', 'By-line')).toBe('Ada Example');
    expect(value(n, 'comment', 'Comment')).toBe('Changé');
    expect(pixels(out)).toBe(pixels(jpg));

    const png = fixture('photo.png');
    const p = readMetadata(png)!;
    const pout = writeMetadata(png, [
      { op: 'set', group: 'png', id: field(p, 'png', 'Description')!.id, value: 'Summer' },
      { op: 'set', group: 'png', id: 'Copyright', value: 'CC0 — 公共领域' },
      { op: 'remove', group: 'png', id: field(p, 'png', 'Comment')!.id },
    ]);
    const q = readMetadata(pout);
    expect(value(q, 'png', 'Description')).toBe('Summer');
    expect(value(q, 'png', 'Copyright')).toBe('CC0 — 公共领域');
    expect(field(q, 'png', 'Comment')).toBeUndefined();
    expect(value(q, 'png', 'Title')).toBe('Two colours');
    expect(pixels(pout)).toBe(pixels(png));
    expect(() => writeMetadata(png, [{ op: 'set', group: 'png', id: ' bad keyword', value: 'x' }])).toThrow(MetadataError);
  });

  it('removes the GPS position, the thumbnail or a whole group', () => {
    const jpg = fixture('photo.jpg');
    const noGps = readMetadata(writeMetadata(jpg, [{ op: 'removeGroup', group: 'gps' }]));
    expect(noGps?.fields.filter((f) => f.group === 'gps')).toEqual([]);
    expect(value(noGps, 'exif', 'Make')).toBe('Pentax');
    const noThumb = writeMetadata(jpg, [{ op: 'removeGroup', group: 'thumbnail' }]);
    expect(readMetadata(noThumb)?.fields.filter((f) => f.group === 'thumbnail')).toEqual([]);
    expect(noThumb.length).toBeLessThan(jpg.length - 600);
    const position = field(readMetadata(jpg), 'gps', 'GPSPosition')!;
    expect(field(readMetadata(writeMetadata(jpg, [{ op: 'remove', group: 'gps', id: position.id }])), 'gps', 'GPSLatitude')).toBeUndefined();
  });

  it('removes all metadata, keeping the orientation unless asked', () => {
    for (const name of ['photo.jpg', 'photo.png', 'photo.webp']) {
      const before = fixture(name);
      const kept = writeMetadata(before, [{ op: 'removeAll', keepOrientation: true }]);
      const orientation = name === 'photo.webp' ? [] : [['exif', 'Orientation', '6']];
      expect(readMetadata(kept)?.fields.map((f) => [f.group, f.name, f.value])).toEqual(orientation);
      const none = writeMetadata(before, [{ op: 'removeAll', keepOrientation: false }]);
      expect(readMetadata(none)?.fields).toEqual([]);
      expect(ascii(none)).not.toMatch(/Ada Example|Pentax|Orl/);
      expect(pixels(none)).toBe(pixels(before));
    }
  });

  it('refuses a value that does not fit the field', () => {
    const jpg = fixture('photo.jpg');
    const m = readMetadata(jpg)!;
    expect(() => writeMetadata(jpg, [{ op: 'set', group: 'exif', id: field(m, 'exif', 'ExposureTime')!.id, value: 'fast' }])).toThrow(MetadataError);
    expect(() => writeMetadata(jpg, [{ op: 'set', group: 'gps', id: field(m, 'gps', 'GPSPosition')!.id, value: '91, 0' }])).toThrow(MetadataError);
    expect(value(readMetadata(writeMetadata(jpg, [{ op: 'set', group: 'exif', id: field(m, 'exif', 'FNumber')!.id, value: '8' }])), 'exif', 'FNumber')).toBe('8/1');
  });

  it('reads and writes little-endian EXIF', () => {
    // A JPEG holding a little-endian TIFF with one field, Artist = "Le".
    const tiff = [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x3b, 0x01, 2, 0, 3, 0, 0, 0, 0x4c, 0x65, 0, 0, 0, 0, 0, 0];
    const app1 = [...'Exif\0\0'].map((c) => c.charCodeAt(0)).concat(tiff);
    const plain = fixture('plain.jpg');
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 0xff, ...app1, ...plain.slice(2)]);
    const m = readMetadata(jpg);
    expect(value(m, 'exif', 'Artist')).toBe('Le');
    const out = writeMetadata(jpg, [{ op: 'set', group: 'exif', id: field(m, 'exif', 'Artist')!.id, value: 'Little endian' }]);
    expect(value(readMetadata(out), 'exif', 'Artist')).toBe('Little endian');
    // Written after the JFIF segment, in its byte order.
    expect(ascii(out)).toContain('Exif\0\0II*');
  });
});

describe('IMG-009 descriptive fields kept after a re-encoding', () => {
  it('lists the title, description, author, copyright and date, never the position or the thumbnail', () => {
    const names = descriptiveEdits(readMetadata(fixture('photo.jpg'))!).map((e) => `${e.group}:${e.name}`);
    expect(names).toEqual(expect.arrayContaining(['exif:ImageDescription', 'exif:Artist', 'exif:Copyright', 'exif:DateTimeOriginal', 'xmp:dc:title', 'xmp:dc:creator', 'xmp:dc:rights', 'iptc:By-line', 'iptc:Caption-Abstract']));
    expect(names.some((n) => /^(gps|thumbnail)/.test(n) || n === 'exif:Make')).toBe(false);
  });

  it('copies them into the re-encoded picture', () => {
    const kept = keepDescriptive(fixture('photo.jpg'), fixture('plain.jpg'));
    const m = readMetadata(kept);
    expect(value(m, 'exif', 'Artist')).toBe('Ada Example');
    expect(value(m, 'exif', 'DateTimeOriginal')).toBe('2026:07:14 10:30:00');
    expect(value(m, 'xmp', 'dc:creator')).toBe('Ada Example');
    expect(value(m, 'iptc', 'Caption-Abstract')).toBe('Deux couleurs');
    expect(m?.fields.filter((f) => f.group === 'gps' || f.group === 'thumbnail')).toEqual([]);
    expect(field(m, 'exif', 'Orientation')).toBeUndefined();
    // Into another format: the groups it can hold.
    const png = readMetadata(keepDescriptive(fixture('photo.jpg'), fixture('plain.png')));
    expect(value(png, 'exif', 'Copyright')).toBe('CC BY 4.0 Ada Example');
    expect(value(png, 'xmp', 'dc:title')).toBe('Two colours');
  });
});
