import { describe, expect, it } from 'vitest';
import { fromInkml, INKML_NS, isInkml, toInkml } from '../src/draw/inkml';
import { emptyDrawing as blank } from '../src/draw/model';
import { emptyDrawing, type Drawing, type FreeShape } from '../src/draw/model';
import { fromSvg, toSvg } from '../src/draw/svg';

/** The strokes of a drawing, without their ids (an InkML file has none). */
const strokes = (d: Drawing): Omit<FreeShape, 'id'>[] =>
  d.shapes.filter((s): s is FreeShape => s.kind === 'free').map(({ id: _id, ...rest }) => rest);

const drawing = (...shapes: FreeShape[]): Drawing => {
  const d = emptyDrawing(400, 300);
  d.shapes.push(...shapes);
  return d;
};

const mouse: FreeShape = { id: 'm', kind: 'free', points: [[10, 10], [20.5, 14], [30, 12.25]], stroke: '#000000', width: 2 };
const pen: FreeShape = { id: 'p', kind: 'free', points: [[40, 40], [50, 45], [60, 41]], pressure: [0.2, 0.75, 1], stroke: '#112233', width: 3 };
const full: FreeShape = {
  id: 'f',
  kind: 'free',
  points: [[100, 100], [110, 104], [125, 98], [140, 110]],
  pressure: [0.3, 0.5, 0.9, 0.4],
  time: [0, 8, 16, 33],
  tilt: [[10, -5], [12, -4], [15, 0], [20, 3]],
  stroke: '#cc0000',
  width: 4,
};

describe('DRAW-025 the ink of a drawing in InkML', () => {
  it('writes the standard ink: a trace format with X and Y, one trace a stroke', () => {
    const text = toInkml(drawing(mouse, { ...mouse, id: 'n', points: [[1, 2], [3, 4]] }));
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const ink = doc.documentElement;
    expect([ink.localName, ink.namespaceURI]).toEqual(['ink', INKML_NS]);
    const format = [...ink.children].find((c) => c.localName === 'traceFormat')!;
    expect([...format.children].map((c) => c.getAttribute('name'))).toEqual(['X', 'Y']);
    const traces = doc.getElementsByTagNameNS(INKML_NS, 'trace');
    expect(traces).toHaveLength(2);
    expect(traces[0]!.textContent).toBe('10 10, 20.5 14, 30 12.25');
  });

  it('adds the pressure (F), and the time (T) and the tilt (OTx, OTy) when the pen gave them', () => {
    const doc = new DOMParser().parseFromString(toInkml(drawing(full)), 'application/xml');
    const format = doc.getElementsByTagNameNS(INKML_NS, 'traceFormat')[0]!;
    expect([...format.children].map((c) => c.getAttribute('name'))).toEqual(['X', 'Y', 'F', 'T', 'OTx', 'OTy']);
    expect(doc.getElementsByTagNameNS(INKML_NS, 'trace')[0]!.textContent).toBe('100 100 0.3 0 10 -5, 110 104 0.5 8 12 -4, 125 98 0.9 16 15 0, 140 110 0.4 33 20 3');
  });

  it('reads back what it wrote, with and without pressure, time and tilt, with the colour and width of each stroke', () => {
    for (const d of [drawing(mouse), drawing(pen), drawing(full), drawing(mouse, pen, full)]) {
      const back = fromInkml(toInkml(d));
      expect(strokes(back)).toEqual(strokes(d));
    }
  });

  it('keeps a highlighter stroke translucent', () => {
    const marker: FreeShape = { id: 'h', kind: 'free', points: [[0, 0], [50, 0]], stroke: '#ffd400', width: 14, opacity: 0.4, highlight: true };
    const [back] = strokes(fromInkml(toInkml(drawing(marker))));
    expect(back).toMatchObject({ stroke: '#ffd400', width: 14 });
    expect(back!.opacity).toBeCloseTo(0.4, 2);
  });

  it('opens a minimal ink of the standard: a trace format and two traces', () => {
    const sample = `<ink xmlns="http://www.w3.org/2003/InkML">
      <traceFormat>
        <channel name="X" type="decimal"/>
        <channel name="Y" type="decimal"/>
        <channel name="F" type="decimal" min="0" max="1023"/>
      </traceFormat>
      <trace>
        10 0 512, 9 14 600, 8 28 700, 7 42 1023
      </trace>
      <trace>130 155 256,144 159 512</trace>
    </ink>`;
    expect(isInkml(sample)).toBe(true);
    const d = fromInkml(sample);
    const [a, b] = strokes(d);
    expect(a!.points).toEqual([[10, 0], [9, 14], [8, 28], [7, 42]]);
    expect(a!.pressure).toEqual([0.5, 0.59, 0.68, 1]);
    expect(b!.points).toEqual([[130, 155], [144, 159]]);
    expect(d.width).toBeGreaterThanOrEqual(144);
    expect(d.height).toBeGreaterThanOrEqual(159);
    expect(d.showGrid).toBe(false);
  });

  it('reads the first and second differences of the standard, and traces without a format as X and Y', () => {
    const d = fromInkml(`<ink xmlns="http://www.w3.org/2003/InkML"><trace>10 0,'5'3,"1"0,0 0</trace><traceGroup><trace>1 2, 3 4</trace></traceGroup></ink>`);
    const [a, b] = strokes(d);
    expect(a!.points).toEqual([[10, 0], [15, 3], [21, 6], [27, 9]]);
    expect(a!.pressure).toBeUndefined();
    expect(b!.points).toEqual([[1, 2], [3, 4]]);
  });

  it('reads traces of contexts defined apart', () => {
    const d = fromInkml(`<ink xmlns="http://www.w3.org/2003/InkML">
      <definitions>
        <traceFormat xml:id="tf"><channel name="X"/><channel name="Y"/><channel name="F"/></traceFormat>
        <context xml:id="pen" traceFormatRef="#tf"/>
      </definitions>
      <trace contextRef="#pen">0 0 0.25, 10 10 0.75</trace>
    </ink>`);
    expect(strokes(d)[0]!.pressure).toEqual([0.25, 0.75]);
  });

  it('refuses what is not ink', () => {
    expect(isInkml('<svg xmlns="http://www.w3.org/2000/svg"/>')).toBe(false);
    expect(() => fromInkml('<svg xmlns="http://www.w3.org/2000/svg"/>')).toThrow(/InkML/);
  });
});

