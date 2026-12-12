/**
 * ATLAS-024..ATLAS-030: the atlas of documents — the documents of a folder
 * (or one document) read, divided into passages, and shown at three levels
 * (documents, sections, paragraphs) in the views of the atlas, by meaning when
 * the model is there, by their structure otherwise. A document can be zoomed
 * into; a passage opens at its place; a passage shows its bridges to the
 * other documents.
 */
import { busyText, button, h } from '../../app/dom';
import { askConfirm, tell } from '../../app/dialogs';
import { t, type MessageKey } from '../../i18n';
import { MAX_FILE_SIZE } from '../../core/format';
import { readDocumentText } from './documents';
import { documentPassages, passageNote, passageQuery, passagesOf, sha256Hex, LEVELS, type DocumentPassages, type Level, type Passage } from './passages';
import type { Place } from './documents';
import type { FolderAtlas } from './service';

export interface DocumentFile {
  path: string;
  bytes(): Promise<Uint8Array>;
}

/** ATLAS-024: the files whose text the atlas reads, by their name. */
export const isDocumentName = (path: string): boolean => /\.(md|markdown|mdz|txt|text|rst|adoc|asciidoc|org|tex|odt|docx|rtf|html?|xhtml|epub|pdf|odp|pptx|ods|xlsx|csv)$/i.test(path);

/** ATLAS-024: the key of the meaning setting and of the preferences, shared by every collection of documents. */
export const DOCUMENTS_KEY = 'pwo-documents';
/** Most documents in one atlas. The largest document read is the largest file PWO opens (MAX_FILE_SIZE). */
export const MAX_DOCUMENTS = 300;
/** ATLAS-028: a bridge is closer than this share (%) of random pairs of passages. */
const BRIDGE_CENTILE = 95;
/**
 * ATLAS-027: passages that repeat each other (a similarity of their centred
 * vectors above this: 0.74 for two wordings of one sentence), and passages far
 * from the rest of their document (their closest one in it below this; about
 * −0.3 between unrelated passages). Similarities, not centiles: in the few
 * passages of a folder, centiles move by large steps.
 */
const REPEAT_SCORE = 0.7;
const FAR_SCORE = 0.1;
/** Bridges are drawn for so many passages at most. */
const MAX_BRIDGED = 600;

interface Read {
  docs: DocumentPassages[];
  unreadable: string[];
  scanned: string[];
  /** Larger than PWO opens. */
  tooLarge: string[];
}

/** ATLAS-024, ATLAS-025: the documents read and divided, with progress, cancellable. */
export async function readDocuments(files: readonly DocumentFile[], onProgress: (done: number, total: number) => void, signal?: AbortSignal, maxBytes = MAX_FILE_SIZE): Promise<Read> {
  const out: Read = { docs: [], unreadable: [], scanned: [], tooLarge: [] };
  let done = 0;
  for (const f of files.slice(0, MAX_DOCUMENTS)) {
    signal?.throwIfAborted();
    onProgress(done++, files.length);
    try {
      const bytes = await f.bytes();
      if (bytes.length > maxBytes) {
        out.tooLarge.push(f.path);
        continue;
      }
      const text = await readDocumentText(f.path, bytes);
      if (!text) out.unreadable.push(f.path);
      else if (text.scanned) out.scanned.push(f.path);
      else if (text.units.length) out.docs.push(documentPassages(text, await sha256Hex(bytes)));
      else out.unreadable.push(f.path);
    } catch {
      out.unreadable.push(f.path);
    }
  }
  onProgress(done, files.length);
  return out;
}

/** The reading of the documents, in a small window that can be cancelled. */
function readWithProgress(host: HTMLElement, files: readonly DocumentFile[]): Promise<Read | null> {
  const controller = new AbortController();
  const status = h('p', { role: 'status', 'aria-live': 'polite' }, ...busyText(t('atlas.docsReading', { done: 0, total: files.length })));
  const dialog = h('dialog', { class: 'dialog atlas-docs-reading', 'aria-labelledby': 'atlas-docs-reading-title' },
    h('h2', { id: 'atlas-docs-reading-title' }, t('atlas.docsTitle')),
    status,
    h('div', { class: 'dialog-actions' }, button(t('common.cancel'), () => controller.abort())));
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    controller.abort();
  });
  host.append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  return readDocuments(files, (done, total) => (status.textContent = t('atlas.docsReading', { done, total })), controller.signal)
    .catch(() => null)
    .finally(() => {
      dialog.close();
      dialog.remove();
    });
}

