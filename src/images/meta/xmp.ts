/**
 * IMG-007, IMG-008: XMP — RDF/XML properties (`dc:title`, `xmp:Rating`…),
 * simple, language alternatives (Alt) or lists (Seq, Bag), read and changed
 * in place so that what is not touched is written back as it was.
 */
import { MetadataError } from './bytes';
import { LIST_SEPARATOR, splitList, type AddableField, type MetaField } from './types';

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const XML = 'http://www.w3.org/XML/1998/namespace';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const META = 'adobe:ns:meta/';

const PREFIXES: Record<string, string> = {
  'http://purl.org/dc/elements/1.1/': 'dc',
  'http://ns.adobe.com/xap/1.0/': 'xmp',
  'http://ns.adobe.com/xap/1.0/rights/': 'xmpRights',
  'http://ns.adobe.com/xap/1.0/mm/': 'xmpMM',
  'http://ns.adobe.com/xap/1.0/sType/ResourceEvent#': 'stEvt',
  'http://ns.adobe.com/photoshop/1.0/': 'photoshop',
  'http://ns.adobe.com/exif/1.0/': 'exif',
  'http://ns.adobe.com/exif/1.0/aux/': 'aux',
  'http://ns.adobe.com/tiff/1.0/': 'tiff',
  'http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/': 'Iptc4xmpCore',
  'http://iptc.org/std/Iptc4xmpExt/2008-02-29/': 'Iptc4xmpExt',
  'http://ns.adobe.com/lightroom/1.0/': 'lr',
  'http://ns.adobe.com/camera-raw-settings/1.0/': 'crs',
  'http://ns.adobe.com/xmp/note/': 'xmpNote',
  'http://ns.adobe.com/pdf/1.3/': 'pdf',
  'http://ns.useplus.org/ldf/xmp/1.0/': 'plus',
};
const NAMESPACES = Object.fromEntries(Object.entries(PREFIXES).map(([ns, p]) => [p, ns]));

type Kind = 'simple' | 'alt' | 'seq' | 'bag';

/** Properties a picture may be given, with the form the standard gives them. */
const ADDABLE: [string, Kind][] = [
  ['dc:title', 'alt'], ['dc:description', 'alt'], ['dc:creator', 'seq'], ['dc:rights', 'alt'], ['dc:subject', 'bag'],
  ['xmp:CreateDate', 'simple'], ['xmp:Rating', 'simple'], ['xmp:Label', 'simple'], ['xmp:CreatorTool', 'simple'],
  ['photoshop:Headline', 'simple'], ['photoshop:DateCreated', 'simple'], ['photoshop:City', 'simple'], ['photoshop:State', 'simple'],
  ['photoshop:Country', 'simple'], ['photoshop:Credit', 'simple'], ['photoshop:Source', 'simple'], ['photoshop:Instructions', 'simple'],
  ['xmpRights:Marked', 'simple'], ['xmpRights:WebStatement', 'simple'], ['xmpRights:UsageTerms', 'alt'],
];

export interface Xmp {
  doc?: Document;
  /** Kept as it was when it could not be read. */
  raw: string;
}

interface Prop {
  desc: Element;
  /** An attribute of rdf:Description, or a child element. */
  node: Attr | Element;
  ns: string;
  local: string;
}

const idOf = (ns: string, local: string): string => `${ns}|${local}`;
const nameOf = (ns: string, local: string, prefix: string | null): string => `${PREFIXES[ns] ?? prefix ?? 'ns'}:${local}`;

function idOfName(name: string): string | undefined {
  const [prefix, local] = name.split(':');
  const ns = prefix ? NAMESPACES[prefix] : undefined;
  return ns && local ? idOf(ns, local) : undefined;
}

export function parseXmp(raw: string): Xmp {
  const doc = new DOMParser().parseFromString(raw.replace(/^﻿/, '').replace(/\0+$/, ''), 'application/xml');
  return doc.getElementsByTagName('parsererror').length || !doc.documentElement ? { raw } : { doc, raw };
}

function rdfRoot(doc: Document): Element | undefined {
  return doc.getElementsByTagNameNS(RDF, 'RDF')[0];
}

function descriptions(doc: Document): Element[] {
  const root = rdfRoot(doc);
  return root ? Array.from(root.children).filter((e) => e.namespaceURI === RDF && e.localName === 'Description') : [];
}

function props(doc: Document): Prop[] {
  const out: Prop[] = [];
  for (const desc of descriptions(doc)) {
    for (const a of Array.from(desc.attributes)) {
      if (!a.namespaceURI || a.namespaceURI === RDF || a.namespaceURI === XMLNS || a.namespaceURI === XML) continue;
      out.push({ desc, node: a, ns: a.namespaceURI, local: a.localName });
    }
    for (const el of Array.from(desc.children)) if (el.namespaceURI) out.push({ desc, node: el, ns: el.namespaceURI, local: el.localName });
  }
  return out;
}

function container(el: Element): Element | undefined {
  const c = el.firstElementChild;
  return c && c.namespaceURI === RDF && ['Alt', 'Seq', 'Bag'].includes(c.localName) ? c : undefined;
}

