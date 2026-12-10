/**
 * IMG-007, IMG-008: the metadata of a picture, as listed and edited.
 */

export type PictureFormat = 'jpeg' | 'png' | 'webp';

/** Groups, in the order they are shown. */
export const META_GROUPS = ['exif', 'gps', 'thumbnail', 'xmp', 'iptc', 'png', 'comment', 'other'] as const;
export type MetaGroup = (typeof META_GROUPS)[number];

export interface MetaField {
  group: MetaGroup;
  /** Stable within its group, used to change or remove the field. */
  id: string;
  /** The standard name: `DateTimeOriginal`, `dc:title`, `By-line`, a PNG keyword… */
  name: string;
  /** The text the user reads and edits: `1/125`, `48.8567, 2.3508`, `red; blue`… */
  value: string;
  /** False for what can only be removed (a thumbnail, a maker note, a structure). */
  editable: boolean;
}

/** A field the picture does not hold yet and may be given. */
export interface AddableField {
  group: MetaGroup;
  id: string;
  name: string;
}

export interface PictureMetadata {
  format: PictureFormat;
  fields: MetaField[];
  addable: AddableField[];
}

export type MetaEdit =
  | { op: 'set'; group: MetaGroup; id: string; value: string }
  | { op: 'remove'; group: MetaGroup; id: string }
  | { op: 'removeGroup'; group: MetaGroup; keepOrientation?: boolean }
  | { op: 'removeAll'; keepOrientation: boolean };

/** Values of several items (keywords, creators) are written one after the other, separated by this. */
export const LIST_SEPARATOR = '; ';

export const splitList = (s: string): string[] =>
  s
    .split(';')
    .map((v) => v.trim())
    .filter(Boolean);
