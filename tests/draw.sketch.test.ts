import { describe, expect, it } from 'vitest';
import type { FreeShape, RectShape, Shape } from '../src/draw/model';
import { fitZoom, insideLoop, lassoPick, PRESSURE_KEY, pressurePreferred, preferPressure, SKETCH_COLOURS, SKETCH_WIDTHS } from '../src/draw/sketch';

const square: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]];

describe('DRAW-028 the lasso', () => {
  it('tells the points inside a free loop', () => {
    expect(insideLoop([50, 50], square)).toBe(true);
    expect(insideLoop([150, 50], square)).toBe(false);
    expect(insideLoop([-1, 50], square)).toBe(false);
    // A concave loop: a U, its notch outside.
    const u: [number, number][] = [[0, 0], [30, 0], [30, 70], [70, 70], [70, 0], [100, 0], [100, 100], [0, 100]];
    expect(insideLoop([50, 30], u)).toBe(false);
    expect(insideLoop([15, 30], u)).toBe(true);
    expect(insideLoop([50, 90], u)).toBe(true);
    // Fewer than three points: no loop.
    expect(insideLoop([0, 0], [[0, 0], [10, 10]])).toBe(false);
  });

  it('takes the strokes with at least half of their points inside, and the other shapes by their centre', () => {
    const stroke = (id: string, points: [number, number][]): FreeShape => ({ id, kind: 'free', points });
    const shapes: Shape[] = [
      // Two of four points inside: taken.
      stroke('half', [[10, 10], [20, 20], [150, 20], [160, 20]]),
      // One of four: left.
      stroke('less', [[10, 50], [150, 50], [160, 50], [170, 50]]),
      // All inside.
      stroke('all', [[40, 40], [60, 60]]),
      // A rectangle whose centre is inside, though it goes out of the loop.
      { id: 'rect-in', kind: 'rect', x: 60, y: 60, w: 60, h: 20 } as RectShape,
      // A rectangle whose centre is outside, though it overlaps it.
      { id: 'rect-out', kind: 'rect', x: 80, y: 80, w: 60, h: 60 } as RectShape,
    ];
    expect(lassoPick(shapes, square)).toEqual(['half', 'all', 'rect-in']);
  });

  it('asks for the box of a shape the model cannot measure', () => {
    const raw: Shape = { id: 'raw', kind: 'raw', markup: '<g/>' };
    expect(lassoPick([raw], square)).toEqual([]);
    expect(lassoPick([raw], square, () => [40, 40, 60, 60])).toEqual(['raw']);
  });
});

describe('DRAW-027 the sketch bar', () => {
  it('offers eight colours and four widths', () => {
    expect(SKETCH_COLOURS).toHaveLength(8);
    expect(SKETCH_COLOURS[0]!.colour).toBe('#ffffff');
    expect(SKETCH_COLOURS[7]!.colour).toBe('#000000');
    expect(SKETCH_WIDTHS).toEqual([2, 4, 8, 16]);
  });

  it('keeps the pressure choice on the device, on by default', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(pressurePreferred(storage)).toBe(true);
    preferPressure(false, storage);
    expect(store.get(PRESSURE_KEY)).toBe('0');
    expect(pressurePreferred(storage)).toBe(false);
    preferPressure(true, storage);
    expect(pressurePreferred(storage)).toBe(true);
    // A storage that refuses (private mode): on, and no error.
    const broken = { getItem: (): string | null => { throw new Error('denied'); }, setItem: (): void => { throw new Error('denied'); } };
    expect(pressurePreferred(broken)).toBe(true);
    expect(() => preferPressure(false, broken)).not.toThrow();
  });

  it('fits the whole drawing in the visible area', () => {
    expect(fitZoom(800, 400, 400, 400)).toBe(1);
    expect(fitZoom(800, 600, 200, 100)).toBe(4);
    expect(fitZoom(100, 100, 1000, 500)).toBe(0.1);
    // Bounded as the zoom of the editor.
    expect(fitZoom(10_000, 10_000, 10, 10)).toBe(8);
    expect(fitZoom(10, 10, 100_000, 100_000)).toBe(0.1);
    expect(fitZoom(0, 0, 100, 100)).toBeUndefined();
  });
});
