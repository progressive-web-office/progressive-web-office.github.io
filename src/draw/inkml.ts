/**
 * DRAW-025: the freehand strokes of a drawing in InkML (W3C Ink Markup
 * Language): one trace a stroke, its channels X and Y, F (the pressure, from
 * 0 to 1), and T (milliseconds from the start of the stroke) and OTx, OTy
 * (the tilt of the pen, in degrees) when the pen gave them; a brush for the
 * colour, the width and the transparency of each stroke. An InkML file opens
 * as a drawing of freehand strokes.
 *
 * EMBED-024: a compact ink for a sketch kept in a note: X, Y and F only,
 * coordinates rounded to 0.1 and pressure to 0.01, without declaration nor
 * whitespace between the elements.
 */
import { INKML_START } from '../core/format';
import { emptyDrawing, newId, type Drawing, type FreeShape, type Pt } from './model';

export const INKML_NS = 'http://www.w3.org/2003/InkML';
export const INKML_TYPE = 'application/inkml+xml';

type Channel = 'X' | 'Y' | 'F' | 'T' | 'OTx' | 'OTy';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number): string => String(Math.round(v * 100) / 100);
const n1 = (v: number): string => String(Math.round(v * 10) / 10);

/** How the ink is written: in full (all the channels, two decimals), or compact (EMBED-024). */
export interface InkOptions {
  compact?: boolean;
}

/** The channels a stroke has: its pressure, time and tilt only when there is one value for each point. */
function channelsOf(s: FreeShape, compact = false): Channel[] {
  const len = s.points.length;
  const pressure = s.pressure?.length === len ? (['F'] as const) : [];
  if (compact) return ['X', 'Y', ...pressure];
  return ['X', 'Y', ...pressure, ...(s.time?.length === len ? (['T'] as const) : []), ...(s.tilt?.length === len ? (['OTx', 'OTy'] as const) : [])];
}

const CHANNEL_ATTRS: Record<Channel, string> = {
  X: 'type="decimal"',
  Y: 'type="decimal"',
  F: 'type="decimal" min="0" max="1"',
  T: 'type="integer" units="ms"',
  OTx: 'type="decimal" units="deg"',
  OTy: 'type="decimal" units="deg"',
};

/** The attributes of a channel; decimal is the type by default, left out of a compact ink. */
const channelAttrs = (c: Channel, compact: boolean): string => (compact ? CHANNEL_ATTRS[c].replace(/^type="decimal" ?/, '') : CHANNEL_ATTRS[c]);

const traceFormat = (channels: Channel[], compact: boolean, id?: string): string =>
  `<traceFormat${id ? ` xml:id="${id}"` : ''}>${channels.map((c) => `<channel name="${c}"${channelAttrs(c, compact) ? ` ${channelAttrs(c, compact)}` : ''}/>`).join('')}</traceFormat>`;

function traceValues(s: FreeShape, channels: Channel[], compact: boolean): string {
  if (compact)
    return s.points.map(([x, y], i) => [n1(x), n1(y), ...(channels.includes('F') ? [n(s.pressure![i]!)] : [])].join(' ')).join(',');
  return s.points
    .map(([x, y], i) =>
      channels
        .map((c) => {
          switch (c) {
            case 'X': return n(x);
            case 'Y': return n(y);
            case 'F': return n(s.pressure![i]!);
            case 'T': return String(Math.round(s.time![i]!));
            case 'OTx': return n(s.tilt![i]![0]);
            case 'OTy': return n(s.tilt![i]![1]);
          }
        })
        .join(' '),
    )
    .join(', ');
}

