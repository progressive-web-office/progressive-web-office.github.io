/**
 * Pictures (FILE-023): shown fitted to the window or at their own size; an
 * SVG drawing edited in the drawing editor, a PNG, JPEG or WebP picture
 * painted on (DRAW-001, DRAW-008), cropped and retouched in the photo editor
 * (IMG-005), its metadata listed and changed (IMG-007, IMG-008), and saved
 * back.
 */
import { button, h } from '../app/dom';
import type { EditorView, SaveVariant, ViewContext } from '../app/views';
import { INKML_START, type DocumentFormat } from '../core/format';
import { t } from '../i18n';
import { isOra, ORA_TYPE, oraMerged } from '../paint/ora';
import './files.css';

/** The media type of a picture, by signature (SVG as text). */
export function pictureType(bytes: Uint8Array): string {
  const ascii = (from: number, s: string): boolean => [...s].every((c, i) => bytes[from + i] === c.charCodeAt(0));
  if (isOra(bytes)) return ORA_TYPE;
  if (bytes[0] === 0x89 && ascii(1, 'PNG')) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (ascii(0, 'GIF8')) return 'image/gif';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  if (ascii(0, 'BM')) return 'image/bmp';
  if (ascii(4, 'ftyp')) return 'image/avif';
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'image/x-icon';
  if (INKML_START.test(new TextDecoder().decode(bytes.subarray(0, 4096)))) return INKML_TYPE;
  return 'image/svg+xml';
}

/** DRAW-025: ink in InkML, shown and edited as a drawing of freehand strokes. */
const INKML_TYPE = 'application/inkml+xml';

/** Pictures the painting editor writes back in their own type; a layered one becomes OpenRaster (DRAW-013). */
const PAINTABLE = ['image/png', 'image/jpeg', 'image/webp', ORA_TYPE];
/** Pictures the photo editor and the properties handle (IMG-005, IMG-007). */
const PHOTO = ['image/png', 'image/jpeg', 'image/webp'];

export class ImageView implements EditorView {
  readonly element: HTMLElement;
  private url = '';
  private readonly img: HTMLImageElement;
  private size = '';
  private type: string;

