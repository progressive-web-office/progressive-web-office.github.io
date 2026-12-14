import { DIGEST_ID, drawingStatus } from './digest';
import { INKML_NS } from './inkml';

const XML = 'http://www.w3.org/XML/1998/namespace';
const SVG = 'http://www.w3.org/2000/svg';
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const unsupported = (): never => { throw new Error('Unsupported ink timing structure'); };
const layout: Record<string, readonly string[]> = {
  ink: ['annotation', 'annotationXML', 'definitions', 'traceFormat', 'context', 'trace', 'traceGroup', 'brush', 'timestamp'],
  definitions: ['traceFormat', 'context', 'brush', 'timestamp'],
  traceGroup: ['annotation', 'annotationXML', 'trace', 'traceGroup'],
  context: ['traceFormat', 'brush', 'timestamp'],
  traceFormat: ['channel'],
  brush: ['brushProperty'],
  channel: [], brushProperty: [], trace: [], timestamp: [],
};

// Capture formats outside this vocabulary can encode time another way (e.g. sampling rate).
const attributes: Record<string, readonly string[]> = {
  ink: [], definitions: [], traceFormat: [], brush: [],
  context: ['traceFormatRef', 'timestampRef', 'brushRef'],
  channel: ['name', 'type', 'units', 'min', 'max'],
  brushProperty: ['name', 'value', 'units'],
  trace: ['contextRef', 'brushRef', 'timeOffset', 'duration', 'offset'],
  traceGroup: ['contextRef', 'brushRef', 'timeOffset', 'duration', 'offset'],
};

