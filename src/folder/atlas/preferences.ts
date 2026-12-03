/** ATLAS-012: per-folder display choices, kept on this device. */
import { COLOUR_BY, type GraphColour } from './encoding';
import { SIZE_BY, type SizeBy } from '@semanticatlas/web';

export type AtlasTab =
  | 'relations'
  | 'map'
  | 'explorer'
  | 'space'
  | 'structure'
  | 'timeline'
  | 'discover'
  | 'statistics'
  | 'research';
export interface AtlasPreferences {
  tab: AtlasTab;
  colourBy: GraphColour;
  sizeBy: SizeBy;
  resolution: number;
  links: boolean;
  suggested: boolean;
}
const defaults: AtlasPreferences = {
  tab: 'relations',
  colourBy: 'group',
  sizeBy: 'degree',
  resolution: 1,
  links: true,
  suggested: true,
};
const key = 'pwo.atlas.preferences';

export function readAtlasPreferences(folder: string): AtlasPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}')?.[folder] ?? {};
    return {
      tab: ['relations', 'map', 'explorer', 'space', 'structure', 'timeline', 'discover', 'statistics', 'research'].includes(
        value.tab
      )
        ? value.tab
        : defaults.tab,
      colourBy: COLOUR_BY.includes(value.colourBy) ? value.colourBy : defaults.colourBy,
      resolution: Number.isFinite(value.resolution) ? Math.max(0.2, Math.min(5, value.resolution)) : 1,
      sizeBy: SIZE_BY.includes(value.sizeBy) ? value.sizeBy : defaults.sizeBy,
      links: typeof value.links === 'boolean' ? value.links : defaults.links,
      suggested: typeof value.suggested === 'boolean' ? value.suggested : defaults.suggested,
    };
  } catch {
    return { ...defaults };
  }
}
export function saveAtlasPreferences(folder: string, value: AtlasPreferences): void {
  try {
    let all: Record<string, AtlasPreferences>;
    try {
      all = JSON.parse(localStorage.getItem(key) ?? '{}');
      if (!all || typeof all !== 'object' || Array.isArray(all)) all = {};
    } catch {
      all = {};
    }
    all[folder] = value;
    localStorage.setItem(key, JSON.stringify(all));
  } catch {
    /* Storage may be unavailable. */
  }
}