  constructor(
    private bytes: Uint8Array,
    private readonly ctx: ViewContext,
    private readonly fileName: string,
  ) {
    this.type = pictureType(bytes);
    // An SVG shown through <img> runs no script.
    this.img = h('img', { alt: fileName, class: 'picture fit' });
    this.img.addEventListener('load', () => {
      this.size = `${this.img.naturalWidth} × ${this.img.naturalHeight} px`;
      this.ctx.statusChanged();
    });
    this.show();
    const zoom = button(t('picture.actualSize'), () => {
      const fit = this.img.classList.toggle('fit');
      zoom.textContent = t(fit ? 'picture.actualSize' : 'picture.fit');
    });
    const tools: HTMLElement[] = [zoom];
    if (this.type === INKML_TYPE || this.type === 'image/svg+xml') {
      tools.push(button(t('ink.recordedReplay'), async () => {
        const bytes = this.bytes;
        const {prepareInkReplay} = await import('../draw/ink-replay');
        const replay = await prepareInkReplay(new TextDecoder().decode(bytes));
        if (bytes !== this.bytes || !this.element.isConnected) return;
        if (!replay) { this.ctx.notify?.(t('ink.noRecording')); return; }
        const {openInkReplay} = await import('../draw/ink-replay-player');
        if (bytes === this.bytes && this.element.isConnected && !this.element.querySelector('dialog[open]')) openInkReplay(this.element,replay);
      }));
    }
    if (this.type === 'image/svg+xml' || this.type === INKML_TYPE) tools.push(button(t('draw.edit'), () => void this.edit(), { icon: '✏️', className: 'primary' }));
    else if (PAINTABLE.includes(this.type)) {
      if (PHOTO.includes(this.type)) tools.push(button(t('photo.editFile'), () => void this.editPhoto(), { icon: '✂️', className: 'primary' }));
      tools.push(button(t('paint.edit'), () => void this.edit(), { icon: '🎨', className: PHOTO.includes(this.type) ? '' : 'primary' }));
    }
    if (this.type === INKML_TYPE) {
      tools.push(button(t('ink.timeline'), () => void this.edit(true)));
    }
    if (this.type === INKML_TYPE || this.type === 'image/svg+xml') {
      tools.push(button(t('ink.flatten'), () => void this.saveUntimedCopy()));
    }
    if (PHOTO.includes(this.type)) tools.push(button(t('picmeta.open'), () => void this.properties(), { icon: 'ℹ️' }));
    this.element = h(
      'div',
      { class: 'picture-view' },
      h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('picture.toolbar') }, ...tools),
      h('div', { class: 'picture-scroll', tabindex: '0', 'aria-label': fileName }, this.img),
    );
    this.img.addEventListener('dblclick', () => void this.edit());
  }

  private show(): void {
    if (this.type === INKML_TYPE) return void this.showInk();
    if (this.url) URL.revokeObjectURL(this.url);
    // An OpenRaster picture is shown by its flattened image.
    const shown = this.type === ORA_TYPE ? (oraMerged(this.bytes) ?? new Uint8Array()) : this.bytes;
    this.url = URL.createObjectURL(new Blob([shown as BlobPart], { type: this.type === ORA_TYPE ? 'image/png' : this.type }));
    this.img.src = this.url;
  }

  /** DRAW-025: ink shown as the SVG of its drawing. */
  private async showInk(): Promise<void> {
    const [{ fromInkml }, { toSvg }] = await Promise.all([import('../draw/inkml'), import('../draw/svg')]);
    let svg = '';
    try {
      svg = toSvg(fromInkml(new TextDecoder().decode(this.bytes)));
    } catch {
      svg = '';
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    this.img.src = this.url;
  }

  /** The drawing or painting editor, the picture replaced when done. */
  async edit(timeline = false): Promise<boolean> {
    let out: Uint8Array | undefined;
    if (this.type === 'image/svg+xml') {
      const [{ editDrawing }, { toSvg }, { drawingFromSvg }] = await Promise.all([import('../draw/editor'), import('../draw/svg'), import('../draw/open')]);
      let initial;
      try {
        // DRAW-026: a drawing changed elsewhere asks which one to edit.
        initial = await drawingFromSvg(new TextDecoder().decode(this.bytes));
      } catch {
        initial = undefined;
      }
      if (initial === null) return false;
      const drawing = await editDrawing(this.element, initial);
      if (drawing) out = new TextEncoder().encode(toSvg(drawing));
    } else if (this.type === INKML_TYPE) {
      const { editDrawing, drawingFormat } = await import('../draw/embed-api');
      const original = new TextDecoder().decode(this.bytes);
      let result: string | null;
      try {
        result = await editDrawing(this.element, original, { timeline });
      } catch (error) {
        this.ctx.notify?.(error instanceof Error ? error.message : String(error));
        return false;
      }
      if (result === null || result === original) return false;
      out = new TextEncoder().encode(result);
      if (drawingFormat(result) === 'svg') {
        this.type = 'image/svg+xml';
        this.ctx.rename?.(this.fileName.replace(/\.[^.]+$/, '') + '.svg');
        this.ctx.headerChanged?.();
      }
    } else if (PAINTABLE.includes(this.type)) {
      const { paintPicture } = await import('../paint/editor');
      const painted = await paintPicture(this.element, { bytes: this.bytes, mediaType: this.type }, undefined, { layered: true });
      // IMG-009: the painting is a new picture; the metadata of the old one are offered back.
      const bytes = painted && PHOTO.includes(this.type) ? await this.keepMetadata(painted.bytes) : painted?.bytes;
      if (painted && bytes) {
        painted.bytes = bytes;
        out = painted.bytes;
        // DRAW-013: layers added to a PNG make it an OpenRaster picture, under a name saying so.
        if (painted.mediaType !== this.type) {
          this.type = painted.mediaType;
          const ext = this.type === ORA_TYPE ? 'ora' : this.type.split('/')[1] === 'jpeg' ? 'jpg' : this.type.split('/')[1]!;
          this.ctx.rename?.(this.fileName.replace(/\.[^.]+$/, '') + `.${ext}`);
          this.ctx.headerChanged?.();
        }
      }
    } else return false;
    if (!out) return false;
    this.bytes = out;
    this.show();
    this.ctx.changed();
    return true;
  }

  /** DRAW-037: export a separate untimed copy of the current file. */
  private async saveUntimedCopy(): Promise<void> {
    const { flattenInkTiming } = await import('../draw/flatten-ink');
    const { askConfirm, tell } = await import('../app/dialogs');
    const source = new TextDecoder().decode(this.bytes);
    const copy = await flattenInkTiming(source);
    if (copy === null) return tell(t('ink.flattenUnsupported'));
    if (copy === source) return tell(t('ink.flattenAlready'));
    if (!(await askConfirm(t('ink.flattenWarning'), t('ink.flattenSave'), { focusCancel: true }))) return;
    const { saveFile } = await import('../storage/file-io');
    const extension = this.type === INKML_TYPE ? 'inkml' : 'svg';
    const name = this.fileName.replace(/\.[^.]+$/, '') + '-flat.' + extension;
    await saveFile(new TextEncoder().encode(copy), name, 'image', { mimeType: this.type, extension });
  }

  /** IMG-005: cropped, turned, retouched in the photo editor, saved in its own format. */
  async editPhoto(): Promise<boolean> {
    if (!PHOTO.includes(this.type)) return false;
    const { editPhoto } = await import('../images/photo-editor');
    const edited = await editPhoto(this.element, this.bytes, this.type);
    const bytes = edited && (await this.keepMetadata(edited.bytes));
    if (!bytes) return false;
    this.bytes = bytes;
    this.show();
    this.ctx.changed();
    return true;
  }

  /** IMG-009: asked when the picture held metadata; null when the user cancels. */
  private async keepMetadata(edited: Uint8Array): Promise<Uint8Array | null> {
    const { afterReencoding } = await import('../images/metadata-dialog');
    return afterReencoding(this.element, this.bytes, edited);
  }

  /** IMG-007, IMG-008: the metadata of the picture, changed without re-encoding it. */
  async properties(): Promise<boolean> {
    const { editMetadata } = await import('../images/metadata-dialog');
    const bytes = await editMetadata(this.element, this.bytes, this.fileName);
    if (!bytes) return false;
    this.bytes = bytes;
    this.show();
    this.ctx.changed();
    return true;
  }

  save(_format: DocumentFormat): Uint8Array {
    return this.bytes;
  }

  /** DRAW-013: a layered picture also saved flattened, as PNG. */
  saveVariants(): SaveVariant[] {
    if (this.type !== ORA_TYPE) return [];
    return [{ id: 'ora-flat', label: t('paint.saveFlat'), format: 'image', suffix: '', save: async () => oraMerged(this.bytes) ?? new Uint8Array() }];
  }

  /** The media type of the picture, to save it. */
  mediaType(): string {
    return this.type;
  }

  status(): string {
    return this.size;
  }

  printContent(): HTMLElement {
    return h('div', { class: 'picture-view print' }, h('img', { src: this.url, alt: this.fileName, class: 'picture fit' }));
  }

  destroy(): void {
    URL.revokeObjectURL(this.url);
  }
}
