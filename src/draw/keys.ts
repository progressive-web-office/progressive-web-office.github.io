/**
 * DRAW-030, DRAW-031: the keys of the drawing and schematic editor — one for
 * every tool and command, matched by the character typed so that they work
 * with any keyboard layout, and named in the tooltips, where the command
 * palette reads them.
 */
import type { Tool } from './editor';

/** What a key does: choose a tool, or run a command. */
export type KeyCommand = Tool | 'rotate' | 'rotateBack' | 'mirror' | 'mirrorTopBottom' | 'front' | 'back' | 'grid' | 'snap' | 'zoomIn' | 'zoomOut' | 'fitView' | 'symbols';

/** DRAW-030: the key of each command, as the tooltips name it. */
export const DRAW_KEYS: Readonly<Record<KeyCommand, string>> = {
  select: 'V',
  lasso: 'L',
  hand: 'H',
  free: 'P',
  highlight: 'Shift+P',
  eraser: 'E',
  rect: 'B',
  ellipse: 'O',
  line: 'Shift+L',
  arrow: 'A',
  text: 'T',
  wire: 'W',
  rotate: 'R',
  rotateBack: 'Shift+R',
  mirror: 'M',
  mirrorTopBottom: 'Shift+M',
  front: 'Ctrl+]',
  back: 'Ctrl+[',
  grid: 'G',
  snap: 'Shift+G',
  zoomIn: '+',
  zoomOut: '−',
  fitView: '0',
  symbols: '/',
};

/** The characters a key gives besides the one named: "=" beside "+", "-" for "−". */
const ALSO: Record<string, string[]> = { '+': ['='], '−': ['-'] };

/** What the browser tells of a key pressed. */
export interface KeyPress {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * DRAW-030: the command of a key, if any. A letter is read whatever its case
 * (Caps Lock is not Shift), Shift choosing the second command of the letter;
 * another character is read as typed, Shift or not (on AZERTY, 0, + and /
 * come with Shift). Ctrl (Cmd on a Mac) only for the order of the shapes.
 */
export function keyCommand(e: KeyPress): KeyCommand | undefined {
  const mod = e.ctrlKey || e.metaKey;
  for (const [command, notation] of Object.entries(DRAW_KEYS) as [KeyCommand, string][]) {
    const ctrl = notation.startsWith('Ctrl+');
    const shift = notation.startsWith('Shift+');
    const char = notation.replace(/^(?:Ctrl|Shift)\+/, '');
    if (ctrl !== mod || (!ctrl && e.altKey)) continue;
    if (/^[A-Z]$/.test(char)) {
      if (e.key.toUpperCase() === char && e.shiftKey === shift) return command;
    } else if (e.key === char || ALSO[char]?.includes(e.key)) return command;
  }
  return undefined;
}

/** DRAW-031: a tooltip naming its key in its last parentheses, as the command palette reads it: "Lasso (L)". */
export function withKey(title: string, command: KeyCommand): string {
  return `${title} (${DRAW_KEYS[command]}${command === 'hand' ? ', Space' : ''})`;
}
