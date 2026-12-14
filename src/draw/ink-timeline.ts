import { INKML_NS } from './inkml';
import type { Pt } from './model';

const XML = 'http://www.w3.org/XML/1998/namespace';
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Explicit XY pairs only. InkML differences, wildcards and device channels require another editor. */
export function timelinePoints(text: string): Pt[] {
  return text.split(',').map((pair) => {
    const parts = pair.trim().split(/\s+/);
    if (parts.length !== 2 || parts.some((p) => !number.test(p) || !Number.isFinite(Number(p)))) throw new Error('Invalid XY pair');
    return [Number(parts[0]), Number(parts[1])];
  });
}

/** Edit the original XML nodes. The SVG preview and the PWO drawing model never become the source. */
export class InkTimeline {
  private readonly doc: XMLDocument;
  private readonly baseline: string;
  private readonly root: Element;

  constructor(private readonly source: string) {
    this.doc = new DOMParser().parseFromString(source, 'application/xml');
    this.root = this.doc.documentElement;
    const unsupported = () => {
      throw new Error('Unsupported InkML stroke timeline');
    };
    if (this.doc.doctype || this.root.namespaceURI !== INKML_NS || this.root.localName !== 'ink') unsupported();
    if ([...this.root.attributes].some((a) => !a.namespaceURI || a.name === 'xml:base')) unsupported();
    let seenFormat = false;
    let seenTrace = false;
    for (const child of this.root.children) {
      if (child.namespaceURI !== INKML_NS) unsupported();
      if (child.localName === 'annotation') continue;
      if (child.localName === 'traceFormat') {
        const channels = [...child.children];
        if (
          seenFormat ||
          seenTrace ||
          channels.length !== 2 ||
          channels.some(
            (c, i) =>
              c.namespaceURI !== INKML_NS ||
              c.localName !== 'channel' ||
              c.getAttribute('name') !== ['X', 'Y'][i] ||
              (c.getAttribute('type') ?? 'decimal') !== 'decimal' ||
              c.children.length ||
              [...c.attributes].some((a) => !['name', 'type'].includes(a.name)),
          )
        )
          unsupported();
        seenFormat = true;
        continue;
      }
      if (
        child.localName !== 'trace' ||
        [...child.childNodes].some((n) => n.nodeType !== Node.TEXT_NODE && n.nodeType !== Node.CDATA_SECTION_NODE) ||
        [...child.attributes].some((a) => a.namespaceURI !== XML || a.localName !== 'id')
      )
        unsupported();
      timelinePoints(child.textContent ?? '');
      seenTrace = true;
    }
    this.baseline = this.serialize();
  }

  get traces(): Element[] {
    return [...this.root.children].filter((c) => c.localName === 'trace');
  }

  move(index: number, step: -1 | 1): void {
    const traces = this.traces;
    const trace = traces[index];
    const other = traces[index + step];
    if (!trace || !other) return;
    // Swap only the trace elements. Annotations, comments and whitespace retain their slots.
    const marker = this.doc.createTextNode('');
    trace.replaceWith(marker);
    other.replaceWith(trace);
    marker.replaceWith(other);
  }

  setPoints(index: number, text: string): void {
    timelinePoints(text);
    const trace = this.traces[index];
    if (!trace) throw new RangeError('Unknown trace');
    if (trace.textContent !== text) trace.textContent = text;
  }

  remove(index: number): void {
    const trace = this.traces[index];
    if (!trace) throw new RangeError('Unknown trace');
    trace.remove();
  }

  append(text: string): void {
    timelinePoints(text);
    const name = this.root.prefix ? this.root.prefix + ':trace' : 'trace';
    const trace = this.doc.createElementNS(INKML_NS, name);
    trace.textContent = text;
    this.root.append(trace);
  }

  private serialize(): string {
    return new XMLSerializer().serializeToString(this.doc);
  }

  write(): string {
    const xml = this.serialize();
    return xml === this.baseline ? this.source : xml;
  }
}

/** Whether this source can be edited in the ordinal timeline without converting it. */
export function canEditInkTimeline(text: string): boolean {
  try {
    new InkTimeline(text);
    return true;
  } catch {
    return false;
  }
}