describe('DRAW-025 the ink inside the SVG of a drawing', () => {
  const sample = (): Drawing => {
    const d = drawing(mouse, full);
    d.shapes.push({ id: 'r', kind: 'rect', x: 5, y: 5, w: 30, h: 20 });
    return d;
  };

  it('describes the freehand strokes in InkML in the metadata, the drawing shown as plain SVG', () => {
    const svg = toSvg(sample());
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const ink = doc.querySelector('metadata#pwo-ink')!.firstElementChild!;
    expect([ink.localName, ink.namespaceURI]).toEqual(['ink', INKML_NS]);
    expect(ink.getElementsByTagNameNS(INKML_NS, 'trace')).toHaveLength(2);
    // Shown by the outlines of DRAW-023, not by the ink.
    expect(doc.querySelector('path[data-id="f"][stroke="none"]')).not.toBeNull();
    // No ink, no InkML.
    expect(toSvg(emptyDrawing())).not.toContain('pwo-ink');
  });

  it('opens again exactly, and still opens with its InkML removed', () => {
    const d = sample();
    const svg = toSvg(d);
    expect(fromSvg(svg)).toEqual(d);
    expect(toSvg(fromSvg(svg))).toBe(svg);
    const without = svg.replace(/<metadata id="pwo-ink">[\s\S]*?<\/metadata>/, '');
    expect(without).not.toContain('InkML');
    expect(fromSvg(without)).toEqual(d);
  });

  it('opens the drawings saved before the ink, as they were', () => {
    const old = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50" font-family="sans-serif"><metadata id="pwo-drawing">{&quot;width&quot;:100,&quot;height&quot;:50,&quot;grid&quot;:10,&quot;showGrid&quot;:true,&quot;shapes&quot;:[{&quot;id&quot;:&quot;d&quot;,&quot;kind&quot;:&quot;free&quot;,&quot;points&quot;:[[0,0],[5,5]]}]}</metadata><path data-id="d" d="M0 0L5 5" stroke="#000000" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    expect(fromSvg(old)).toEqual({ width: 100, height: 50, grid: 10, showGrid: true, shapes: [{ id: 'd', kind: 'free', points: [[0, 0], [5, 5]] }] });
  });
});

