/**
 * DRAW-027, DRAW-028: what the sketch bar of the drawing editor rests on —
 * its colours and widths, the pressure choice kept on the device, the zoom
 * that fits a drawing in the view, and the shapes a lasso loop takes.
 */
import { bbox, type Pt, type Shape } from './model';

/** DRAW-027: the colours of the bar, in order; the name is a key of the catalogue. */
export const SKETCH_COLOURS: readonly { colour: string; name: string }[] = [
  { colour: '#ffffff', name: 'draw.sketch.white' },
  { colour: '#c0c0c0', name: 'draw.sketch.lightGrey' },
  { colour: '#fdd835', name: 'draw.sketch.yellow' },
  { colour: '#e53935', name: 'draw.sketch.red' },
  { colour: '#43a047', name: 'draw.sketch.green' },
  { colour: '#1e88e5', name: 'draw.sketch.blue' },
  { colour: '#8e24aa', name: 'draw.sketch.purple' },
  { colour: '#000000', name: 'draw.sketch.black' },
];

/** DRAW-027: the widths of the bar. */
export const SKETCH_WIDTHS: readonly number[] = [2, 4, 8, 16];

/** DRAW-027: where the pressure choice is kept on the device. */
export const PRESSURE_KEY = 'pwo.draw.pressure';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/** DRAW-027: whether a pen's width follows its pressure; on unless the user turned it off. */
export function pressurePreferred(storage: Store | undefined = local()): boolean {
  try {
    return storage?.getItem(PRESSURE_KEY) !== '0';
  } catch {
    return true;
  }
}

/** DRAW-027: keeps the pressure choice; a storage that refuses keeps nothing. */
export function preferPressure(on: boolean, storage: Store | undefined = local()): void {
  try {
    storage?.setItem(PRESSURE_KEY, on ? '1' : '0');
  } catch {
    // Private browsing, or no room: the choice lasts as long as the editor.
  }
}

/** The zoom bounds of the editor. */
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

/** DRAW-027: the zoom at which a drawing of `w` × `h` fits a view of `roomW` × `roomH`; undefined without room. */
export function fitZoom(roomW: number, roomH: number, w: number, h: number): number | undefined {
  if (roomW <= 0 || roomH <= 0 || w <= 0 || h <= 0) return undefined;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(roomW / w, roomH / h)));
}

/** DRAW-028: whether a point is inside a loop (even-odd rule); a loop has three points at least. */
export function insideLoop([x, y]: Pt, loop: readonly Pt[]): boolean {
  if (loop.length < 3) return false;
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i]!;
    const [xj, yj] = loop[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * DRAW-028: the shapes a lasso loop takes — the strokes with at least half of
 * their points inside, the other shapes whose centre is inside — in the order
 * of the drawing. `boxOf` measures the shapes the model cannot.
 */
export function lassoPick(shapes: readonly Shape[], loop: readonly Pt[], boxOf?: (s: Shape) => [number, number, number, number] | undefined): string[] {
  if (loop.length < 3) return [];
  return shapes
    .filter((s) => {
      if (s.kind === 'free') return s.points.length > 0 && s.points.filter((p) => insideLoop(p, loop)).length * 2 >= s.points.length;
      const b = bbox(s) ?? boxOf?.(s);
      return !!b && insideLoop([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], loop);
    })
    .map((s) => s.id);
}
