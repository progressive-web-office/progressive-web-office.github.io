import encodedModule from './distance.wasm.b64?raw';

type Distance = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => number;

// Preserve line selection in browsers or embedded pages that disable WebAssembly.
const browserDistance: Distance = (px, py, x1, y1, x2, y2) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
};

function loadDistance(): Distance {
  if (typeof WebAssembly === 'undefined') return browserDistance;
  const bytes = Uint8Array.from(atob(encodedModule), ch => ch.charCodeAt(0));
  try {
    const module = new WebAssembly.Module(bytes);
    return new WebAssembly.Instance(module, { Math: { hypot: Math.hypot } }).exports.distance as Distance;
  } catch (error) {
    // A Content Security Policy can forbid compiling WebAssembly.
    if (error instanceof WebAssembly.CompileError) return browserDistance;
    throw error;
  }
}

let distance: Distance | undefined;

/** Shared by drawing selection, bend insertion and vector painting selection. */
export const segmentDistance: Distance = (px, py, x1, y1, x2, y2) => {
  distance ??= loadDistance();
  return distance(px, py, x1, y1, x2, y2);
};
