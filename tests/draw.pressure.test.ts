import { describe, expect, it } from 'vitest';
import { emptyDrawing, strokesHit, type Drawing, type FreeShape, type Pt } from '../src/draw/model';
import { outlinePath, pressureRadius, simplifyStroke, strokeOutline } from '../src/draw/pressure';
import { fromSvg, shapeSvg, toSvg } from '../src/draw/svg';

const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('DRAW-023 the width of a pen stroke follows the pressure', () => {
  it('gives the nominal width at the middle pressure, thinner when light, thicker when pressed', () => {
    expect(pressureRadius(4, 0.5)).toBeCloseTo(2);
    expect(pressureRadius(4, 0)).toBeGreaterThan(0);
    expect(pressureRadius(4, 0)).toBeLessThan(1);
    expect(pressureRadius(4, 1)).toBeGreaterThan(3);
    // Out of range readings are bounded.
    expect(pressureRadius(4, 7)).toBe(pressureRadius(4, 1));
    expect(pressureRadius(4, -1)).toBe(pressureRadius(4, 0));
  });

  it('draws both sides of the stroke, as far apart as the pressure says, point by point', () => {
    const points: Pt[] = [[0, 0], [10, 0], [20, 0], [30, 0], [40, 0]];
    const pressure = [0.1, 0.3, 0.5, 0.8, 1];
    const { left, right } = strokeOutline(points, pressure, 4);
    expect(left).toHaveLength(points.length);
    expect(right).toHaveLength(points.length);
    const widths = left.map((l, i) => dist(l, right[i]!));
    // Smoothed, but growing with the pressure.
    for (let i = 1; i < widths.length; i++) expect(widths[i]!).toBeGreaterThan(widths[i - 1]!);
    expect(widths[2]).toBeCloseTo(4, 0);
    // On either side of a horizontal stroke.
    for (let i = 0; i < points.length; i++) {
      expect(left[i]![0]).toBeCloseTo(points[i]![0]);
      expect(right[i]![0]).toBeCloseTo(points[i]![0]);
      expect(Math.sign(left[i]![1])).toBe(-Math.sign(right[i]![1]));
    }
  });

  it('turns with the stroke, and survives points repeated in place', () => {
    const points: Pt[] = [[0, 0], [0, 0], [0, 10], [10, 10], [10, 10]];
    const { left, right } = strokeOutline(points, [0.5, 0.5, 0.5, 0.5, 0.5], 2);
    for (const p of [...left, ...right]) expect(p.every(Number.isFinite)).toBe(true);
    // Going down, the sides are to the left and the right (x), not above and below.
    expect(Math.abs(left[1]![0] - right[1]![0])).toBeCloseTo(2, 0);
  });

  it('writes a closed, filled outline, with round ends, that any SVG viewer shows', () => {
    const d = outlinePath([[0, 0], [10, 5], [20, 0], [30, 5]], [0.2, 0.6, 0.9, 0.4], 3);
    expect(d).toMatch(/^M[-\d.]+ [-\d.]+/);
    expect(d).toMatch(/Z$/);
    expect(d.match(/A/g)).toHaveLength(2);
    expect(d).toContain('Q');
    expect(d).not.toMatch(/NaN|Infinity/);
  });

  it('draws a dot for a stroke of one point', () => {
    const d = outlinePath([[5, 5]], [0.5], 4);
    expect(d).toMatch(/^M[-\d.]+ [-\d.]+A2 2 0 1 0 [-\d.]+ [-\d.]+A2 2 0 1 0 [-\d.]+ [-\d.]+Z$/);
  });

  it('keeps fewer points, but those where the pressure changes on a straight stroke', () => {
    const points: Pt[] = Array.from({ length: 21 }, (_, i) => [i * 5, 0] as Pt);
    // Light, pressed in the middle, light again: on a straight line.
    const pressure = points.map((_, i) => (i === 10 ? 1 : i > 5 && i < 15 ? 0.6 : 0.2));
    const out = simplifyStroke(points, pressure, 0.8, 4);
    expect(out.points.length).toBeLessThan(points.length);
    expect(out.points.length).toBe(out.pressure.length);
    expect(out.pressure).toContain(1);
    expect(out.points[0]).toEqual([0, 0]);
    expect(out.points[out.points.length - 1]).toEqual([100, 0]);
    // The same pressure all along a straight line: its two ends.
    expect(simplifyStroke(points, points.map(() => 0.5), 0.8, 4).points).toEqual([[0, 0], [100, 0]]);
  });
});

