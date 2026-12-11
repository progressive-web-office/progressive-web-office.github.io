import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { NodeSelection, Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { embedManifest, type BundleFile } from '../src/embed-manifest';

/** The exports listed in the documentation, section "Embedding in a host application". */
function documented(): { names: string[]; api: string } {
  const doc = readFileSync(resolve(import.meta.dirname, '../docs/development.md'), 'utf8');
  const section = doc.split(/^## Embedding in a host application$/m)[1]!.split(/^## /m)[0]!;
  const names = [...section.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]!);
  const api = /embedding API version is `(\d+\.\d+\.\d+)`/.exec(section)?.[1] ?? '';
  return { names, api };
}

// The module loads every component: slow on a busy machine.
describe('EMBED-001, EMBED-003 the embedding module', { timeout: 60_000 }, () => {
  it('exports exactly what the documentation lists, at the documented API version', async () => {
    const embed = await import('../src/embed');
    const { names, api } = documented();
    expect(names.length).toBeGreaterThan(10);
    expect(Object.keys(embed).sort()).toEqual([...names].sort());
    expect(embed.EMBED_API).toBe(api);
    expect(embed.EMBED_API).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("gives the editor's own ProseMirror classes, so that a host's decorations and selections work in it", async () => {
    const embed = await import('../src/embed');
    expect(embed.Decoration).toBe(Decoration);
    expect(embed.DecorationSet).toBe(DecorationSet);
    expect(embed.NodeSelection).toBe(NodeSelection);
    expect(embed.TextSelection).toBe(TextSelection);
    expect(embed.Plugin).toBe(Plugin);
    expect(embed.PluginKey).toBe(PluginKey);
  });
});

describe('EMBED-002 the embedding manifest', () => {
  const files: BundleFile[] = [
    { fileName: 'assets/index-a.js', type: 'chunk', isEntry: true, name: 'index', imports: ['assets/shared-b.js'], css: ['assets/index-a.css'] },
    { fileName: 'embed.js', type: 'chunk', isEntry: true, name: 'embed', imports: ['assets/shared-b.js', 'assets/view-c.js'], css: ['assets/embed-e.css'] },
    { fileName: 'assets/shared-b.js', type: 'chunk', imports: [], css: ['assets/styles-s.css'] },
    { fileName: 'assets/view-c.js', type: 'chunk', imports: ['assets/shared-b.js'], css: ['assets/view-c.css'] },
    { fileName: 'assets/lazy-d.js', type: 'chunk', imports: [], css: ['assets/lazy-d.css'] },
    { fileName: 'assets/embed.worker-CTl41jtp.js', type: 'asset' },
    { fileName: 'assets/analysis.worker-CerRRj8c.js', type: 'asset' },
    { fileName: 'assets/engine-D1sQoQ50.wasm', type: 'asset' },
    { fileName: 'assets/embed-BiNoB2VC.wasm', type: 'asset' },
    { fileName: 'assets/embed-mt-DZNzauPM.wasm', type: 'asset' },
  ];
  const info = { api: '1.0.0', version: '0.1.0', commit: 'abc' };

  it('names the module, its stylesheets (its own, the base styles, first) and the runtime files by stable keys', () => {
    expect(embedManifest(files, info)).toEqual({
      api: '1.0.0',
      version: '0.1.0',
      commit: 'abc',
      module: 'embed.js',
      styles: ['assets/embed-e.css', 'assets/styles-s.css', 'assets/view-c.css'],
      runtime: {
        embedWorker: 'assets/embed.worker-CTl41jtp.js',
        analysisWorker: 'assets/analysis.worker-CerRRj8c.js',
        engineWasm: 'assets/engine-D1sQoQ50.wasm',
        embedWasm: 'assets/embed-BiNoB2VC.wasm',
      },
    });
  });

  it('fails the build when the module or a runtime file is missing', () => {
    expect(() => embedManifest(files.filter((f) => f.fileName !== 'embed.js'), info)).toThrow(/embed/);
    expect(() => embedManifest(files.filter((f) => !f.fileName.includes('engine')), info)).toThrow(/engineWasm/);
  });
});