/** ATLAS-027: passages of one document that repeat each other, and those far from the rest of it. */
export async function documentReport(atlas: FolderAtlas, items: readonly Passage[]): Promise<{ repeats: [Passage, Passage][]; far: Passage[] }> {
  const byId = new Map(items.map((p) => [p.id, p]));
  const repeats: [Passage, Passage][] = [];
  const far: Passage[] = [];
  const seen = new Set<string>();
  for (const p of items.slice(0, MAX_BRIDGED)) {
    const near = (await atlas.neighbours(p.id, 12)).filter((hit) => hit.id !== p.id && byId.get(hit.id)?.sha === p.sha);
    for (const hit of near) {
      const key = [p.id, hit.id].sort().join(' ');
      if (hit.score >= REPEAT_SCORE && !seen.has(key)) {
        seen.add(key);
        repeats.push([p, byId.get(hit.id)!]);
      }
    }
    if (!near.length || Math.max(...near.map((x) => x.score)) < FAR_SCORE) far.push(p);
  }
  return { repeats, far };
}

/** ATLAS-033, ATLAS-034: a passage to show in its document, or what is at the cursor of a document. */
export interface PassageTarget {
  /** Its first words (to show it), or the text of the paragraph at the cursor. */
  text: string;
  place?: Place;
  /** The text the user selected. */
  selection?: string;
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();
const samePlace = (a: Place, b: Place): boolean => JSON.stringify(a) === JSON.stringify(b);

/** ATLAS-033: where to show a passage in its document: its first words, and its place. */
export function passageTarget(p: Passage): PassageTarget {
  return { text: passageQuery(p) ?? '', place: p.place };
}

/**
 * ATLAS-024..ATLAS-035: documents read once, their passages, and their atlases
 * by level (and by document zoomed into), shared by the atlas window and the
 * panel of close passages.
 */
export class DocumentsCollection {
  readonly byId = new Map<string, Passage>();
  private readonly atlases = new Map<string, FolderAtlas>();

  private constructor(readonly read: Read, readonly key: string, private readonly make: typeof FolderAtlas) {
    for (const d of read.docs) for (const p of [d.document, ...d.sections, ...d.paragraphs]) this.byId.set(p.id, p);
  }

  /** The documents read, with progress in a small window; null when cancelled. */
  static async open(host: HTMLElement, files: readonly DocumentFile[], key: string): Promise<DocumentsCollection | null> {
    const read = await readWithProgress(host, files);
    if (!read) return null;
    const { FolderAtlas } = await import('./service');
    return new DocumentsCollection(read, key, FolderAtlas);
  }

  /** The same, read without a window (tests, the panel). */
  static async from(files: readonly DocumentFile[], key: string): Promise<DocumentsCollection> {
    const [read, { FolderAtlas }] = await Promise.all([readDocuments(files, () => undefined), import('./service')]);
    return new DocumentsCollection(read, key, FolderAtlas);
  }

  get docs(): DocumentPassages[] {
    return this.read.docs;
  }

  /** The atlas of a level, of every document or of the one zoomed into, made once. */
  atlasFor(level: Level, focus?: string): FolderAtlas {
    const key = `${level}|${focus ?? ''}`;
    let atlas = this.atlases.get(key);
    if (!atlas) {
      const items = passagesOf(focus ? this.docs.filter((d) => d.document.sha === focus) : this.docs, level);
      let self: FolderAtlas | undefined;
      atlas = new this.make({
        key: DOCUMENTS_KEY,
        // ATLAS-030: an index for each folder and level (and document zoomed into); the passages of an unchanged document keep their vectors.
        indexKey: indexKey(this.key, level, focus),
        items: async () => items.map(passageNote),
        entries: async () => [],
        text: async () => '',
        // ATLAS-028: the bridges between documents, drawn as links when the meaning is on.
        links: async () => (self && level !== 'documents' && !focus ? bridges(self, items) : []),
        unresolved: async () => new Map(),
      });
      self = atlas;
      this.atlases.set(key, atlas);
    }
    return atlas;
  }

