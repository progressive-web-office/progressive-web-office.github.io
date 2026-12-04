/**
 * ATLAS-035: beside an open document of the folder, the passages of the other
 * documents closest to the passage at the cursor (ATLAS-028), each opening at
 * its place (ATLAS-033). The documents are read, and their passages indexed,
 * once the user asks; the list then follows the cursor.
 */
import { busyText, button, h } from '../../app/dom';
import { t } from '../../i18n';
import { isDocumentName, passageTarget, type DocumentsCollection, type PassageTarget } from './documents-window';

export interface PassagesPanelHooks {
  /** The documents of the folder, read once. */
  collection(): Promise<DocumentsCollection | null>;
  /** What is at the cursor of the open document. */
  passageAt(): PassageTarget | undefined;
  open(path: string, target: PassageTarget): void;
}

/** Time without moving before the list follows the cursor (ms). */
const SETTLE = 700;

export class PassagesPanel {
  readonly element = h('section', { class: 'folder-passages', 'aria-label': t('atlas.closePassages'), hidden: true });
  private path: string | undefined;
  private started = false;
  private shownFor: string | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly follow = (): void => {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(), SETTLE);
  };

  constructor(private readonly hooks: PassagesPanelHooks) {}

  /** The open document (its path in the folder), or none. */
  setDocument(path: string | undefined): void {
    this.path = path && isDocumentName(path) ? path : undefined;
    this.shownFor = undefined;
    this.element.hidden = !this.path;
    if (!this.path) return this.stop();
    if (this.started) void this.refresh();
    else this.element.replaceChildren(h('h3', {}, t('atlas.closePassages')), h('p', { class: 'hint' }, t('atlas.closePassagesHint')), button(t('atlas.closePassagesShow'), () => this.start()));
  }

  private start(): void {
    this.started = true;
    for (const type of ['selectionchange', 'keyup', 'pointerup']) document.addEventListener(type, this.follow);
    void this.refresh();
  }

  private stop(): void {
    clearTimeout(this.timer);
    for (const type of ['selectionchange', 'keyup', 'pointerup']) document.removeEventListener(type, this.follow);
    this.started = false;
  }

  /** The list for the passage at the cursor, when it changed. */
  async refresh(): Promise<void> {
    const path = this.path;
    if (!path || !this.started) return;
    if (!this.shownFor) this.element.replaceChildren(h('h3', {}, t('atlas.closePassages')), h('p', { class: 'hint' }, ...busyText(t('atlas.closePassagesReading'))));
    const collection = await this.hooks.collection();
    if (path !== this.path || !collection) return;
    const at = this.hooks.passageAt();
    const passage = at ? collection.passageAt(path, at) : undefined;
    if (!passage) return this.say(t('atlas.closePassagesNone'));
    if (passage.id === this.shownFor) return;
    if (!collection.atlasFor('paragraphs').meaningOn()) return this.say(t('atlas.closePassagesNeedsMeaning'));
    const near = await collection.bridgesOf(passage.id, 6);
    if (path !== this.path) return;
    this.shownFor = passage.id;
    this.element.replaceChildren(
      h('h3', {}, t('atlas.closePassages')),
      h('p', { class: 'hint' }, t('atlas.closePassagesFor', { passage: passage.title })),
      near.length
        ? h('ul', { role: 'list', class: 'folder-related' }, ...near.map((q) => h('li', {},
            button(q.title, () => this.hooks.open(q.path, passageTarget(q)), { className: 'link' }),
            h('span', { class: 'folder-related-why' }, [q.document, ...q.headings].join(' › ')),
          )))
        : h('p', { class: 'hint' }, t('atlas.none')),
    );
  }

  private say(text: string): void {
    this.shownFor = undefined;
    this.element.replaceChildren(h('h3', {}, t('atlas.closePassages')), h('p', { class: 'hint' }, text));
  }

  dispose(): void {
    this.stop();
  }
}
