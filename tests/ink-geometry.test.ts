import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('DRAW-014, DRAW-017, DRAW-018 shared distance for editable strokes', () => {
  for (const wasm of [true, false]) {
    it(`selects a line at the brush tolerance, including its ends (Wasm ${wasm})`, async () => {
      vi.resetModules();
      const instantiate = vi.spyOn(WebAssembly, 'Instance');
      if (!wasm) vi.stubGlobal('WebAssembly', undefined);
      const { hits } = await import('../src/paint/vector');
      const line = { kind: 'line', x1: 0, y1: 0, x2: 6, y2: 8, width: 2, opacity: 1, color: '#000' } as const;
      expect(hits(line, -1, 7, 4)).toBe(true);
      expect(hits(line, 9, 12, 4)).toBe(true);
      expect(hits(line, 9, 12, 3.99)).toBe(false);
      expect(hits({ ...line, x2: 0, y2: 0 }, 3, 4, 4)).toBe(true);
      expect(instantiate).toHaveBeenCalledTimes(wasm ? 1 : 0);
    });
  }

  it('retains the editor thresholds when the embedding policy blocks compilation', async () => {
    const compile = vi.spyOn(WebAssembly, 'Module').mockImplementation(function () {
      throw new WebAssembly.CompileError('Compilation disabled by embedding policy');
    });
    const { segmentDistance } = await import('../src/ink-geometry/distance');
    expect(segmentDistance(3, 4, 0, 0, 0, 0)).toBe(5);
    expect(segmentDistance(-1, 7, 0, 0, 6, 8)).toBe(5);
    expect(compile).toHaveBeenCalledTimes(1);
  });
});