/** The ink element of the freehand strokes of a drawing; empty when it has none. */
export function inkElement(d: Drawing, { compact = false }: InkOptions = {}): string {
  const strokes = d.shapes.filter((s): s is FreeShape => s.kind === 'free' && s.points.length > 0);
  if (!strokes.length) return '';
  const brushes = new Map<string, string>();
  const brushOf = (s: FreeShape): string => {
    const props = [`<brushProperty name="color" value="${esc(s.stroke ?? '#000000')}"/>`, `<brushProperty name="width" value="${n(s.width ?? 2.5)}"/>`];
    if (s.opacity !== undefined && s.opacity < 1) props.push(`<brushProperty name="transparency" value="${Math.round((1 - s.opacity) * 255)}"/>`);
    const key = props.join('');
    if (!brushes.has(key)) brushes.set(key, `pwo-brush-${brushes.size + 1}`);
    return brushes.get(key)!;
  };
  const formats = new Map<string, Channel[]>();
  const sessions = new Set<number>();
  const contexts = new Map<string, string>();
  const descriptions = strokes.map((stroke) => {
    const channels = channelsOf(stroke, compact);
    const format = `pwo-${channels.join('')}`;
    formats.set(format, channels);
    const session = channels.includes('T') && Number.isSafeInteger(stroke.timeSession) && Number.isFinite(stroke.timeOffset)
      ? stroke.timeSession : undefined;
    if (session !== undefined) sessions.add(session);
    return { stroke, channels, format, session };
  });
  const explicitContext = formats.size > 1 || sessions.size > 0;
  const traces = descriptions.map(({ stroke, channels, format, session }) => {
    const context = session === undefined ? `${format}-context` : `${format}-session-${session}`;
    if (explicitContext) {
      const clock = session === undefined ? '' : ` timestampRef="#pwo-session-${session}"`;
      contexts.set(context, `<context xml:id="${context}" traceFormatRef="#${format}"${clock}/>`);
    }
    const offset = session === undefined ? '' : ` timeOffset="${stroke.timeOffset}"`;
    const reference = explicitContext ? ` contextRef="#${context}"` : '';
    return `<trace${reference}${offset} brushRef="#${brushOf(stroke)}">${traceValues(stroke, channels, compact)}</trace>`;
  }).join('');
  const definitions =
    [...brushes].map(([props, id]) => `<brush xml:id="${id}">${props}</brush>`).join('') +
    [...sessions].map((id) => `<timestamp xml:id="pwo-session-${id}"/>`).join('') +
    (explicitContext ? [...formats].map(([id, c]) => traceFormat(c, compact, id)).join('') : '') +
    [...contexts.values()].join('');
  const defaultFormat = explicitContext ? '' : traceFormat([...formats.values()][0]!, compact);
  return `<ink xmlns="${INKML_NS}"><definitions>${definitions}</definitions>${defaultFormat}${traces}</ink>`;
}

/** An InkML file of the freehand strokes of a drawing; compact, a single ink element without declaration nor whitespace. */
export function toInkml(d: Drawing, options: InkOptions = {}): string {
  const ink = inkElement(d, options) || `<ink xmlns="${INKML_NS}"/>`;
  return options.compact ? ink : `<?xml version="1.0" encoding="UTF-8"?>\n${ink}\n`;
}

/** Whether a text is InkML. */
export function isInkml(text: string): boolean {
  return INKML_START.test(text);
}

interface Format {
  channels: { name: string; min?: number; max?: number; units?: string }[];
}
interface Context {
  format?: Format;
  brush?: Element;
  session?: number;
}

