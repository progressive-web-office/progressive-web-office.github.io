/**
 * EMBED-022: the drawing editor for a host application, on the text of an SVG
 * or InkML file the host reads and writes itself.
 */
import { t } from '../i18n';
import type { Tool } from './editor';
import { drawingStatus } from './digest';
import { fromInkml, INKML_NS, toInkml } from './inkml';
import type { Drawing } from './model';
import { canEditInkTimeline, InkTimeline } from './ink-timeline';
import { drawingFromSvg } from './open';
import { fromSvg, isDrawing, pictureSvg, toSvg } from './svg';

export { drawingStatus, isDrawing };

/** How the editor opens for the host. */
export interface HostDrawOptions {
  /** Open the source-preserving ordinal timeline for a flat, untimed XY InkML file. */
  timeline?: boolean;
  /** The tool chosen when the editor opens ('free' to draw at once). */
  tool?: Tool;
  /** The whole window for the drawing, fitted to its width, the panels folded (DRAW-022). */
  full?: boolean;
  /** The title of the editor. */
  title?: string;
  /**
   * EMBED-024: how ink given back is written: 'full' (by default) with every
   * channel the pen gave, or 'compact' for a sketch kept in a note: X, Y and
   * F only, rounded, without declaration nor whitespace.
   */
  ink?: 'compact' | 'full';
  /**
   * EMBED-026: the sketch bar (DRAW-027) in place of the toolbar and the
   * properties; by default for InkML ink, not for an SVG.
   */
  sketch?: boolean;
}

/**
 * EMBED-022: what a text holds, by its root element: an SVG picture, InkML
 * ink (an `ink` element of the InkML namespace), or neither (null).
 */
export function drawingFormat(text: string): 'svg' | 'inkml' | null {
  if (!text.trim()) return null;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName('parsererror').length) return null;
  if (root.localName === 'svg') return 'svg';
  if (root.localName === 'ink' && root.namespaceURI === INKML_NS) return 'inkml';
  return null;
}

/**
 * Opens the drawing editor on the text of a file: an SVG drawing made here as
 * it was saved, another SVG with its simple shapes editable, InkML ink as
 * freehand strokes (with the freehand tool and the sketch bar, EMBED-026,
 * unless told otherwise), or a new drawing for `null` (or an empty text).
 * When another program changed what a drawing made here shows, the user
 * chooses first between the SVG as it is and the drawing (DRAW-026). Resolves with InkML while the drawing opened
 * from InkML holds only strokes, else with the standalone SVG of the drawing,
 * its editable drawing in its metadata (`drawingFormat` tells which), or
 * `null` when the user cancels. Rejects what is neither an SVG picture nor
 * InkML.
 * Ink with annotations or trace IDs uses the source-preserving timeline;
 * unsupported protected sources reject before opening an editor.
 */
export async function editDrawing(host: HTMLElement, text: string | null, options: HostDrawOptions = {}): Promise<string | null> {
  const ink = !!text?.trim() && drawingFormat(text!) === 'inkml';
  if (ink) {
    const xml = new DOMParser().parseFromString(text!, 'application/xml');
    const ns = 'http://www.w3.org/XML/1998/namespace';
    const protectedInk = xml.getElementsByTagNameNS(INKML_NS, 'annotation').length > 0 ||
      xml.getElementsByTagNameNS(INKML_NS, 'annotationXML').length > 0 ||
      [...xml.getElementsByTagNameNS(INKML_NS, 'trace')].some(trace => trace.hasAttributeNS(ns, 'id'));
    if (protectedInk || options.timeline) {
      const { editInkTimeline } = await import('./ink-timeline-editor');
      return editInkTimeline(host, text!, options.title);
    }
  } else if (options.timeline) {
    throw new Error(t('ink.unsupported'));
  }
  let initial: Drawing | null | undefined;
  if (ink) initial = fromInkml(text!);
  // DRAW-026: a drawing changed elsewhere asks which one to edit; cancelled, nothing is edited.
  else initial = text?.trim() ? await drawingFromSvg(text) : undefined;
  if (initial === null) return null;
  const drawing = await editModel(host, initial, ink, options);
  if (!drawing) return null;
  // As the application saves an .inkml file: ink while it is only strokes.
  return ink && drawing.shapes.every((s) => s.kind === 'free') ? toInkml(drawing, { compact: options.ink === 'compact' }) : toSvg(drawing);
}

