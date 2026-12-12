/**
 * ATLAS-001..ATLAS-008: the semantic atlas of an open folder — the
 * semantic-atlas component (MIT) run on the device: its engine and the
 * embedding model in workers, the index of the notes in this browser. No
 * request is made but the download of the model the user agreed to
 * (ATLAS-001, ATLAS-009): the engine and its WebAssembly come from the
 * application's own files.
 */
import type { AnalysisResult, IndexHit, SemanticAtlas, StructureReport } from '@semanticatlas/pwo';
import type { ModelId } from '@semanticatlas/core';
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
  /** EMBED-014: the models the host application gets, if any. */
  models?: import('../../fs').StorageModels;
  key: string;
  entries(): Promise<NoteEntry[]>;
  text(path: string): Promise<string>;
  links(): Promise<{ from: string; to: string }[]>;
  unresolved(): Promise<Map<string, { from: string }[]>>;
  /** ATLAS-024..ATLAS-030: the items given directly (passages of documents), rather than read from the notes. */
  items?(): Promise<AtlasNote[]>;
  /** ATLAS-030: the index the items are kept in, when it is not the one of `key`. */
  indexKey?: string;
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
  private texts = new Map<string, { modified: number | undefined; stamp?: string | undefined; note: AtlasNote }>();
  /** The last analysis: groups and positions stay from one run to the next (ATLAS-005). */
  private last: FolderAnalysis | undefined;
  private indexed = false;
  private lifecycle = new AbortController();
  private updating?: Promise<boolean>;


  model: ModelId = 'granite-r2-q8_0';
  helpers = 0;
  constructor(private readonly source: AtlasSource) {
    try {
      const settings = JSON.parse(localStorage.getItem('pwo.atlas.engine.' + source.key) ?? '{}');
      if (settings.model === 'qwen3-0.6b-q8_0') this.model = settings.model;
      if (Number.isInteger(settings.helpers)) this.helpers = Math.max(0, Math.min(7, settings.helpers));
    } catch { /* Optional local preferences. */ }
  }

  configure(model: ModelId, helpers: number): void {
    if (model === this.model && helpers === this.helpers) return;
    this.dispose();
    this.model = model;
    this.helpers = helpers;
    try { localStorage.setItem('pwo.atlas.engine.' + this.key, JSON.stringify({model,helpers})); } catch { /* applies for this session */ }
  }


  get key(): string {
    return this.source.key;
  }

  /** EMBED-014: the models the host application gets, if any. */
  get models(): import('../../fs').StorageModels | undefined {
    return this.source.models;
  }

  /** The component, started on first use from the application's own files. */
  core(): Promise<SemanticAtlas> {
    this.atlas ??= this.createCore(this.model, this.helpers).catch((err: unknown) => {
      this.atlas = undefined;
      throw err;
    });
    return this.atlas;
  }

  async createCore(model: ModelId, helpers = 0): Promise<SemanticAtlas> {
    const [{createSemanticAtlas, MODELS, deviceHint}, {default:engineUrl}] = await Promise.all([
      import('@semanticatlas/pwo'), import('@semanticatlas/engine/engine.wasm?url'),
    ]);
    const threaded = helpers > 0 && globalThis.crossOriginIsolated && !deviceHint().phone;
    const {default:embedUrl} = threaded ? await import('@semanticatlas/engine/embed-mt.wasm?url') : await import('@semanticatlas/engine/embed.wasm?url');
    return createSemanticAtlas({spec:MODELS[model], engineWasm:() => bytesOf(engineUrl),embedWasm:() => bytesOf(embedUrl),
      ...(threaded ? {threads:{helpers}} : {}), folderKey:(this.source.indexKey ?? this.key) + (model === 'granite-r2-q8_0' ? '' : ':model:' + model)});
  }

  meaningOn(): boolean {
    return meaningOn(this.source.key);
  }

  async modelInstalled(): Promise<boolean> {
    return (await this.core()).modelInstalled();
  }

  /** The notes as the component reads them; a note is read again only when it changed. */
  async notes(): Promise<AtlasNote[]> {
    if (this.source.items) return this.source.items();
    const entries = await this.source.entries();
    const out: AtlasNote[] = [];
    const seen = new Set<string>();
    for (const e of entries) {
      seen.add(e.path);
      const kept = this.texts.get(e.path);
      // EMBED-011: a stamp says alone whether the note changed; else its date and size.
      const same = e.stamp !== undefined ? kept?.stamp === e.stamp : e.modified !== undefined && kept?.modified === e.modified && (e.size === undefined || kept.note.bytes === e.size);
      if (kept && same) {
        out.push(kept.note);
        continue;
      }
      const text = await this.source.text(e.path).catch(() => undefined);
      const note = atlasNote(e,text ?? '');
      if (text !== undefined) this.texts.set(e.path, {modified:e.modified,stamp:e.stamp,note});
      out.push(note);
    }
    for (const k of [...this.texts.keys()]) if (!seen.has(k)) this.texts.delete(k);
    return out;
  }

  /**
   * ATLAS-001: with the meaning on and the model on the device, the vectors of
   * the new and changed notes (only those); false when it is off.
   */
  private prepare(onProgress?: (done: number, total: number) => void): Promise<boolean> {
    if (this.updating) return this.updating;
    const pending = this.updateIndex(this.lifecycle.signal,onProgress).finally(() => {
      if (this.updating === pending) this.updating = undefined;
    });
    this.updating = pending;
    return pending;
  }

  private async updateIndex(signal: AbortSignal, onProgress?: (done:number,total:number) => void): Promise<boolean> {
    if (!this.meaningOn()) return false;
    let atlas = await this.core();
    if (!this.indexed && !(await atlas.modelInstalled())) return false;
    signal.throwIfAborted();
    try {
      if (!(await atlas.loadModel())) return false;
    } catch (error) {
      if (!this.helpers || !globalThis.crossOriginIsolated) throw error;
      signal.throwIfAborted();
      atlas.dispose();
      this.atlas = this.createCore(this.model);
      atlas = await this.atlas;
      if (!(await atlas.loadModel())) return false;
    }
    const notes = await this.notes();
    const ids = new Set(notes.map((n) => n.id));
    const started = performance.now();
    const update = await atlas.update(notes, { ...(onProgress ? { onProgress } : {}), ...(signal ? { signal } : {}) });
    signal.throwIfAborted();
    const gone = atlas.indexedIds().filter((k) => !ids.has(k));
    if (gone.length) await atlas.remove(gone);
    if (update.embedded > 0) {
      const row = { date: Date.now(), ms: performance.now() - started, total: atlas.indexedIds().length };
      try { localStorage.setItem('pwo.atlas.runs.' + this.key, JSON.stringify([row, ...this.indexRuns()].slice(0,30))); } catch { /* Optional local history. */ }
    }
    this.indexed = true;
    return true;
  }

  indexRuns(): {date:number; ms:number; total:number}[] {
    try {
      const rows = JSON.parse(localStorage.getItem('pwo.atlas.runs.' + this.key) ?? '[]');
      return rows.filter((r: {date:number; ms:number; total:number}) => r && [r.date,r.ms,r.total].every(Number.isFinite));
    } catch { return []; }
  }

  async snapshot() {
    const notes = await this.notes();
    const edges = atlasEdges(notes.map(n=>n.id), await this.source.links(), await this.source.unresolved());
    return {notes, edges};
  }

  /** ATLAS-005, ATLAS-006: groups, names, positions and suggested links — by meaning when it can, by the links otherwise (ATLAS-002). */
  async analyze(onProgress?: (done: number, total: number) => void, resolution = 1): Promise<FolderAnalysis> {
    const signal = this.lifecycle.signal;
    await this.prepare(onProgress).catch(() => false);
    signal.throwIfAborted();
    const atlas = await this.core();
    const {notes, edges} = await this.snapshot();
    const links = edges.filter((e) => e.kind === 'link');
    const last = this.last?.result;
    const previous = last
      ? {
          clusterOf: new Map([...last.notes].map(([id, n]) => [id, n.cluster] as const)),
          named: last.clusters.map((c) => ({ members: new Set(c.members), name: c.name, manual: c.manual })),
          positions: new Map([...last.notes].map(([id, n]) => [id, [n.x, n.y] as const])),
        }
      : undefined;
    const result = await atlas.analyze({ notes: notes.map((n) => ({ id: n.id, title: n.title, headings: n.sections.map((s) => s.heading), tags: n.tags, text: n.text.slice(0, 600) })), links }, previous,{resolution});
    signal.throwIfAborted();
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

  /** EMBED-021: whether the index of meaning of this folder is built (else it is built on first use). */
  get indexReady(): boolean {
    return this.indexed;
  }

  /**
   * EMBED-021: for each of `ids`, the notes closest to it in meaning, as
   * ATLAS-004 finds them (closer than 90 % of the pairs of notes), at most
   * `k`, the closest first; from this folder's own index, built first when it
   * is not yet. Null without the meaning or the model.
   */
  async closest(ids: readonly string[], k: number, onProgress?: (done: number, total: number) => void): Promise<Map<string, string[]> | null> {
    if (!this.indexed && !(await this.prepare(onProgress).catch(() => false))) return null;
    const atlas = await this.core();
    const out = new Map<string, string[]>();
    for (const [n, id] of ids.entries()) {
      // The page stays responsive in a large folder.
      if (n && n % 200 === 0) await new Promise((r) => setTimeout(r));
      let hits: IndexHit[] = [];
      try {
        hits = atlas.related(id, k + 1, { minCentile: RELATED_CENTILE });
      } catch {
        /* a note not indexed: no neighbour */
      }
      out.set(id, hits.map((h) => h.id).filter((other) => other !== id).slice(0, k));
    }
    return out;
  }

  /** ATLAS-034: every item ranked by its closeness to a text, the closest first; empty without the model. */
  async scoreText(text: string): Promise<{ id: string; score: number; centile: number }[]> {
    if (!this.indexed && !(await this.prepare().catch(() => false))) return [];
    const { hits } = await (await this.core()).scoreText(text);
    return [...hits].sort((a, b) => b.score - a.score);
  }

  /** ATLAS-027, ATLAS-028: the items closest to `id` with their centile, with no threshold (the caller chooses). */
  async neighbours(id: string, k = 8): Promise<IndexHit[]> {
    if (!this.indexed && !(await this.prepare().catch(() => false))) return [];
    return (await this.core()).related(id, k);
  }

  /** ATLAS-008: folders, links and tags against the groups by meaning. */
  async structure(a: FolderAnalysis): Promise<StructureReport> {
    return (await this.core()).structure(a.result, { links: a.edges.filter((e) => e.kind === 'link'), ...structureInput(a.notes) });
  }

  /** ATLAS-007: positions in three dimensions, of the indexed notes (by meaning). */
  async project3d(): Promise<{ ids: string[]; x: Float32Array; y: Float32Array; z: Float32Array } | undefined> {
    if (!this.meaningOn() || (!this.indexed && !(await this.prepare()))) return undefined;
    const atlas = await this.core();
    const p = await atlas.project('umap', { dims: 3 });
    // ids[i] is the note of the point i: the indexed notes only.
    if (p.skipped) throw new Error(p.skipped);
    return { ids: p.ids, x: p.x, y: p.y, z: p.z };
  }

  /** ATLAS-001: the index of this folder forgotten (and the model too, when asked). */
  async clear(model = false): Promise<void> {
    await (await this.core()).clear(model);
    this.indexed = false;
    this.last = undefined;
  }

  dispose(): void {
    this.lifecycle.abort();
    this.lifecycle = new AbortController();
    this.updating = undefined;
    this.indexed = false;
    this.last = undefined;
    void this.atlas?.then((a) => a.dispose()).catch(() => undefined);
    this.atlas = undefined;
  }
}