  /** ATLAS-034: the paragraph of a document at what its view says is at the cursor (its text, or its place). */
  passageAt(path: string | undefined, at: PassageTarget): Passage | undefined {
    const doc = (path ? this.docs.find((d) => d.document.path === path) : undefined) ?? (this.docs.length === 1 ? this.docs[0] : undefined);
    if (!doc) return undefined;
    const text = norm(at.text);
    if (text.length >= 3) {
      const exact = doc.paragraphs.find((p) => norm(p.text) === text);
      if (exact) return exact;
      const near = doc.paragraphs.find((p) => {
        const n = norm(p.text);
        return (n.length >= 12 && text.includes(n)) || (text.length >= 12 && n.includes(text));
      });
      if (near) return near;
    }
    if (at.place) return doc.paragraphs.find((p) => samePlace(p.place, at.place!)) ?? doc.sections.find((p) => samePlace(p.place, at.place!));
    return undefined;
  }

  /** ATLAS-028, ATLAS-035: the closest passages to `id` in the other documents, the closest first. */
  async bridgesOf(id: string, k = 6): Promise<Passage[]> {
    const p = this.byId.get(id);
    if (!p || p.kind === 'document') return [];
    const level: Level = p.kind === 'section' ? 'sections' : 'paragraphs';
    const hits = await this.atlasFor(level).neighbours(id, k * 4);
    return hits.filter((hit) => (hit.centile ?? 0) >= BRIDGE_CENTILE && this.byId.get(hit.id)?.sha !== p.sha).slice(0, k).map((hit) => this.byId.get(hit.id)!).filter(Boolean);
  }

  /** ATLAS-034: the paragraphs closest to a text, the closest first; empty without the model. */
  async closestTo(text: string, k = 5): Promise<Passage[]> {
    const hits = await this.atlasFor('paragraphs').scoreText(text).catch(() => []);
    return hits.slice(0, k).map((hit) => this.byId.get(hit.id)!).filter(Boolean);
  }

  /** ATLAS-030: the analyses of these documents forgotten. */
  async clear(): Promise<void> {
    const keys = new Set([...LEVELS.map((l) => indexKey(this.key, l)), ...this.docs.flatMap((d) => LEVELS.map((l) => indexKey(this.key, l, d.document.sha)))]);
    for (const k of keys) await new this.make({ key: DOCUMENTS_KEY, indexKey: k, entries: async () => [], text: async () => '', links: async () => [], unresolved: async () => new Map() }).clear().catch(() => undefined);
    this.dispose();
  }

