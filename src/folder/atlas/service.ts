/**
 * ATLAS-001..ATLAS-008: the semantic atlas of an open folder — the
 * semantic-atlas component (MIT) run on the device: its engine and the
 * embedding model in workers, the index of the notes in this browser. No
 * request is made but the download of the model the user agreed to
 * (ATLAS-001, ATLAS-009): the engine and its WebAssembly come from the
 * application's own files.
 */
import type { AnalysisResult, IndexHit, SemanticAtlas, StructureReport } from '@semanticatlas/pwo';
import type { NoteEntry } from '../note-index';
import { atlasEdges, atlasNote, structureInput, type AtlasEdge, type AtlasNote } from './input';

/** ATLAS-001: the published copy of release `granite-r2-q8_0-v1` of the Semantic Atlas models (CORS `*`). */
export const MODEL_SITE = 'https://semanticatlas.github.io/semantic-atlas-models/granite-r2-q8_0-v1/';
/** Size of the model's files, in MB (weights, tokenizer, configuration). */
export const MODEL_MB = 130;

const MEANING_KEY = 'pwo.atlas.meaning';
/** ATLAS-004: a close note is closer than this share (%) of the random pairs of notes of the folder. */
export const RELATED_CENTILE = 90;

/** ATLAS-001: whether the meaning of the notes is on for a folder (off by default). */
export function meaningOn(folderKey: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(MEANING_KEY) ?? '{}') as Record<string, boolean>)[folderKey] === true;
  } catch {
    return false;
  }
}

export function setMeaning(folderKey: string, on: boolean): void {
  try {
    const all = JSON.parse(localStorage.getItem(MEANING_KEY) ?? '{}') as Record<string, boolean>;
    if (on) all[folderKey] = true;
    else delete all[folderKey];
    localStorage.setItem(MEANING_KEY, JSON.stringify(all));
  } catch {
    /* the choice lasts for this page */
  }
}

/** What the atlas needs of the folder: its notes (from the index of notes) and their links. */
export interface AtlasSource {
  key: string;
  entries(): Promise<NoteEntry[]>;
  text(path: string): Promise<string>;
  links(): Promise<{ from: string; to: string }[]>;
  unresolved(): Promise<Map<string, { from: string }[]>>;
}

export interface FolderAnalysis {
  result: AnalysisResult;
  notes: AtlasNote[];
  edges: AtlasEdge[];
}

const bytesOf = async (url: string): Promise<ArrayBuffer> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.statusText);
  return r.arrayBuffer();
};

export class FolderAtlas {
  private atlas: Promise<SemanticAtlas> | undefined;
  private texts = new Map<string, { modified: number | undefined; note: AtlasNote }>();
  /** The last analysis: groups and positions stay from one run to the next (ATLAS-005). */
  private last: FolderAnalysis | undefined;
  private indexed = false;

  constructor(private readonly source: AtlasSource) {}

  get key(): string {
    return this.source.key;
  }

  /** The component, started on first use from the application's own files. */
  core(): Promise<SemanticAtlas> {
    this.atlas ??= (async () => {
      const [{ createSemanticAtlas }, { default: engineUrl }, { default: embedUrl }] = await Promise.all([
        import('@semanticatlas/pwo'),
        import('@semanticatlas/engine/engine.wasm?url'),
        import('@semanticatlas/engine/embed.wasm?url'),
      ]);
      return createSemanticAtlas({ engineWasm: () => bytesOf(engineUrl), embedWasm: () => bytesOf(embedUrl), folderKey: this.source.key });
    })().catch((err: unknown) => {
      this.atlas = undefined;
      throw err;
    });
    return this.atlas;
  }

  meaningOn(): boolean {
    return meaningOn(this.source.key);
  }

  async modelInstalled(): Promise<boolean> {
    return (await this.core()).modelInstalled();
  }

  /** The notes as the component reads them; a note is read again only when it changed. */
  async notes(): Promise<AtlasNote[]> {
    const entries = await this.source.entries();
    const out: AtlasNote[] = [];
    const seen = new Set<string>();
    for (const e of entries) {
      seen.add(e.path);
      const kept = this.texts.get(e.path);
      if (kept && kept.modified === e.modified) {
        out.push(kept.note);
        continue;
      }
      const note = atlasNote(e, await this.source.text(e.path).catch(() => ''));
      this.texts.set(e.path, { modified: e.modified, note });
      out.push(note);
    }
    for (const k of [...this.texts.keys()]) if (!seen.has(k)) this.texts.delete(k);
    return out;
  }

