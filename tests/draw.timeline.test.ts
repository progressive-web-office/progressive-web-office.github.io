// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { canEditInkTimeline, InkTimeline } from '../src/draw/ink-timeline';

const head =
  '<?xml version="1.0"?>\n<ink xmlns="http://www.w3.org/2003/InkML"><annotation type="title">Moon</annotation><!-- margin --><traceFormat><channel name="X" type="decimal"/><channel name="Y" type="decimal"/></traceFormat>';
const source = head + '<trace xml:id="moon">01 2, 4 5</trace><trace xml:id="sky">2 3, 5 6</trace></ink>';
describe('DRAW-033 source-preserving stroke order', () => {
  it('keeps untouched XML exactly and retains metadata and unchanged trace text after edits', () => {
    expect(canEditInkTimeline(source)).toBe(true);
    const ink = new InkTimeline(source);
    expect(ink.write()).toBe(source);
    ink.move(1, -1);
    ink.setPoints(0, '10 20, 40 50');
    ink.append('3 4, 8 9');
    const doc = new DOMParser().parseFromString(ink.write(), 'application/xml');
    expect([...doc.querySelectorAll('trace')].map((e) => [e.getAttribute('xml:id'), e.textContent])).toEqual([
      ['sky', '10 20, 40 50'],
      ['moon', '01 2, 4 5'],
      [null, '3 4, 8 9'],
    ]);
    expect(doc.querySelector('annotation')?.textContent).toBe('Moon');
    expect(ink.write()).toContain('<!-- margin -->');
    expect([...doc.querySelectorAll('channel')].map((c) => c.getAttribute('name'))).toEqual(['X', 'Y']);
  });
  it('rejects invalid coordinates atomically and unsupported contexts, channels and trace syntax', () => {
    const ink = new InkTimeline(source);
    expect(canEditInkTimeline(source.replace('name="Y"','name="T"'))).toBe(false);
    expect(() => ink.setPoints(0, '1 2, 3 NaN')).toThrow();
    expect(ink.write()).toBe(source);
    for (const text of [
      source.replace('name="Y"', 'name="T"'),
      source.replace('01 2', "'1 2"),
      source.replace('<trace xml:id="moon">', '<trace contextRef="#m" xml:id="moon">'),
      source.replace('01 2', '<annotation/>1 2'),
      source.replace('01 2', '1e999 2'),
    ])
      expect(() => new InkTimeline(text)).toThrow();
  });
});
