import { drawingStatus } from './digest';
import { fromInkml, INKML_NS } from './inkml';
import { outlinePath } from './pressure';
import type { Pt } from './model';

export interface ReplayStroke {
  points: Pt[];
  /** Playback position in milliseconds of each point, aligned with points and pressure. */
  timesMs: number[];
  color: string;
  width: number;
  pressure?: number[];
  opacity?: number;
}
/**
 * Filled SVG path for a bounded stroke or a playback prefix in drawing coordinates.
 * Empty input produces an empty path. Invalid input produces null before rendering.
 */
export function inkPressurePath(points: Pt[], pressure: number[], width: number): string | null {
  if (!Array.isArray(points) || !Array.isArray(pressure) || points.length !== pressure.length ||
      points.length > 4096 || !Number.isFinite(width) || width < 0 || width > 10000) return null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const force = pressure[i];
    if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) ||
        Math.abs(p[0]) > 1_000_000 || Math.abs(p[1]) > 1_000_000 ||
        typeof force !== 'number' || !Number.isFinite(force) || force < 0 || force > 1) return null;
  }
  return outlinePath(points, pressure, width);
}

export interface InkReplay {
  width: number;
  height: number;
  durationMs: number;
  /** Separate recording sessions or legacy strokes without a common clock are joined end to end. */
  timing: 'recorded' | 'stroke-local';
  strokes: ReplayStroke[];
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const byName = (el: Element, name: string) => [...el.children].filter(c => c.namespaceURI === INKML_NS && c.localName === name);
interface Capture {
  offset: number;
  session: string;
  times: number[];
}

/** Validate explicit samples before using the more permissive drawing importer for geometry and brushes. */
function schedule(ink: Element): Capture[] | null {
  const traces = byName(ink, 'trace');
  if (!traces.length || traces.length > 4096 || byName(ink, 'traceGroup').length) return null;
  const ids = new Map<string, Element>();
  for (const el of ink.getElementsByTagNameNS(INKML_NS, '*')) {
    const id = el.getAttribute('xml:id');
    if (!id) continue;
    if (ids.has('#' + id)) return null;
    ids.set('#' + id, el);
  }

  let format: Element | undefined;
  let samples = 0;
  const captures: Capture[] = [];
  for (const el of ink.children) {
    if (el.namespaceURI !== INKML_NS) return null;
    if (el.localName === 'traceFormat') { format = el; continue; }
    if (el.localName === 'definitions' || el.localName === 'annotation') continue;
    if (el.localName !== 'trace') return null;
    const contextRef = el.getAttribute('contextRef');
    const context = contextRef ? ids.get(contextRef) : undefined;
    if (contextRef && (context?.localName !== 'context' || context.hasAttribute('contextRef'))) return null;
    const ref = context?.getAttribute('traceFormatRef');
    const actual = ref ? ids.get(ref) : format;
    if (!actual || actual.localName !== 'traceFormat') return null;
    const channels = byName(actual, 'channel');
    const time = channels.findIndex(c => c.getAttribute('name') === 'T');
    const t = channels[time];
    if (!t || !['s','ms'].includes(t.getAttribute('units') ?? '') ||
        t.hasAttribute('respectTo') || actual.children.length !== channels.length ||
        channels.some(c => c.children.length) || el.children.length) return null;
    const clock = context?.getAttribute('timestampRef');
    const offsetText = el.getAttribute('timeOffset');
    const offset = offsetText === null ? 0 : Number(offsetText);
    if ((offsetText !== null && !decimal.test(offsetText)) || !Number.isSafeInteger(offset) || offset < 0) return null;
    if (clock && ids.get(clock)?.localName !== 'timestamp') return null;
    const scale = t.getAttribute('units') === 's' ? 1000 : 1;
    const times: number[] = [];
    for (const row of (el.textContent ?? '').trim().split(',')) {
      if (++samples > 50000) return null;
      const fields = row.trim().split(/\s+/);
      if (fields.length !== channels.length || !fields.every(f => decimal.test(f) && Number.isFinite(Number(f)))) return null;
      const ms = Number(fields[time]) * scale;
      if (!Number.isFinite(ms) || ms < (times.at(-1) ?? 0) || ms > Number.MAX_SAFE_INTEGER - offset) return null;
      times.push(ms);
    }
    captures.push({ session: clock && offsetText !== null ? clock : '', offset, times });
  }
  return captures;
}

/** DRAW-036: read-only playback data; this bounded reader never follows references outside the XML. */
export async function prepareInkReplay(source: string): Promise<InkReplay | null> {
  if (typeof source !== 'string' || source.length > 4_000_000 || /<!DOCTYPE/i.test(source)) return null;
  const xml = new DOMParser().parseFromString(source, 'application/xml');
  let ink: Element = xml.documentElement;
  if (xml.querySelector('parsererror')) return null;
  if (ink.namespaceURI === 'http://www.w3.org/2000/svg' && ink.localName === 'svg') {
    if (await drawingStatus(source) !== 'drawing') return null;
    const layer = ink.querySelector(':scope > metadata#pwo-ink')?.firstElementChild;
    if (!layer) return null;
    ink = layer;
  }
  if (ink.namespaceURI !== INKML_NS || ink.localName !== 'ink') return null;
  const captures = schedule(ink);
  if (!captures) return null;
  const drawing = fromInkml(new XMLSerializer().serializeToString(ink));
  if (drawing.shapes.length !== captures.length || !Number.isFinite(drawing.width) || !Number.isFinite(drawing.height)) return null;

  // A trace without an explicit capture clock has measurable internal timing only.
  const sessions = new Map<string | number, number[]>();
  captures.forEach((c, i) => {
    const key = c.session || i;
    const group = sessions.get(key) ?? [];
    group.push(i);
    sessions.set(key, group);
  });
  const strokes: ReplayStroke[] = [];
  let durationMs = 0;
  for (const group of sessions.values()) {
    const start = Math.min(...group.map(i => captures[i]!.offset + captures[i]!.times[0]!));
    const base = durationMs;
    for (const index of group) {
      const capture = captures[index]!;
      const shape = drawing.shapes[index]!;
      if (shape.kind !== 'free' || shape.points.length !== capture.times.length ||
          shape.points.some(([x,y]) => !Number.isFinite(x) || !Number.isFinite(y)) ||
          (shape.width !== undefined && (!Number.isFinite(shape.width) || shape.width < 0))) return null;
      const timesMs = capture.times.map(t => base + (capture.offset - start + t));
      durationMs = Math.max(durationMs, timesMs.at(-1)!);
      if (durationMs > Number.MAX_SAFE_INTEGER) return null;
      strokes.push({
        points: shape.points, timesMs,
        color: /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(shape.stroke ?? '') ? shape.stroke! : '#000000',
        width: shape.width ?? 2.5,
        ...(shape.pressure ? {pressure:shape.pressure} : {}),
        ...(shape.opacity !== undefined ? {opacity:shape.opacity} : {}),
      });
    }
  }
  return {
    width:drawing.width, height:drawing.height, durationMs, strokes,
    timing:sessions.size === 1 ? 'recorded' : 'stroke-local',
  };
}
