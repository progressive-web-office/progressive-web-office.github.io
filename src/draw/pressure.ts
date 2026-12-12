/**
 * DRAW-023: the strokes of a pen, as wide as it was pressed at each point,
 * written as a filled outline that any SVG viewer shows.
 */
import type { Pt } from './symbols';

/** The pressure of a pointer that tells none (a mouse, a finger): the nominal width. */
export const NOMINAL_PRESSURE = 0.5;

const clamp = (p: number): number => (Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : NOMINAL_PRESSURE);

/** Half the width of a stroke of nominal `width` pressed at `p` (0 to 1): the width itself at 0.5, a fifth of it at 0, 1.8 times it at 1. */
export function pressureRadius(width: number, p: number): number {
  return (width / 2) * (0.2 + 1.6 * clamp(p));
}

const r2 = (v: number): string => String(Math.round(v * 100) / 100);
const pt = ([x, y]: Pt): string => `${r2(x)} ${r2(y)}`;

/** The direction of the stroke at point i, from its neighbours; the nearest points apart when some are repeated. */
function direction(points: Pt[], i: number): Pt {
  const n = points.length;
  for (let k = 1; k < n; k++) {
    const a = points[Math.max(0, i - k)]!;
    const b = points[Math.min(n - 1, i + k)]!;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dy);
    if (len > 1e-9) return [dx / len, dy / len];
  }
  return [1, 0];
}

/** The two sides of a stroke, point by point, and the half widths (smoothed, so that the edge does not shake). */
export function strokeOutline(points: Pt[], pressure: number[], width: number): { left: Pt[]; right: Pt[]; radii: number[] } {
  const raw = points.map((_, i) => pressureRadius(width, pressure[i] ?? NOMINAL_PRESSURE));
  const radii = raw.map((r, i) => (raw.length < 3 ? r : (raw[Math.max(0, i - 1)]! + 2 * r + raw[Math.min(raw.length - 1, i + 1)]!) / 4));
  const left: Pt[] = [];
  const right: Pt[] = [];
  points.forEach((p, i) => {
    const [tx, ty] = direction(points, i);
    // The normal, a quarter turn from the direction.
    const [nx, ny] = [ty, -tx];
    const r = radii[i]!;
    left.push([p[0] + nx * r, p[1] + ny * r]);
    right.push([p[0] - nx * r, p[1] - ny * r]);
  });
  return { left, right, radii };
}

/** Quadratic curves through the midpoints of a side, from its first point to its last. */
function side(pts: Pt[]): string {
  let d = '';
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i]!;
    const [nx, ny] = pts[i + 1]!;
    d += `Q${r2(x)} ${r2(y)} ${r2((x + nx) / 2)} ${r2((y + ny) / 2)}`;
  }
  return pts.length > 1 ? `${d}L${pt(pts[pts.length - 1]!)}` : d;
}

/**
 * The outline of a pen stroke, a closed path to fill: along one side, a
 * round end, back along the other side, a round start. A single point is a dot.
 */
export function outlinePath(points: Pt[], pressure: number[], width: number): string {
  if (!points.length) return '';
  const { left, right, radii } = strokeOutline(points, pressure, width);
  if (points.length === 1 || points.every((p) => p[0] === points[0]![0] && p[1] === points[0]![1])) {
    const [x, y] = points[0]!;
    const r = Math.max(...radii);
    return `M${r2(x + r)} ${r2(y)}A${r2(r)} ${r2(r)} 0 1 0 ${r2(x - r)} ${r2(y)}A${r2(r)} ${r2(r)} 0 1 0 ${r2(x + r)} ${r2(y)}Z`;
  }
  const last = points.length - 1;
  const cap = (r: number, to: Pt): string => `A${r2(r)} ${r2(r)} 0 0 1 ${pt(to)}`;
  return `M${pt(left[0]!)}${side(left)}${cap(radii[last]!, right[last]!)}${side([...right].reverse())}${cap(radii[0]!, left[0]!)}Z`;
}

/**
 * Ramer–Douglas–Peucker on a pen stroke: fewer points, the pressure counted as
 * a third dimension (how much it widens the stroke), so that a straight
 * stroke pressed harder in its middle keeps that point. `kept`: the indices
 * of the points kept, for what else goes with each point (time, tilt).
 */
export function simplifyStroke(points: Pt[], pressure: number[], tolerance: number, width: number): { points: Pt[]; pressure: number[]; kept: number[] } {
  const k = 0.8 * width;
  const p3 = points.map((p, i): [number, number, number] => [p[0], p[1], clamp(pressure[i] ?? NOMINAL_PRESSURE) * k]);
  const keep = new Set<number>([0, points.length - 1]);
  const visit = (from: number, to: number): void => {
    if (to - from < 2) return;
    const [a, b] = [p3[from]!, p3[to]!];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const len2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    let [index, max] = [0, -1];
    for (let i = from + 1; i < to; i++) {
      const p = p3[i]!;
      const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]] as const;
      const t = len2 ? Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / len2)) : 0;
      const dist = Math.hypot(ap[0] - t * ab[0], ap[1] - t * ab[1], ap[2] - t * ab[2]);
      if (dist > max) [index, max] = [i, dist];
    }
    if (max <= tolerance) return;
    keep.add(index);
    visit(from, index);
    visit(index, to);
  };
  visit(0, points.length - 1);
  const kept = [...keep].filter((i) => i >= 0 && i < points.length).sort((x, y) => x - y);
  return { points: kept.map((i) => points[i]!), pressure: kept.map((i) => pressure[i] ?? NOMINAL_PRESSURE), kept };
}