describe('EMBED-024 compact ink for a sketch kept in a note', () => {
  const precise: FreeShape = {
    id: 'q',
    kind: 'free',
    points: [[10.123, 20.456], [30.987, 40.04], [55.55, 60.06]],
    pressure: [0.2345, 0.5, 0.9876],
    time: [0, 16, 33],
    tilt: [[10, -5], [12, -4], [15, 0]],
    stroke: '#112233',
    width: 3,
  };

  it('writes X, Y and F only, rounded, without declaration nor spaces between elements', () => {
    const text = toInkml(drawing(precise), { compact: true });
    expect(text.startsWith('<ink xmlns="http://www.w3.org/2003/InkML">')).toBe(true);
    expect(text).not.toMatch(/<\?xml|>\s+<|\n/);
    expect(text).not.toMatch(/name="(T|OTx|OTy)"/);
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect([...doc.getElementsByTagNameNS(INKML_NS, 'channel')].map((c) => c.getAttribute('name'))).toEqual(['X', 'Y', 'F']);
    expect(doc.getElementsByTagNameNS(INKML_NS, 'trace')[0]!.textContent).toBe('10.1 20.5 0.23,31 40 0.5,55.6 60.1 0.99');
    // Read back: the same stroke, rounded, its colour and width kept, no time nor tilt.
    const [back] = strokes(fromInkml(text));
    expect(back).toEqual({ kind: 'free', points: [[10.1, 20.5], [31, 40], [55.6, 60.1]], pressure: [0.23, 0.5, 0.99], stroke: '#112233', width: 3 });
  });

  it('keeps strokes without pressure as they are, beside pen strokes', () => {
    const text = toInkml(drawing(mouse, precise), { compact: true });
    const back = strokes(fromInkml(text));
    expect(back[0]).toEqual({ kind: 'free', points: [[10, 10], [20.5, 14], [30, 12.3]], stroke: '#000000', width: 2 });
    expect(back[1]!.pressure).toEqual([0.23, 0.5, 0.99]);
  });

  it('is smaller than the full ink, which stays as it was', () => {
    const d = drawing(full, precise);
    expect(toInkml(d, { compact: true }).length).toBeLessThan(toInkml(d).length / 1.5);
    expect(toInkml(d, { compact: false })).toBe(toInkml(d));
    expect(toInkml(d).startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it('opens an empty ink as an empty sketch of the usual size', () => {
    const d = fromInkml('<ink xmlns="http://www.w3.org/2003/InkML"/>');
    expect(d.shapes).toEqual([]);
    expect([d.width, d.height]).toEqual([blank().width, blank().height]);
  });
});

describe('DRAW-035 capture sessions in full InkML', () => {
  it('round-trips separate relative clocks and leaves older ink and compact output untimed', () => {
    const recorded = [0, 370, 0].map((timeOffset, i) => ({
      ...full, id: String(i), timeSession: i === 2 ? 2 : 1, timeOffset,
    }));
    const d = drawing(mouse, ...recorded);
    const xml = toInkml(d);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const traces = [...doc.querySelectorAll('trace')];
    expect(traces.map((t) => t.getAttribute('timeOffset'))).toEqual([null, '0', '370', '0']);
    const session = (t: Element) => [...doc.querySelectorAll('context')].find((c) => '#' + c.getAttribute('xml:id') === t.getAttribute('contextRef'))?.getAttribute('timestampRef');
    const clocks = traces.slice(1).map(session);
    expect(clocks).toEqual(['#pwo-session-1', '#pwo-session-1', '#pwo-session-2']);
    expect([...doc.querySelectorAll('timestamp')].map((t) => t.attributes.length)).toEqual([1, 1]);
    expect(strokes(fromInkml(xml))).toEqual(strokes(d));
    expect(toInkml(d, { compact: true })).not.toMatch(/timeOffset|timestamp|name="T"/);
  });
});
