/**
 * IMG-007, IMG-008, IMG-009: the metadata of a JPEG, PNG or WebP picture —
 * listed by group, changed, added or removed without re-encoding its pixels,
 * and the descriptive ones carried over to a re-encoded copy.
 */
import { MetadataError } from './meta/bytes';
import { detect, parse, validKeyword, type Model } from './meta/containers';
import { emptyTiff, tiffAddable, tiffFields, tiffOrientation, tiffRemove, tiffRemoveGroup, tiffSet, ORIENTATION, fieldId } from './meta/exif';
import { iptcAddable, iptcFields, iptcRemove, iptcSet } from './meta/iptc';
import { emptyXmp, xmpAddable, xmpFields, xmpId, xmpRemove, xmpSet } from './meta/xmp';
import { META_GROUPS, type AddableField, type MetaEdit, type MetaField, type MetaGroup, type PictureFormat, type PictureMetadata } from './meta/types';

export { MetadataError } from './meta/bytes';
export { META_GROUPS } from './meta/types';
export type { AddableField, MetaEdit, MetaField, MetaGroup, PictureFormat, PictureMetadata } from './meta/types';

const COMMENT_NEW = 'comment:new';
const PNG_KEYWORDS = ['Title', 'Author', 'Description', 'Copyright', 'Creation Time', 'Software', 'Source', 'Disclaimer', 'Warning', 'Comment'];

/** The groups each format can hold. */
const GROUPS: Record<PictureFormat, readonly MetaGroup[]> = {
  jpeg: ['exif', 'gps', 'thumbnail', 'xmp', 'iptc', 'comment', 'other'],
  png: ['exif', 'gps', 'xmp', 'png', 'other'],
  webp: ['exif', 'gps', 'xmp'],
};

export const pictureFormat = detect;

/** PNG text chunks by keyword; a keyword met again gets `#2`, `#3`… */
function textIds(m: Model): string[] {
  const seen = new Map<string, number>();
  return m.texts.map((t) => {
    const n = (seen.get(t.keyword) ?? 0) + 1;
    seen.set(t.keyword, n);
    return n === 1 ? t.keyword : `${t.keyword}#${n}`;
  });
}

function fieldsOf(m: Model): MetaField[] {
  const ids = textIds(m);
  const all: MetaField[] = [
    ...(m.tiff ? tiffFields(m.tiff) : []),
    ...(m.xmp ? xmpFields(m.xmp) : []),
    ...iptcFields(m.iptc),
    ...m.texts.map((t, i): MetaField => ({ group: 'png', id: ids[i]!, name: t.keyword, value: t.value, editable: true })),
    ...m.comments.map((c, i): MetaField => ({ group: 'comment', id: `comment:${i}`, name: 'Comment', value: c, editable: true })),
    ...m.others.filter((o) => !o.removed).map((o): MetaField => ({ group: o.group, id: o.id, name: o.name, value: o.value, editable: false })),
  ];
  return META_GROUPS.flatMap((g) => all.filter((f) => f.group === g));
}

function addableOf(m: Model): AddableField[] {
  const groups = GROUPS[m.format];
  const have = new Set(m.texts.map((t) => t.keyword));
  return [
    ...tiffAddable(m.tiff),
    ...xmpAddable(m.xmp),
    ...(groups.includes('iptc') ? iptcAddable(m.iptc) : []),
    ...(groups.includes('png') ? PNG_KEYWORDS.filter((k) => !have.has(k)).map((k): AddableField => ({ group: 'png', id: k, name: k })) : []),
    ...(groups.includes('comment') ? [{ group: 'comment' as const, id: COMMENT_NEW, name: 'Comment' }] : []),
  ].filter((a) => groups.includes(a.group));
}

/** The metadata of a picture; nothing for a format other than JPEG, PNG and WebP. */
export function readMetadata(bytes: Uint8Array): PictureMetadata | undefined {
  if (!detect(bytes)) return undefined;
  const m = parse(bytes);
  return { format: m.format, fields: fieldsOf(m), addable: addableOf(m) };
}

export const hasMetadata = (bytes: Uint8Array): boolean => !!readMetadata(bytes)?.fields.length;

function set(m: Model, group: MetaGroup, id: string, value: string): void {
  if (!GROUPS[m.format].includes(group)) throw new MetadataError('value', group);
  switch (group) {
    case 'exif':
    case 'gps':
      tiffSet((m.tiff ??= emptyTiff()), id, value);
      return;
    case 'xmp':
      xmpSet((m.xmp ??= emptyXmp()), id, value);
      return;
    case 'iptc':
      m.iptc = iptcSet(m.iptc, id, value);
      m.iptcChanged = true;
      return;
    case 'png': {
      const at = textIds(m).indexOf(id);
      if (at >= 0) {
        m.texts[at] = { ...m.texts[at]!, value };
        return;
      }
      if (!validKeyword(id)) throw new MetadataError('keyword', id);
      m.texts.push({ keyword: id, value, kind: 'tEXt' });
      return;
    }
    case 'comment': {
      if (id === COMMENT_NEW) m.comments.push(value);
      else {
        const i = Number(id.split(':')[1]);
        if (!(i in m.comments)) throw new MetadataError('value', id);
        m.comments[i] = value;
      }
      return;
    }
    default:
      throw new MetadataError('value', id);
  }
}