  /**
   * ATLAS-001: with the meaning on and the model on the device, the vectors of
   * the new and changed notes (only those); false when it is off.
   */
  async prepare(onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<boolean> {
    if (!this.meaningOn()) return false;
    const atlas = await this.core();
    if (!(await atlas.modelInstalled()) || !(await atlas.loadModel())) return false;
    const notes = await this.notes();
    const ids = new Set(notes.map((n) => n.id));
    await atlas.update(notes, { ...(onProgress ? { onProgress } : {}), ...(signal ? { signal } : {}) });
    const gone = [...this.texts.keys()].filter((k) => !ids.has(k));
    if (gone.length) await atlas.remove(gone);
    this.indexed = true;
    return true;
  }

  /** ATLAS-005, ATLAS-006: groups, names, positions and suggested links — by meaning when it can, by the links otherwise (ATLAS-002). */
  async analyze(onProgress?: (done: number, total: number) => void): Promise<FolderAnalysis> {
    await this.prepare(onProgress).catch(() => false);
    const atlas = await this.core();
    const notes = await this.notes();
    const edges = atlasEdges(notes.map((n) => n.id), await this.source.links(), await this.source.unresolved());
    const links = edges.filter((e) => e.kind === 'link');
    const last = this.last?.result;
    const previous = last
      ? {
          clusterOf: new Map([...last.notes].map(([id, n]) => [id, n.cluster] as const)),
          named: last.clusters.map((c) => ({ members: new Set(c.members), name: c.name, manual: c.manual })),
          positions: new Map([...last.notes].map(([id, n]) => [id, [n.x, n.y] as const])),
        }
      : undefined;
    const result = await atlas.analyze({ notes: notes.map((n) => ({ id: n.id, title: n.title, headings: n.sections.map((s) => s.heading), tags: n.tags, text: n.text.slice(0, 600) })), links }, previous);
    this.last = { result, notes, edges };
    return this.last;
  }

  /** ATLAS-003: notes by their words and their meaning together; empty without the model. */
  async search(query: string, k = 20): Promise<IndexHit[]> {
    if (!(await this.prepare().catch(() => false))) return [];
    return (await this.core()).search(query, k);
  }

  /**
   * ATLAS-004: the notes closest in meaning to a note — only those closer to it
   * than 90 % of the pairs of notes of the folder, so that short notes are not
   * matched by chance; empty without the model.
   */
  async related(id: string, k = 8): Promise<IndexHit[]> {
    if (!this.indexed && !(await this.prepare().catch(() => false))) return [];
    return (await this.core()).related(id, k, { minCentile: RELATED_CENTILE });
  }

  /** ATLAS-008: folders, links and tags against the groups by meaning. */
  async structure(a: FolderAnalysis): Promise<StructureReport> {
    return (await this.core()).structure(a.result, { links: a.edges.filter((e) => e.kind === 'link'), ...structureInput(a.notes) });
  }

  /** ATLAS-007: positions in three dimensions, of the indexed notes (by meaning). */
  async project3d(): Promise<{ ids: string[]; x: Float32Array; y: Float32Array; z: Float32Array } | undefined> {
    if (!(await this.prepare().catch(() => false))) return undefined;
    const atlas = await this.core();
    const p = await atlas.project('umap', { dims: 3 });
    // ids[i] is the note of the point i: the indexed notes only.
    return p.ids.length && !p.skipped ? { ids: p.ids, x: p.x, y: p.y, z: p.z } : undefined;
  }

  /** ATLAS-001: the index of this folder forgotten (and the model too, when asked). */
  async clear(model = false): Promise<void> {
    await (await this.core()).clear(model);
    this.indexed = false;
    this.last = undefined;
  }

  dispose(): void {
    void this.atlas?.then((a) => a.dispose()).catch(() => undefined);
    this.atlas = undefined;
  }
}