/** Work on the XML nodes themselves so annotations, IDs, brushes and numeric precision survive. */
function flattenInk(root: Element): boolean {
  if (root.namespaceURI !== INKML_NS || root.localName !== 'ink') unsupported();
  const ids = new Map<string, Element>();
  const nodes: Element[] = [];
  function visit(el: Element): void {
    if (el.namespaceURI !== INKML_NS || el.hasAttributeNS(XML, 'base')) unsupported();
    const id = el.getAttributeNS(XML, 'id');
    if (id) {
      if (ids.has(id)) unsupported();
      ids.set(id, el);
    }
    nodes.push(el);
    if (el.localName === 'annotation' || el.localName === 'annotationXML') {
      // Preserve annotations as authored. A second ink document inside one needs its own format.
      if (el.getElementsByTagNameNS(INKML_NS, '*').length) unsupported();
      return;
    }
    if (el.localName !== 'timestamp' && [...el.attributes].some(a =>
      a.namespaceURI !== 'http://www.w3.org/2000/xmlns/' &&
      !(a.namespaceURI === XML && (a.localName === 'id' || a.localName === 'lang')) &&
      (a.namespaceURI !== null || !attributes[el.localName]?.includes(a.name)))) unsupported();
    for (const child of el.children) {
      if (!layout[el.localName]?.includes(child.localName)) unsupported();
      visit(child);
    }
  }
  visit(root);
  function reference(el: Element, attribute: string, kind: string): Element | undefined {
    const ref = el.getAttribute(attribute);
    if (ref === null) return;
    const target = ref.startsWith('#') ? ids.get(ref.slice(1)) : undefined;
    if (!target || target.localName !== kind) return unsupported();
    return target;
  }

  const formats = new Map<Element, string[]>();
  let changed = false;
  for (const el of nodes) {
    if (el.localName !== 'traceFormat') continue;
    const channels = [...el.children].map(c => c.getAttribute('name') ?? '');
    if (!channels.includes('X') || !channels.includes('Y') || new Set(channels).size !== channels.length ||
        channels.some(c => !['X', 'Y', 'F', 'T', 'OTx', 'OTy'].includes(c))) unsupported();
    formats.set(el, channels);
    const time = [...el.children].find(c => c.getAttribute('name') === 'T');
    if (time) { time.remove(); changed = true; }
  }

  function contextFormat(context: Element, inherited?: Element): Element | undefined {
    if (context.hasAttribute('contextRef')) return unsupported();
    const inline = [...context.children].find(c => c.localName === 'traceFormat');
    const declared = reference(context, 'traceFormatRef', 'traceFormat');
    if (inline && declared) return unsupported();
    return inline ?? declared ?? inherited;
  }
  function traces(parent: Element, format?: Element): void {
    for (const el of parent.children) {
      if (el.localName === 'traceFormat') format = el;
      if (el.localName === 'context') format = contextFormat(el, format);
      if (el.localName !== 'trace' && el.localName !== 'traceGroup') continue;
      const context = reference(el, 'contextRef', 'context');
      const own = context ? contextFormat(context, format) : format;
      if (el.localName === 'traceGroup') { traces(el, own); continue; }
      if ([...el.childNodes].some(n => n.nodeType !== Node.TEXT_NODE && n.nodeType !== Node.CDATA_SECTION_NODE)) unsupported();
      const channels = own ? formats.get(own)! : ['X', 'Y'];
      const time = channels.indexOf('T');
      const samples = (el.textContent ?? '').split(',').map(point => {
        const values = point.trim().split(/\s+/);
        if (values.length !== channels.length || values.some(v => !number.test(v) || !Number.isFinite(Number(v)))) return unsupported();
        if (time >= 0) values.splice(time, 1);
        return values.join(' ');
      });
      if (time >= 0) el.textContent = samples.join(',');
    }
  }
  traces(root);
  // The recorder also embeds the session number in its generated context IDs. Contexts
  // with identical format and no other properties become one neutral context.
  const neutral = new Map<string, string>();
  const replacements = new Map<string, string>();
  let next = 0;
  for (const el of nodes) {
    if (el.localName !== 'context' || el.children.length || el.parentElement?.localName !== 'definitions') continue;
    const clock = el.getAttribute('timestampRef')?.match(/^#pwo-session-(\d+)$/);
    const format = reference(el, 'traceFormatRef', 'traceFormat')?.getAttributeNS(XML, 'id');
    const id = el.getAttributeNS(XML, 'id');
    if (!clock || !format || !id || id !== format + '-session-' + clock[1] ||
        [...el.attributes].some(a => !['xml:id', 'traceFormatRef', 'timestampRef'].includes(a.name))) continue;
    const existing = neutral.get(format);
    if (existing) {
      replacements.set('#' + id, '#' + existing);
      el.remove();
    } else {
      let name: string;
      do { name = 'pwo-flat-context-' + ++next; } while (ids.has(name));
      neutral.set(format, name);
      replacements.set('#' + id, '#' + name);
      el.setAttributeNS(XML, 'xml:id', name);
    }
  }
  for (const el of nodes) {
    const old = el.getAttribute('contextRef');
    if (old && replacements.has(old)) el.setAttribute('contextRef', replacements.get(old)!);
  }
  for (const el of nodes) {
    if (el.localName === 'annotation' || el.localName === 'annotationXML') continue;
    if (el.hasAttribute('timestampRef')) reference(el, 'timestampRef', 'timestamp');
    for (const attr of ['timestampRef', 'timeOffset', 'duration', 'offset']) {
      if (el.hasAttribute(attr)) { el.removeAttribute(attr); changed = true; }
    }
    if (el.localName === 'timestamp') { el.remove(); changed = true; }
  }
  return changed;
}

// Arbitrary SVG imports may contain another timeline. Accept plain geometry and text;
// raster pictures are opaque objects, whose media and metadata are outside the ink layer.
const geometry = new Set(['svg', 'g', 'path', 'rect', 'ellipse', 'circle', 'line', 'polygon', 'polyline', 'text', 'tspan', 'title', 'desc']);
function plainSvgMarkup(markup: string): boolean {
  const part = new DOMParser().parseFromString('<svg xmlns="' + SVG + '">' + markup + '</svg>', 'image/svg+xml');
  return [...part.getElementsByTagName('*')].every(el => el.namespaceURI === SVG && geometry.has(el.localName) &&
    [...el.attributes].every(a => a.localName !== 'href' && !a.localName.startsWith('on') &&
      !/url\s*\(|animation\s*[-:]/i.test(a.value)));
}

/** DRAW-037: make an untimed copy, return the original when already untimed, or null for unsupported sources. */
export async function flattenInkTiming(source: string): Promise<string | null> {
  try {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    const root = doc.documentElement;
    if (doc.doctype || doc.querySelector('parsererror')) return null;
    const write = () => new XMLSerializer().serializeToString(doc);
    if (root.namespaceURI === INKML_NS && root.localName === 'ink') return flattenInk(root) ? write() : source;
    if (root.namespaceURI !== SVG || root.localName !== 'svg') return null;

    // Accept only the known PWO containers and a verified digest of the visible picture.
    const metadata = [...root.getElementsByTagNameNS(SVG, 'metadata')];
    const byId = new Map(metadata.map(el => [el.id, el]));
    if (byId.size !== metadata.length || metadata.some(el => el.parentNode !== root || !['pwo-drawing', 'pwo-ink', DIGEST_ID].includes(el.id))) return null;
    const model = byId.get('pwo-drawing');
    const digest = byId.get(DIGEST_ID)?.textContent?.trim() ?? '';
    if (!model || model.children.length || !/^sha256:[0-9a-f]{64}$/.test(digest) || await drawingStatus(source) !== 'drawing') return null;
    const drawing = JSON.parse(model.textContent ?? '');
    if (!Array.isArray(drawing?.shapes)) return null;
    let changed = false;
    for (const shape of drawing.shapes) {
      if (!shape || typeof shape.kind !== 'string') return null;
      if (shape.kind === 'raw' && (typeof shape.markup !== 'string' || !plainSvgMarkup(shape.markup))) return null;
      if (shape.kind === 'image' && !/^data:image\/(?:png|jpeg|webp);base64,/i.test(shape.href)) return null;
      if (shape.kind !== 'free') continue;
      for (const field of ['time', 'timeOffset', 'timeSession', 'duration']) {
        if (Object.hasOwn(shape, field)) { delete shape[field]; changed = true; }
      }
    }
    if (changed) model.textContent = JSON.stringify(drawing);
    const embedded = byId.get('pwo-ink');
    const inks = root.getElementsByTagNameNS(INKML_NS, 'ink');
    if (inks.length !== (embedded ? 1 : 0)) return null;
    if (embedded) {
      if (embedded.children.length !== 1) return null;
      changed = flattenInk(embedded.firstElementChild!) || changed;
    }
    if (!changed) return source;
    const flattened = write();
    return await drawingStatus(flattened) === 'drawing' ? flattened : null;
  } catch {
    return null;
  }
}