const idOf = (el: Element): string | null => el.getAttribute('xml:id') ?? el.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'id');
const ref = (value: string | null): string => (value ?? '').replace(/^#/, '');
const kids = (el: Element, name: string): Element[] => [...el.children].filter((c) => c.localName === name);

function readFormat(el: Element): Format {
  const channels = [...kids(el, 'channel'), ...kids(el, 'intermittentChannels').flatMap((c) => kids(c, 'channel'))].map((c) => {
    const num = (a: string): number | undefined => (c.hasAttribute(a) && Number.isFinite(parseFloat(c.getAttribute(a)!)) ? parseFloat(c.getAttribute(a)!) : undefined);
    return { name: c.getAttribute('name') ?? '', min: num('min'), max: num('max'), units: c.getAttribute('units') ?? undefined };
  });
  return { channels };
}

/** The values of a trace, point by point, explicit, first or second differences (InkML 3.2). */
function readTrace(text: string, count: number): (number | undefined)[][] {
  const mode: string[] = Array(count).fill('!');
  const last: number[] = Array(count).fill(0);
  const speed: number[] = Array(count).fill(0);
  const out: (number | undefined)[][] = [];
  for (const raw of text.split(',')) {
    if (!raw.trim()) continue;
    const point: (number | undefined)[] = [];
    let i = 0;
    for (const m of raw.matchAll(/([!'"]?)\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\?|\*)/g)) {
      if (i >= count) break;
      if (m[1]) mode[i] = m[1];
      const token = m[2]!;
      if (token === '?') point.push(undefined);
      else if (token === '*') point.push(last[i]);
      else {
        const v = parseFloat(token);
        let x: number;
        if (mode[i] === "'") {
          speed[i] = v;
          x = last[i]! + v;
        } else if (mode[i] === '"') {
          speed[i] = speed[i]! + v;
          x = last[i]! + speed[i]!;
        } else {
          x = v;
          // The speed of an explicit point, from the one before (none for the first).
          speed[i] = out.length ? x - last[i]! : 0;
        }
        last[i] = x;
        point.push(x);
      }
      i++;
    }
    out.push(point);
  }
  return out;
}

const round = (v: number, k: number): number => Math.round(v * k) / k;

/** A drawing of the strokes of an InkML file, with their pressure, time, tilt and brushes. */
export function fromInkml(text: string): Drawing {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const root = doc.documentElement;
  if (root.localName !== 'ink' || doc.querySelector('parsererror')) throw new Error('Not an InkML file');
  const formats = new Map<string, Format>();
  const brushes = new Map<string, Element>();
  const contexts = new Map<string, Context>();
  const all = (name: string): Element[] => [...root.getElementsByTagNameNS('*', name)];
  for (const el of all('traceFormat')) if (idOf(el)) formats.set(idOf(el)!, readFormat(el));
  for (const el of all('brush')) if (idOf(el)) brushes.set(idOf(el)!, el);
  // An unspecified reference timestamp relates traces within a session without publishing a date.
  const sessions = new Map<string, number>();
  for (const el of all('timestamp')) {
    const id = idOf(el);
    if (id && !['time', 'timeString', 'timestampRef', 'timeOffset'].some(a => el.hasAttribute(a))) sessions.set(id, sessions.size + 1);
  }
  const contextOf = (el: Element, base: Context): Context => {
    const inline = kids(el, 'traceFormat')[0];
    const brush = kids(el, 'brush')[0];
    return {
      session: el.hasAttribute('timestampRef') ? sessions.get(ref(el.getAttribute('timestampRef'))) : base.session,
      format: inline ? readFormat(inline) : (formats.get(ref(el.getAttribute('traceFormatRef'))) ?? base.format),
      brush: brush ?? brushes.get(ref(el.getAttribute('brushRef'))) ?? base.brush,
    };
  };
  for (const el of all('context')) if (idOf(el)) contexts.set(idOf(el)!, contextOf(el, {}));

  type Raw = { values: (number | undefined)[][]; format: Format; brush?: Element; session?: number; offset?: number };
  const raws: Raw[] = [];
  const walk = (el: Element, current: Context): Context => {
    for (const child of [...el.children]) {
      switch (child.localName) {
        case 'traceFormat':
          current = { ...current, format: readFormat(child) };
          break;
        case 'context':
          current = contextOf(child, contexts.get(ref(child.getAttribute('contextRef'))) ?? current);
          break;
        case 'traceGroup': {
          const own = contexts.get(ref(child.getAttribute('contextRef')));
          walk(child, { ...(own ?? current), brush: brushes.get(ref(child.getAttribute('brushRef'))) ?? own?.brush ?? current.brush });
          break;
        }
        case 'trace': {
          const own = contexts.get(ref(child.getAttribute('contextRef'))) ?? current;
          const format = own.format ?? { channels: [{ name: 'X' }, { name: 'Y' }] };
          const offset = child.getAttribute('timeOffset');
          raws.push({ session: own.session, offset: offset?.trim() ? Number(offset) : undefined, values: readTrace(child.textContent ?? '', format.channels.length), format, brush: brushes.get(ref(child.getAttribute('brushRef'))) ?? own.brush });
          break;
        }
      }
    }
    return current;
  };
  walk(root, {});

  // Pressures in the device's own range, without a maximum given: the strongest of the file is the full pressure.
  let strongest = 0;
  for (const r of raws) {
    const f = r.format.channels.findIndex((c) => c.name === 'F');
    if (f >= 0 && r.format.channels[f]!.max === undefined) for (const p of r.values) strongest = Math.max(strongest, p[f] ?? 0);
  }
  const strokes: Omit<FreeShape, 'id'>[] = [];
  for (const r of raws) {
    const at = (name: string): number => r.format.channels.findIndex((c) => c.name === name);
    const [ix, iy, iF, iT, itx, ity] = [at('X'), at('Y'), at('F'), at('T'), at('OTx'), at('OTy')];
    const rows = r.values.filter((p) => p[ix] !== undefined && p[iy] !== undefined);
    if (ix < 0 || iy < 0 || !rows.length) continue;
    const s: Omit<FreeShape, 'id'> = { kind: 'free', points: rows.map((p): Pt => [round(p[ix]!, 100), round(p[iy]!, 100)]) };
    if (iF >= 0) {
      const c = r.format.channels[iF]!;
      const [lo, hi] = [c.min ?? 0, c.max ?? (strongest > 1 ? strongest : 1)];
      s.pressure = rows.map((p) => round(Math.min(1, Math.max(0, ((p[iF] ?? (lo + hi) / 2) - lo) / (hi - lo || 1))), 100));
    }
    if (iT >= 0) {
      const k = r.format.channels[iT]!.units === 's' ? 1000 : 1;
      const t0 = (rows[0]![iT] ?? 0) * k;
      if (r.session !== undefined && Number.isFinite(r.offset)) {
        s.timeSession = r.session;
        s.timeOffset = r.offset;
      }
      s.time = rows.map((p) => Math.round((p[iT] ?? 0) * k - t0));
    }
    if (itx >= 0 && ity >= 0) {
      const k = (i: number): number => (r.format.channels[i]!.units === 'rad' ? 180 / Math.PI : 1);
      s.tilt = rows.map((p) => [round((p[itx] ?? 0) * k(itx), 100), round((p[ity] ?? 0) * k(ity), 100)]);
    }
    const prop = (name: string): string | undefined => r.brush && kids(r.brush, 'brushProperty').find((b) => b.getAttribute('name') === name)?.getAttribute('value') || undefined;
    s.stroke = prop('color') ?? '#000000';
    s.width = parseFloat(prop('width') ?? '') || 2.5;
    const transparency = parseFloat(prop('transparency') ?? '');
    if (transparency > 0) s.opacity = round(1 - Math.min(255, transparency) / 255, 1000);
    strokes.push(s);
  }

  // Coordinates of a device: brought to a size that can be drawn on.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const stroke of strokes) for (const [x, y] of stroke.points) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const extent = Math.max(x1 - x0, y1 - y0);
  const scale = extent > 4000 ? 2000 / extent : 1;
  const [dx, dy] = [x0 < 0 || scale !== 1 ? 20 - x0 * scale : 0, y0 < 0 || scale !== 1 ? 20 - y0 * scale : 0];
  if (scale !== 1 || dx || dy) for (const s of strokes) s.points = s.points.map(([x, y]) => [round(x * scale + dx, 100), round(y * scale + dy, 100)]);
  // An empty ink: an empty sketch of the usual size, to draw on.
  const d = strokes.length ? emptyDrawing(Math.max(50, Math.ceil(x1 * scale + dx + 20)), Math.max(50, Math.ceil(y1 * scale + dy + 20))) : emptyDrawing();
  d.showGrid = false;
  for (const s of strokes) d.shapes.push({ id: newId(d), ...s } as FreeShape);
  return d;
}