describe('DRAW-023 pen strokes in the SVG of a drawing', () => {
  const pen = (): FreeShape => ({ id: 'p', kind: 'free', points: [[10, 10], [20, 14], [30, 10], [40, 16]], pressure: [0.2, 0.5, 0.9, 0.4], stroke: '#112233', width: 3 });

  it('writes a pressure stroke as a filled outline in the stroke colour', () => {
    const svg = shapeSvg(pen());
    expect(svg).toMatch(/^<path data-id="p" d="M[^"]+Z" fill="#112233" stroke="none"\/>$/);
    const translucent = shapeSvg({ ...pen(), opacity: 0.5 });
    expect(translucent).toContain(' opacity="0.5"');
  });

  it('keeps the points and their pressures in the editable drawing, so that it opens again the same', () => {
    const d: Drawing = emptyDrawing(100, 50);
    d.shapes.push(pen());
    const svg = toSvg(d);
    expect(svg).toContain('&quot;pressure&quot;:[0.2,0.5,0.9,0.4]');
    const back = fromSvg(svg);
    expect(back).toEqual(d);
    expect(toSvg(back)).toBe(svg);
  });

  it('draws the strokes of older drawings, without pressure, as before', () => {
    const old: FreeShape = { id: 'd', kind: 'free', points: [[0, 0], [5, 5], [10, 3], [20, 8]] };
    expect(shapeSvg(old)).toBe('<path data-id="d" d="M0 0Q5 5 7.5 4Q10 3 15 5.5L20 8" stroke="#000000" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>');
    const d = emptyDrawing(100, 50);
    d.shapes.push(old);
    expect(fromSvg(toSvg(d))).toEqual(d);
    // Pressures that do not match the points are not trusted.
    expect(shapeSvg({ ...old, pressure: [0.5] })).toBe(shapeSvg(old));
  });
});

describe('DRAW-024 the eraser takes whole strokes', () => {
  const drawing = (): Drawing => {
    const d = emptyDrawing(200, 200);
    d.shapes.push(
      { id: 'free', kind: 'free', points: [[10, 10], [50, 10]], width: 2 },
      { id: 'pen', kind: 'free', points: [[10, 50], [50, 50]], pressure: [0.5, 1], width: 4 },
      { id: 'mark', kind: 'free', points: [[10, 100], [50, 100]], width: 14, highlight: true },
      { id: 'rect', kind: 'rect', x: 0, y: 0, w: 200, h: 200 },
      { id: 'line', kind: 'line', points: [[0, 150], [200, 150]] },
    );
    return d;
  };

  it('finds the freehand and highlighter strokes the eraser touches, not the other shapes', () => {
    const d = drawing();
    expect(strokesHit(d, [30, 12], [30, 12], 3)).toEqual(['free']);
    expect(strokesHit(d, [30, 30], [30, 30], 3)).toEqual([]);
    // Within the half width of a wide stroke.
    expect(strokesHit(d, [30, 106], [30, 106], 1)).toEqual(['mark']);
    // A line or a rectangle under the eraser stays.
    expect(strokesHit(d, [100, 150], [100, 150], 3)).toEqual([]);
  });

  it('takes what the eraser crossed between two readings, however fast', () => {
    const d = drawing();
    expect(strokesHit(d, [30, 0], [30, 120], 2).sort()).toEqual(['free', 'mark', 'pen']);
    expect(strokesHit(d, [60, 0], [60, 120], 2)).toEqual([]);
  });

  it('reaches as far as the pen pressed', () => {
    const d = drawing();
    // Pressed hard at the end: wider there.
    expect(strokesHit(d, [50, 54], [50, 54], 1)).toEqual(['pen']);
    expect(strokesHit(d, [10, 54], [10, 54], 1)).toEqual([]);
  });
});
