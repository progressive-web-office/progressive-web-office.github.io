import { describe, expect, it } from 'vitest';
import { splitShortcut } from '../src/app/palette';
import { DRAW_KEYS, keyCommand, withKey, type KeyCommand } from '../src/draw/keys';

/** A key typed, as the browser tells it. */
const key = (k: string, mods: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}) => keyCommand({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });

describe('DRAW-030 a key for every tool and command', () => {
  it('chooses the tools by their letter, Shift telling the second tool of a letter', () => {
    expect(key('v')).toBe('select');
    expect(key('l')).toBe('lasso');
    expect(key('h')).toBe('hand');
    expect(key('p')).toBe('free');
    expect(key('P', { shiftKey: true })).toBe('highlight');
    expect(key('e')).toBe('eraser');
    expect(key('b')).toBe('rect');
    expect(key('o')).toBe('ellipse');
    expect(key('L', { shiftKey: true })).toBe('line');
    expect(key('a')).toBe('arrow');
    expect(key('t')).toBe('text');
    expect(key('w')).toBe('wire');
  });

  it('reads letters whatever their case: Caps Lock is not Shift', () => {
    expect(key('V')).toBe('select');
    expect(key('P')).toBe('free');
    expect(key('L')).toBe('lasso');
    expect(key('p', { shiftKey: true })).toBe('highlight');
  });

  it('runs the commands', () => {
    expect(key('r')).toBe('rotate');
    expect(key('R', { shiftKey: true })).toBe('rotateBack');
    expect(key('m')).toBe('mirror');
    expect(key('M', { shiftKey: true })).toBe('mirrorTopBottom');
    expect(key('g')).toBe('grid');
    expect(key('G', { shiftKey: true })).toBe('snap');
    expect(key(']', { ctrlKey: true })).toBe('front');
    expect(key('[', { ctrlKey: true })).toBe('back');
    // Cmd on a Mac.
    expect(key(']', { metaKey: true })).toBe('front');
    expect(key('[', { metaKey: true })).toBe('back');
  });

  it('matches the character typed, so that the keys work with any layout (AZERTY: 0, + and / come with Shift)', () => {
    for (const shiftKey of [false, true]) {
      expect(key('+', { shiftKey })).toBe('zoomIn');
      expect(key('=', { shiftKey })).toBe('zoomIn');
      expect(key('-', { shiftKey })).toBe('zoomOut');
      expect(key('−', { shiftKey })).toBe('zoomOut');
      expect(key('0', { shiftKey })).toBe('fitView');
      expect(key('/', { shiftKey })).toBe('symbols');
    }
  });

  it('leaves the keys with Ctrl, Alt or Cmd to others, but for the order of the shapes', () => {
    expect(key('v', { ctrlKey: true })).toBeUndefined();
    expect(key('r', { metaKey: true })).toBeUndefined();
    expect(key('r', { altKey: true })).toBeUndefined();
    expect(key('0', { ctrlKey: true })).toBeUndefined();
    expect(key('+', { ctrlKey: true })).toBeUndefined();
    expect(key(']')).toBeUndefined();
    expect(key('[')).toBeUndefined();
    expect(key('x')).toBeUndefined();
    expect(key('Enter')).toBeUndefined();
    expect(key(' ')).toBeUndefined();
  });
});

describe('DRAW-031 the keys named in the tooltips, read by the command palette', () => {
  it('names the key of each command in the last parentheses of its title', () => {
    expect(withKey('Rotate counter-clockwise', 'rotateBack')).toBe('Rotate counter-clockwise (Shift+R)');
    expect(withKey('Bring to front', 'front')).toBe('Bring to front (Ctrl+])');
    // The hand: H, or Space held.
    expect(withKey('Hand', 'hand')).toBe('Hand (H, Space)');
  });

  it('gives the palette every key, the name kept apart', () => {
    for (const [command, notation] of Object.entries(DRAW_KEYS) as [KeyCommand, string][]) {
      const { label, keys } = splitShortcut(withKey('Some command', command));
      expect([command, label]).toEqual([command, 'Some command']);
      expect(keys[0]).toBe(notation);
    }
    expect(splitShortcut(withKey('Hand', 'hand')).keys).toEqual(['H', 'Space']);
  });
});
