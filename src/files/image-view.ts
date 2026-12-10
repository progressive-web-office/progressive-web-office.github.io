/**
 * Pictures (FILE-023): shown fitted to the window or at their own size; an
 * SVG drawing edited in the drawing editor, a PNG, JPEG or WebP picture
 * painted on (DRAW-001, DRAW-008), cropped and retouched in the photo editor
 * (IMG-005), its metadata listed and changed (IMG-007, IMG-008), and saved
 * back.
 */
import { button, h } from '../app/dom';
import type { EditorView, SaveVariant, ViewContext } from '../app/views';
import type { DocumentFormat } from '../core/format';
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
  return 'image/svg+xml';
}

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
    if (this.type === 'image/svg+xml') tools.push(button(t('draw.edit'), () => void this.edit(), { icon: '✏️', className: 'primary' }));
    else if (PAINTABLE.includes(this.type)) {
      if (PHOTO.includes(this.type)) tools.push(button(t('photo.editFile'), () => void this.editPhoto(), { icon: '✂️', className: 'primary' }));
      tools.push(button(t('paint.edit'), () => void this.edit(), { icon: '🎨', className: PHOTO.includes(this.type) ? '' : 'primary' }));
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
    if (this.url) URL.revokeObjectURL(this.url);
    // An OpenRaster picture is shown by its flattened image.
    const shown = this.type === ORA_TYPE ? (oraMerged(this.bytes) ?? new Uint8Array()) : this.bytes;
    this.url = URL.createObjectURL(new Blob([shown as BlobPart], { type: this.type === ORA_TYPE ? 'image/png' : this.type }));
    this.img.src = this.url;
  }

  /** The drawing or painting editor, the picture replaced when done. */
  async edit(): Promise<boolean> {
    let out: Uint8Array | undefined;
    if (this.type === 'image/svg+xml') {
      const [{ editDrawing }, { fromSvg, toSvg }] = await Promise.all([import('../draw/editor'), import('../draw/svg')]);
      let initial;
      try {
        initial = fromSvg(new TextDecoder().decode(this.bytes));
      } catch {
        initial = undefined;
      }
      const drawing = await editDrawing(this.element, initial);
      if (drawing) out = new TextEncoder().encode(toSvg(drawing));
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
