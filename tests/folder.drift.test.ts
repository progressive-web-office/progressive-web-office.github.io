import { describe, expect, it } from 'vitest';
import { driftRoute } from '../src/folder/atlas/drift';
const knn = { k: 1, neighbours: new Uint32Array([1, 2, 1]), similarities: new Float32Array([0.9, 0.8, 0.8]) };

describe('ATLAS-015 guided visit', () => {
  it('uses analysis row order and can reach a new note through a visited neighbour', () => {
    const next = driftRoute(['C', 'A', 'B'], ['A','B','C'], knn, [], true);
    expect(next(['C'])).toBe('A');
    expect(next(['A','C'])).toBe('B');
    expect(next(['A','C','B'])).toBeUndefined();
  });
  it('walks incoming links and excludes unresolved and already visited notes', () => {
    const next = driftRoute(['A','B'], ['A','B'], knn, [{from:'B',to:'A',kind:'link'},{from:'A',to:'Missing',kind:'unresolved'}], false);
    expect(next(['A'])).toBe('B');
    expect(next(['A','B'])).toBeUndefined();
  });
});