function remove(m: Model, group: MetaGroup, id: string): void {
  const other = m.others.find((o) => o.id === id);
  if (other) {
    other.removed = true;
    return;
  }
  if (group === 'exif' || group === 'gps' || group === 'thumbnail') {
    if (m.tiff) tiffRemove(m.tiff, id);
  } else if (group === 'xmp') {
    if (id === 'xmp:raw') m.xmp = undefined;
    else if (m.xmp) xmpRemove(m.xmp, id);
  } else if (group === 'iptc') {
    m.iptc = iptcRemove(m.iptc, id);
    m.iptcChanged = true;
  } else if (group === 'png') {
    const at = textIds(m).indexOf(id);
    if (at >= 0) m.texts.splice(at, 1);
  } else if (group === 'comment') m.comments.splice(Number(id.split(':')[1]), 1);
}

function removeGroup(m: Model, group: MetaGroup, keepOrientation: boolean): void {
  if (group === 'exif' || group === 'gps' || group === 'thumbnail') {
    if (m.tiff) tiffRemoveGroup(m.tiff, group, keepOrientation);
  }
  if (group === 'xmp') m.xmp = undefined;
  if (group === 'iptc') {
    m.iptc = [];
    m.iptcChanged = true;
  }
  if (group === 'png') m.texts = [];
  if (group === 'comment') m.comments = [];
  for (const o of m.others) if (o.group === group) o.removed = true;
}

/** The picture with its metadata changed; its pixels are copied as they are. */
export function writeMetadata(bytes: Uint8Array, edits: readonly MetaEdit[]): Uint8Array {
  const m = parse(bytes);
  for (const e of edits) {
    if (e.op === 'set') set(m, e.group, e.id, e.value);
    else if (e.op === 'remove') remove(m, e.group, e.id);
    else if (e.op === 'removeGroup') removeGroup(m, e.group, e.keepOrientation ?? false);
    else for (const g of META_GROUPS) removeGroup(m, g, e.keepOrientation);
  }
  return m.build();
}

/** The orientation of the picture (EXIF, 1 to 8), when it has one. */
export function pictureOrientation(bytes: Uint8Array): number | undefined {
  return detect(bytes) ? tiffOrientation(parse(bytes).tiff) : undefined;
}

/** IMG-009: title, description, author, copyright, date taken — never the place, the camera or the thumbnail. */
const DESCRIPTIVE: Record<string, readonly string[]> = {
  exif: [fieldId('ifd0', 0x010e), fieldId('ifd0', 0x013b), fieldId('ifd0', 0x8298), fieldId('exif', 0x9003), fieldId('exif', 0x9004), fieldId('exif', 0x9011), fieldId('ifd0', 0x9c9b), fieldId('ifd0', 0x9c9c), fieldId('ifd0', 0x9c9d), fieldId('ifd0', 0x9c9f)],
  xmp: ['dc:title', 'dc:description', 'dc:creator', 'dc:rights', 'photoshop:Headline', 'photoshop:DateCreated', 'photoshop:Credit', 'xmp:CreateDate', 'xmpRights:UsageTerms', 'xmpRights:WebStatement'].map((n) => xmpId(n)!),
  iptc: ['2:5', '2:105', '2:120', '2:80', '2:85', '2:116', '2:110', '2:55', '2:60'],
  png: ['Title', 'Author', 'Description', 'Copyright', 'Creation Time'],
};

export type DescriptiveEdit = Extract<MetaEdit, { op: 'set' }> & { name: string };

export function descriptiveEdits(m: PictureMetadata): DescriptiveEdit[] {
  return m.fields.filter((f) => f.editable && DESCRIPTIVE[f.group]?.includes(f.id)).map((f) => ({ op: 'set', group: f.group, id: f.id, value: f.value, name: f.name }));
}

/** The re-encoded picture given the descriptive fields of the original, those its format can hold. */
export function keepDescriptive(original: Uint8Array, edited: Uint8Array): Uint8Array {
  const from = readMetadata(original);
  const format = detect(edited);
  if (!from || !format) return edited;
  const edits = descriptiveEdits(from).filter((e) => GROUPS[format].includes(e.group));
  return edits.length ? writeMetadata(edited, edits) : edited;
}

/** For tests and the dialog: the orientation tag's id. */
export const ORIENTATION_ID = fieldId('ifd0', ORIENTATION);
