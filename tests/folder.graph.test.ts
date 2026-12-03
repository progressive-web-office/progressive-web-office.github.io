import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { notesGraphData } from '../src/folder/graph';

describe('FOLDER-034 graph of the notes', () => {
  it('gives one node per note, named by its file name, and each link once', () => {
    const data = notesGraphData(
      ['a.md', 'b.md', 'sub/c "x".md'],
      [
        { from: 'a.md', to: 'b.md' },
        { from: 'b.md', to: 'a.md' },
        { from: 'a.md', to: 'sub/c "x".md' },
      ],
      new Map(),
    );
    expect(data.nodes).toEqual([
      { id: 'a.md', label: 'a' },
      { id: 'b.md', label: 'b' },
      { id: 'sub/c "x".md', label: 'c "x"' },
    ]);
    expect(data.edges).toEqual([
      { from: 'a.md', to: 'b.md', kind: 'link', count: 1 },
      { from: 'b.md', to: 'a.md', kind: 'link', count: 1 },
      { from: 'a.md', to: 'sub/c "x".md', kind: 'link', count: 1 },
    ]);
  });

  it('keeps the links to notes that do not exist yet apart, from the notes shown only', () => {
    const data = notesGraphData(
      ['a.md', 'b.md'],
      [{ from: 'a.md', to: 'gone.md' }],
      new Map([
        ['Ideas', [{ from: 'a.md' }, { from: 'b.md' }, { from: 'a.md' }]],
        ['Later', [{ from: 'elsewhere.md' }]],
      ]),
    );
    // A link to a note left out of the graph is not drawn.
    expect(data.edges).toEqual([
      { from: 'a.md', to: 'Ideas', kind: 'unresolved', count: 2 },
      { from: 'b.md', to: 'Ideas', kind: 'unresolved', count: 1 },
    ]);
  });
});

describe('FOLDER-034, ATLAS-001 drawing and embedding engines', () => {
  it('ships the pinned builds of the engine (engine-dist-v0.8.0)', () => {
    const sha = (file: string): string => createHash('sha256').update(readFileSync(`node_modules/@semanticatlas/engine/${file}`)).digest('hex');
    expect(sha('engine.wasm')).toBe('20dccccd1bc282af6310a4305f3b945bf0e06e2251d90d461e0b663424d157be');
    expect(sha('embed-mt.wasm')).toBe('44b8abeb3b8f00bf600b17cc59e5008bac46f0de72686d7ce84d46ddded99255');
    expect(sha('embed.wasm')).toBe('87c5143a0ff78955d3c2b67c7601e3204cc6abe3c88ed2eb164f2c49f5b75908');
  });
});