const items = (c: Element): Element[] => Array.from(c.children).filter((e) => e.namespaceURI === RDF && e.localName === 'li');
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The value of a property, and whether it can be edited as text. */
function read(p: Prop): { value: string; editable: boolean } {
  if (p.node.nodeType === 2) return { value: (p.node as Attr).value, editable: true };
  const el = p.node as Element;
  const resource = el.getAttributeNS(RDF, 'resource');
  if (resource !== null) return { value: resource, editable: true };
  const c = container(el);
  if (c) {
    const lis = items(c);
    if (lis.some((li) => li.children.length)) return { value: squash(c.textContent ?? ''), editable: false };
    if (c.localName === 'Alt') {
      const li = lis.find((l) => l.getAttributeNS(XML, 'lang') === 'x-default') ?? lis[0];
      return { value: li?.textContent ?? '', editable: true };
    }
    return { value: lis.map((l) => l.textContent ?? '').join(LIST_SEPARATOR), editable: true };
  }
  if (el.children.length) return { value: squash(el.textContent ?? '').slice(0, 200), editable: false };
  return { value: el.textContent ?? '', editable: true };
}

export function xmpFields(x: Xmp): MetaField[] {
  if (!x.doc) return [{ group: 'xmp', id: 'xmp:raw', name: 'XMP', value: `${x.raw.length} B`, editable: false }];
  return props(x.doc).map((p) => {
    const prefix = (p.node as Element | Attr).prefix;
    return { group: 'xmp', id: idOf(p.ns, p.local), name: nameOf(p.ns, p.local, prefix), ...read(p) };
  });
}

export function xmpAddable(x: Xmp | undefined): AddableField[] {
  const have = new Set(x?.doc ? props(x.doc).map((p) => idOf(p.ns, p.local)) : []);
  if (x && !x.doc) return [];
  return ADDABLE.map(([name]) => ({ group: 'xmp' as const, id: idOfName(name)!, name })).filter((a) => !have.has(a.id));
}

export function emptyXmp(): Xmp {
  const raw = `<x:xmpmeta xmlns:x="${META}"><rdf:RDF xmlns:rdf="${RDF}"><rdf:Description rdf:about=""/></rdf:RDF></x:xmpmeta>`;
  return parseXmp(raw);
}

function fill(doc: Document, c: Element, values: string[], lang: boolean): void {
  for (const li of items(c)) li.remove();
  for (const v of values) {
    const li = doc.createElementNS(RDF, 'rdf:li');
    if (lang) li.setAttributeNS(XML, 'xml:lang', 'x-default');
    li.textContent = v;
    c.append(li);
  }
}

export function xmpSet(x: Xmp, id: string, value: string): void {
  const doc = x.doc;
  if (!doc) throw new MetadataError('value', id);
  const [ns, local] = id.split('|') as [string, string];
  if (!ns || !local) throw new MetadataError('value', id);
  const p = props(doc).find((q) => q.ns === ns && q.local === local);
  if (p) {
    if (!read(p).editable) throw new MetadataError('value', id);
    if (p.node.nodeType === 2) {
      (p.node as Attr).value = value;
      return;
    }
    const el = p.node as Element;
    if (el.getAttributeNS(RDF, 'resource') !== null) return el.setAttributeNS(RDF, 'rdf:resource', value);
    const c = container(el);
    if (!c) {
      el.textContent = value;
      return;
    }
    if (c.localName === 'Alt') {
      const lis = items(c);
      const li = lis.find((l) => l.getAttributeNS(XML, 'lang') === 'x-default') ?? lis[0];
      if (li) li.textContent = value;
      else fill(doc, c, [value], true);
    } else fill(doc, c, splitList(value), false);
    return;
  }
  // A new property, in the first description.
  const prefix = PREFIXES[ns];
  if (!prefix) throw new MetadataError('value', id);
  const kind = ADDABLE.find(([n]) => n === `${prefix}:${local}`)?.[1] ?? 'simple';
  let desc = descriptions(doc)[0];
  if (!desc) {
    desc = doc.createElementNS(RDF, 'rdf:Description');
    desc.setAttributeNS(RDF, 'rdf:about', '');
    rdfRoot(doc)?.append(desc);
  }
  if (!desc.lookupNamespaceURI(prefix)) desc.setAttributeNS(XMLNS, `xmlns:${prefix}`, ns);
  const el = doc.createElementNS(ns, `${prefix}:${local}`);
  if (kind === 'simple') el.textContent = value;
  else {
    const c = doc.createElementNS(RDF, kind === 'alt' ? 'rdf:Alt' : kind === 'seq' ? 'rdf:Seq' : 'rdf:Bag');
    fill(doc, c, kind === 'alt' ? [value] : splitList(value), kind === 'alt');
    el.append(c);
  }
  desc.append(el);
}

export function xmpRemove(x: Xmp, id: string): void {
  if (!x.doc) return;
  const [ns, local] = id.split('|');
  for (const p of props(x.doc)) {
    if (p.ns !== ns || p.local !== local) continue;
    if (p.node.nodeType === 2) p.desc.removeAttributeNode(p.node as Attr);
    else (p.node as Element).remove();
  }
}

/** The XMP packet, or nothing when no property is left. */
export function buildXmp(x: Xmp): string | undefined {
  if (!x.doc) return x.raw;
  if (!props(x.doc).length) return undefined;
  const xml = new XMLSerializer().serializeToString(x.doc.documentElement);
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>\n${xml}\n<?xpacket end="w"?>`;
}

/** The id of a property by its usual name (`dc:title`). */
export const xmpId = idOfName;
