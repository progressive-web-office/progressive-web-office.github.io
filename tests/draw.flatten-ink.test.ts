import { describe, expect, it } from 'vitest';
import { flattenInkTiming } from '../src/draw/flatten-ink';
import { drawingStatus, canonicalBody } from '../src/draw/digest';
import { fromInkml, INKML_NS } from '../src/draw/inkml';
import { emptyDrawing } from '../src/draw/model';
import { fromSvg, toSvg } from '../src/draw/svg';

const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml').documentElement;
const xml = (s: Element) => new XMLSerializer().serializeToString(s);
const captured = `<ink xmlns="${INKML_NS}">
  <annotation type="title">Our clock sketch</annotation><!-- keep -->
  <definitions>
    <timestamp xml:id="pwo-session-1"/>
    <brush xml:id="blue"><brushProperty name="color" value="#0088aa"/></brush>
    <traceFormat xml:id="fmt"><channel name="T"/><channel name="X"/><channel name="Y"/><channel name="F"/><channel name="OTx"/><channel name="OTy"/></traceFormat>
    <context xml:id="ctx" traceFormatRef="#fmt" timestampRef="#pwo-session-1"/>
  </definitions>
  <traceFormat><channel name="X"/><channel name="Y"/></traceFormat>
  <trace xml:id="plain">1 2,3 4</trace>
  <trace xml:id="pen" contextRef="#ctx" brushRef="#blue" timeOffset="789" duration="456">0 1.250 2.50 .2 -30 20,456 4 5 .4 -15 10</trace>
</ink>`;

describe('DRAW-037 flatten recorded ink timing', () => {
  it('removes just the time column, clock and stroke timing, preserving each trace, brush and annotation', async () => {
    const out = (await flattenInkTiming(captured))!;
    const ink = parse(out);
    expect(ink.querySelector('timestamp,channel[name="T"],[timestampRef],[timeOffset],[duration]')).toBeNull();
    expect([...ink.querySelectorAll('trace')].map(e => [e.getAttribute('xml:id'),e.textContent])).toEqual([
      ['plain','1 2,3 4'],['pen','1.250 2.50 .2 -30 20,4 5 .4 -15 10'],
    ]);
    expect(ink.querySelector('annotation')?.textContent).toBe('Our clock sketch');
    expect(out).toContain('<!-- keep -->');
    const before = fromInkml(captured);
    const after = fromInkml(out);
    for (const [i, shape] of before.shapes.entries()) {
      const expected = { ...shape, id: after.shapes[i]!.id };
      for (const field of ['time', 'timeOffset', 'timeSession']) Reflect.deleteProperty(expected, field);
      expect(after.shapes[i]).toEqual(expected);
    }
    expect(await flattenInkTiming(out)).toBe(out);
  });
  it('removes generated session links even when several clocks share a sample format', async () => {
    const source = `<ink xmlns="${INKML_NS}"><definitions>
      <timestamp xml:id="pwo-session-1"/><timestamp xml:id="pwo-session-2"/>
      <traceFormat xml:id="pwo-XYT"><channel name="X"/><channel name="Y"/><channel name="T"/></traceFormat>
      <context xml:id="pwo-XYT-session-1" traceFormatRef="#pwo-XYT" timestampRef="#pwo-session-1"/>
      <context xml:id="pwo-XYT-session-2" traceFormatRef="#pwo-XYT" timestampRef="#pwo-session-2"/>
    </definitions><trace xml:id="first" contextRef="#pwo-XYT-session-1" timeOffset="0">0 0 0</trace>
    <trace xml:id="second" contextRef="#pwo-XYT-session-2" timeOffset="34">1 2 0</trace></ink>`;
    const copy = (await flattenInkTiming(source))!;
    expect(copy).not.toContain('session-');
    const ink = parse(copy);
    expect(ink.querySelectorAll('context')).toHaveLength(1);
    const context = ink.querySelector('context')!.getAttribute('xml:id');
    expect([...ink.querySelectorAll('trace')].map(t => [t.getAttribute('xml:id'), t.getAttribute('contextRef')]))
      .toEqual([['first', '#' + context], ['second', '#' + context]]);
  });

  it('removes both copies of stroke timing in a composite, keeping the visible SVG, digest and other objects', async () => {
    const d = emptyDrawing();
    const pen = {kind: 'free' as const, id: 's1', points: [[1,2],[5,7]] as [number,number][], time: [0,894], timeOffset: 789, timeSession: 1, pressure: [.2,.7], tilt: [[5,10],[3,15]] as [number,number][] };
    d.shapes.push(pen, {kind:'rect', id:'r',x:10,y:15,w:24,h:12}, {kind:'text',id:'t',text:'Keep 894',x:20,y:12});
    const original = toSvg(d);
    const flat = (await flattenInkTiming(original))!;
    const root = parse(flat);
    expect(canonicalBody(root)).toBe(canonicalBody(parse(original)));
    expect(xml(root.querySelector('#pwo-digest')!)).toBe(xml(parse(original).querySelector('#pwo-digest')!));
    expect(await drawingStatus(flat)).toBe('drawing');
    const {time: _t, timeOffset: _o, timeSession: _s, ...unchanged} = pen;
    expect(fromSvg(flat).shapes).toEqual([unchanged, ...d.shapes.slice(1)]);
    expect(root.querySelector('channel[name="T"]')).toBeNull();
    expect(root.querySelector('trace')?.textContent).toBe('1 2 0.2 5 10,5 7 0.7 3 15');
    expect(await flattenInkTiming(flat)).toBe(flat);
    expect(await flattenInkTiming(original.replace('Keep 894</text>','Changed</text>'))).toBeNull();
  });
  it('declines independently timed or opaque SVG objects and keeps ordinary imported geometry', async () => {
    const d = emptyDrawing();
    d.shapes.push({ kind: 'free', id: 's', points: [[1, 2]], time: [0] });
    const raw = { kind: 'raw' as const, id: 'group', markup: '<g transform="translate(2 3)"><path d="M1 1L4 5"/></g>' };
    d.shapes.push(raw);
    expect(fromSvg((await flattenInkTiming(toSvg(d)))!).shapes[1]).toEqual(raw);
    raw.markup = '<g><circle r="2"><animate attributeName="r" dur="4s" values="2;4"/></circle></g>';
    expect(await flattenInkTiming(toSvg(d))).toBeNull();
    d.shapes[1] = { kind: 'image', id: 'sticker', x: 0, y: 1, w: 4, h: 5, href: 'data:image/svg+xml,%3Csvg%3E' };
    expect(await flattenInkTiming(toSvg(d))).toBeNull();
  });

  it('returns the original untimed XML and refuses ambiguous, foreign or damaged inputs', async () => {
    const plain = `<?xml version="1.0"?><ink xmlns="${INKML_NS}">\n<trace xml:id="s">1 2,3 4</trace>\n</ink>`;
    expect(await flattenInkTiming(plain)).toBe(plain);
    for (const bad of [captured.replace('contextRef="#ctx"','contextRef="#missing"'), captured.replace('456 4 5 .4 -15 10','456 4 5 .4'), captured.replace('<trace xml:id="plain"','<trace sampleRate="50" xml:id="plain"'), captured.replace('<channel name="T"/>','<intermittentChannels><channel name="T"/></intermittentChannels>'), '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', '<ink>', 'junk']) {
      expect(await flattenInkTiming(bad)).toBeNull();
    }
  });
});
