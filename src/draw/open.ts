/**
 * DRAW-026: a drawing opened from its SVG; when another program changed what
 * it shows since PWO saved it, the user chooses, in the page, between the SVG
 * as it is and the drawing as PWO kept it.
 */
import { askChoice } from '../app/dialogs';
import { t } from '../i18n';
import { drawingStatus } from './digest';
import type { Drawing } from './model';
import { fromSvg } from './svg';

/** The drawing to edit, or null when the user gave up. Rejects what is not an SVG picture. */
export async function drawingFromSvg(svg: string): Promise<Drawing | null> {
  if ((await drawingStatus(svg)) !== 'changed') return fromSvg(svg);
  const choice = await askChoice(t('draw.changedElsewhere'), [t('draw.changedUseSvg'), t('draw.changedKeepDrawing')], { okLabel: t('draw.changedOpen') });
  if (choice === null) return null;
  return fromSvg(svg, { foreign: choice === 0 });
}
