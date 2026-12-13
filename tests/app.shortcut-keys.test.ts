import { describe, expect, it } from 'vitest';
import { applePlatform, appleShortcuts, shortcuts } from '../src/app/shortcut-keys';

// UI-025: shortcuts written as on the platform.

describe('UI-025 shortcuts on Apple platforms', () => {
  it('knows Apple platforms as ProseMirror does', () => {
    for (const p of ['MacIntel', 'iPhone', 'iPad', 'iPod touch']) expect(applePlatform(p)).toBe(true);
    for (const p of ['Win32', 'Linux x86_64', 'Linux armv8l', '', undefined]) expect(applePlatform(p)).toBe(false);
  });

  it('writes the modifiers as symbols in Apple order, without +', () => {
    expect(appleShortcuts('Ctrl+F')).toBe('⌘F');
    expect(appleShortcuts('Ctrl+Shift+P')).toBe('⇧⌘P');
    expect(appleShortcuts('Ctrl+Alt+M')).toBe('⌥⌘M');
    expect(appleShortcuts('Shift+Ctrl+Alt+Z')).toBe('⌥⇧⌘Z');
    expect(appleShortcuts('Alt+↓')).toBe('⌥↓');
    expect(appleShortcuts('Shift+Enter')).toBe('⇧Enter');
    expect(appleShortcuts('Ctrl+`')).toBe('⌘`');
    expect(appleShortcuts('Ctrl+]')).toBe('⌘]');
    expect(appleShortcuts('Ctrl+Maj+Entrée')).toBe('⇧⌘Entrée');
  });

  it('changes the shortcuts inside sentences and tooltips only', () => {
    expect(appleShortcuts('Find and replace (Ctrl+F, Ctrl+H)')).toBe('Find and replace (⌘F, ⌘H)');
    expect(appleShortcuts('Ctrl+D / Ctrl+R: fill')).toBe('⌘D / ⌘R: fill');
    expect(appleShortcuts('Ctrl+click follows a link')).toBe('⌘click follows a link');
    expect(appleShortcuts('按 Ctrl+Enter）完成')).toBe('按 ⌘Enter）完成');
    expect(appleShortcuts('Ctrl+← →: a sentence')).toBe('⌘← →: a sentence');
    // No key after it, or inside a word: not a shortcut.
    expect(appleShortcuts('C++ and Ctrl+ alone, NotCtrl+F')).toBe('C++ and Ctrl+ alone, NotCtrl+F');
  });

  it('leaves the shortcuts as written elsewhere (this test runs on no Apple platform)', () => {
    expect(shortcuts('Undo (Ctrl+Z)')).toBe(applePlatform() ? 'Undo (⌘Z)' : 'Undo (Ctrl+Z)');
  });
});
