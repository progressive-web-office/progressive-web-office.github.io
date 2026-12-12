/**
 * EMBED-022: the drawing editor for a host application, on the text of an SVG
 * or InkML file the host reads and writes itself.
 */
import type { Tool } from './editor';
import { drawingStatus } from './digest';
import { fromInkml, INKML_NS, toInkml } from './inkml';
import type { Drawing } from './model';
import { drawingFromSvg } from './open';
import { isDrawing, toSvg } from './svg';

export { drawingStatus, isDrawing };

/** How the editor opens for the host. */
export interface HostDrawOptions {
  /** The tool chosen when the editor opens ('free' to draw at once). */
  tool?: Tool;
  /** The whole window for the drawing, fitted to its width, the panels folded (DRAW-022). */
  full?: boolean;
  /** The title of the editor. */
  title?: string;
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
 * freehand strokes (with the freehand tool unless told otherwise), or a new
 * drawing for `null` (or an empty text). When another program changed what a
 * drawing made here shows, the user chooses first between the SVG as it is
 * and the drawing (DRAW-026). Resolves with InkML while the drawing opened
 * from InkML holds only strokes, else with the standalone SVG of the drawing,
 * its editable drawing in its metadata (`drawingFormat` tells which), or
 * `null` when the user cancels. Rejects what is neither an SVG picture nor
 * InkML.
 */
export async function editDrawing(host: HTMLElement, text: string | null, options: HostDrawOptions = {}): Promise<string | null> {
  const ink = !!text?.trim() && drawingFormat(text!) === 'inkml';
  let initial: Drawing | null | undefined;
  if (ink) initial = fromInkml(text!);
  // DRAW-026: a drawing changed elsewhere asks which one to edit; cancelled, nothing is edited.
  else initial = text?.trim() ? await drawingFromSvg(text) : undefined;
  if (initial === null) return null;
  const { full, title } = options;
  const tool = options.tool ?? (ink ? 'free' : undefined);
  const { editDrawing: openEditor } = await import('./editor');
  const drawing = await openEditor(host, initial, { ...(tool ? { tool } : {}), ...(full !== undefined ? { full } : {}), ...(title !== undefined ? { title } : {}) });
  if (!drawing) return null;
  // As the application saves an .inkml file: ink while it is only strokes.
  return ink && drawing.shapes.every((s) => s.kind === 'free') ? toInkml(drawing) : toSvg(drawing);
}