  dispose(): void {
    for (const a of this.atlases.values()) a.dispose();
    this.atlases.clear();
  }
}

export interface DocumentsAtlasOptions {
  /** ATLAS-030: the folder (or the document) the analyses are kept for. */
  key: string;
  /** ATLAS-033: open a document, at a passage when given. */
  open(path: string, target?: PassageTarget): void;
  /** ATLAS-027: the atlas of one document, at its paragraphs. */
  single?: boolean;
  /** ATLAS-034: open centred on what is at the cursor of this document. */
  select?: { path?: string; at: PassageTarget };
}

/** ATLAS-024..ATLAS-035: the atlas of documents, until the user closes it or opens a passage. */
export async function openDocumentsAtlas(host: HTMLElement, source: readonly DocumentFile[] | DocumentsCollection, opts: DocumentsAtlasOptions): Promise<void> {
  const owned = !(source instanceof DocumentsCollection);
  const collection = source instanceof DocumentsCollection ? source : await DocumentsCollection.open(host, source, opts.key);
  if (!collection) return;
  const { atlasWindow } = await import('./window');
  const read = collection.read;
  if (!read.docs.length) {
    await tell([t('atlas.docsNone'), ...notices(read)].join('\n'));
    return;
  }
  let level: Level = opts.single ? 'paragraphs' : 'documents';
  /** The document zoomed into (its SHA-256), or every document. */
  let focus: string | undefined = opts.single ? read.docs[0]!.document.sha : undefined;
  // ATLAS-034: the paragraph at the cursor, centred; or the paragraphs closest to the selected text.
  let select: string | undefined;
  let closest: Passage[] = [];
  if (opts.select) {
    level = 'paragraphs';
    const at = collection.passageAt(opts.select.path, opts.select.at);
    if (opts.select.at.selection && norm(opts.select.at.selection).length > 2) closest = await collection.closestTo(opts.select.at.selection);
    select = closest[0]?.id ?? at?.id;
  }
  const byId = collection.byId;
  const label = (id: string): string => {
    const p = byId.get(id);
    return !p ? id : p.kind === 'document' || focus ? p.title : `${p.title} — ${p.document}`;
  };
  const open = (p: Passage): void => opts.open(p.path, p.kind === 'document' ? undefined : passageTarget(p));
  try {
    for (;;) {
      const docs = focus ? read.docs.filter((d) => d.document.sha === focus) : read.docs;
      const items = passagesOf(docs, level);
      const current = collection.atlasFor(level, focus);
      // Neighbours are found among the passages of every document: in the few passages of one, similarities mean little.
      const whole = focus && read.docs.length > 1 ? collection.atlasFor(level) : current;
      let pickOther: (p: { other: string }) => void = () => undefined;
      const shownSelect = select && items.some((p) => p.id === select) ? select : undefined;
      select = undefined;
      const pick = await atlasWindow(host, current, {
        title: focus ? t('atlas.docTitle', { name: docs[0]!.document.title }) : t('atlas.docsTitle'),
        hint: t('atlas.docsHint'),
        label,
        tabs: ['map', 'explorer', 'space', 'relations', 'structure'],
        ...(shownSelect ? { select: shownSelect } : {}),
        relations: { nodes: items.map((p) => ({ id: p.id, label: label(p.id) })), edges: [] },
        linkCount: () => 0,
        controls: (finish) => {
          pickOther = finish;
          const box = controls(read, level, focus, whole, items, finish, open);
          if (closest.length) {
            box.prepend(h('div', { class: 'atlas-closest' }, h('h3', {}, t('atlas.closestToSelection')), h('ul', { role: 'list' }, ...closest.map((p) => h('li', {}, button(label(p.id), () => open(p), { className: 'link' }))))));
            closest = [];
          }
          return box;
        },
        card: async (id, selectInView) => {
          const p = byId.get(id);
          if (!p) return null;
          const near = p.kind === 'document' ? [] : await collection.bridgesOf(id);
          return h('div', { class: 'atlas-doc-card' },
            h('p', { class: 'hint' }, [p.document, ...p.headings].join(' › ')),
            ...(p.kind === 'document' ? [button(t('atlas.zoomIn'), () => pickOther({ other: `doc:${p.sha}` }))] : [button(t('atlas.openAtPassage'), () => { open(p); pickOther({ other: 'close:' }); })]),
            ...(near.length
              ? [h('h4', {}, t('atlas.bridges')), h('ul', { role: 'list' }, ...near.map((q) => {
                  const shown = items.some((x) => x.id === q.id);
                  return h('li', {}, button(`${q.title} — ${q.document}`, () => (shown ? selectInView(q.id) : open(q)), { className: 'link' }));
                }))]
              : []));
        },
      });
      if (!pick) return;
      if ('open' in pick) {
        const p = byId.get(pick.open);
        if (p) open(p);
        return;
      }
      if (!('other' in pick)) return;
      const [kind, value] = [pick.other.slice(0, pick.other.indexOf(':')), pick.other.slice(pick.other.indexOf(':') + 1)];
      if (kind === 'close') return;
      if (kind === 'level' && (LEVELS as readonly string[]).includes(value)) level = value as Level;
      else if (kind === 'doc') {
        focus = value || undefined;
        if (focus && level === 'documents') level = 'sections';
      } else if (kind === 'clear') await collection.clear();
    }
  } finally {
    if (owned) collection.dispose();
  }
}

const indexKey = (key: string, level: Level, focus?: string): string => `${DOCUMENTS_KEY}:${key}:${focus ? `doc:${focus}:` : ''}${level}`;
/** Semantic-atlas groups by meaning from so many indexed items. */
const MEANING_FROM = 10;

/** ATLAS-028: for each passage, its closest passages in the other documents. */
async function bridges(atlas: FolderAtlas, items: readonly Passage[]): Promise<{ from: string; to: string }[]> {
  if (!atlas.meaningOn()) return [];
  const sha = new Map(items.map((p) => [p.id, p.sha]));
  const out: { from: string; to: string }[] = [];
  const seen = new Set<string>();
  for (const p of items.slice(0, MAX_BRIDGED)) {
    for (const hit of await atlas.neighbours(p.id, 4)) {
      const other = sha.get(hit.id);
      const key = [p.id, hit.id].sort().join(' ');
      if (!other || other === p.sha || (hit.centile ?? 0) < BRIDGE_CENTILE || seen.has(key)) continue;
      seen.add(key);
      out.push({ from: p.id, to: hit.id });
    }
  }
  return out;
}

function notices(read: Read): string[] {
  return [
    ...(read.scanned.length ? [t('atlas.docsScanned', { names: read.scanned.join(', ') })] : []),
    ...(read.tooLarge.length ? [t('atlas.docsTooLarge', { names: read.tooLarge.join(', '), mb: MAX_FILE_SIZE / 1024 / 1024 })] : []),
    ...(read.unreadable.length ? [t('atlas.docsUnreadable', { names: read.unreadable.join(', ') })] : []),
  ];
}

/** The level, the document zoomed into, the report of a document, and what was left out. */
function controls(read: Read, level: Level, focus: string | undefined, atlas: FolderAtlas, items: readonly Passage[], pick: (p: { other: string }) => void, open: (p: Passage) => void): HTMLElement {
  const levels = h('select', { 'aria-label': t('atlas.level') }, ...LEVELS.filter((l) => !focus || l !== 'documents').map((l) => h('option', { value: l, ...(l === level ? { selected: true } : {}) }, t(`atlas.level.${l}` as MessageKey))));
  levels.addEventListener('change', () => pick({ other: `level:${levels.value}` }));
  const docs = h('select', { 'aria-label': t('atlas.zoomIn') },
    h('option', { value: '' }, t('atlas.allDocuments')),
    ...read.docs.map((d) => h('option', { value: d.document.sha, ...(d.document.sha === focus ? { selected: true } : {}) }, d.document.title)));
  docs.addEventListener('change', () => pick({ other: `doc:${docs.value}` }));
  const report = h('div', { class: 'atlas-doc-report' });
  const box = h('div', { class: 'atlas-docs-controls' },
    h('label', {}, `${t('atlas.level')} `, levels),
    ' ',
    read.docs.length > 1 ? h('label', {}, `${t('atlas.document')} `, docs) : '',
    ' ',
    focus && level !== 'documents'
      ? button(t('atlas.docReport'), async () => {
          if (!atlas.meaningOn()) return void report.replaceChildren(h('p', { class: 'hint' }, t('atlas.docReportNeedsMeaning')));
          report.replaceChildren(h('p', { class: 'hint' }, ...busyText(t('atlas.analysing'))));
          const r = await documentReport(atlas, items);
          const link = (p: Passage): HTMLElement => button(p.title, () => open(p), { className: 'link' });
          report.replaceChildren(
            h('h3', {}, t('atlas.repeats')),
            r.repeats.length ? h('ul', { role: 'list' }, ...r.repeats.map(([a, b]) => h('li', {}, link(a), ' ≈ ', link(b)))) : h('p', { class: 'hint' }, t('atlas.none')),
            h('h3', {}, t('atlas.far')),
            r.far.length ? h('ul', { role: 'list' }, ...r.far.map((p) => h('li', {}, link(p)))) : h('p', { class: 'hint' }, t('atlas.none')),
          );
        })
      : '',
    ' ',
    button(t('atlas.docsForget'), async () => {
      if (await askConfirm(t('atlas.docsForgetConfirm'))) pick({ other: 'clear:' });
    }, { className: 'link' }),
    ...notices(read).map((n) => h('p', { class: 'hint' }, n)),
    ...(items.length < MEANING_FROM ? [h('p', { class: 'hint' }, t('atlas.docsFew', { n: MEANING_FROM }))] : []),
    report,
  );
  return box;
}
