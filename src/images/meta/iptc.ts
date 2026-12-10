/**
 * IMG-007, IMG-008: IPTC-IIM — the datasets of the application record
 * (2:25 Keywords, 2:80 By-line…), kept in a JPEG's Photoshop resources.
 */
import { MetadataError, concat, text, utf8 } from './bytes';
import { LIST_SEPARATOR, splitList, type AddableField, type MetaField } from './types';

export interface Dataset {
  record: number;
  dataset: number;
  data: Uint8Array;
}

const NAMES: Record<string, string> = {
  '2:5': 'ObjectName', '2:7': 'EditStatus', '2:10': 'Urgency', '2:12': 'SubjectReference', '2:15': 'Category',
  '2:20': 'SupplementalCategories', '2:22': 'FixtureIdentifier', '2:25': 'Keywords', '2:26': 'ContentLocationCode',
  '2:27': 'ContentLocationName', '2:30': 'ReleaseDate', '2:35': 'ReleaseTime', '2:37': 'ExpirationDate',
  '2:38': 'ExpirationTime', '2:40': 'SpecialInstructions', '2:45': 'ReferenceService', '2:47': 'ReferenceDate',
  '2:50': 'ReferenceNumber', '2:55': 'DateCreated', '2:60': 'TimeCreated', '2:62': 'DigitalCreationDate',
  '2:63': 'DigitalCreationTime', '2:65': 'OriginatingProgram', '2:70': 'ProgramVersion', '2:75': 'ObjectCycle',
  '2:80': 'By-line', '2:85': 'By-lineTitle', '2:90': 'City', '2:92': 'Sub-location', '2:95': 'Province-State',
  '2:100': 'Country-PrimaryLocationCode', '2:101': 'Country-PrimaryLocationName', '2:103': 'OriginalTransmissionReference',
  '2:105': 'Headline', '2:110': 'Credit', '2:115': 'Source', '2:116': 'CopyrightNotice', '2:118': 'Contact',
  '2:120': 'Caption-Abstract', '2:121': 'LocalCaption', '2:122': 'Writer-Editor', '2:130': 'ImageType',
  '2:131': 'ImageOrientation', '2:135': 'LanguageIdentifier',
};
/** Datasets that hold several values. */
const REPEATED = new Set(['2:20', '2:25', '2:26', '2:27', '2:80', '2:85', '2:118', '2:122']);
/** Written by the system: the record versions and the character set. */
const HIDDEN = new Set(['1:0', '1:90', '2:0']);
const ADDABLE = ['2:5', '2:105', '2:120', '2:25', '2:80', '2:85', '2:116', '2:110', '2:115', '2:55', '2:60', '2:90', '2:92', '2:95', '2:101', '2:100', '2:40', '2:118', '2:122'];

const key = (d: Dataset): string => `${d.record}:${d.dataset}`;
export const iptcName = (k: string): string => NAMES[k] ?? `IPTC${k}`;

export function parseIptc(b: Uint8Array): Dataset[] {
  const out: Dataset[] = [];
  let i = 0;
  while (i + 5 <= b.length && b[i] === 0x1c) {
    const record = b[i + 1]!;
    const dataset = b[i + 2]!;
    let size = (b[i + 3]! << 8) | b[i + 4]!;
    let at = i + 5;
    if (size & 0x8000) {
      // Extended size: its length in bytes, then the size.
      const n = size & 0x7fff;
      size = 0;
      for (let k = 0; k < n; k++) size = size * 256 + b[at + k]!;
      at += n;
    }
    if (at + size > b.length) break;
    out.push({ record, dataset, data: b.slice(at, at + size) });
    i = at + size;
  }
  return out;
}

export function iptcFields(list: Dataset[]): MetaField[] {
  const out: MetaField[] = [];
  for (const d of list) {
    const k = key(d);
    if (HIDDEN.has(k)) continue;
    const shown = out.find((f) => f.id === k);
    if (shown) shown.value += LIST_SEPARATOR + text(d.data);
    else out.push({ group: 'iptc', id: k, name: iptcName(k), value: text(d.data), editable: true });
  }
  return out;
}

export function iptcAddable(list: Dataset[]): AddableField[] {
  const have = new Set(list.map(key));
  return ADDABLE.filter((k) => !have.has(k)).map((k) => ({ group: 'iptc', id: k, name: iptcName(k) }));
}

export function iptcSet(list: Dataset[], id: string, value: string): Dataset[] {
  const m = /^(\d+):(\d+)$/.exec(id);
  if (!m || HIDDEN.has(id)) throw new MetadataError('value', id);
  const [record, dataset] = [Number(m[1]), Number(m[2])];
  if (record > 255 || dataset > 255) throw new MetadataError('value', id);
  const values = REPEATED.has(id) ? splitList(value) : [value];
  const added = values.map((v) => ({ record, dataset, data: utf8(v) }));
  if (added.some((d) => d.data.length > 0x7fff)) throw new MetadataError('tooLarge', id);
  const at = list.findIndex((d) => key(d) === id);
  const rest = list.filter((d) => key(d) !== id);
  if (at < 0) return [...rest, ...added];
  const before = list.slice(0, at).filter((d) => key(d) !== id).length;
  return [...rest.slice(0, before), ...added, ...rest.slice(before)];
}

export const iptcRemove = (list: Dataset[], id: string): Dataset[] => list.filter((d) => key(d) !== id);

/** The datasets, in record order, in UTF-8 (1:90), or nothing when none is left. */
export function buildIptc(list: Dataset[]): Uint8Array | undefined {
  const kept = list.filter((d) => !HIDDEN.has(key(d)));
  if (!kept.length) return undefined;
  const all: Dataset[] = [
    { record: 1, dataset: 0, data: new Uint8Array([0, 4]) },
    { record: 1, dataset: 90, data: new Uint8Array([0x1b, 0x25, 0x47]) },
    ...kept.filter((d) => d.record === 1),
    { record: 2, dataset: 0, data: new Uint8Array([0, 4]) },
    ...kept.filter((d) => d.record !== 1).sort((a, b) => a.record - b.record),
  ];
  return concat(all.map((d) => concat([new Uint8Array([0x1c, d.record, d.dataset, d.data.length >> 8, d.data.length & 0xff]), d.data])));
}