async function editModel(host: HTMLElement, initial: Drawing | undefined, ink: boolean, options: HostDrawOptions): Promise<Drawing | null> {
  const { full, title } = options;
  const tool = options.tool ?? (ink ? 'free' : undefined);
  // EMBED-026: ink opens with the sketch bar, as it opens with the freehand tool, unless told otherwise.
  const sketch = options.sketch ?? ink;
  const { editDrawing: openEditor } = await import('./editor');
  return openEditor(host, initial, { ...(tool ? { tool } : {}), ...(full !== undefined ? { full } : {}), ...(title !== undefined ? { title } : {}), ...(sketch ? { sketch } : {}) });
}

/**
 * DRAW-039: inspect existing source without opening an editor. Empty means zero
 * graphic objects or traces; it neither discards metadata nor authorises deletion.
 */
export function drawingContent(source: string): 'empty' | 'present' | 'unsupported' | 'invalid' {
  if (!source.trim()) return 'invalid';
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  // Chromium/WebKit insert an XHTML parser error, Firefox uses its own namespace.
  if ([...doc.getElementsByTagNameNS('*', 'parsererror')].some(el =>
    el.namespaceURI === 'http://www.w3.org/1999/xhtml' || el.namespaceURI === 'http://www.mozilla.org/newlayout/xml/parsererror.xml')) return 'invalid';
  if (doc.doctype || [...doc.childNodes].some(n => n.nodeType === Node.PROCESSING_INSTRUCTION_NODE)) return 'unsupported';
  const root = doc.documentElement;
  try {
    if (root.namespaceURI === INKML_NS && root.localName === 'ink') {
      if (canEditInkTimeline(source)) {
        // The timeline tolerates character data at root level. For inspection
        // reject unrecognised data instead of reporting the drawing empty.
        if ([...root.childNodes].some(n => (n.nodeType === 3 || n.nodeType === 4) && n.textContent?.trim())) return 'unsupported';
        return new InkTimeline(source).traces.length ? 'present' : 'empty';
      }
      const model = fromInkml(source);
      if (toInkml(model) !== source && toInkml(model, { compact: true }) !== source) return 'unsupported';
      return model.shapes.length ? 'present' : 'empty';
    }
    if (root.namespaceURI === SVG_NS && root.localName === 'svg') {
      const children = [...root.children];
      const plain = [...root.attributes].every(a => ['xmlns', 'width', 'height', 'viewBox', 'version'].includes(a.name)) &&
        [...root.childNodes].every(n => n.nodeType === 1 || n.nodeType === 8 || (n.nodeType === 3 && !n.textContent?.trim()));
      const descriptions = (el: Element) => el.localName === 'title' || el.localName === 'desc';
      if (plain && children.every(el => el.namespaceURI === SVG_NS && !el.children.length &&
          (descriptions(el) || ['rect', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'path', 'text', 'image'].includes(el.localName)))) {
        return children.some(el => !descriptions(el)) ? 'present' : 'empty';
      }
      const model = fromSvg(source);
      if (toSvg(model) === source) return model.shapes.length ? 'present' : 'empty';
    }
  } catch {
    // Valid XML with an unrecognised or damaged drawing payload.
  }
  return 'unsupported';
}

/** An emptied result authorises no file operation. The original source stays with the caller. */
export type DrawingEditResult =
  | { status: 'cancelled' }
  | { status: 'unchanged' }
  | { status: 'emptied' }
  | { status: 'saved'; text: string };

/** DRAW-038: edit only sources that the chosen editor can preserve. */
export async function editDrawingResult(host: HTMLElement, source: string | null, options: HostDrawOptions = {}): Promise<DrawingEditResult> {
  const format = source === null ? null : drawingFormat(source);
  const unsupported = () => new Error(t('draw.unsupportedEdit'));
  let initial: Drawing | undefined;
  let compact = false;
  if (options.timeline && format !== 'inkml') throw unsupported();
  if (source !== null) {
    if (format === 'svg') {
      initial = fromSvg(source);
      // The digest omits metadata and comments. Only accept the complete writer output here.
      if (toSvg(initial) !== source) throw unsupported();
    } else if (format === 'inkml') {
      if (canEditInkTimeline(source)) {
        const { editInkTimeline } = await import('./ink-timeline-editor');
        const result = await editInkTimeline(host, source, options.title, true);
        if (result === null) return { status: 'cancelled' };
        if (result === source) return { status: 'unchanged' };
        const before = new InkTimeline(source).traces.length;
        const after = new InkTimeline(result).traces.length;
        if (!after) return { status: before ? 'emptied' : 'unchanged' };
        return { status: 'saved', text: result };
      }
      if (options.timeline) throw unsupported();
      initial = fromInkml(source);
      compact = toInkml(initial, { compact: true }) === source;
      if (!compact && toInkml(initial) !== source) throw unsupported();
      // Keep the existing capture format, including its time and pressure channels.
    } else throw unsupported();
  }
  const count = initial?.shapes.length ?? 0;
  const before = JSON.stringify(initial);
  const drawing = await editModel(host, initial, format === 'inkml', options);
  if (!drawing) return { status: 'cancelled' };
  if (!drawing.shapes.length) return { status: count ? 'emptied' : 'unchanged' };
  if (JSON.stringify(drawing) === before) return { status: 'unchanged' };
  const onlyInk = format === 'inkml' && drawing.shapes.every(s => s.kind === 'free' && s.points.length > 0);
  return { status: 'saved', text: onlyInk ? toInkml(drawing, { compact }) : toSvg(drawing) };
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Takes out what could run in an SVG shown inline: scripts, event handlers, javascript: links; whether there was any. */
function harmless(root: Element): boolean {
  let found = false;
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el.localName === 'script') {
      el.remove();
      found = true;
      continue;
    }
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name) || (/(^|:)href$/i.test(attr.name) && /^\s*javascript:/i.test(attr.value))) {
        el.removeAttribute(attr.name);
        found = true;
      }
    }
  }
  return found;
}

/**
 * EMBED-024: the picture of a drawing for a host to show (as an image), drawn
 * as the editor draws it, without opening the editor: a drawing made here
 * drawn again from its editable drawing, InkML ink drawn with its pressure and
 * brushes, an SVG made elsewhere, or a drawing whose visible part another
 * program changed, as it shows. Without the editable drawing (smaller, and
 * nothing to edit in a picture), scripts and event handlers; null for a text
 * that is not a drawing.
 */
export async function drawingSvg(text: string): Promise<string | null> {
  const format = drawingFormat(text);
  if (format === 'inkml') return pictureSvg(fromInkml(text));
  if (format !== 'svg') return null;
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.namespaceURI !== SVG_NS || doc.querySelector('parsererror')) return null;
  if ((await drawingStatus(text)) === 'drawing') {
    // Drawn again: a part kept as it was from another SVG may hold a script.
    const picture = pictureSvg(fromSvg(text));
    const drawn = new DOMParser().parseFromString(picture, 'image/svg+xml').documentElement;
    return harmless(drawn) ? new XMLSerializer().serializeToString(drawn) : picture;
  }
  for (const meta of root.querySelectorAll(':scope > metadata[id^="pwo-"]')) meta.remove();
  harmless(root);
  return new XMLSerializer().serializeToString(root);
}
